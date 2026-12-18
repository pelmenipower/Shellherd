import { BrowserWindow, dialog, ipcMain } from 'electron';
import { realpath } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';

import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import type { ConnectionsChangedInfo, RestoreLocalPartsResult, VaultSessionResult, VaultSyncedInfo } from '../../shared/ipc';
import type { ConnectionDelta } from '../../shared/vault/connection-delta';
import type { SyncCommitInfo } from '../sync-prototype/vault-sync';
import type { Vault } from '../../shared/vault/types';
import { mainT } from '../i18n';
import { toVaultAppError } from './ipc-error';
import { mergeLocalParts } from './local-parts';
import { recentKey } from './recent-vaults';
import { readEncryptedVaultFile } from './storage';
import type { EncryptedVaultFile } from '../../shared/vault/file-format';
import type { VaultSessionSnapshot } from './session';

export interface LocalPartsDeps {
  sessions: { getSnapshot(): VaultSessionSnapshot; openWithSessionKey(file: EncryptedVaultFile): Vault };
  saveCurrent: (vault: Vault, baseRevision: number) => Promise<VaultSessionResult>;
  /** Shows the open dialog in `directory`; undefined when nothing was chosen. */
  pickFile: (directory: string) => Promise<string | undefined>;
  realpath?: (path: string) => Promise<string>;
  readFile?: (path: string) => Promise<EncryptedVaultFile>;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Name pattern of the files written by backupVaultFile(path, 'sync') for this vault (K18). */
export function syncBackupName(vaultFilePath: string): RegExp {
  const base = basename(vaultFilePath).replace(/\.(term|terminus)$/i, '');
  return new RegExp(`^${escapeRegExp(base)}\\.sync-backup-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z(-\\d{1,2})?\\.(term|terminus)$`, 'i');
}

/**
 * Restores device-local parts from a sync backup next to the vault (R-KS-8): dialog, path check, read, open with the
 * session key, then (without further awaits before the save) merge into the current state.
 */
export async function restoreLocalParts(deps: LocalPartsDeps): Promise<RestoreLocalPartsResult> {
  const resolve = deps.realpath ?? realpath;
  const read = deps.readFile ?? readEncryptedVaultFile;
  const vaultFile = deps.sessions.getSnapshot().filePath;
  const chosen = await deps.pickFile(dirname(vaultFile));
  if (!chosen) return { canceled: true };
  const real = await resolve(chosen);
  const realFolder = await resolve(dirname(vaultFile));
  if (recentKey(dirname(real)) !== recentKey(realFolder) || !syncBackupName(vaultFile).test(basename(real))) throw new AppError('core.backupNotAllowed');
  const backup = deps.sessions.openWithSessionKey(await read(real));
  const current = deps.sessions.getSnapshot();
  const merged = mergeLocalParts(current.vault, backup);
  // device areas have no own line yet (0.45 adds no UI text)
  const counts = { toolbar: merged.toolbar, windows: merged.windows, nodes: merged.nodes + merged.device, skipped: merged.skipped };
  if (merged.toolbar + merged.windows + merged.nodes + merged.device === 0) {
    return { canceled: false, filePath: current.filePath, vault: current.vault, revision: current.revision, ...counts };
  }
  const saved = await deps.saveCurrent(merged.vault, current.revision);
  return { canceled: false, filePath: saved.filePath, vault: saved.vault, revision: saved.revision, ...counts };
}

export interface VaultPushDeps {
  isUnlocked: () => boolean;
  getSnapshot: () => VaultSessionSnapshot;
  /** Full state, main window only. */
  sendMain: (info: VaultSyncedInfo) => void;
  /** Ids only, secondary windows. */
  sendSecondaries: (info: ConnectionsChangedInfo) => void;
  /** Refreshes catalog, AI, RDP and cluster status from the adopted vault; closes nothing, no auto-lock touch (K10). */
  afterApply: (snapshot: VaultSessionSnapshot) => void;
}

/**
 * Pushes the current session state after a sync commit or a rejected save (B4, B5): nothing while locked, always the
 * current state (never the run's snapshot), and only for the vault the run was about.
 */
export function createVaultPush(deps: VaultPushDeps): {
  pushCurrent: (applied: ConnectionDelta, droppedToolbarItems: number) => void;
  onCommitted: (snapshot: VaultSessionSnapshot, info: SyncCommitInfo) => void;
} {
  const pushCurrent = (applied: ConnectionDelta, droppedToolbarItems: number, expected?: VaultSessionSnapshot): void => {
    if (!deps.isUnlocked()) return;
    const current = deps.getSnapshot();
    if (expected && (current.vault.id !== expected.vault.id || recentKey(current.filePath) !== recentKey(expected.filePath))) return;
    deps.sendMain({ filePath: current.filePath, vault: current.vault, revision: current.revision, applied, droppedToolbarItems });
    deps.sendSecondaries({ applied });
    deps.afterApply(current);
  };
  return {
    pushCurrent: (applied, dropped) => pushCurrent(applied, dropped),
    onCommitted: (snapshot, info) => pushCurrent(info.applied, info.droppedToolbarItems, snapshot),
  };
}

/** `vault:restore-local-parts`, main window only. */
export function registerLocalPartsIpc(options: { requireMain: (event: IpcMainInvokeEvent) => void } & Pick<LocalPartsDeps, 'sessions' | 'saveCurrent'>): void {
  ipcMain.handle(IPC_CHANNELS.restoreLocalParts, async (event): Promise<RestoreLocalPartsResult> => {
    try {
      options.requireMain(event);
      return await restoreLocalParts({
        sessions: options.sessions,
        saveCurrent: options.saveCurrent,
        pickFile: async directory => {
          const parent = BrowserWindow.fromWebContents(event.sender);
          const dialogOptions = {
            title: mainT('dialogs.vaultOpen.title'),
            defaultPath: directory,
            properties: ['openFile' as const],
            filters: [{ name: mainT('dialogs.vaultFilter'), extensions: ['term', 'terminus'] }],
          };
          const result = parent ? await dialog.showOpenDialog(parent, dialogOptions) : await dialog.showOpenDialog(dialogOptions);
          return result.canceled ? undefined : result.filePaths[0];
        },
      });
    } catch (error) {
      throw toVaultAppError(error);
    }
  });
}
