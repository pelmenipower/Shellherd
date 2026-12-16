import type { IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import type { SyncStatus } from '../../shared/sync-status';

const mocks = vi.hoisted(() => ({ handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>() }));
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler) },
}));

import type { SyncCoordinator } from './coordinator';
import { registerSyncStatusIpc } from './status-ipc';

const STATUS: SyncStatus = { beta: true, available: true, intervalMinutes: 5 };
const coordinator = { status: vi.fn(() => STATUS), setBeta: vi.fn((on: boolean) => ({ ...STATUS, beta: on })), unlink: vi.fn(() => STATUS), setPollInterval: vi.fn((minutes: number) => ({ ...STATUS, intervalMinutes: minutes })) };
const requireMain = vi.fn();
const onBetaChanged = vi.fn();
// Async like Electron's invoke: a synchronous throw in a handler becomes a rejection.
const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => mocks.handlers.get(channel)!({} as IpcMainInvokeEvent, ...args);

describe('sync status IPC', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registerSyncStatusIpc({ coordinator: coordinator as unknown as SyncCoordinator, requireMain, onBetaChanged });
  });

  it('registers the four invoke channels', () => {
    expect([...mocks.handlers.keys()].sort()).toEqual([IPC_CHANNELS.syncStatus, IPC_CHANNELS.syncSetBeta, IPC_CHANNELS.syncSetInterval, IPC_CHANNELS.syncUnlink].sort());
  });

  it('checks the main window on every channel', async () => {
    await invoke(IPC_CHANNELS.syncStatus);
    await invoke(IPC_CHANNELS.syncSetBeta, true);
    await invoke(IPC_CHANNELS.syncSetInterval, 5);
    await invoke(IPC_CHANNELS.syncUnlink);
    expect(requireMain).toHaveBeenCalledTimes(4);
    requireMain.mockImplementation(() => { throw new AppError('core.invalidRequest'); });
    for (const channel of [IPC_CHANNELS.syncStatus, IPC_CHANNELS.syncSetBeta, IPC_CHANNELS.syncSetInterval, IPC_CHANNELS.syncUnlink]) await expect(invoke(channel, true)).rejects.toBeInstanceOf(AppError);
    requireMain.mockReset();
  });

  it('returns the status', async () => {
    expect(await invoke(IPC_CHANNELS.syncStatus)).toEqual(STATUS);
  });

  it('accepts only booleans for set-beta', async () => {
    for (const bad of ['true', 1, null, undefined, { a: 1 }]) {
      await expect(invoke(IPC_CHANNELS.syncSetBeta, bad)).rejects.toMatchObject({ code: 'core.invalidRequest' });
    }
    expect(coordinator.setBeta).not.toHaveBeenCalled();
    expect(await invoke(IPC_CHANNELS.syncSetBeta, true)).toEqual({ ...STATUS, beta: true });
    expect(onBetaChanged).toHaveBeenCalledWith(true);
  });

  it('accepts only 0/1/5/15/60 for set-interval', async () => {
    for (const bad of [2, 7, -1, '5', null, undefined, 5.5, 120]) {
      await expect(invoke(IPC_CHANNELS.syncSetInterval, bad)).rejects.toMatchObject({ code: 'core.invalidRequest' });
    }
    expect(coordinator.setPollInterval).not.toHaveBeenCalled();
    for (const value of [0, 1, 5, 15, 60]) expect(await invoke(IPC_CHANNELS.syncSetInterval, value)).toEqual({ ...STATUS, intervalMinutes: value });
  });

  it('notifies onBetaChanged(false) after the coordinator switched off', async () => {
    await invoke(IPC_CHANNELS.syncSetBeta, false);
    expect(coordinator.setBeta).toHaveBeenCalledWith(false);
    expect(onBetaChanged).toHaveBeenCalledWith(false);
  });

  it('does not notify when the coordinator throws', async () => {
    coordinator.setBeta.mockImplementationOnce(() => { throw new AppError('core.settingsWriteFailed'); });
    await expect(invoke(IPC_CHANNELS.syncSetBeta, false)).rejects.toMatchObject({ code: 'core.settingsWriteFailed' });
    expect(onBetaChanged).not.toHaveBeenCalled();
  });

  it('passes the vaultLocked error of unlink through', async () => {
    coordinator.unlink.mockImplementationOnce(() => { throw new AppError('core.vaultLocked'); });
    await expect(invoke(IPC_CHANNELS.syncUnlink)).rejects.toMatchObject({ code: 'core.vaultLocked' });
    expect(await invoke(IPC_CHANNELS.syncUnlink)).toEqual(STATUS);
  });
});
