import { createDecipheriv, createHash, pbkdf2, pbkdf2Sync } from 'node:crypto';
import { promisify } from 'node:util';

import { AppError } from '../shared/errors';
import { MAX_KDF_ITERATIONS } from '../shared/import';
import type { MRemoteNgCipher, MRemoteNgCipherParams } from '../shared/import';

const pbkdf2Async = promisify(pbkdf2);

const SALT = 16;
const NONCE = 16;
const TAG = 16;
const IV = 16;
const TOO_SHORT = 'mRemoteNG blob too short';
const NOT_AUTHENTIC = 'mRemoteNG blob not authentic';

export interface MainMRemoteNgCipher extends MRemoteNgCipher { decryptAsync(blob: string): Promise<string> }

/** Password bytes as mRemoteNG derives them (BouncyCastle Pkcs5PasswordToBytes: one byte per UTF-16 unit), then UTF-8 as a fallback. */
function passwordCandidates(password: string): Buffer[] {
  const out: Buffer[] = [];
  let max = 0;
  for (let i = 0; i < password.length; i += 1) max = Math.max(max, password.charCodeAt(i));
  if (max <= 0xff) out.push(Buffer.from(password, 'latin1'));
  if (max > 0x7f) out.push(Buffer.from(password, 'utf8'));
  return out;
}

interface AeadParts { salt: Buffer; nonce: Buffer; ct: Buffer; tag: Buffer }

function splitAead(blob: string): AeadParts {
  const raw = Buffer.from(blob, 'base64');
  if (raw.length < SALT + NONCE + TAG) throw new Error(TOO_SHORT);
  return {
    salt: raw.subarray(0, SALT),
    nonce: raw.subarray(SALT, SALT + NONCE),
    ct: raw.subarray(SALT + NONCE, raw.length - TAG),
    tag: raw.subarray(raw.length - TAG),
  };
}

/** AES-256-GCM with the salt as AAD; throws when the tag does not match. */
function openAead(key: Buffer, { salt, nonce, ct, tag }: AeadParts): string {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG });
    decipher.setAAD(salt);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(NOT_AUTHENTIC);
  }
}

function aeadCipher(iterations: number, password: string): MainMRemoteNgCipher {
  const candidates = passwordCandidates(password);
  // GCM authenticates, so the first candidate whose tag matches is the right one.
  const decrypt = (blob: string): string => {
    if (blob === '') return '';
    const parts = splitAead(blob);
    for (const pw of candidates) {
      try { return openAead(pbkdf2Sync(pw, parts.salt, iterations, 32, 'sha1'), parts); } catch { /* next candidate */ }
    }
    throw new Error(NOT_AUTHENTIC);
  };
  const decryptAsync = async (blob: string): Promise<string> => {
    if (blob === '') return '';
    const parts = splitAead(blob);
    for (const pw of candidates) {
      const key = await pbkdf2Async(pw, parts.salt, iterations, 32, 'sha1');
      try { return openAead(key, parts); } catch { /* next candidate */ }
    }
    throw new Error(NOT_AUTHENTIC);
  };
  return { decrypt, decryptAsync };
}

function legacyCipher(password: string): MainMRemoteNgCipher {
  const key = createHash('md5').update(password, 'utf8').digest();
  const decrypt = (blob: string): string => {
    if (blob === '') return '';
    const raw = Buffer.from(blob, 'base64');
    if (raw.length < IV + 16 || (raw.length - IV) % 16 !== 0) throw new Error(TOO_SHORT);
    try {
      const decipher = createDecipheriv('aes-128-cbc', key, raw.subarray(0, IV));
      return Buffer.concat([decipher.update(raw.subarray(IV)), decipher.final()]).toString('utf8');
    } catch {
      throw new Error(NOT_AUTHENTIC);
    }
  };
  return { decrypt, decryptAsync: blob => Promise.resolve().then(() => decrypt(blob)) };
}

/** Validates the params right away (no KDF work) and returns a cipher bound to the password. */
export function openMRemoteNgCipher(params: MRemoteNgCipherParams, password: string): MainMRemoteNgCipher {
  if (params.legacy) {
    try { createHash('md5'); } catch { throw new AppError('core.importCipherUnsupported'); }
    return legacyCipher(password);
  }
  if (params.engine !== 'AES' || params.mode !== 'GCM') throw new AppError('core.importCipherUnsupported');
  if (!Number.isInteger(params.iterations) || params.iterations < 1) throw new AppError('core.importCipherUnsupported');
  if (params.iterations > MAX_KDF_ITERATIONS) throw new AppError('core.importKdfTooHigh');
  return aeadCipher(params.iterations, password);
}
