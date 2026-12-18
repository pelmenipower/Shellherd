import type { KeyObject } from 'node:crypto';
import type { SyncFetch, SyncServerInfo } from './http-common.mjs';
export interface AccountIdentity { id: string; publicKey: string; signingPublicKey: string; signingKey: KeyObject }
export interface AccountDeviceEntry { id: string; name: string; signingKey: string; enrolledAt: number; enrolledBy: string | null; revokedAt: number | null; ephemeral: boolean }
export interface AccountSession { signedIn: true; expiresAt: number; device: string; username?: string; namespace: string; role?: 'admin' | 'member'; serverVersion?: string }
export interface AdminUserEntry { username: string; role: 'admin' | 'member'; createdAt: number; createdVia: string; disabledAt: number | null; devices: number; objects: number; bytes: number }
export interface TeamLinkEntry { id: string; createdBy: string; createdAt: number; expiresAt: number; maxUses: number | null; joined: { username: string; at: number }[]; revokedAt: number | null }
export class AccountStore {
  /** Storage namespace; before openSession it is info.namespace. */
  readonly vault: string;
  constructor(info: SyncServerInfo, options?: { signal?: AbortSignal; fetch?: SyncFetch; /** x.y.z; absent = no header (scripts, scenes) */ clientVersion?: string });
  enroll(identity: AccountIdentity, input: { username: string; password: string; name: string; ephemeral: boolean }): Promise<unknown>;
  enrollWithInvite(identity: AccountIdentity, input: { secret: string; name: string; ephemeral: boolean }): Promise<{ username: string } & Record<string, unknown>>;
  invite(identity: AccountIdentity, input: { secret: string; object: string | null }): Promise<{ expiresAt: number }>;
  createAccount(identity: AccountIdentity, input: { kind: 'setup' | 'team'; secret: string; username: string; password: string; name: string; ephemeral: boolean }): Promise<{ username: string; namespace: string; role: 'admin' | 'member' }>;
  openSession(identity: AccountIdentity): Promise<AccountSession>;
  adminUsers(): Promise<AdminUserEntry[]>;
  adminUser(identity: AccountIdentity, input: { username: string; action: 'disable' | 'enable' | 'remove' }): Promise<{ ok: true }>;
  adminTeamLinks(): Promise<TeamLinkEntry[]>;
  adminCreateTeamLink(identity: AccountIdentity, input: { expiresInDays: number; maxUses: number | null }): Promise<{ id: string; secret: string; expiresAt: number }>;
  adminRevokeTeamLink(identity: AccountIdentity, id: string): Promise<{ revoked: true }>;
  devices(): Promise<AccountDeviceEntry[]>;
  revoke(identity: AccountIdentity, id: string): Promise<unknown>;
  list(): Promise<string[]>;
  get(id: string): Promise<string>;
  put(wire: string): Promise<string>;
  remove(id: string): Promise<boolean>;
  close(): void;
}
