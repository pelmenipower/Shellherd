import type { ErrorCode } from '../../shared/errors';

/**
 * Literal keys of the sync-keep-sessions feature (docs/superpowers/specs/2026-12-09-sync-keep-sessions-validation.md 5.5).
 * Components use only this map, so the catalog test sees every key as used and no key is composed dynamically.
 */
export const TERMINAL_CHANGED_KEYS = {
  changed: { title: 'terminal:changed.title', detail: 'terminal:changed.detail', tab: 'terminal:changed.tabChanged' },
  held: { title: 'terminal:changed.heldTitle', detail: 'terminal:changed.heldDetail', tab: 'terminal:changed.tabHeld' },
  removed: { title: 'terminal:changed.removedTitle', detail: 'terminal:changed.detail', tab: 'terminal:changed.tabRemoved' },
} as const;

export const SYNC_NOTICE_KEYS = {
  connectionsChanged: 'app:notices.syncConnectionsChanged',
  connectionsChangedBody: 'app:notices.syncConnectionsChangedBody',
  toolbarDropped: 'app:notices.syncToolbarDropped',
  editorDropped: 'app:notices.syncEditorDropped',
  editorChanged: 'app:notices.syncEditorChanged',
  localPartsRestored: 'app:notices.localPartsRestored',
  localPartsRestoredBody: 'app:notices.localPartsRestoredBody',
  localPartsNothing: 'app:notices.localPartsNothing',
  localPartsNothingBody: 'app:notices.localPartsNothingBody',
  localPartsNotRestored: 'app:notices.localPartsNotRestored',
} as const;

export const SYNC_SETTINGS_KEYS = {
  intervalLabel: 'app:settings.vaultSync.interval.label',
  intervalMinutes: 'app:settings.vaultSync.interval.minutes',
  intervalOff: 'app:settings.vaultSync.interval.off',
  intervalHint: 'app:settings.vaultSync.interval.hint',
  restoreButton: 'app:settings.vaultSync.restore.button',
  restoreHint: 'app:settings.vaultSync.restore.hint',
} as const;

export const VAULT_OUTDATED = 'core.vaultOutdated' as const satisfies ErrorCode;
/** Raised in main from T9 on; held here until then. */
export const CONNECTION_DISABLED = 'core.connectionDisabled' as const satisfies ErrorCode;
/** Raised in main from T6 on; held here until then. */
export const BACKUP_NOT_ALLOWED = 'core.backupNotAllowed' as const satisfies ErrorCode;
export const BACKUP_OTHER_KEY = 'core.backupOtherKey' as const satisfies ErrorCode;
