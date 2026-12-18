import { formatDateTime } from '../../../shared/format';
import type { SyncStatus } from '../../../shared/sync-status';
import { useT } from '../i18n';
import { showSyncBadge, syncBadgeView } from '../sync-badge';
import '../sync-badge.css';

/** Header chip with the sync state of the open vault; a click opens the sync dialog and syncs. */
export function SyncBadge({ status, onOpen }: { status: SyncStatus | null; onOpen: () => void }) {
  const { t } = useT();
  const vault = status?.vault;
  const view = showSyncBadge(status) && vault ? syncBadgeView(vault) : undefined;
  if (!view || vault?.mode !== 'server') return null;
  const text = t(view.textKey);
  const title = view.titleKey ? t(view.titleKey, { time: vault.syncedAt !== undefined ? formatDateTime(vault.syncedAt, 'short') : '', ...view.titleParams }) : undefined;
  return <button type="button" className="sync-badge" data-phase={vault.phase} title={title} aria-label={title ? `${text}. ${title}` : text} onClick={onOpen}>
    <span className="sync-badge-dot" aria-hidden="true" /><span className="sync-badge-text">{text}</span>
  </button>;
}
