import type { KeyObject } from 'node:crypto';
import type { SyncFetch, SyncServerInfo } from './http-common.mjs';
export interface AccountIdentity { id: string; publicKey: string; signingPublicKey: string; signingKey: KeyObject }
export interface AccountDeviceEntry { id: string; name: string; signingKey: string; enrolledAt: number; enrolledBy: string | null; revokedAt: number | null; ephemeral: boolean }
export class AccountStore {
  constructor(info: SyncServerInfo, options?: { signal?: AbortSignal; fetch?: SyncFetch });
  enroll(identity: AccountIdentity, input: { username: string; password: string; name: string; ephemeral: boolean }): Promise<unknown>;
  enrollWithInvite(identity: AccountIdentity, input: { secret: string; name: string; ephemeral: boolean }): Promise<{ username: string } & Record<string, unknown>>;
  invite(identity: AccountIdentity, input: { secret: string; object: string | null }): Promise<{ expiresAt: number }>;
  openSession(identity: AccountIdentity): Promise<{ signedIn: true; expiresAt: number; device: string }>;
  devices(): Promise<AccountDeviceEntry[]>;
  revoke(identity: AccountIdentity, id: string): Promise<unknown>;
  list(): Promise<string[]>;
  get(id: string): Promise<string>;
  put(wire: string): Promise<string>;
  remove(id: string): Promise<boolean>;
  close(): void;
}
