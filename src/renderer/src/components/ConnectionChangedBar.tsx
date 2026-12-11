import { useT } from '../i18n';
import { changedBarView } from '../connection-changed-view';
import type { ConnectionState } from '../terminal-tabs';
import './connection-ui.css';

export interface ConnectionChangedBarProps {
  kind: ConnectionState;
  onReconnect?: () => void;
}

/** Hint below the output of a running session whose connection was changed elsewhere. It never takes focus (K3). */
export function ConnectionChangedBar({ kind, onReconnect }: ConnectionChangedBarProps) {
  const { t } = useT();
  const view = changedBarView(kind, 'connected');
  if (!view) return null;
  return (
    <div className="connect-changed" role="status">
      <span className="connect-changed-dot" aria-hidden="true" />
      <span className="connect-changed-text">{t(view.titleKey)} <span className="connect-changed-detail">{t(view.detailKey)}</span></span>
      {view.reconnect && onReconnect && <button type="button" className="primary-button connect-reconnect" onClick={onReconnect}>{t('terminal:disconnected.reconnect')}</button>}
    </div>
  );
}
