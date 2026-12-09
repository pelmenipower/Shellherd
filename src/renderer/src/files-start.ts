import { LOCAL_CONTAINER_HOST } from '../../shared/containers';
import type { TerminalTab } from './terminal-tabs';

/** Session of `sourceTabId` when that tab is a connected plain SSH terminal of `connectionId` with a live terminal session; else undefined. */
export function cwdSourceFor(tabs: readonly TerminalTab[], sourceTabId: string | null | undefined, connectionId: string,
  liveSessionOf: (tabId: string) => string | undefined): string | undefined {
  if (!sourceTabId) return undefined;
  const tab = tabs.find(item => item.id === sourceTabId);
  if (!tab || tab.status !== 'connected') return undefined;
  const { connection } = tab;
  if (connection.id !== connectionId || connection.id === LOCAL_CONTAINER_HOST || connection.protocol !== 'ssh' || connection.view || connection.target || connection.kube) return undefined;
  return liveSessionOf(tab.id);
}
