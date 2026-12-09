import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { AppError } from '../shared/errors';
import type { MRemoteNgCipherParams } from '../shared/import';
import { openMRemoteNgCipher } from './import-mremoteng-crypto';

const AEAD: MRemoteNgCipherParams = { legacy: false, engine: 'AES', mode: 'GCM', iterations: 1000 };
const LEGACY: MRemoteNgCipherParams = { legacy: true, engine: '', mode: '', iterations: 0 };

function encryptAead(plain: string, pwBytes: Buffer, iterations: number): string {
  const salt = randomBytes(16);
  const nonce = randomBytes(16);
  const key = pbkdf2Sync(pwBytes, salt, iterations, 32, 'sha1');
  const c = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  c.setAAD(salt);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([salt, nonce, ct, c.getAuthTag()]).toString('base64');
}

function encryptLegacy(plain: string, pw: string): string {
  const iv = randomBytes(16);
  const c = createCipheriv('aes-128-cbc', createHash('md5').update(pw, 'utf8').digest(), iv);
  return Buffer.concat([iv, c.update(plain, 'utf8'), c.final()]).toString('base64');
}

function codeOf(fn: () => unknown): string | undefined {
  try { fn(); } catch (e) { return e instanceof AppError ? e.code : `other:${(e as Error).message}`; }
  return undefined;
}

describe('openMRemoteNgCipher params', () => {
  it('rejects unsupported engine, mode and iterations', () => {
    for (const p of [
      { ...AEAD, engine: 'Serpent' }, { ...AEAD, mode: 'CCM' }, { ...AEAD, iterations: 0 },
      { ...AEAD, iterations: 1.5 }, { ...AEAD, iterations: NaN },
    ]) expect(codeOf(() => openMRemoteNgCipher(p, 'x'))).toBe('core.importCipherUnsupported');
  });
  it('bounds the KDF iterations', () => {
    expect(codeOf(() => openMRemoteNgCipher({ ...AEAD, iterations: 50_001 }, 'x'))).toBe('core.importKdfTooHigh');
    expect(codeOf(() => openMRemoteNgCipher({ ...AEAD, iterations: 50_000 }, 'x'))).toBeUndefined();
  });
  it('legacy ignores engine, mode and iterations', () => {
    expect(codeOf(() => openMRemoteNgCipher(LEGACY, 'x'))).toBeUndefined();
  });
});

describe('AEAD cipher', () => {
  it('round-trips, sync and async', async () => {
    const blob = encryptAead('Geheim €', Buffer.from('mR3m', 'latin1'), 1000);
    const cipher = openMRemoteNgCipher(AEAD, 'mR3m');
    expect(cipher.decrypt(blob)).toBe('Geheim €');
    await expect(cipher.decryptAsync(blob)).resolves.toBe('Geheim €');
  });
  it('returns empty for empty', async () => {
    const cipher = openMRemoteNgCipher(AEAD, 'mR3m');
    expect(cipher.decrypt('')).toBe('');
    await expect(cipher.decryptAsync('')).resolves.toBe('');
  });
  it('rejects a wrong password, a tampered tag and short blobs', async () => {
    const blob = encryptAead('x', Buffer.from('pw'), 1000);
    expect(() => openMRemoteNgCipher(AEAD, 'other').decrypt(blob)).toThrow('mRemoteNG blob not authentic');
    const raw = Buffer.from(blob, 'base64');
    raw[raw.length - 1] ^= 1;
    expect(() => openMRemoteNgCipher(AEAD, 'pw').decrypt(raw.toString('base64'))).toThrow('mRemoteNG blob not authentic');
    const short = Buffer.alloc(47, 1).toString('base64');
    expect(() => openMRemoteNgCipher(AEAD, 'pw').decrypt(short)).toThrow('mRemoteNG blob too short');
    await expect(openMRemoteNgCipher(AEAD, 'pw').decryptAsync(short)).rejects.toThrow('mRemoteNG blob too short');
    await expect(openMRemoteNgCipher(AEAD, 'other').decryptAsync(blob)).rejects.toThrow('mRemoteNG blob not authentic');
  });
  it('reads Latin-1 password bytes and falls back to UTF-8', () => {
    const latin = encryptAead('a', Buffer.from('Grüße', 'latin1'), 1000);
    const utf8 = encryptAead('b', Buffer.from('Grüße', 'utf8'), 1000);
    const cipher = openMRemoteNgCipher(AEAD, 'Grüße');
    expect(cipher.decrypt(latin)).toBe('a');
    expect(cipher.decrypt(utf8)).toBe('b');
    expect(openMRemoteNgCipher(AEAD, '€').decrypt(encryptAead('c', Buffer.from('€', 'utf8'), 1000))).toBe('c');
  });
  it('never leaks blob, password or plaintext in errors', async () => {
    const blob = encryptAead('KLARTEXT', Buffer.from('richtig'), 1000);
    const cipher = openMRemoteNgCipher(AEAD, 'falsch-pw');
    let sync = '';
    try { cipher.decrypt(blob); } catch (e) { sync = (e as Error).message; }
    const async = await cipher.decryptAsync(blob).then(() => '', (e: Error) => e.message);
    for (const m of [sync, async]) {
      expect(m).not.toBe('');
      expect(m).not.toContain(blob);
      expect(m).not.toContain('falsch-pw');
      expect(m).not.toContain('KLARTEXT');
    }
  });
});

describe('legacy cipher', () => {
  it('round-trips, sync and async', async () => {
    const blob = encryptLegacy('Pässwörd', 'mR3m');
    const cipher = openMRemoteNgCipher(LEGACY, 'mR3m');
    expect(cipher.decrypt(blob)).toBe('Pässwörd');
    await expect(cipher.decryptAsync(blob)).resolves.toBe('Pässwörd');
    expect(cipher.decrypt('')).toBe('');
    await expect(cipher.decryptAsync('')).resolves.toBe('');
  });
  it('rejects a wrong password, short blobs and misaligned ciphertext', () => {
    const blob = encryptLegacy('some longer plaintext!', 'pw');
    // A wrong key yields bad padding (or, rarely, garbage); retry over passwords to stay deterministic.
    let failures = 0;
    for (let i = 0; i < 20; i += 1) {
      try { openMRemoteNgCipher(LEGACY, `wrong${i}`).decrypt(blob); } catch { failures += 1; }
    }
    expect(failures).toBeGreaterThan(15);
    expect(() => openMRemoteNgCipher(LEGACY, 'pw').decrypt(Buffer.alloc(31).toString('base64'))).toThrow('mRemoteNG blob too short');
    expect(() => openMRemoteNgCipher(LEGACY, 'pw').decrypt(Buffer.alloc(33).toString('base64'))).toThrow('mRemoteNG blob too short');
  });
});
