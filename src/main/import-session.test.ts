import { describe, expect, it } from 'vitest';

import { AppError } from '../shared/errors';
import type { ImportSecrets, MRemoteNgCipherParams } from '../shared/import';
import { ImportSession } from './import-session';
import type { OpenCipher } from './import-session';

const PARAMS: MRemoteNgCipherParams = { legacy: false, engine: 'AES', mode: 'GCM', iterations: 1000 };
const secrets = (): ImportSecrets => ({ params: PARAMS, blobs: new Map([['a', 'enc:one'], ['b', 'enc:two'], ['c', 'enc:bad'], ['d', 'enc:empty'], ['e', 'enc:long']]) });

function fakeOpen(calls: string[] = []): OpenCipher {
  const decryptAsync = async (blob: string): Promise<string> => {
    calls.push(blob);
    if (blob === 'enc:bad') throw new Error('nope');
    if (blob === 'enc:empty') return '';
    if (blob === 'enc:long') return 'x'.repeat(1025);
    return blob.slice(4).toUpperCase();
  };
  return () => ({ decrypt: () => '', decryptAsync });
}

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try { await p; } catch (e) { return e instanceof AppError ? e.code : 'other'; }
  return undefined;
}

describe('ImportSession slot', () => {
  it('begins, pends and clears with a rising generation', () => {
    const s = new ImportSession();
    const g0 = s.generation;
    const g1 = s.begin('f.xml', 'text');
    expect(g1).toBeGreaterThan(g0);
    expect(s.pending()).toEqual({ generation: g1, file: 'f.xml', text: 'text' });
    s.clear();
    expect(s.pending()).toBeUndefined();
    expect(s.generation).toBeGreaterThan(g1);
  });
  it('keep drops the text and stores the secrets', async () => {
    const s = new ImportSession();
    const g = s.begin('f', 't');
    expect(s.keep(g, secrets(), 'pw')).toBe(true);
    expect(s.pending()).toBeUndefined();
    const r = await s.takePasswords(['a'], fakeOpen());
    expect(r.passwords.get('a')).toBe('ONE');
  });
  it('keep without secrets keeps nothing', async () => {
    const s = new ImportSession();
    const g = s.begin('f', 't');
    expect(s.keep(g, undefined, 'pw')).toBe(true);
    expect(s.pending()).toBeUndefined();
    expect(await codeOf(s.takePasswords(['a'], fakeOpen()))).toBe('core.invalidRequest');
  });
  it('a stale generation changes nothing', async () => {
    const s = new ImportSession();
    const g = s.begin('f', 't');
    s.clear();
    expect(s.keep(g, secrets(), 'pw')).toBe(false);
    expect(await codeOf(s.takePasswords(['a'], fakeOpen()))).toBe('core.invalidRequest');
    const g2 = s.begin('f', 't');
    s.begin('g', 'u');
    expect(s.keep(g2, secrets(), 'pw')).toBe(false);
    expect(s.pending()?.file).toBe('g');
  });
});

describe('ImportSession.takePasswords', () => {
  const kept = (): ImportSession => { const s = new ImportSession(); s.keep(s.begin('f', 't'), secrets(), 'pw'); return s; };

  it('returns empty for no keys, even without secrets', async () => {
    expect(await new ImportSession().takePasswords([], fakeOpen())).toEqual({ passwords: new Map(), failed: 0 });
  });
  it('rejects unknown keys before any decrypt', async () => {
    const calls: string[] = [];
    expect(await codeOf(kept().takePasswords(['a', 'zzz'], fakeOpen(calls)))).toBe('core.invalidRequest');
    expect(calls).toEqual([]);
  });
  it('counts failures, empty and over-long plaintext, and dedupes', async () => {
    const calls: string[] = [];
    const s = kept();
    const g = s.generation;
    const r = await s.takePasswords(['a', 'a', 'b', 'c', 'd', 'e'], fakeOpen(calls));
    expect([...r.passwords]).toEqual([['a', 'ONE'], ['b', 'TWO']]);
    expect(r.failed).toBe(3);
    expect(calls).toEqual(['enc:one', 'enc:two', 'enc:bad', 'enc:empty', 'enc:long']);
    expect(s.generation).toBe(g);
  });
  it('passes the stored params and password to open and propagates its error', async () => {
    const seen: unknown[] = [];
    const s = kept();
    await s.takePasswords(['a'], (p, pw) => { seen.push(p, pw); return fakeOpen()(p, pw); });
    expect(seen).toEqual([PARAMS, 'pw']);
    const failing: OpenCipher = () => { throw new AppError('core.importCipherUnsupported'); };
    expect(await codeOf(s.takePasswords(['a'], failing))).toBe('core.importCipherUnsupported');
  });
});
