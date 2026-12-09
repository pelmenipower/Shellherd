import { parentPort } from 'node:worker_threads';

import { AppError } from '../shared/errors';
import type { CodedError } from '../shared/errors';
import type { ImportPreview, ImportSecrets, ImportSource } from '../shared/import';
import { parseImport } from './import-parse';

export interface ImportRequest { source: ImportSource; text: string; home: string; masterPassword?: string }
export type ImportReply =
  | { ok: true; preview: Omit<ImportPreview, 'source' | 'file'>; secrets?: ImportSecrets }
  | { ok: false; error: CodedError };

/** Parses one request; anything that is not an AppError is reported as unreadable. */
export function answer({ source, text, home, masterPassword }: ImportRequest): ImportReply {
  try {
    const { candidates, skipped, secrets } = parseImport(source, text, home, masterPassword);
    // The preview is built explicitly, so secrets can never ride along in it.
    return { ok: true, preview: { candidates, skipped }, ...(secrets ? { secrets } : {}) };
  } catch (error) {
    return { ok: false, error: error instanceof AppError ? error.toCoded() : { code: 'core.importUnreadable' } };
  }
}

// Not a worker (null parentPort) when the module is imported by tests or the main process.
parentPort?.once('message', (request: ImportRequest) => parentPort?.postMessage(answer(request)));
