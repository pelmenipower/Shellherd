import { join } from 'node:path';
import { session as electronSession } from 'electron';
import { AccountStore } from '../../../scripts/sync-prototype/account-transport.mjs';
import type { SyncServerInfo } from '../../../scripts/sync-prototype/http-common.mjs';
import { probeSyncServer } from '../../../scripts/sync-prototype/http-common.mjs';
import type { SyncLabState } from '../../shared/sync-lab';
import type { AccountModule, TransportModule } from './lab-ipc';
import { SyncTrustStore } from './sync-trust-store';
import { createTransportTrust } from './transport-trust';
import type { TransportTrust } from './transport-trust';

/** Isolated, non-persistent session for all sync traffic; it never gets a webContents. */
export const SYNC_PARTITION = 'shellherd-sync';
export interface SyncTransport { probe: TransportModule; account: AccountModule; trust: TransportTrust }

/** Call only after app ready. The only place where probe and account store are created in the main process (K12): always with the trusted fetch. */
export function createSyncTransport(options: { userData: string; session?: Electron.Session }): SyncTransport {
  const ses = options.session ?? electronSession.fromPartition(SYNC_PARTITION, { cache: false });
  const trust = createTransportTrust({ session: ses, store: new SyncTrustStore(join(options.userData, 'sync-trust.json')) });
  class TrustedAccountStore extends AccountStore {
    // The host passes the state's server info (rendezvous fields optional there); the store validates what it needs at runtime.
    constructor(info: NonNullable<SyncLabState['server']>, accountOptions?: { signal?: AbortSignal }) { super(info as SyncServerInfo, { ...accountOptions, fetch: trust.fetch }); }
  }
  return {
    probe: { probeSyncServer: (url, probeOptions) => probeSyncServer(url, { ...probeOptions, fetch: trust.fetch }) },
    account: { AccountStore: TrustedAccountStore },
    trust,
  };
}
