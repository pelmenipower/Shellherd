import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';

import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import { SYNC_INTERVALS } from '../../shared/sync-status';
import type { SyncIntervalMinutes, SyncStatus } from '../../shared/sync-status';
import type { SyncCoordinator } from './coordinator';

const BetaSchema = z.boolean();
const IntervalSchema = z.union(SYNC_INTERVALS.map(v => z.literal(v)) as [z.ZodLiteral<0>, z.ZodLiteral<1>, ...z.ZodLiteral<number>[]]);

/** Status, beta switch, pull interval and unlink for the main window. Every channel checks the sender. */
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
  ipcMain.handle(IPC_CHANNELS.syncSetInterval, (event, value: unknown): SyncStatus => {
    requireMain(event);
    const parsed = IntervalSchema.safeParse(value);
    if (!parsed.success) throw new AppError('core.invalidRequest');
    return coordinator.setPollInterval(parsed.data as SyncIntervalMinutes);
  });
  ipcMain.handle(IPC_CHANNELS.syncUnlink, (event): SyncStatus => { requireMain(event); return coordinator.unlink(); });
}
