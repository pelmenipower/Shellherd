import type { ConnectionNode } from '../../shared/vault/types';
import type { TabConnection, TransferSession } from '../../shared/windows';
import { MAX_SSH_SESSIONS } from '../../shared/ssh';
import type { SshStatus } from '../../shared/ssh';
import { connectionAddress } from './connection-labels';
import { t } from './i18n';
import { LOCAL_CONTAINER_HOST, containerViewTabName, targetKey } from '../../shared/containers';
import type { ContainerRuntime, TerminalTarget } from '../../shared/containers';
import type { AiTerminalContext } from '../../shared/ai';
import type { KubeTerminalTarget, KubeViewSnapshot } from '../../shared/kubernetes';
import type { ConnectionDelta } from '../../shared/vault/connection-delta';

/** Tab metadata only; never credentials. */
export type TerminalConnection = TabConnection;

/** A running session taken over from another window instead of opening a new one. */
export interface AdoptedSession { session?: TransferSession; snapshot?: string }

export const WELCOME_HOST = 'welcome';
/** The welcome page as a tab: no session, never saved, never transferred. */
export const welcomeConnection = (): TerminalConnection => ({ id: WELCOME_HOST, name: t('terminal:tabs.welcome'), protocol: 'cmd', address: '', view: 'welcome' });
export const isWelcomeTab = (tab: Pick<TerminalTab, 'connection'>): boolean => tab.connection.view === 'welcome';

/** `asFiles` opens an SSH connection as file browser (SFTP over the same login). */
export function toTerminalConnection(node: ConnectionNode, asFiles = false): TerminalConnection {
  if (asFiles && node.protocol === 'ssh') return { id: node.id, name: t('terminal:tabs.files', { name: node.name }), protocol: 'sftp', address: connectionAddress(node), view: 'files' };
  return { id: node.id, name: node.name, protocol: node.protocol, address: connectionAddress(node) };
}

/** Tabs of the same saved connection opened the same way share ordinals. */
export function containerTabName(target: TerminalTarget, hostName: string): string {
  const item = target.item;
  const label = item.kind === 'container' ? item.name : `${item.kind === 'lxc' ? 'CT' : 'VM'} ${item.vmid} ${item.name}`;
  return `${target.mode === 'logs' ? t('terminal:tabs.logs', { label }) : label} @ ${hostName}`;
}

/** Tab for a container or guest; `hostId` is the SSH connection or LOCAL_CONTAINER_HOST. */
export function containerConnection(hostId: string, hostName: string, address: string, target: TerminalTarget): TerminalConnection {
  return { id: hostId, name: containerTabName(target, hostName), protocol: hostId === LOCAL_CONTAINER_HOST ? 'cmd' : 'ssh', address, target };
}

/** Tab for the container view of an SSH connection or of this computer (`hostId` = LOCAL_CONTAINER_HOST). */
export function containerViewConnection(hostId: string, hostName: string, address: string, runtime?: ContainerRuntime): TerminalConnection {
  return { id: hostId, name: containerViewTabName(hostName, runtime), protocol: hostId === LOCAL_CONTAINER_HOST ? 'cmd' : 'ssh', address, view: 'containers', ...(runtime ? { runtime } : {}) };
}

/** Tab for a pod's logs, previous logs or shell; the cluster name keeps it apart from other clusters. */
export function kubeTabName(target: KubeTerminalTarget, clusterName: string): string {
  const name = target.mode === 'logs' ? t('terminal:tabs.logs', { label: target.pod })
    : target.mode === 'previous' ? t('terminal:tabs.previousLogs', { label: target.pod }) : target.pod;
  return `${name} @ ${clusterName}`;
}

/**
 * Shell the assistant assumes. Container tabs run a POSIX shell inside the container,
 * also on this computer, where the tab keeps protocol 'cmd' for the local terminal plumbing.
 */
export function shellOf(tab: TerminalTab | undefined): AiTerminalContext['shell'] | null {
  if (!tab || tab.connection.view === 'files' || tab.connection.view === 'containers' || tab.connection.view === 'welcome') return null;
  if (tab.connection.kube) return tab.connection.kube.mode === 'shell' ? 'ssh' : null;
  if (tab.connection.target) return 'ssh';
  const { protocol } = tab.connection;
  return protocol === 'ssh' || protocol === 'powershell' || (protocol === 'cmd' || protocol === 'bash' || protocol === 'zsh' || protocol === 'fish') ? protocol : null;
}

const kubeKey = (kube: KubeTerminalTarget | undefined): string => kube ? [kube.namespace, kube.pod, kube.container, kube.mode, kube.format ?? ''].join('\n') : '';

export function sameTarget(a: TerminalConnection, b: TerminalConnection): boolean {
  return a.id === b.id && a.view === b.view && (a.runtime ?? '') === (b.runtime ?? '') && (a.target ? targetKey(a.target) : '') === (b.target ? targetKey(b.target) : '')
    && kubeKey(a.kube) === kubeKey(b.kube);
}

/** Open view of the same host and runtime: the active tab first, else the first match; undefined when none. */
export function reusableTab(tabs: readonly TerminalTab[], activeTabId: string | null, connection: TerminalConnection): TerminalTab | undefined {
  const matches = tabs.filter(tab => sameTarget(tab.connection, connection));
  return matches.find(tab => tab.id === activeTabId) ?? matches[0];
}
export type ContainerViewPlan = { kind: 'focus'; tabId: string } | { kind: 'limit' } | { kind: 'open' };
/** reuse → focus an open tab before the session limit applies; then MAX_SSH_SESSIONS; then open. */
export function planContainerView(tabs: readonly TerminalTab[], activeTabId: string | null, connection: TerminalConnection, reuse: boolean): ContainerViewPlan {
  if (reuse) {
    const open = reusableTab(tabs, activeTabId, connection);
    if (open) return { kind: 'focus', tabId: open.id };
  }
  return tabs.length >= MAX_SSH_SESSIONS ? { kind: 'limit' } : { kind: 'open' };
}

export type ConnectionState = 'changed' | 'held' | 'removed';
export interface TerminalTab {
  id: string;
  connection: TerminalConnection;
  ordinal: number;
  status: SshStatus;
  adopt?: AdoptedSession;
  /** Cluster tab view to save with a workspace; set from the live view or restored from one. */
  kubeView?: KubeViewSnapshot;
  /** Session of the terminal a file tab was opened from; used once at the first connect. Never saved, never transferred. */
  cwdFrom?: string;
  /** Set when a sync changed, deleted or newly disabled the connection; cleared when the session reconnects. */
  connectionState?: ConnectionState;
}
export interface TerminalTabsState { tabs: TerminalTab[]; activeTabId: string | null }
export const emptyTerminalTabs: TerminalTabsState = { tabs: [], activeTabId: null };
export type TerminalTabsAction =
  | { type: 'open'; id: string; connection: TerminalConnection; cwdFrom?: string }
  | { type: 'adopt'; id: string; connection: TerminalConnection; status: SshStatus; adopt: AdoptedSession }
  | { type: 'select'; id: string | null }
  | { type: 'status'; id: string; status: SshStatus }
  /** Blank title restores the default label. */
  | { type: 'rename'; id: string; title: string }
  | { type: 'close'; id: string }
  | { type: 'retainConnections'; connectionIds: string[] }
  /** Priority within one action: removed, then held, then changed; a later action overwrites. */
  | ({ type: 'markConnections' } & ConnectionDelta)
  | { type: 'reset' }
  | { type: 'restore'; tabs: TerminalTab[]; activeTabId: string | null };

/** Of the connections just released (disabled -> enabled), those with a held tab; only these turn into "changed". */
export function heldReleased(tabs: readonly TerminalTab[], releasedIds: readonly string[]): string[] {
  return releasedIds.filter(id => tabs.some(tab => tab.connection.id === id && tab.connectionState === 'held'));
}

export function isRunning(tab: TerminalTab): boolean {
  return tab.status === 'connecting' || tab.status === 'connected';
}

export function terminalTabsReducer(state: TerminalTabsState, action: TerminalTabsAction): TerminalTabsState {
  switch (action.type) {
    case 'open': {
      if (state.tabs.length >= MAX_SSH_SESSIONS || state.tabs.some(tab => tab.id === action.id)) return state;
      const { id, name, protocol, address, view, runtime, target, kube } = action.connection;
      const ordinal = Math.max(0, ...state.tabs.filter(tab => sameTarget(tab.connection, action.connection)).map(tab => tab.ordinal)) + 1;
      return { tabs: [...state.tabs, { id: action.id, connection: { id, name, protocol, address, ...(view ? { view } : {}), ...(runtime ? { runtime } : {}), ...(target ? { target } : {}), ...(kube ? { kube } : {}) }, ordinal, status: view === 'welcome' ? 'closed' : 'connecting', ...(action.cwdFrom ? { cwdFrom: action.cwdFrom } : {}) }], activeTabId: action.id };
    }
    case 'adopt': {
      if (state.tabs.some(tab => tab.id === action.id)) return state;
      const { id, name, protocol, address, view, runtime, target, kube, title } = action.connection;
      const ordinal = Math.max(0, ...state.tabs.filter(tab => sameTarget(tab.connection, action.connection)).map(tab => tab.ordinal)) + 1;
      return { tabs: [...state.tabs, { id: action.id, connection: { id, name, protocol, address, ...(view ? { view } : {}), ...(runtime ? { runtime } : {}), ...(target ? { target } : {}), ...(kube ? { kube } : {}), ...(title ? { title } : {}) }, ordinal, status: action.status, adopt: action.adopt }], activeTabId: action.id };
    }
    case 'select':
      return action.id === null || state.tabs.some(tab => tab.id === action.id) ? { ...state, activeTabId: action.id } : state;
    case 'status':
      return state.tabs.some(tab => tab.id === action.id)
        ? { ...state, tabs: state.tabs.map(tab => {
          if (tab.id !== action.id) return tab;
          const { connectionState: _cleared, ...rest } = tab;
          return action.status === 'connecting' ? { ...rest, status: action.status } : { ...tab, status: action.status };
        }) } : state;
    case 'rename': {
      const title = action.title.trim();
      return state.tabs.some(tab => tab.id === action.id)
        ? { ...state, tabs: state.tabs.map(tab => {
          if (tab.id !== action.id) return tab;
          const { title: _old, ...connection } = tab.connection;
          return { ...tab, connection: title ? { ...connection, title } : connection };
        }) } : state;
    }
    case 'close': {
      const index = state.tabs.findIndex(tab => tab.id === action.id);
      if (index < 0) return state;
      const tabs = state.tabs.filter(tab => tab.id !== action.id);
      return { tabs, activeTabId: state.activeTabId === action.id ? tabs[Math.min(index, tabs.length - 1)]?.id ?? null : state.activeTabId };
    }
    case 'retainConnections': {
      const ids = new Set(action.connectionIds);
      const tabs = state.tabs.filter(tab => tab.connection.id === LOCAL_CONTAINER_HOST || tab.connection.view === 'welcome' || ids.has(tab.connection.id));
      return tabs.length === state.tabs.length ? state : { tabs,
        activeTabId: state.activeTabId === null || tabs.some(tab => tab.id === state.activeTabId) ? state.activeTabId : tabs[0]?.id ?? null };
    }
    case 'markConnections': {
      const stateOf = (id: string): ConnectionState | undefined =>
        action.removed.includes(id) ? 'removed' : action.held.includes(id) ? 'held' : action.changed.includes(id) ? 'changed' : undefined;
      let touched = false;
      const tabs = state.tabs.map(tab => {
        if (tab.connection.id === LOCAL_CONTAINER_HOST || tab.connection.view === 'welcome') return tab;
        const next = stateOf(tab.connection.id);
        if (next === undefined || tab.connectionState === next) return tab;
        touched = true;
        return { ...tab, connectionState: next };
      });
      return touched ? { ...state, tabs } : state;
    }
    case 'reset': return emptyTerminalTabs;
    case 'restore': return { tabs: action.tabs, activeTabId: action.activeTabId };
  }
}

export function tabLabel(tab: TerminalTab, tabs: TerminalTab[]): string {
  if (tab.connection.title) return tab.connection.title;
  return tabs.filter(other => sameTarget(other.connection, tab.connection)).length > 1 || tab.ordinal > 1
    ? `${tab.connection.name} (${tab.ordinal})` : tab.connection.name;
}
