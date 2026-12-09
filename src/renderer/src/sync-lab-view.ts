import type { SyncLabErrorCode } from '../../shared/sync-lab';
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
/** The trust button is enabled only after the user ticked the fingerprint comparison. */
export function certificateReady(checked: boolean, busy: boolean): boolean { return checked && !busy; }

export type AutoStep = 'connect' | 'openSession' | 'synchronize' | 'none';
/** Which request an opened dialog sends next without a click (chip and "Jetzt synchronisieren"); each step runs once, any failure stops the chain. holdApply (open sessions) keeps the apply for the explicit button (R-SB-14). */
export function nextAutoStep(input: { autoSync: boolean; busy: boolean; failed: boolean; hasUrl: boolean; hasVault: boolean; connected: boolean; enrolled: boolean; signedIn: boolean; holdApply: boolean; tried: readonly AutoStep[] }): AutoStep {
  if (!input.autoSync || input.busy || input.failed) return 'none';
  const next = (step: AutoStep): AutoStep => input.tried.includes(step) ? 'none' : step;
  if (!input.connected) return input.hasUrl ? next('connect') : 'none';
  if (!input.signedIn) return input.enrolled ? next('openSession') : 'none';
  return input.hasVault && !input.holdApply ? next('synchronize') : 'none';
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
} as const satisfies Record<SyncLabErrorCode, string>;
