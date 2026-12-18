import type { SyncErrorParams } from '../../shared/sync-lab';
import type { SyncStatus, SyncVaultStatus } from '../../shared/sync-status';
import { syncErrorKeys } from './sync-lab-view';

type ErrorKey = (typeof syncErrorKeys)[keyof typeof syncErrorKeys];
export type BadgeTextKey = 'syncLab:chip.idle' | 'syncLab:chip.syncing' | 'syncLab:chip.synced' | 'syncLab:chip.offline' | 'syncLab:chip.conflict' | 'syncLab:chip.attention';
export type BadgeTitleKey = 'syncLab:chip.syncedTitle' | 'syncLab:chip.reasonNotEnrolled' | 'syncLab:chip.reasonReview' | ErrorKey;
export interface SyncBadgeView { textKey: BadgeTextKey; titleKey?: BadgeTitleKey; /** Placeholders of the title text (the version of a too-old error). */ titleParams?: SyncErrorParams; tone: 'ok' | 'warn' | 'danger' | 'muted' }

type ServerStatus = Extract<SyncVaultStatus, { mode: 'server' }>;

/** Header chip text, title and tone per phase; all keys are full literals. A local vault has no chip. */
export function syncBadgeView(vault: SyncVaultStatus): SyncBadgeView | undefined {
  if (vault.mode !== 'server') return undefined;
  switch (vault.phase) {
    case 'idle': return { textKey: 'syncLab:chip.idle', tone: 'muted' };
    case 'syncing': return { textKey: 'syncLab:chip.syncing', tone: 'warn' };
    case 'synced': return { textKey: 'syncLab:chip.synced', ...(vault.syncedAt !== undefined ? { titleKey: 'syncLab:chip.syncedTitle' } : {}), tone: 'ok' };
    case 'offline': return { textKey: 'syncLab:chip.offline', tone: 'warn' };
    case 'conflict': return { textKey: 'syncLab:chip.conflict', tone: 'danger' };
    case 'attention': { const titleKey = attentionTitleKey(vault); return { textKey: 'syncLab:chip.attention', ...(titleKey ? { titleKey } : {}), ...(titleKey && vault.reasonParams ? { titleParams: vault.reasonParams } : {}), tone: 'danger' }; }
  }
}

function attentionTitleKey({ reason }: ServerStatus): BadgeTitleKey | undefined {
  if (reason === undefined) return undefined;
  if (reason === 'notEnrolled') return 'syncLab:chip.reasonNotEnrolled';
  if (reason === 'review') return 'syncLab:chip.reasonReview';
  return syncErrorKeys[reason];
}

/** The chip exists only with beta on, a usable key store and a server-linked vault. */
export function showSyncBadge(status: SyncStatus | null): boolean {
  return status !== null && status.beta && status.available && status.vault?.mode === 'server';
}
