import type { Vault } from './vault/types';
/** Version shown in a sync error; always passes isVersion. */
export interface SyncErrorParams { version: string }
/** Main-frame UI for the server sync (beta). Keys/tokens stay in main; validated Vault changes use the normal local session DTO. */
export type SyncLabRequest = { clientId: string } & (
  | { kind: 'status' | 'close' }
  | { kind: 'connect'; serverUrl: string; privateNetwork?: boolean; joinLink?: string }
  | { kind: 'createAccount'; username: string; password: string; deviceName: string; setupCode?: string; confirmElsewhere?: true }
  | { kind: 'adminUsers' } | { kind: 'adminTeamLinks' }
  | { kind: 'adminUser'; username: string; action: 'disable' | 'enable' | 'remove' }
  | { kind: 'adminCreateTeamLink'; expiresInDays: number; maxUses?: number }
  | { kind: 'adminRevokeTeamLink'; id: string }
  | { kind: 'signIn'; username: string; password: string; deviceName: string; confirmElsewhere?: true }
  | { kind: 'signInWithInvite'; code: string; deviceName: string; confirmElsewhere?: true }
  | { kind: 'openSession' } | { kind: 'listDevices' } | { kind: 'revokeDevice'; id: string } | { kind: 'acknowledgeDevice'; id: string }
  | { kind: 'invite' } | { kind: 'rotateKey'; confirmed: true }
  | { kind: 'synchronize'; recoveryCode?: string }
  | { kind: 'keepLocal'; reviewed: true; revision: string }
  | { kind: 'importVault'; password: string; recoveryCode?: string }
  | { kind: 'removeForeign'; versions?: true }
  | { kind: 'trustCertificate'; fingerprint: string; confirmed: true });
export interface SyncAdminUser { username: string; role: 'admin' | 'member'; createdAt: number; createdVia: 'migrated' | 'setup' | 'team'; disabledAt: number | null; devices: number; objects: number; bytes: number }
export interface SyncTeamLink { id: string; createdBy: string; createdAt: number; expiresAt: number; maxUses: number | null; joined: { username: string; at: number }[]; revokedAt: number | null }
export interface SyncLabState {
  phase: 'idle' | 'serverReady';
  server?: { serverUrl: string; serverId: string; namespace: string; enrollmentAvailable?: boolean; authentication?: 'password' | 'device' | 'enrolled-device'; deviceSessions?: boolean;
    invites?: boolean; objectEpochs?: boolean; enrollment?: 'password' | 'invite-only'; users?: boolean; setupOpen?: boolean;
    clientVersion?: boolean; minClient?: string; /** from the session reply */ version?: string };
  account?: { signedIn: true; username: string; role?: 'admin' | 'member'; device: { fingerprint: string; name: string; persistent: boolean } };
  enrolled?: { username: string; name: string };
  /** Old serverUrl when this device is enrolled for the same serverId at another address. */
  enrolledElsewhere?: string;
  identity?: { fingerprint: string; persistent: boolean };
  devices?: { id: string; name: string; enrolledAt: number; revokedAt: number | null; ephemeral: boolean; self: boolean; enrolledVia: 'password' | 'invite'; invitedBy?: string }[];
  /** A held enrollment code carries the sync key; never the code itself. */
  inviteKey?: true;
  rotationAdvised?: true;
  newDevices?: { id: string; name: string; enrolledVia: 'password' | 'invite'; invitedBy?: string; ownInvite?: true }[];
  revived?: { id: string; name: string }[];
  /** Set when the connect request came from an invitation link (never the code itself). */
  joinLink?: { host: string; certificate: boolean };
  admin?: { users?: SyncAdminUser[]; teamLinks?: SyncTeamLink[] };
  sync?: { status: 'synced' | 'conflict' | 'bindings'; versions: number; conflicts: number; canKeepLocal: boolean; conflictRevision?: string; approvals: number; skipped?: number; compacted?: number; removedForeign?: number; unknownAuthors?: number; quarantined?: number;
    /** highest minAppVersion of skipped newer states */ tooNew?: string };
}
/** Uppercase hex with colons (Node X509Certificate.fingerprint256), 95 chars. */
export const FINGERPRINT_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;
export interface SyncLabCertificate { hostname: string; fingerprint: string; /** ms since epoch */ validTo: number; /** pinned fingerprint before, only with certificateChanged */ previous?: string; /** fingerprint matched the invitation link */ fromLink?: true }
export type SyncLabErrorCode = 'unavailable' | 'invalid' | 'stale' | 'connection' | 'authentication' | 'identity' | 'limit' | 'enrolledElsewhere'
  | 'syncLocked' | 'syncChanged' | 'syncHistory' | 'syncWrongVault' | 'syncRecovery' | 'syncLimit' | 'syncConflict' | 'syncBindings'
  | 'syncKey' | 'syncRecoveryCode' | 'syncMigrate' | 'syncForeignKey' | 'syncOtherServer' | 'syncPlatform' | 'samePassword' | 'samePasswordImport'
  | 'invite' | 'enrollmentLocked' | 'syncRotated' | 'syncRotateBlocked' | 'syncRotateRaced' | 'syncRoster' | 'syncInviteKey'
  | 'certificate' | 'certificateChanged' | 'syncInteractive'
  | 'setupCode' | 'teamLink' | 'usernameTaken' | 'deviceTaken' | 'accountDisabled' | 'admin' | 'lastAdmin' | 'encoded' | 'certificateMismatch'
  | 'syncClientTooOld' | 'syncServerTooOld' | 'syncAppTooOld';
/** recoveryCode and inviteCode exist only in a reply, never in SyncLabState. */
export type SyncLabReply = { ok: true; state: SyncLabState; vaultChanged?: { filePath: string; vault: Vault; revision: number }; recoveryCode?: string; inviteCode?: string; /** shown once in the reply that created it */ teamLink?: string }
  | { ok: false; code: SyncLabErrorCode; state?: SyncLabState; certificate?: SyncLabCertificate; params?: SyncErrorParams };
