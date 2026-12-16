import { beforeEach, describe, expect, it } from 'vitest';
import type { ConnectionProtocol } from '../../shared/vault/types';
import { fieldsFromConnection, type ConnectionFields } from './connection-form';
import { EDITOR_TABS, FIELD_TABS, editorTabs, errorTab, focusTargetId, initialEditorTab, rememberEditorTab, tabOfField, type EditorTab } from './editor-tabs';

const ALL: ConnectionProtocol[] = ['ssh', 'sftp', 'rdp', 'powershell', 'cmd', 'bash', 'zsh', 'fish', 'aicli', 'kubernetes'];

beforeEach(() => rememberEditorTab('connection'));

describe('editorTabs', () => {
  it('offers the tabs per protocol', () => {
    expect(editorTabs('ssh')).toEqual(['connection', 'session', 'forwards', 'general']);
    expect(editorTabs('sftp')).toEqual(['connection', 'session', 'general']);
    expect(editorTabs('kubernetes')).toEqual(['connection', 'cluster', 'general']);
    for (const p of ['rdp', 'powershell', 'cmd', 'bash', 'zsh', 'fish', 'aicli'] as const) expect(editorTabs(p)).toEqual(['connection', 'general']);
  });
});

describe('FIELD_TABS', () => {
  it('covers exactly the form fields', () => {
    expect(Object.keys(FIELD_TABS).sort()).toEqual(Object.keys(fieldsFromConnection('ssh')).sort());
    expect(Object.keys(FIELD_TABS)).toHaveLength(38);
  });
  it('maps fields to tabs', () => {
    expect(tabOfField('name')).toBeNull();
    expect(tabOfField('disabled')).toBeNull();
    expect(tabOfField('jumpHost')).toBe('connection');
    expect(tabOfField('loginCommands')).toBe('session');
    expect(tabOfField('forwards')).toBe('forwards');
    expect(tabOfField('argoUrl')).toBe('cluster');
    expect(tabOfField('icon')).toBe('general');
  });
  it('offers the tab of every field an error can name', () => {
    const table: [ConnectionProtocol[], (keyof ConnectionFields)[]][] = [
      [['ssh', 'sftp', 'rdp'], ['host', 'port']],
      [['ssh', 'sftp'], ['keyPath', 'jumpHost', 'idleMinutes', 'keepaliveSeconds', 'keepaliveCount', 'connectSeconds']],
      [['rdp'], ['domain']],
      [['aicli'], ['command']],
      [['ssh'], ['loginCommands', 'forwards']],
      [['kubernetes'], ['accessHosts', 'kubeconfigPath', 'kubeconfigText', 'namespace', 'argoUrl', 'harborUrl']],
      [ALL, ['color', 'icon']]
    ];
    for (const [protocols, fields] of table)
      for (const p of protocols) for (const f of fields) expect(editorTabs(p), `${p}/${f}`).toContain(tabOfField(f) as EditorTab);
  });
  it('only uses known tabs', () => {
    for (const tab of Object.values(FIELD_TABS)) if (tab) expect(EDITOR_TABS).toContain(tab);
  });
});

describe('errorTab', () => {
  it('falls back to the current tab when the protocol lacks the field tab', () => {
    expect(errorTab('rdp', 'connection', 'loginCommands')).toBe('connection');
    expect(errorTab('ssh', 'general', 'port')).toBe('connection');
    expect(errorTab('ssh', 'session', undefined)).toBe('session');
    expect(errorTab('ssh', 'session', 'name')).toBe('session');
  });
});

describe('focusTargetId', () => {
  it('names the element to focus', () => {
    expect(focusTargetId('p', 'forwards', [{ id: 'a' }])).toBe('p-forward-a-listenPort');
    expect(focusTargetId('p', 'forwards', [])).toBe('p-forwards-error');
    expect(focusTargetId('p', 'accessHosts', [])).toBe('p-add-host');
    expect(focusTargetId('p', 'keepaliveSeconds', [])).toBe('p-keepaliveSeconds');
  });
});

describe('tab memory', () => {
  it('restores the remembered tab without writing on fallback', () => {
    rememberEditorTab('forwards');
    expect(initialEditorTab('ssh', false)).toBe('forwards');
    expect(initialEditorTab('sftp', false)).toBe('connection');
    expect(initialEditorTab('ssh', false)).toBe('forwards');
  });
  it('resets the memory when creating', () => {
    rememberEditorTab('forwards');
    expect(initialEditorTab('ssh', true)).toBe('connection');
    expect(initialEditorTab('ssh', false)).toBe('connection');
  });
});
