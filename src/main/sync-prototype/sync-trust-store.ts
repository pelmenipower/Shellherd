import { closeSync, fsyncSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { renameWithRetrySync } from '../platform/rename-retry';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import { z } from 'zod';
import { FINGERPRINT_RE } from '../../shared/sync-lab';

export interface SyncTrustPin { host: string; fingerprint: string; confirmedAt: number }
export const MAX_SYNC_PINS = 16;

const fileSchema = z.object({
  version: z.literal(1),
  servers: z.array(z.object({
    host: z.string().regex(/^[a-z0-9.-]{1,253}$/),
    fingerprint: z.string().regex(FINGERPRINT_RE),
    confirmedAt: z.number().int().min(0),
  }).strict()).max(MAX_SYNC_PINS),
}).strict();

/** Atomic write: tmp file in the same folder (0600), fsync, rename, then fsync the folder (POSIX). */
function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try { writeSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    renameWithRetrySync(tmp, file);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* tmp already gone */ }
    throw error;
  }
  if (process.platform !== 'win32') {
    try {
      const dirFd = openSync(dirname(file), 'r');
      try { fsyncSync(dirFd); } finally { closeSync(dirFd); }
    } catch { /* directory fsync is best effort */ }
  }
}

/** Fingerprints of self-signed server certificates the user confirmed, one per hostname (userData/sync-trust.json). */
export class SyncTrustStore {
  #pins: SyncTrustPin[];
  constructor(private readonly file: string) { this.#pins = this.#load(); }
  #load(): SyncTrustPin[] {
    try { return fileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8'))).servers; }
    catch { return []; } // Missing or broken file: no pins, the user is asked again.
  }
  get(host: string): string | undefined { return this.#pins.find(pin => pin.host === host.toLowerCase())?.fingerprint; }
  /** Throws on a write failure; the in-memory pins then stay unchanged. */
  set(host: string, fingerprint: string, confirmedAt: number): void {
    const key = host.toLowerCase();
    const next = [{ host: key, fingerprint, confirmedAt }, ...this.#pins.filter(pin => pin.host !== key)]
      .sort((a, b) => b.confirmedAt - a.confirmedAt).slice(0, MAX_SYNC_PINS);
    writeAtomic(this.file, JSON.stringify({ version: 1, servers: next }));
    this.#pins = next;
  }
}
