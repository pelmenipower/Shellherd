import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: () => null }, dialog: {}, ipcMain: { handle: vi.fn() } }));

import { createVaultPush, restoreLocalParts, syncBackupName } from './local-parts-ipc';
import type { LocalPartsDeps } from './local-parts-ipc';
import type { Vault } from '../../shared/vault/types';
import type { EncryptedVaultFile } from '../../shared/vault/file-format';

// Platform paths, so the folder and name checks behave the same on Windows and Linux.
const DIR = join(tmpdir(), 'shellherd-vaults');
const STAMP = 'sync-backup-2026-12-09T10-11-12-123Z';
const VAULT = join(DIR, 'main.term');
const GOOD = join(DIR, `main.${STAMP}.term`);

const vault = (extra: Record<string, unknown> = {}): Vault => ({
  format: 'terminus-vault', version: 2, id: 'v1', name: 'v', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  nodes: [{ id: 'a', type: 'connection', name: 'a', tags: [], protocol: 'ssh', host: 'h', port: 22, authentication: { method: 'agent' }, ...extra }],
  workspaces: [], settings: { theme: 'dark', autoLockMinutes: 15, confirmBeforeClosingSession: true },
}) as Vault;

function setup(over: Partial<LocalPartsDeps> = {}, backupVault: Vault = vault({ login: { commands: ['id'] } })) {
  const saveCurrent = vi.fn(async (v: Vault, revision: number) => ({ filePath: VAULT, vault: v, revision: revision + 1 }));
  const sessions = {
    getSnapshot: vi.fn(() => ({ filePath: VAULT, vault: vault(), revision: 7 })),
    openWithSessionKey: vi.fn(() => backupVault),
  };
  const deps: LocalPartsDeps = {
    sessions, saveCurrent, pickFile: vi.fn(async () => GOOD), realpath: async p => p,
    readFile: vi.fn(async () => ({}) as EncryptedVaultFile), ...over,
  };
  return { deps, saveCurrent, sessions };
}

describe('restoreLocalParts', () => {
  it('saves the merge with the current revision and reports counts', async () => {
    const { deps, saveCurrent } = setup();
    const result = await restoreLocalParts(deps);
    expect(saveCurrent).toHaveBeenCalledWith(expect.anything(), 7);
    expect(result).toMatchObject({ canceled: false, revision: 8, nodes: 1, toolbar: 0, windows: 0, skipped: 0 });
    expect(deps.pickFile).toHaveBeenCalledWith(DIR);
  });

  it('saves a backup whose only gain is device on a workspace and reports nodes: 1', async () => {
    const ws = { id: 'w', name: 'w', layout: { type: 'pane', connectionIds: [] } };
    const withWs = (extra: Record<string, unknown>): Vault => ({ ...vault(), workspaces: [{ ...ws, ...extra }] }) as Vault;
    const { deps, saveCurrent } = setup({}, withWs({ device: { future: 1 } }));
    (deps.sessions.getSnapshot as ReturnType<typeof vi.fn>).mockReturnValue({ filePath: VAULT, vault: withWs({}), revision: 7 });
    const result = await restoreLocalParts(deps);
    expect(saveCurrent).toHaveBeenCalledWith(expect.anything(), 7);
    expect(result).toMatchObject({ canceled: false, nodes: 1, toolbar: 0, windows: 0, skipped: 0 });
  });

  it('returns canceled when no file is chosen', async () => {
    const { deps, saveCurrent } = setup({ pickFile: async () => undefined });
    expect(await restoreLocalParts(deps)).toEqual({ canceled: true });
    expect(saveCurrent).not.toHaveBeenCalled();
  });

  it('does not save when there is nothing to restore', async () => {
    const { deps, saveCurrent } = setup({}, vault());
    const result = await restoreLocalParts(deps);
    expect(saveCurrent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ canceled: false, revision: 7, nodes: 0 });
  });

  it.each([
    ['outside the folder', join(tmpdir(), 'shellherd-other', `main.${STAMP}.term`)],
    ['wrong name', join(DIR, 'other.term')],
    ['the vault itself', VAULT],
  ])('rejects %s', async (_label, path) => {
    const { deps, sessions } = setup({ pickFile: async () => path });
    await expect(restoreLocalParts(deps)).rejects.toMatchObject({ code: 'core.backupNotAllowed' });
    expect(sessions.openWithSessionKey).not.toHaveBeenCalled();
  });

  it('rejects a link whose real path leaves the folder', async () => {
    const { deps } = setup({ realpath: async p => p === GOOD ? join(tmpdir(), 'shellherd-elsewhere', `main.${STAMP}.term`) : p });
    await expect(restoreLocalParts(deps)).rejects.toMatchObject({ code: 'core.backupNotAllowed' });
  });

  it('compares the folder case-insensitively on Windows paths', async () => {
    const { deps } = setup({ pickFile: async () => join(DIR.toUpperCase(), `MAIN.${STAMP.toUpperCase()}-1.TERM`) });
    if (process.platform === 'win32') await expect(restoreLocalParts(deps)).resolves.toMatchObject({ canceled: false });
  });
});

describe('createVaultPush', () => {
  const snap = (revision: number, id = 'v1', filePath = VAULT) => ({ filePath, vault: { ...vault(), id }, revision });
  const make = (unlocked: boolean, current = snap(5)) => {
    const sendMain = vi.fn(); const sendSecondaries = vi.fn(); const afterApply = vi.fn();
    const push = createVaultPush({ isUnlocked: () => unlocked, getSnapshot: () => current, sendMain, sendSecondaries, afterApply });
    return { push, sendMain, sendSecondaries, afterApply };
  };
  const info = { applied: { changed: ['a'], removed: [], held: [] }, droppedToolbarItems: 2 };

  it('sends nothing while locked', () => {
    const { push, sendMain, sendSecondaries } = make(false);
    push.onCommitted(snap(4), info); push.pushCurrent(info.applied, 0);
    expect(sendMain).not.toHaveBeenCalled(); expect(sendSecondaries).not.toHaveBeenCalled();
  });

  it('sends nothing for another vault or file', () => {
    const { push, sendMain } = make(true);
    push.onCommitted(snap(4, 'other'), info); push.onCommitted(snap(4, 'v1', join(tmpdir(), 'shellherd-x', 'other.term')), info);
    expect(sendMain).not.toHaveBeenCalled();
  });

  it('sends the current state to the main window and only ids to secondaries', () => {
    const { push, sendMain, sendSecondaries, afterApply } = make(true);
    push.onCommitted(snap(4), info);
    expect(sendMain).toHaveBeenCalledWith(expect.objectContaining({ revision: 5, applied: info.applied, droppedToolbarItems: 2, vault: expect.objectContaining({ id: 'v1' }) }));
    expect(sendSecondaries).toHaveBeenCalledWith({ applied: info.applied });
    expect(afterApply).toHaveBeenCalledOnce();
  });

  it('pushCurrent works without a run snapshot', () => {
    const { push, sendMain } = make(true);
    push.pushCurrent({ changed: [], removed: [], held: [] }, 0);
    expect(sendMain).toHaveBeenCalledOnce();
  });
});

describe('syncBackupName', () => {
  it('escapes the vault name and accepts the numbered suffix', () => {
    const re = syncBackupName(join('v', 'my.vault (1).term'));
    expect(re.test('my.vault (1).sync-backup-2026-12-09T10-11-12-123Z-3.terminus')).toBe(true);
    expect(re.test('myxvault (1).sync-backup-2026-12-09T10-11-12-123Z.term')).toBe(false);
  });
});
