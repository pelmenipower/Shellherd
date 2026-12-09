import type { SyncLabErrorCode } from './sync-lab';
export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'incoming' | 'offline' | 'conflict' | 'attention';
export type SyncAttentionReason = SyncLabErrorCode | 'notEnrolled' | 'review';
export type SyncVaultStatus =
  | { mode: 'local' }
  | { mode: 'server'; serverUrl: string; phase: SyncPhase; /** ms since epoch, last automatic or manual success */ syncedAt?: number; /** only with phase 'attention' */ reason?: SyncAttentionReason; /** signed in as admin of a multi-user server */ admin?: true };
/** `vault` is absent while locked or with beta off. */
export interface SyncStatus { beta: boolean; available: boolean; vault?: SyncVaultStatus }
