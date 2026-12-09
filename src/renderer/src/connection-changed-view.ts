import type { SshStatus } from '../../shared/ssh';
import type { ConnectionState } from './terminal-tabs';
import { TERMINAL_CHANGED_KEYS } from './sync-keep-keys';

type ChangedKey = (typeof TERMINAL_CHANGED_KEYS)[ConnectionState]['title' | 'detail'];
type ChangedTabKey = (typeof TERMINAL_CHANGED_KEYS)[ConnectionState]['tab'];

export interface ChangedBarView {
  titleKey: ChangedKey;
  detailKey: ChangedKey;
  /** Only a changed (not held, not removed) connection may be reconnected. */
  reconnect: boolean;
}

/** The bar shows only for a running session; held and removed never offer a button. */
export function changedBarView(state: ConnectionState | undefined, status: SshStatus): ChangedBarView | null {
  if (!state || status !== 'connected') return null;
  const keys = TERMINAL_CHANGED_KEYS[state];
  return { titleKey: keys.title, detailKey: keys.detail, reconnect: state === 'changed' };
}

export function changedTabKey(state: ConnectionState | undefined): ChangedTabKey | null {
  return state ? TERMINAL_CHANGED_KEYS[state].tab : null;
}
