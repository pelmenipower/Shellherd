import type { SyncErrorParams, SyncLabErrorCode } from './sync-lab';
/** Minutes between pulls from the server; 0 = only on unlock and after saving. */
export const SYNC_INTERVALS = [0, 1, 5, 15, 60] as const;
export type SyncIntervalMinutes = (typeof SYNC_INTERVALS)[number];
export const DEFAULT_SYNC_INTERVAL: SyncIntervalMinutes = 5;
export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'attention';
export type SyncAttentionReason = SyncLabErrorCode | 'notEnrolled' | 'review';
export type SyncVaultStatus =
  | { mode: 'local' }
  | { mode: 'server'; serverUrl: string; phase: SyncPhase; /** ms since epoch, last automatic or manual success */ syncedAt?: number; /** only with phase 'attention' */ reason?: SyncAttentionReason; /** only together with reason */ reasonParams?: SyncErrorParams; /** signed in as admin of a multi-user server */ admin?: true };
/** `vault` is absent while locked or with beta off. */
export interface SyncStatus { beta: boolean; available: boolean; intervalMinutes:SyncIntervalMinutes; vault?: SyncVaultStatus }
