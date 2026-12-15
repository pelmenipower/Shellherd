import type { ConnectionProtocol } from '../../shared/vault/types';
import type { ConnectionFields } from './connection-form';

export const EDITOR_TABS = ['connection', 'session', 'forwards', 'cluster', 'general'] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

/** Tabs the connection editor shows for this protocol, in EDITOR_TABS order. */
export function editorTabs(protocol: ConnectionProtocol): readonly EditorTab[] {
  switch (protocol) {
    case 'ssh': return ['connection', 'session', 'forwards', 'general'];
    case 'sftp': return ['connection', 'session', 'general'];
    case 'kubernetes': return ['connection', 'cluster', 'general'];
    default: return ['connection', 'general'];
  }
}

/** Tab of every form field; null = above the tabs (name) or not editable (disabled). */
export const FIELD_TABS: { readonly [K in keyof ConnectionFields]: EditorTab | null } = {
  name: null, disabled: null,
  host: 'connection', port: 'connection', username: 'connection', method: 'connection', password: 'connection',
  keyPath: 'connection', passphrase: 'connection', domain: 'connection', clipboard: 'connection',
  workingDirectory: 'connection', tool: 'connection', command: 'connection', jumpHost: 'connection',
  accessHosts: 'connection', kubeconfigSource: 'connection', kubeconfigPath: 'connection',
  kubeconfigText: 'connection', execConsent: 'connection', context: 'connection',
  containerSudo: 'session', loginSudo: 'session', loginCommands: 'session', idleMinutes: 'session',
  keepaliveSeconds: 'session', keepaliveCount: 'session', connectSeconds: 'session',
  forwards: 'forwards',
  namespace: 'cluster', production: 'cluster', readOnly: 'cluster', argoUrl: 'cluster', harborUrl: 'cluster',
  comment: 'general', tags: 'general', color: 'general', icon: 'general'
};

export function tabOfField(field: keyof ConnectionFields): EditorTab | null {
  return FIELD_TABS[field];
}

/** Tab to show for an error: the field's tab when the protocol offers it, else `current`. */
export function errorTab(protocol: ConnectionProtocol, current: EditorTab, field: keyof ConnectionFields | undefined): EditorTab {
  const tab = field ? FIELD_TABS[field] : null;
  return tab && editorTabs(protocol).includes(tab) ? tab : current;
}

/** Element id to focus for a field error. */
export function focusTargetId(prefix: string, field: keyof ConnectionFields, forwards: readonly { id: string }[]): string {
  if (field === 'forwards') return forwards.length ? `${prefix}-forward-${forwards[0].id}-listenPort` : `${prefix}-forwards-error`;
  if (field === 'accessHosts') return `${prefix}-add-host`;
  return `${prefix}-${field}`;
}

let remembered: EditorTab = 'connection';

/** Sets the remembered tab (module state, not saved). */
export function rememberEditorTab(tab: EditorTab): void {
  remembered = tab;
}

/** Creating: 'connection', and the memory is set to it. Else the remembered tab if offered, otherwise 'connection'. */
export function initialEditorTab(protocol: ConnectionProtocol, creating: boolean): EditorTab {
  if (creating) {
    remembered = 'connection';
    return 'connection';
  }
  return editorTabs(protocol).includes(remembered) ? remembered : 'connection';
}
