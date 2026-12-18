import { app, dialog, ipcMain } from 'electron';
import { z } from 'zod';
import { windowRegistry } from '../windows';
import { SyncLabHost } from './lab-host';
import { createSyncTransport } from './transport';
import type { SyncTransport } from './transport';
import type { HostTrust } from './transport-trust';
import type { SyncFetch } from '../../../scripts/sync-prototype/http-common.mjs';
import type { AccountDriver } from './lab-host';
import { synchronizeVault, importSyncedVault, removeForeignObjects, rotateSyncKey, createInvite } from './vault-sync';
import type { SyncCommitInfo, VaultRemote } from './vault-sync';
import type { VaultSessionManager, VaultSessionSnapshot } from '../vault/session';
import { mainT } from '../i18n';
import { APP_VERSION } from '../../shared/app-version';
import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc';
import type { SyncLabReply, SyncLabState } from '../../shared/sync-lab';
import type { RemoteIdentityStore } from '../remote/identity';

/** Maps a locked vault to undefined (no check possible); other failures propagate and end sign-in as a connection error. */
export function vaultPasswordMatcher(sessions?: Pick<VaultSessionManager, 'matchesPassword'>): ((password: string) => Promise<boolean | undefined>) | undefined {
  if (!sessions) return undefined;
  return async password => {
    try { return await sessions.matchesPassword(password); }
    catch (e) { if (e instanceof AppError && e.code === 'core.vaultLocked') return undefined; throw e; }
  };
}

export interface TransportModule { probeSyncServer(url: string, options: { allowLoopbackHttp: boolean; allowPrivateHttp: boolean; signal: AbortSignal; fetch?: SyncFetch }): Promise<NonNullable<SyncLabState['server']>> }
export interface AccountModule { AccountStore: new (info: NonNullable<SyncLabState['server']>, options: { signal: AbortSignal; fetch?: SyncFetch; clientVersion?: string }) => AccountDriver }

/** Wires the transport modules to the vault sync; exported for tests. With `trust`, every request uses its fetch (K12). */
export function buildSyncLabHost(transport: TransportModule, account: AccountModule, options: { sessions?: VaultSessionManager; identity?: RemoteIdentityStore; onCommitted?: SyncLabIpcOptions['onCommitted']; appVersion?: string }, trust?: HostTrust & { fetch: SyncFetch }): SyncLabHost {
  // The only place that names the app version for the server and the sync core; the renderer never does (E3).
  const appVersion = options.appVersion ?? APP_VERSION;
  return new SyncLabHost(
    (serverUrl, allowPrivateHttp, signal) => transport.probeSyncServer(serverUrl, { allowLoopbackHttp: true, allowPrivateHttp, signal, ...(trust ? { fetch: trust.fetch } : {}) }),
    (info, signal) => new account.AccountStore(info, { signal, clientVersion: appVersion, ...(trust ? { fetch: trust.fetch } : {}) }),
    async (remote, info, signal, request, device) => {
      if (!options.sessions || !remote.get || !remote.put) throw Error('Sync unavailable');
      const vaultRemote: VaultRemote = { list: async () => await remote.list() as string[], get: (id: string) => remote.get!(id), put: (wire: string) => remote.put!(wire) };
      if (remote.remove) vaultRemote.remove = (id: string) => remote.remove!(id);
      const context = { ...info, ...(device ? { device } : {}), appVersion };
      if (request.kind === 'removeForeign') return { removedForeign: await removeForeignObjects(options.sessions, vaultRemote, info, request.ids, signal, { versions: request.versions === true }) };
      if (request.kind === 'importVault') return importSyncedVault(options.sessions, vaultRemote, context, 'inviteCode' in request ? { inviteCode: request.inviteCode } : { recoveryCode: request.recoveryCode }, request.password, signal, async () => {
        const parent = windowRegistry.main(); if (!parent || signal.aborted) return undefined;
        const result = await dialog.showSaveDialog(parent, { title: mainT('dialogs.vaultSave.title'), defaultPath: 'synced-vault.term', filters: [{ name: mainT('dialogs.vaultFilter'), extensions: ['term'] }] });
        return result.canceled ? undefined : result.filePath;
      });
      if (request.kind === 'rotateKey') return rotateSyncKey(options.sessions, vaultRemote, context, signal);
      if (request.kind === 'createInvite') return createInvite(options.sessions, vaultRemote, context, request.origin, signal);
      return synchronizeVault(options.sessions, vaultRemote, context, signal, {
        keepLocalRevision: request.kind === 'keepLocal' ? request.revision : undefined,
        recoveryCode: request.kind === 'synchronize' ? request.recoveryCode : undefined,
        inviteCode: request.kind === 'synchronize' ? request.inviteCode : undefined,
        automatic: request.kind === 'synchronize' ? request.automatic : undefined,
        ...(options.onCommitted ? { onCommitted: options.onCommitted } : {}),
      });
    }, vaultPasswordMatcher(options.sessions), options.identity ? () => options.identity! : undefined, trust, appVersion);
}

/** Dispatcher guard (K16): only known kinds pass; the handlers validate each request strictly. */
const kindSchema = z.object({ kind: z.enum(['status', 'close', 'connect', 'signIn', 'signInWithInvite', 'openSession', 'listDevices', 'revokeDevice', 'acknowledgeDevice', 'synchronize', 'keepLocal', 'importVault', 'removeForeign', 'invite', 'rotateKey', 'trustCertificate',
  'createAccount', 'adminUsers', 'adminUser', 'adminTeamLinks', 'adminCreateTeamLink', 'adminRevokeTeamLink']) }).passthrough();

export interface SyncLabIpcOptions {
  sessions?: VaultSessionManager; identity?: RemoteIdentityStore;
  /** Beta switch, read per request: with false every kind except close answers unavailable (B3). */
  isEnabled: () => boolean;
  /** Default: createSyncTransport for the userData folder. */
  transport?: SyncTransport;
  /** A committed sync run (manual or automatic): called right after the file was written, before the run ends (B4). */
  onCommitted?: (snapshot: VaultSessionSnapshot, info: SyncCommitInfo) => void;
  /** An imported vault replaced the open one (K8); the only path that switches vaults. */
  onImported?: (snapshot: VaultSessionSnapshot) => void;
  /** A manual run ended synced; the server URL comes from the main-normalized state (K19). */
  onManualSynced?: (serverUrl: string, role?: 'admin' | 'member') => void;
  /** Awaited before a dialog connects, e.g. to stop an automatic run (K5). */
  beforeConnect?: () => Promise<void>;
}

export function registerSyncLabIpc(options: SyncLabIpcOptions): SyncLabHost {
  const transport = options.transport ?? createSyncTransport({ userData: app.getPath('userData') });
  const host = buildSyncLabHost(transport.probe, transport.account, options, transport.trust);
  ipcMain.handle(IPC_CHANNELS.syncLabAction, (event, request: unknown) => {
    windowRegistry.requireMain(event); // Includes main-frame ownership; no secondary/iframe calls.
    const parsed = kindSchema.safeParse(request);
    if (!parsed.success) return { ok: false, code: 'invalid' } satisfies SyncLabReply;
    const kind = parsed.data.kind; const owner = event.sender.id;
    if (kind !== 'close' && !options.isEnabled()) return { ok: false, code: 'unavailable' } satisfies SyncLabReply;
    if (kind === 'synchronize' || kind === 'keepLocal' || kind === 'importVault' || kind === 'removeForeign' || kind === 'invite' || kind === 'rotateKey') {
      return host.performSync(owner, request).then(reply => {
        if (kind === 'importVault' && reply.ok && reply.vaultChanged) options.onImported?.(reply.vaultChanged);
        const serverUrl = reply.ok ? reply.state.server?.serverUrl : undefined;
        // An import links the new vault to the server it came from (R-SB-12), so it needs a changed vault; the other kinds need no change.
        const linking = kind === 'synchronize' || kind === 'keepLocal' || (kind === 'importVault' && reply.ok && reply.vaultChanged !== undefined);
        if (reply.ok && linking && reply.state.sync?.status === 'synced' && serverUrl !== undefined && options.sessions?.isUnlocked()) options.onManualSynced?.(serverUrl, reply.state.account?.role);
        return reply;
      });
    }
    if (kind === 'connect') {
      return (async () => {
        try { await options.beforeConnect?.(); } catch { /* A failed hand-over must not block the dialog; connect then reports stale if the host is busy. */ }
        return host.connect(owner, request);
      })();
    }
    if (kind === 'trustCertificate') return host.trustCertificate(owner, request);
    if (kind === 'signIn') return host.signIn(owner, request);
    if (kind === 'createAccount') return host.createAccount(owner, request);
    if (kind === 'adminUsers' || kind === 'adminUser' || kind === 'adminTeamLinks' || kind === 'adminCreateTeamLink' || kind === 'adminRevokeTeamLink') return host.admin(owner, request);
    if (kind === 'signInWithInvite') return host.signInWithInvite(owner, request);
    if (kind === 'openSession') return host.openSession(owner, request);
    if (kind === 'listDevices' || kind === 'revokeDevice' || kind === 'acknowledgeDevice') return host.devices(owner, request);
    return host.request(owner, request);
  });
  return host;
}
