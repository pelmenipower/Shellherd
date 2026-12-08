import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';

import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import type { SyncStatus } from '../../shared/sync-status';
import type { SyncCoordinator } from './coordinator';

const BetaSchema = z.boolean();

/** Status, beta switch and unlink for the main window. Every channel checks the sender. */
export function registerSyncStatusIpc(options: { coordinator: SyncCoordinator; requireMain: (event: IpcMainInvokeEvent) => void; onBetaChanged?: (on: boolean) => void }): void {
  const { coordinator, requireMain, onBetaChanged } = options;
  ipcMain.handle(IPC_CHANNELS.syncStatus, (event): SyncStatus => { requireMain(event); return coordinator.status(); });
  ipcMain.handle(IPC_CHANNELS.syncSetBeta, (event, value: unknown): SyncStatus => {
    requireMain(event);
    const parsed = BetaSchema.safeParse(value);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    const status = coordinator.setBeta(parsed.data);
    onBetaChanged?.(parsed.data);
    return status;
  });
  ipcMain.handle(IPC_CHANNELS.syncUnlink, (event): SyncStatus => { requireMain(event); return coordinator.unlink(); });
}
