import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Vault } from '../../shared/vault/types';
import {
  mkdtemp,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { encryptVault, encryptVaultWithKey } from './crypto';
import { decryptVault } from '../../test/vault-helpers';
import {
  readEncryptedVaultFile,
  writeEncryptedVaultFile,
} from './storage';
import { VaultSessionManager, resumesLocked } from './session';
import { addNode, updateNode, removeNodeFromVault } from '../../shared/vault/mutations';
import { validateVaultConsistency } from '../../shared/vault/consistency';
import { exampleVault } from '../../shared/vault/example';

vi.mock('./storage', async importOriginal => {
  const actual = await importOriginal<typeof import('./storage')>();
  return { ...actual, writeEncryptedVaultFile: vi.fn(actual.writeEncryptedVaultFile) };
});

const temporaryDirectories: string[] = [];

async function createTestVault(): Promise<{
  directory: string;
  filePath: string;
  password: string;
}> {
  const directory = await mkdtemp(
    join(tmpdir(), 'terminus-session-test-'),
  );

  temporaryDirectories.push(directory);

  const filePath = join(
    directory,
    'session.terminus',
  );

  const password = 'synthetic-vault-pw';

  const encryptedVault = await encryptVault(
    exampleVault,
    password,
    {
      memoryKiB: 16_384,
      iterations: 1,
      parallelism: 1,
    },
  );

  await writeEncryptedVaultFile(
    filePath,
    encryptedVault,
  );

  return {
    directory,
    filePath,
    password,
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(
      (directory) =>
        rm(directory, {
          recursive: true,
          force: true,
        }),
    ),
  );
});

describe('VaultSessionManager', () => {
  it('unlocks a vault without exposing the key', async () => {
    const { filePath, password } =
      await createTestVault();

    const manager = new VaultSessionManager();

    const snapshot = await manager.unlock(
      filePath,
      password,
    );

    expect(manager.isUnlocked()).toBe(true);
    expect(snapshot.filePath).toBe(filePath);
    expect(snapshot.vault).toEqual(exampleVault);
    expect(snapshot).not.toHaveProperty('key');

    manager.lock();
  });

  it('remembers the locked vault until the next successful unlock', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    expect(manager.lockedVault()).toBeUndefined();
    const snapshot = await manager.unlock(filePath, password);
    expect(manager.lockedVault()).toBeUndefined();
    manager.lock();
    expect(manager.lockedVault()).toEqual({ filePath, vaultId: snapshot.vault.id });
    await expect(manager.unlock(filePath, 'wrong-password')).rejects.toThrow();
    expect(manager.lockedVault()).toEqual({ filePath, vaultId: snapshot.vault.id });
    await manager.unlock(filePath, password);
    expect(manager.lockedVault()).toBeUndefined();
    manager.lock();
  });

  it('saves changes with the session key', async () => {
    const { filePath, password } =
      await createTestVault();

    const manager = new VaultSessionManager();

    const snapshot = await manager.unlock(
      filePath,
      password,
    );

    await manager.save({
      ...snapshot.vault,
      name: 'Gespeicherter Session-Vault',
    }, snapshot.revision);

    manager.lock();

    const encryptedVault =
      await readEncryptedVaultFile(filePath);

    const persistedVault = await decryptVault(
      encryptedVault,
      password,
    );

    expect(persistedVault.name).toBe(
      'Gespeicherter Session-Vault',
    );
  });

  it('persists nested folder edits and removes workspace references when deleting their subtree', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    try {
      const { vault } = await manager.unlock(filePath, password);
      const connection = { id: 'synthetic-ssh', type: 'connection' as const, protocol: 'ssh' as const, name: 'Synthetic SSH',
        host: 'example.test', port: 22, authentication: { method: 'agent' as const }, tags: [] };
      const nodes = addNode(vault.nodes, {
        id: 'synthetic-folder', type: 'folder', name: 'Folder', children: [
          { id: 'synthetic-child', type: 'folder', name: 'Child', children: [connection] },
        ],
      });
      const updated = { ...vault, nodes: updateNode(nodes, 'synthetic-child', node => ({
        ...node, name: 'Renamed', comment: 'Synthetic comment',
      })), workspaces: [{ id: 'synthetic-workspace', name: 'Workspace', layout: {
        type: 'pane' as const, connectionIds: [connection.id], activeConnectionId: connection.id,
      } }] };
      await manager.save(updated, 1);
      manager.lock();
      const reopened = await manager.unlock(filePath, password);
      expect(reopened.vault.nodes).toEqual(updated.nodes);
      const deleted = removeNodeFromVault(reopened.vault, 'synthetic-folder');
      expect(validateVaultConsistency(deleted)).toEqual([]);
      await manager.save(deleted, 1);
      manager.lock();
      const final = await manager.unlock(filePath, password);
      expect(final.vault.nodes).toEqual(vault.nodes);
      expect(final.vault.workspaces[0].layout).toEqual({ type: 'pane', connectionIds: [] });
    } finally { manager.lock(); }
  });

  it('keeps unknown fields in the session vault on save', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    try {
      const { vault } = await manager.unlock(filePath, password);
      const saved = await manager.save({ ...vault, unknownField: 1 } as Vault, 1);
      expect(saved.vault).toHaveProperty('unknownField', 1);
      expect(manager.getSnapshot().vault).toHaveProperty('unknownField', 1);
    } finally { manager.lock(); }
  });

  it('re-adds what the editor dropped on save, but never a revoked declared field', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    try {
      const { vault } = await manager.unlock(filePath, password);
      const withFuture = { ...vault, future: { a: 1 }, nodes: [{ id: 'connection-dev-api', type: 'connection', protocol: 'ssh', name: 'K', host: 'h', port: 22, tags: [], comment: 'c', future: 'n', authentication: { method: 'agent' } }] } as unknown as Vault;
      const first = await manager.save(withFuture, 1);
      const edited = { ...first.vault, nodes: [{ id: 'connection-dev-api', type: 'connection', protocol: 'ssh', name: 'K2', host: 'h', port: 22, tags: [], authentication: { method: 'agent' } }] } as unknown as Vault;
      delete (edited as unknown as Record<string, unknown>).future;
      const second = await manager.save(edited, first.revision);
      expect(second.vault).toHaveProperty('future', { a: 1 });
      expect(second.vault.nodes[0]).toMatchObject({ name: 'K2', future: 'n' });
      expect(second.vault.nodes[0]).not.toHaveProperty('comment');
      manager.lock();
      const reopened = await manager.unlock(filePath, password);
      expect(reopened.vault).toHaveProperty('future', { a: 1 });
    } finally { manager.lock(); }
  });

  it('resolves a save that was written even if the session was locked meanwhile', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    const actual = await vi.importActual<typeof import('./storage')>('./storage');
    const { vault } = await manager.unlock(filePath, password);
    vi.mocked(writeEncryptedVaultFile).mockImplementationOnce(async (path, file) => {
      const written = await actual.writeEncryptedVaultFile(path, file);
      manager.lock();
      return written;
    });
    const saved = await manager.save({ ...vault, name: 'Racing' }, 1);
    expect(saved.vault.name).toBe('Racing');
    expect(saved.filePath).toBe(filePath);
  });

  it('rejects saving after the vault was locked', async () => {
    const { filePath, password } =
      await createTestVault();

    const manager = new VaultSessionManager();

    const snapshot = await manager.unlock(
      filePath,
      password,
    );

    manager.lock();

    expect(manager.isUnlocked()).toBe(false);

    await expect(
      manager.save(snapshot.vault, snapshot.revision),
    ).rejects.toThrow(expect.objectContaining({ code: 'core.vaultLocked' })
    );
  });
});
describe('revision and stale saves', () => {
  async function open(): Promise<{ manager: VaultSessionManager; filePath: string; password: string; vault: Vault }> {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    const snapshot = await manager.unlock(filePath, password);
    return { manager, filePath, password, vault: snapshot.vault };
  }
  const outdated = expect.objectContaining({ code: 'core.vaultOutdated' });

  it('starts at revision 1 and counts saves and commits', async () => {
    const { manager, vault } = await open();
    expect(manager.revision()).toBe(1);
    expect(manager.getSnapshot().revision).toBe(1);
    const saved = await manager.save({ ...vault, name: 'A' }, 1);
    expect(saved.revision).toBe(2);
    expect(manager.revision()).toBe(2);
    const lease = await manager.captureForSync();
    expect(lease.snapshot.revision).toBe(2);
    const committed = await lease.commit({ ...saved.vault, name: 'B' });
    expect(committed.revision).toBe(3);
    expect(manager.getSnapshot().revision).toBe(3);
    manager.lock();
    expect(() => manager.revision()).toThrow(expect.objectContaining({ code: 'core.vaultLocked' }));
  });

  it('rejects an old base revision and leaves the file unchanged', async () => {
    const { manager, filePath, password, vault } = await open();
    const saved = await manager.save({ ...vault, name: 'A' }, 1);
    await expect(manager.save({ ...saved.vault, name: 'Stale' }, 1)).rejects.toThrow(outdated);
    expect((await decryptVault(await readEncryptedVaultFile(filePath), password)).name).toBe('A');
    expect(manager.revision()).toBe(2);
  });

  it('rejects an old updatedAt with the right revision (B1 regression)', async () => {
    const { manager, filePath, password, vault } = await open();
    const saved = await manager.save({ ...vault, name: 'A' }, 1);
    const lease = await manager.captureForSync();
    await lease.commit({ ...saved.vault, name: 'Synced' });   // revision 3, new content
    // Render-closure vault of the old content, sent with the current revision.
    await expect(manager.save({ ...saved.vault, name: 'Overwrite' }, 3)).rejects.toThrow(outdated);
    expect((await decryptVault(await readEncryptedVaultFile(filePath), password)).name).toBe('Synced');
  });

  it('rejects a save while another one is running (K1)', async () => {
    const { manager, vault } = await open();
    const first = manager.save({ ...vault, name: 'First' }, 1);
    await expect(manager.save({ ...vault, name: 'Second' }, 1)).rejects.toThrow(outdated);
    await first;
    expect(manager.getSnapshot().vault.name).toBe('First');
  });

  it('rejects a save while a sync commit is running', async () => {
    const { manager, vault } = await open();
    const lease = await manager.captureForSync();
    const actual = await vi.importActual<typeof import('./storage')>('./storage');
    let attempt: Promise<unknown> | undefined;
    vi.mocked(writeEncryptedVaultFile).mockImplementationOnce(async (path, file, ...rest) => {
      attempt = manager.save({ ...vault, name: 'During' }, 1).catch((error: unknown) => error);
      return actual.writeEncryptedVaultFile(path, file, ...rest);
    });
    await lease.commit({ ...vault, name: 'Synced' });
    expect(await attempt).toEqual(outdated);
  });

  it('raises updatedAt strictly monotonic, also within one millisecond and after a clock step back', async () => {
    const { manager, vault } = await open();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
      const first = await manager.save({ ...vault, name: 'A' }, 1);
      const second = await manager.save({ ...first.vault, name: 'B' }, 2);
      expect(Date.parse(second.vault.updatedAt)).toBeGreaterThan(Date.parse(first.vault.updatedAt));
      vi.setSystemTime(new Date('2029-01-01T00:00:00.000Z'));
      const third = await manager.save({ ...second.vault, name: 'C' }, 3);
      expect(Date.parse(third.vault.updatedAt)).toBeGreaterThan(Date.parse(second.vault.updatedAt));
    } finally { vi.useRealTimers(); }
  });

  it('opens a file of the same vault with the session key; other salt or key give core.backupOtherKey', async () => {
    const { manager, filePath, password } = await open();
    const file = await readEncryptedVaultFile(filePath);
    expect(manager.openWithSessionKey(file).id).toBe(exampleVault.id);
    const otherSalt = await encryptVault(exampleVault, password, { memoryKiB: 16_384, iterations: 1, parallelism: 1 });
    expect(() => manager.openWithSessionKey(otherSalt)).toThrow(expect.objectContaining({ code: 'core.backupOtherKey' }));
    const otherKey = encryptVaultWithKey(exampleVault, Buffer.alloc(32, 7), file.kdf);
    expect(() => manager.openWithSessionKey(otherKey)).toThrow(expect.objectContaining({ code: 'core.backupOtherKey' }));
    // Only the copy was zeroed: the session key still works.
    expect(manager.isUnlocked()).toBe(true);
    expect(manager.openWithSessionKey(file).id).toBe(exampleVault.id);
  });
});

describe('resumesLocked', () => {
  const previous = { filePath: 'a.term', vaultId: 'v1' };
  it('resumes only for the same file and the same vault id', () => {
    expect(resumesLocked(previous, { filePath: 'a.term', vault: { id: 'v1' } })).toBe(true);
    expect(resumesLocked(previous, { filePath: 'a.term', vault: { id: 'v2' } })).toBe(false);
    expect(resumesLocked(previous, { filePath: 'b.term', vault: { id: 'v1' } })).toBe(false);
    expect(resumesLocked(undefined, { filePath: 'a.term', vault: { id: 'v1' } })).toBe(false);
  });
});

describe('Windows Hello in the session', () => {
  it('opens with a stored key, keeps the session on a wrong one and copies the key only for the same file', async () => {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    await manager.unlock(filePath, password);
    const file = await readEncryptedVaultFile(filePath);
    expect(manager.helloTarget()).toEqual({ filePath, salt: file.kdf.salt });
    const copy = manager.keyCopy(filePath, file.kdf.salt);
    expect(() => manager.keyCopy(filePath, 'b3RoZXItc2FsdA==')).toThrow(expect.objectContaining({ code: 'core.vaultLocked' }));
    expect(() => manager.keyCopy(`${filePath}.other`, file.kdf.salt)).toThrow(expect.objectContaining({ code: 'core.vaultLocked' }));

    const wrong = Buffer.alloc(32, 1);
    expect(() => manager.openWithKey(filePath, file, wrong)).toThrow(expect.objectContaining({ code: 'core.wrongPassword' }));
    expect(wrong.equals(Buffer.alloc(32))).toBe(true);
    expect(manager.isUnlocked()).toBe(true);

    manager.lock();
    const snapshot = manager.openWithKey(filePath, file, Buffer.from(copy));
    copy.fill(0);
    expect(snapshot.vault).toEqual(exampleVault);
    expect(manager.isUnlocked()).toBe(true);
    expect(manager.lockedVault()).toBeUndefined();
    await manager.save({ ...snapshot.vault, name: 'Hello' }, snapshot.revision);
    expect((await decryptVault(await readEncryptedVaultFile(filePath), password)).name).toBe('Hello');

    manager.lock();
    expect(() => manager.helloTarget()).toThrow(expect.objectContaining({ code: 'core.vaultLocked' }));
    expect(() => manager.keyCopy(filePath, file.kdf.salt)).toThrow(expect.objectContaining({ code: 'core.vaultLocked' }));
  });
});

describe('VaultSessionManager.matchesPassword', () => {
  async function unlocked(): Promise<{ manager: VaultSessionManager; password: string }> {
    const { filePath, password } = await createTestVault();
    const manager = new VaultSessionManager();
    await manager.unlock(filePath, password);
    return { manager, password };
  }

  it('is true for the same and false for a different or empty password', async () => {
    const { manager, password } = await unlocked();
    expect(await manager.matchesPassword(password)).toBe(true);
    expect(await manager.matchesPassword(`${password}x`)).toBe(false);
    expect(await manager.matchesPassword('')).toBe(false);
  });

  it('throws core.vaultLocked when locked', async () => {
    const manager = new VaultSessionManager();
    await expect(manager.matchesPassword('x')).rejects.toMatchObject({ code: 'core.vaultLocked' });
  });

  it('throws core.vaultLocked when locked during the derivation and leaves the key intact', async () => {
    const { manager, password } = await unlocked();
    const pending = manager.matchesPassword(password);
    manager.lock();
    await expect(pending).rejects.toMatchObject({ code: 'core.vaultLocked' });
  });

  it('keeps the session key byte-identical', async () => {
    const { manager, password } = await unlocked();
    const file = manager.helloTarget();
    const before = manager.keyCopy(file.filePath, file.salt);
    await manager.matchesPassword(password);
    await manager.matchesPassword('other');
    const after = manager.keyCopy(file.filePath, file.salt);
    expect(after.equals(before)).toBe(true);
  });

  it('treats an NFKC-equivalent password as equal', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'terminus-session-test-'));
    temporaryDirectories.push(directory);
    const filePath = join(directory, 'nfkc.terminus');
    const composed = 'pässwörd-synthetic';
    await writeEncryptedVaultFile(filePath, await encryptVault(exampleVault, composed, { memoryKiB: 16_384, iterations: 1, parallelism: 1 }));
    const manager = new VaultSessionManager();
    await manager.unlock(filePath, composed);
    expect(await manager.matchesPassword(composed.normalize('NFD'))).toBe(true);
  });
});
