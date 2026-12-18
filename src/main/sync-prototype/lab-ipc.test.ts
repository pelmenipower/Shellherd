import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  app: { getPath: vi.fn(() => '/unused') },
  handle: vi.fn(), guard: vi.fn(),
}));
vi.mock('electron', () => ({ app: mock.app, ipcMain: { handle: mock.handle } }));
vi.mock('../windows', () => ({ windowRegistry: { requireMain: mock.guard } }));
const sync = vi.hoisted(() => ({ synchronizeVault: vi.fn(), importSyncedVault: vi.fn(), removeForeignObjects: vi.fn(), rotateSyncKey: vi.fn(), createInvite: vi.fn() }));
vi.mock('./vault-sync', () => sync);
const transportMock = vi.hoisted(() => ({ createSyncTransport: vi.fn() }));
vi.mock('./transport', () => transportMock);
import { buildSyncLabHost, registerSyncLabIpc, vaultPasswordMatcher } from './lab-ipc';
import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
beforeEach(() => { vi.clearAllMocks(); });
const clientId = '123e4567-e89b-42d3-a456-426614174000';
const event = { sender: { id: 1 } };
const fakeTransport = () => ({ probe: { probeSyncServer: vi.fn() }, account: { AccountStore: vi.fn() as never }, trust: { beginAttempt: vi.fn(async () => 0), rejectionSince: vi.fn(), pinned: vi.fn(), pin: vi.fn(), fetch: vi.fn() } }) as never;
const register = (over: Partial<Parameters<typeof registerSyncLabIpc>[0]> = {}) => {
  const host = registerSyncLabIpc({ isEnabled: () => true, transport: fakeTransport(), identity: {} as never, ...over });
  return { host, handler: mock.handle.mock.calls[0][1] as (event: unknown, request: unknown) => unknown };
};
it('answers every kind except close with unavailable when the beta is off, without touching the host (B3)', async () => {
  const { host, handler } = register({ isEnabled: () => false });
  const spies = ['connect', 'signIn', 'signInWithInvite', 'openSession', 'devices', 'performSync', 'trustCertificate'].map(name => vi.spyOn(host, name as 'connect'));
  const kinds = ['status', 'connect', 'signIn', 'signInWithInvite', 'openSession', 'listDevices', 'revokeDevice', 'acknowledgeDevice', 'synchronize', 'keepLocal', 'importVault', 'removeForeign', 'invite', 'rotateKey', 'trustCertificate'];
  for (const kind of kinds) expect(await handler(event, { kind, clientId })).toEqual({ ok: false, code: 'unavailable' });
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(mock.guard).toHaveBeenCalledWith(event);
  expect(await handler(event, { kind: 'close', clientId })).toEqual({ ok: true, state: { phase: 'idle' } }); // Cleanup stays possible.
  mock.guard.mockImplementationOnce(() => { throw Error('Main frame required'); });
  expect(() => handler(event, {})).toThrow('Main frame required');
});
it('reads the beta switch per request', async () => {
  let on = false;
  const { handler } = register({ isEnabled: () => on });
  expect(await handler(event, { kind: 'connect', clientId, serverUrl: 'https://x.example' })).toEqual({ ok: false, code: 'unavailable' });
  on = true;
  expect(await handler(event, { kind: 'connect', clientId, serverUrl: 'https://x.example' })).not.toEqual({ ok: false, code: 'unavailable' });
});
it('runs beforeConnect before connect and still connects if it fails', async () => {
  const order: string[] = [];
  const beforeConnect = vi.fn(async () => { order.push('before'); });
  const { host, handler } = register({ beforeConnect });
  vi.spyOn(host, 'connect').mockImplementation(async () => { order.push('connect'); return { ok: false, code: 'connection' }; });
  await handler(event, { kind: 'connect', clientId, serverUrl: 'https://x.example' });
  expect(order).toEqual(['before', 'connect']);
  beforeConnect.mockRejectedValueOnce(new Error('x')); order.length = 0;
  await handler(event, { kind: 'connect', clientId, serverUrl: 'https://x.example' });
  expect(order).toEqual(['connect']);
});
it('routes trustCertificate to the host', async () => {
  const { host, handler } = register();
  const trust = vi.spyOn(host, 'trustCertificate').mockResolvedValue({ ok: true, state: { phase: 'idle' } });
  const request = { kind: 'trustCertificate', clientId, fingerprint: 'F', confirmed: true };
  expect(await handler(event, request)).toEqual({ ok: true, state: { phase: 'idle' } });
  expect(trust).toHaveBeenCalledWith(1, request);
});
const syncedReply = (status: 'synced' | 'conflict') => ({ ok: true as const, state: { phase: 'serverReady' as const, server: { serverUrl: 'https://sync.example.net/', serverId: 's', namespace: 'n' }, sync: { status, versions: 1, conflicts: 0, canKeepLocal: false, approvals: 0 } } });
it('reports a manual run only for synchronize and keepLocal that ended synced with an unlocked vault (K19)', async () => {
  const onManualSynced = vi.fn(); const unlocked = vi.fn(() => true);
  const { host, handler } = register({ onManualSynced, sessions: { isUnlocked: unlocked } as never });
  const perform = vi.spyOn(host, 'performSync');
  perform.mockResolvedValue(syncedReply('synced'));
  await handler(event, { kind: 'synchronize', clientId });
  expect(onManualSynced).toHaveBeenCalledWith('https://sync.example.net/', undefined);
  onManualSynced.mockClear();
  await handler(event, { kind: 'keepLocal', clientId });
  expect(onManualSynced).toHaveBeenCalledTimes(1);
  onManualSynced.mockClear();
  for (const kind of ['importVault', 'removeForeign', 'invite', 'rotateKey']) await handler(event, { kind, clientId });
  expect(onManualSynced).not.toHaveBeenCalled();
  perform.mockResolvedValue(syncedReply('conflict'));
  await handler(event, { kind: 'synchronize', clientId });
  perform.mockResolvedValue({ ok: false, code: 'connection' });
  await handler(event, { kind: 'synchronize', clientId });
  perform.mockResolvedValue(syncedReply('synced')); unlocked.mockReturnValue(false);
  await handler(event, { kind: 'synchronize', clientId });
  expect(onManualSynced).not.toHaveBeenCalled();
});
it('links an imported vault (R-SB-12): onImported first, then onManualSynced; no call without a result', async () => {
  const order: string[] = [];
  const onImported = vi.fn(() => { order.push('synced'); }); const onManualSynced = vi.fn(() => { order.push('manual'); });
  const vaultChanged = { filePath: '/v.term', vault: {}, revision: 1 } as never;
  const { host, handler } = register({ onImported, onManualSynced, sessions: { isUnlocked: () => true } as never });
  const perform = vi.spyOn(host, 'performSync');
  perform.mockResolvedValue({ ...syncedReply('synced'), vaultChanged });
  await handler(event, { kind: 'importVault', clientId });
  expect(order).toEqual(['synced', 'manual']);
  expect(onManualSynced).toHaveBeenCalledWith('https://sync.example.net/', undefined);
  onManualSynced.mockClear();
  perform.mockResolvedValue(syncedReply('synced')); // Cancelled path pick: no vault came back.
  await handler(event, { kind: 'importVault', clientId });
  perform.mockResolvedValue({ ok: false, code: 'syncKey' });
  await handler(event, { kind: 'importVault', clientId });
  expect(onManualSynced).not.toHaveBeenCalled();
});
it('hands an imported vault to onImported, but never a synchronize or keepLocal result (K8)', async () => {
  const onImported = vi.fn(); const onCommitted = vi.fn(); const vaultChanged = { filePath: '/v.term', vault: {}, revision: 3 } as never;
  const { host, handler } = register({ onImported, onCommitted });
  vi.spyOn(host, 'performSync').mockResolvedValue({ ...syncedReply('synced'), vaultChanged });
  await handler(event, { kind: 'synchronize', clientId });
  await handler(event, { kind: 'keepLocal', clientId, reviewed: true, revision: 'a'.repeat(64) });
  expect(onImported).not.toHaveBeenCalled(); expect(onCommitted).not.toHaveBeenCalled();
  await handler(event, { kind: 'importVault', clientId });
  expect(onImported).toHaveBeenCalledWith(vaultChanged);
});
it('passes onCommitted to the core for synchronize and keepLocal, automatic or not', async () => {
  const onCommitted = vi.fn(); sync.synchronizeVault.mockResolvedValue({});
  const trust = { beginAttempt: vi.fn(), rejectionSince: vi.fn(), pinned: vi.fn(), pin: vi.fn(), fetch: vi.fn() };
  const host = buildSyncLabHost({ probeSyncServer: vi.fn() }, { AccountStore: vi.fn() as never }, { sessions: {} as never, onCommitted }, trust) as unknown as { syncVault: (...a: unknown[]) => Promise<unknown> };
  const remote = { list: async () => [], get: async () => 'w', put: async () => 'id' }; const signal = new AbortController().signal;
  await host.syncVault(remote, {} as never, signal, { kind: 'synchronize' }, undefined);
  await host.syncVault(remote, {} as never, signal, { kind: 'synchronize', automatic: true }, undefined);
  await host.syncVault(remote, {} as never, signal, { kind: 'keepLocal', reviewed: true, revision: 'a'.repeat(64) }, undefined);
  for (const call of sync.synchronizeVault.mock.calls) expect(call[4].onCommitted).toBe(onCommitted);
});
it('builds the host with the default transport for the userData folder and no environment gate', async () => {
  const trust = { beginAttempt: vi.fn(), rejectionSince: vi.fn(), pinned: vi.fn(), pin: vi.fn(), fetch: vi.fn() };
  transportMock.createSyncTransport.mockReturnValue({ probe: { probeSyncServer: vi.fn() }, account: { AccountStore: vi.fn() }, trust });
  mock.app.getPath.mockReturnValue('/user-data');
  const host = registerSyncLabIpc({ isEnabled: () => true, identity: {} as never });
  expect(transportMock.createSyncTransport).toHaveBeenCalledWith({ userData: '/user-data' });
  expect(host.enabled).toBe(true);
});
it('maps a locked vault to undefined and propagates other failures', async () => {
  expect(vaultPasswordMatcher(undefined)).toBeUndefined();
  const locked = vaultPasswordMatcher({ matchesPassword: async () => { throw new AppError('core.vaultLocked'); } });
  expect(await locked!('x')).toBeUndefined();
  expect(await vaultPasswordMatcher({ matchesPassword: async () => true })!('x')).toBe(true);
  await expect(vaultPasswordMatcher({ matchesPassword: async () => { throw Error('boom'); } })!('x')).rejects.toThrow('boom');
});
it('passes remove through to the vault remote and calls removeForeignObjects with the ids', async () => {
  const remove = vi.fn(async () => true);
  const driver = { list: async () => ['a'], get: async () => 'w', put: async () => 'id', remove };
  const info = { id: 'srv' } as never; const signal = new AbortController().signal; const sessions = {} as never;
  sync.removeForeignObjects.mockResolvedValue(2); sync.synchronizeVault.mockResolvedValue({ ok: 1 });
  const host = buildSyncLabHost({ probeSyncServer: vi.fn() }, { AccountStore: vi.fn() as never }, { sessions }) as unknown as { syncVault: (...a: unknown[]) => Promise<unknown> };
  expect(await host.syncVault(driver, info, signal, { kind: 'removeForeign', ids: ['x', 'y'] })).toEqual({ removedForeign: 2 });
  const [s, remote, i, ids, sg, options] = sync.removeForeignObjects.mock.calls[0];
  expect([s, i, ids, sg, options]).toEqual([sessions, info, ['x', 'y'], signal, { versions: false }]);
  await remote.remove('x'); expect(remove).toHaveBeenCalledWith('x');
  await host.syncVault({ list: driver.list, get: driver.get, put: driver.put }, info, signal, { kind: 'synchronize' }, undefined);
  expect(sync.synchronizeVault.mock.calls[0][1].remove).toBeUndefined();
});
it('passes the versions opt-in through to removeForeignObjects', async () => {
  const driver = { list: async () => [], get: async () => 'w', put: async () => 'id' };
  sync.removeForeignObjects.mockResolvedValue(1);
  const host = buildSyncLabHost({ probeSyncServer: vi.fn() }, { AccountStore: vi.fn() as never }, { sessions: {} as never }) as unknown as { syncVault: (...a: unknown[]) => Promise<unknown> };
  await host.syncVault(driver, {} as never, new AbortController().signal, { kind: 'removeForeign', ids: ['x'], versions: true }, undefined);
  expect(sync.removeForeignObjects.mock.calls[0][5]).toEqual({ versions: true });
});
it('uses the central channel constant and rejects unknown kinds as invalid (A4, A9, K16)', async () => {
  const { handler } = register();
  expect(mock.handle.mock.calls[0][0]).toBe(IPC_CHANNELS.syncLabAction);
  for (const kind of ['start', 'requestAccess', 'refreshAccess', 'confirm', 'resolve', 'nope'])
    expect(handler(event, { kind, clientId })).toEqual({ ok: false, code: 'invalid' });
  for (const bad of [null, 'x', {}, { kind: 5 }]) expect(handler(event, bad)).toEqual({ ok: false, code: 'invalid' });
});
it('adds the device to the sync context and routes key rotation and import to the core', async () => {
  const driver = { list: async () => [], get: async () => 'w', put: async () => 'id', remove: async () => true };
  const info = { serverId: 's', namespace: 'n' } as never; const signal = new AbortController().signal; const sessions = {} as never;
  const device = { id: 'd' } as never;
  sync.rotateSyncKey.mockResolvedValue({ recoveryCode: 'c' }); sync.synchronizeVault.mockResolvedValue({}); sync.importSyncedVault.mockResolvedValue({});
  const host = buildSyncLabHost({ probeSyncServer: vi.fn() }, { AccountStore: vi.fn() as never }, { sessions, appVersion: '0.46.0' }) as unknown as { syncVault: (...a: unknown[]) => Promise<unknown> };
  expect(await host.syncVault(driver, info, signal, { kind: 'rotateKey' }, device)).toEqual({ recoveryCode: 'c' });
  expect(sync.rotateSyncKey.mock.calls[0][2]).toEqual({ serverId: 's', namespace: 'n', device, appVersion: '0.46.0' });
  await host.syncVault(driver, info, signal, { kind: 'synchronize', recoveryCode: 'abc' }, device);
  expect(sync.synchronizeVault.mock.calls[0][2]).toEqual({ serverId: 's', namespace: 'n', device, appVersion: '0.46.0' });
  expect(sync.synchronizeVault.mock.calls[0][4]).toEqual({ keepLocalRevision: undefined, recoveryCode: 'abc', inviteCode: undefined });
  await host.syncVault(driver, info, signal, { kind: 'importVault', password: 'p', recoveryCode: 'rc' }, device);
  expect(sync.importSyncedVault.mock.calls[0].slice(2, 5)).toEqual([{ serverId: 's', namespace: 'n', device, appVersion: '0.46.0' }, { recoveryCode: 'rc' }, 'p']);
});
it('dispatches the device-key requests to the host', async () => {
  const { host, handler } = register();
  for (const kind of ['openSession', 'listDevices', 'revokeDevice', 'acknowledgeDevice', 'rotateKey', 'invite', 'signIn', 'signInWithInvite'])
    expect(await handler(event, { kind, clientId })).toMatchObject({ ok: false });
  expect(host.enabled).toBe(true);
});
it('forwards allowPrivateHttp to the server probe', async () => {
  const probeSyncServer = vi.fn(async () => ({ serverUrl: 'u', serverId: 's', namespace: 'n' }));
  const host = buildSyncLabHost({ probeSyncServer }, { AccountStore: vi.fn() as never }, {}) as unknown as { probe: (u: string, p: boolean, s: AbortSignal) => Promise<unknown> };
  const signal = new AbortController().signal;
  await host.probe('http://10.0.0.5', true, signal);
  expect(probeSyncServer).toHaveBeenCalledWith('http://10.0.0.5', { allowLoopbackHttp: true, allowPrivateHttp: true, signal });
});
it('routes invites and the held enrollment code to the core', async () => {
  const driver = { list: async () => [], get: async () => 'w', put: async () => 'id', remove: async () => true };
  const info = { serverId: 's', namespace: 'n' } as never; const signal = new AbortController().signal;
  const device = { id: 'd' } as never;
  sync.createInvite.mockResolvedValue({ code: 'c', enrollSecret: 'e', keyboxId: 'k' });
  sync.importSyncedVault.mockResolvedValue({}); sync.synchronizeVault.mockResolvedValue({});
  const host = buildSyncLabHost({ probeSyncServer: vi.fn() }, { AccountStore: vi.fn() as never }, { sessions: {} as never, appVersion: '0.46.0' }) as unknown as { syncVault: (...a: unknown[]) => Promise<unknown> };
  expect(await host.syncVault(driver, info, signal, { kind: 'createInvite', origin: 'https://x.example' }, device)).toEqual({ code: 'c', enrollSecret: 'e', keyboxId: 'k' });
  expect(sync.createInvite.mock.calls[0].slice(2, 5)).toEqual([{ serverId: 's', namespace: 'n', device, appVersion: '0.46.0' }, 'https://x.example', signal]);
  await host.syncVault(driver, info, signal, { kind: 'importVault', password: 'p', inviteCode: 'ic' }, device);
  expect(sync.importSyncedVault.mock.calls[0].slice(3, 5)).toEqual([{ inviteCode: 'ic' }, 'p']);
  await host.syncVault(driver, info, signal, { kind: 'synchronize', inviteCode: 'ic' }, device);
  expect(sync.synchronizeVault.mock.calls[0][4]).toMatchObject({ inviteCode: 'ic' });
});
it('passes the trusted fetch to both modules and the automatic flag to the core', async () => {
  const fetch = vi.fn(); const trust = { beginAttempt: vi.fn(), rejectionSince: vi.fn(), pinned: vi.fn(), pin: vi.fn(), fetch };
  const probeSyncServer = vi.fn(async () => ({ serverUrl: 'u', serverId: 's', namespace: 'n' })); const AccountStore = vi.fn();
  const host = buildSyncLabHost({ probeSyncServer }, { AccountStore: AccountStore as never }, { sessions: {} as never, appVersion: '0.46.0' }, trust) as unknown as {
    probe: (u: string, p: boolean, s: AbortSignal) => Promise<unknown>; accountFactory: (i: unknown, s: AbortSignal) => unknown; syncVault: (...a: unknown[]) => Promise<unknown> };
  const signal = new AbortController().signal;
  await host.probe('https://x.example', false, signal);
  expect(probeSyncServer).toHaveBeenCalledWith('https://x.example', { allowLoopbackHttp: true, allowPrivateHttp: false, signal, fetch });
  host.accountFactory({ serverId: 's' }, signal);
  expect(AccountStore).toHaveBeenCalledWith({ serverId: 's' }, { signal, fetch, clientVersion: '0.46.0' });
  sync.synchronizeVault.mockResolvedValue({});
  await host.syncVault({ list: async () => [], get: async () => 'w', put: async () => 'id' }, {} as never, signal, { kind: 'synchronize', automatic: true }, undefined);
  expect(sync.synchronizeVault.mock.calls[0][4]).toMatchObject({ automatic: true });
});
it('routes createAccount and the admin kinds to the host (T5)', async () => {
  const { host, handler } = register();
  const reply = { ok: true as const, state: { phase: 'idle' as const } };
  const create = vi.spyOn(host, 'createAccount').mockResolvedValue(reply); const admin = vi.spyOn(host, 'admin').mockResolvedValue(reply);
  const request = { kind: 'createAccount', clientId, username: 'bob' };
  expect(await handler(event, request)).toEqual(reply); expect(create).toHaveBeenCalledWith(1, request);
  for (const kind of ['adminUsers', 'adminUser', 'adminTeamLinks', 'adminCreateTeamLink', 'adminRevokeTeamLink']) {
    const raw = { kind, clientId }; await handler(event, raw); expect(admin).toHaveBeenLastCalledWith(1, raw);
  }
  expect(admin).toHaveBeenCalledTimes(5);
});
it('answers the new kinds with unavailable while the beta is off', async () => {
  const { host, handler } = register({ isEnabled: () => false });
  const create = vi.spyOn(host, 'createAccount'); const admin = vi.spyOn(host, 'admin');
  for (const kind of ['createAccount', 'adminUsers', 'adminUser', 'adminTeamLinks', 'adminCreateTeamLink', 'adminRevokeTeamLink']) expect(await handler(event, { kind, clientId })).toEqual({ ok: false, code: 'unavailable' });
  expect(create).not.toHaveBeenCalled(); expect(admin).not.toHaveBeenCalled();
});
it('passes the role of the signed-in account to onManualSynced (K12)', async () => {
  const onManualSynced = vi.fn();
  const { host, handler } = register({ onManualSynced, sessions: { isUnlocked: () => true } as never });
  const state = { ...syncedReply('synced').state, account: { signedIn: true as const, username: 'a', role: 'admin' as const, device: { fingerprint: 'f', name: 'd', persistent: true } } };
  vi.spyOn(host, 'performSync').mockResolvedValue({ ok: true, state });
  await handler(event, { kind: 'synchronize', clientId });
  expect(onManualSynced).toHaveBeenCalledWith('https://sync.example.net/', 'admin');
});
