import type { SyncErrorParams, SyncLabErrorCode, SyncLabState, SyncTeamLink } from '../../shared/sync-lab';
import { parseJoinLink, type JoinLink } from '../../shared/join-link';
import { SERVER_PASSWORD_MIN, generatePassword } from '../../shared/password-suggest';
import { isDeviceName, normalizeDeviceName } from '../../shared/device-name';
import { normalizeRecoveryCode } from '../../shared/recovery-code';
import { VAULT_PASSWORD_MIN_LENGTH } from '../../shared/vault-password';

/** Pure decisions of the sync lab dialog, kept out of the component so they are unit-tested. */
export interface DeviceRow { id: string; revokedAt: number | null; self: boolean }

/** The recovery code field appears only after the host asked for the code. */
export function needsRecoveryCode(code: string | null): boolean { return code === 'syncKey' || code === 'syncRecoveryCode' || code === 'syncRotated' || code === 'syncInviteKey'; }
/** A reply with a new recovery code must not close the dialog: the code is shown only once. */
export function deferVaultChange(reply: { vaultChanged?: unknown; recoveryCode?: string }): boolean { return Boolean(reply.vaultChanged) && Boolean(reply.recoveryCode); }
/** Typed codes may contain spaces and dashes; submit only when exactly 32 hex digits remain. */
export function recoveryCodeValid(input: string): boolean { return normalizeRecoveryCode(input) !== null; }
/** Import needs a valid code (not when an enrollment code is held) and two equal local passwords of at least the vault minimum length. */
export function importReady(code: string, password: string, repeat: string, inviteKey = false): boolean {
  return (inviteKey || recoveryCodeValid(code)) && password.length >= VAULT_PASSWORD_MIN_LENGTH && password === repeat;
}
/** A non-empty local password below the vault minimum gets a hint instead of a silent disabled button. */
export function passwordTooShort(password: string): boolean { return password !== '' && password.length < VAULT_PASSWORD_MIN_LENGTH; }
/** The own device and already revoked devices have no remove button. */
export function canRevoke(device: DeviceRow): boolean { return !device.self && device.revokedAt === null; }
/** Enrollment needs a plausible user name, a password, a device name that passes the shared rule and, for another known address, the explicit confirmation. */
export function enrollReady(username: string, password: string, deviceName: string, elsewhereConfirmed = true): boolean {
  return /^[a-zA-Z0-9_.-]{1,64}$/.test(username) && password !== '' && isDeviceName(normalizeDeviceName(deviceName)) && elsewhereConfirmed;
}
/** Enrollment with a code needs the 32-character code, a valid device name and, for another known address, the explicit confirmation. */
export function inviteReady(code: string, deviceName: string, elsewhereConfirmed = true): boolean {
  return recoveryCodeValid(code) && isDeviceName(normalizeDeviceName(deviceName)) && elsewhereConfirmed;
}
/** Account creation: valid user name, a server password of 20 to 1024 characters, a device name, the setup code unless an invitation link is held, and the explicit confirmation for another known address. */
export function createReady(username: string, password: string, deviceName: string, setupCode: string, linkHeld: boolean, elsewhereOk: boolean): boolean {
  return /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/.test(username) && password.length >= SERVER_PASSWORD_MIN && password.length <= 1024
    && isDeviceName(normalizeDeviceName(deviceName)) && (linkHeld || recoveryCodeValid(setupCode)) && elsewhereOk;
}
export type EnrollMode = 'create' | 'password' | 'invite';
/** Initial enrollment mode: a link or an open setup creates an account (multi-user servers only), invite-only servers start with the code, else the password. */
export function startEnrollMode(server: Pick<NonNullable<SyncLabState['server']>, 'users' | 'setupOpen' | 'enrollment'>, linkHeld: boolean): EnrollMode {
  if (server.users === true && (linkHeld || server.setupOpen === true)) return 'create';
  return server.enrollment === 'invite-only' ? 'invite' : 'password';
}
/** A fresh suggested server password; the server never generates one. */
export function suggestServerPassword(): string { return generatePassword(n => crypto.getRandomValues(new Uint8Array(n))); }
/** Runs the creation and clears the typed password only when it succeeded, so a failure keeps it for the retry. */
export async function submitCreate(run: () => Promise<boolean>, clear: () => void): Promise<void> { if (await run()) clear(); }
/** The first field takes an address or an invitation link; text starting with "shellherd:" must be a complete link. */
export function parseServerInput(text: string): { kind: 'url' } | { kind: 'link'; link: JoinLink } | { kind: 'invalidLink' } {
  if (!text.trim().toLowerCase().startsWith('shellherd:')) return { kind: 'url' };
  const link = parseJoinLink(text);
  return link ? { kind: 'link', link } : { kind: 'invalidLink' };
}
/** Days 1-30 and an optional maximum of joins 1-100, as whole numbers; null when either is out of range. */
export function teamLinkInput(days: string, max: string): { expiresInDays: number; maxUses?: number } | null {
  const whole = (text: string, low: number, high: number): number | null => /^\d{1,3}$/.test(text.trim()) && Number(text) >= low && Number(text) <= high ? Number(text) : null;
  const expiresInDays = whole(days, 1, 30);
  if (expiresInDays === null) return null;
  if (max.trim() === '') return { expiresInDays };
  const maxUses = whole(max, 1, 100);
  return maxUses === null ? null : { expiresInDays, maxUses };
}
/** Open links can be revoked; the others are shown greyed out. */
export function teamLinkStatus(link: SyncTeamLink, now: number): 'open' | 'revoked' | 'expired' | 'usedUp' {
  if (link.revokedAt !== null) return 'revoked';
  if (link.expiresAt <= now) return 'expired';
  return link.maxUses !== null && link.joined.length >= link.maxUses ? 'usedUp' : 'open';
}
/** The trust button is enabled only after the user ticked the fingerprint comparison. */
export function certificateReady(checked: boolean, busy: boolean): boolean { return checked && !busy; }

export type AutoStep = 'connect' | 'openSession' | 'synchronize' | 'none';
/** Which request an opened dialog sends next without a click (chip and "Jetzt synchronisieren"); each step runs once, any failure stops the chain. */
export function nextAutoStep(input: { autoSync: boolean; busy: boolean; failed: boolean; hasUrl: boolean; hasVault: boolean; connected: boolean; enrolled: boolean; signedIn: boolean; tried: readonly AutoStep[] }): AutoStep {
  if (!input.autoSync || input.busy || input.failed) return 'none';
  const next = (step: AutoStep): AutoStep => input.tried.includes(step) ? 'none' : step;
  if (!input.connected) return input.hasUrl ? next('connect') : 'none';
  if (!input.signedIn) return input.enrolled ? next('openSession') : 'none';
  return input.hasVault ? next('synchronize') : 'none';
}

/** Full literals for every error code, shared by the dialog and the header chip so the catalog check sees each key. */
export const syncErrorKeys = {
  invite: 'syncLab:errors.invite', enrollmentLocked: 'syncLab:errors.enrollmentLocked', syncRotated: 'syncLab:errors.syncRotated', syncRotateBlocked: 'syncLab:errors.syncRotateBlocked',
  syncRotateRaced: 'syncLab:errors.syncRotateRaced', syncRoster: 'syncLab:errors.syncRoster', syncInviteKey: 'syncLab:errors.syncInviteKey',
  unavailable: 'syncLab:errors.unavailable', invalid: 'syncLab:errors.invalid', stale: 'syncLab:errors.stale',
  enrolledElsewhere: 'syncLab:errors.enrolledElsewhere', syncForeignKey: 'syncLab:errors.syncForeignKey', syncOtherServer: 'syncLab:errors.syncOtherServer', syncPlatform: 'syncLab:errors.syncPlatform',
  certificate: 'syncLab:errors.certificate', certificateChanged: 'syncLab:errors.certificateChanged', syncInteractive: 'syncLab:errors.syncInteractive',
  connection: 'syncLab:errors.connection', authentication: 'syncLab:errors.authentication',
  identity: 'syncLab:errors.identity', limit: 'syncLab:errors.limit',
  syncLocked: 'syncLab:errors.syncLocked', syncChanged: 'syncLab:errors.syncChanged', syncHistory: 'syncLab:errors.syncHistory',
  syncWrongVault: 'syncLab:errors.syncWrongVault', syncRecovery: 'syncLab:errors.syncRecovery', syncLimit: 'syncLab:errors.syncLimit',
  syncKey: 'syncLab:errors.syncKey', syncRecoveryCode: 'syncLab:errors.syncRecoveryCode', syncMigrate: 'syncLab:errors.syncMigrate',
  setupCode: 'syncLab:errors.setupCode', teamLink: 'syncLab:errors.teamLink', usernameTaken: 'syncLab:errors.usernameTaken', deviceTaken: 'syncLab:errors.deviceTaken',
  accountDisabled: 'syncLab:errors.accountDisabled', admin: 'syncLab:errors.admin', lastAdmin: 'syncLab:errors.lastAdmin', encoded: 'syncLab:errors.encoded', certificateMismatch: 'syncLab:errors.certificateMismatch',
  samePasswordImport: 'syncLab:errors.samePasswordImport', syncConflict: 'syncLab:errors.syncConflict', syncBindings: 'syncLab:errors.syncBindings', samePassword: 'syncLab:errors.samePassword',
  syncClientTooOld: 'syncLab:errors.syncClientTooOld', syncServerTooOld: 'syncLab:errors.syncServerTooOld', syncAppTooOld: 'syncLab:errors.syncAppTooOld',
} as const satisfies Record<SyncLabErrorCode, string>;

export const SERVER_VERSION_KEY = 'syncLab:serverVersion' as const;

/** An error shown in the dialog: the code plus the placeholders (a version) of its text. */
export interface SyncLabFailure { code: SyncLabErrorCode; params?: SyncErrorParams }
export function failureOf(code: SyncLabErrorCode, params?: SyncErrorParams): SyncLabFailure { return params ? { code, params } : { code }; }
