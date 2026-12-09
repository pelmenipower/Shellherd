import { AppError } from '../shared/errors';
import type { ImportSecrets, MRemoteNgCipherParams } from '../shared/import';
import { openMRemoteNgCipher } from './import-mremoteng-crypto';
import type { MainMRemoteNgCipher } from './import-mremoteng-crypto';

export type OpenCipher = (params: MRemoteNgCipherParams, password: string) => MainMRemoteNgCipher;

const MAX_PASSWORD_LENGTH = 1024;

/** Main-only slot for one import: the file text waiting for a master password, then the encrypted blobs of the preview. */
export class ImportSession {
  private gen = 0;
  private waiting: { generation: number; file: string; text: string } | undefined;
  private held: { secrets: ImportSecrets; password: string } | undefined;

  /** Increases on every begin and clear. */
  get generation(): number { return this.gen; }

  /** Drops everything held, stores the text waiting for parsing, returns the new generation. */
  begin(file: string, text: string): number {
    this.waiting = undefined;
    this.held = undefined;
    this.gen += 1;
    this.waiting = { generation: this.gen, file, text };
    return this.gen;
  }

  pending(): { generation: number; file: string; text: string } | undefined { return this.waiting; }

  /** Preview shown: drops the text; keeps the secrets with the password. A stale generation changes nothing. */
  keep(generation: number, secrets: ImportSecrets | undefined, password: string): boolean {
    if (generation !== this.gen) return false;
    this.waiting = undefined;
    this.held = secrets ? { secrets, password } : undefined;
    return true;
  }

  /** Decrypts exactly these keys, one after another. Failures are counted, never described. */
  async takePasswords(keys: Iterable<string>, open: OpenCipher = openMRemoteNgCipher): Promise<{ passwords: Map<string, string>; failed: number }> {
    const unique = [...new Set(keys)];
    const passwords = new Map<string, string>();
    if (unique.length === 0) return { passwords, failed: 0 };
    const held = this.held;
    if (!held || unique.some(key => !held.secrets.blobs.has(key))) throw new AppError('core.invalidRequest');
    const blobs = unique.map(key => [key, held.secrets.blobs.get(key) as string] as const);
    const cipher = open(held.secrets.params, held.password);
    let failed = 0;
    for (const [key, blob] of blobs) {
      try {
        const plain = await cipher.decryptAsync(blob);
        if (plain === '' || plain.length > MAX_PASSWORD_LENGTH) failed += 1;
        else passwords.set(key, plain);
      } catch {
        failed += 1;
      }
    }
    return { passwords, failed };
  }

  clear(): void {
    this.waiting = undefined;
    this.held = undefined;
    this.gen += 1;
  }
}
