import { rename as fsRename } from 'node:fs/promises';

/** Windows reports these while a virus scanner or indexer briefly holds the freshly written file. */
const TRANSIENT_LOCK = new Set(['EPERM', 'EACCES', 'EBUSY']);
const ATTEMPTS = 10;

export interface RenameRetryDeps {
  rename?: (from: string, to: string) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
  platform?: NodeJS.Platform;
}

/** Atomic replace that survives short file locks on Windows (about 1.8 s in total); other errors and platforms fail at once. */
export async function renameWithRetry(from: string, to: string, deps: RenameRetryDeps = {}): Promise<void> {
  const rename = deps.rename ?? fsRename;
  const wait = deps.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const retry = (deps.platform ?? process.platform) === 'win32';
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!retry || !code || !TRANSIENT_LOCK.has(code) || attempt >= ATTEMPTS) throw error;
      await wait(Math.min(20 * 2 ** (attempt - 1), 300));
    }
  }
}
