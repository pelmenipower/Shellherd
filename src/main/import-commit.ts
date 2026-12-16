import { z } from 'zod';

import { AppError } from '../shared/errors';
import { MAX_IMPORT_CANDIDATES } from '../shared/import';
import type { ImportCommitResult } from '../shared/import';
import type { VaultSessionResult } from '../shared/ipc';
import { VaultSchema } from '../shared/vault/schema';
import type { Vault, VaultNode } from '../shared/vault/types';
import type { ImportSession } from './import-session';

export interface ImportCommitDeps {
  /** Vault of the unlocked session (vaultSessionManager.getSnapshot().vault). */
  current: () => Vault;
  /** The shared save path of vault/ipc.ts. */
  save: (vault: Vault, baseRevision: number) => Promise<VaultSessionResult>;
}

const RequestSchema = z.object({
  vault: z.unknown(),
  passwords: z.record(z.string().uuid(), z.string().min(1).max(1024)),
  baseRevision: z.number().int().min(1),
});

function collectIds(nodes: readonly VaultNode[], into: Set<string>): void {
  for (const node of nodes) {
    into.add(node.id);
    if (node.type === 'folder') collectIds(node.children, into);
  }
}

function findNode(nodes: readonly VaultNode[], id: string): VaultNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.type === 'folder') {
      const inner = findNode(node.children, id);
      if (inner) return inner;
    }
  }
  return undefined;
}

/** Saves the vault with the decrypted passwords of the given new connections. Plaintext lives only in locals here. */
export async function commitImport(session: ImportSession, request: unknown, deps: ImportCommitDeps): Promise<ImportCommitResult> {
  const generation = session.generation;
  const invalid = (): AppError => { session.clear(); return new AppError('core.invalidRequest'); };

  const parsed = RequestSchema.safeParse(request);
  if (!parsed.success) throw invalid();
  const entries = Object.entries(parsed.data.passwords);
  if (entries.length > MAX_IMPORT_CANDIDATES) throw invalid();
  let vault: Vault;
  try {
    const checked = VaultSchema.safeParse(parsed.data.vault);
    if (!checked.success) throw invalid();
    vault = checked.data;
  } catch (error) {
    // A cyclic structured clone throws RangeError; that is an invalid vault, too.
    if (error instanceof AppError) throw error;
    throw invalid();
  }
  const existing = new Set<string>();
  collectIds(deps.current().nodes, existing);
  const targets = new Map<string, VaultNode>();
  for (const [id] of entries) {
    const node = findNode(vault.nodes, id);
    if (!node || node.type !== 'connection' || existing.has(id)) throw invalid();
    if (node.protocol !== 'ssh' && node.protocol !== 'sftp' && node.protocol !== 'rdp') throw invalid();
    targets.set(id, node);
  }
  const keys = entries.map(([, key]) => key);
  if (new Set(keys).size !== keys.length) throw invalid();

  let taken: { passwords: Map<string, string>; failed: number };
  try {
    taken = await session.takePasswords(keys);
  } catch (error) {
    session.clear();
    throw error;
  }
  if (session.generation !== generation) throw invalid();

  for (const [id, key] of entries) {
    const password = taken.passwords.get(key);
    const node = targets.get(id);
    if (password === undefined || !node || node.type !== 'connection') continue;
    if (node.protocol === 'ssh' || node.protocol === 'sftp') node.authentication = { method: 'password', password };
    else if (node.protocol === 'rdp') node.password = password;
  }

  // A failed save keeps the slot (dialog stays open for a retry); the dialog's discard cleans up.
  const result = await deps.save(vault, parsed.data.baseRevision);
  session.clear();
  return { filePath: result.filePath, vault: result.vault, revision: result.revision, passwordsImported: taken.passwords.size, passwordsFailed: taken.failed };
}
