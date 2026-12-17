// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../shared/vault/types';
import { WorkspaceControls, type WorkspaceControlsProps } from './WorkspaceControls';

const ws = (id: string, name: string): Workspace => ({ id, name, layout: { type: 'pane', connectionIds: ['c1'] } });
const base: WorkspaceControlsProps = {
  workspaces: [], activeId: null, dirty: false, hasTabs: true, canSave: true, busy: false, nameRequest: 0,
  onSave: async () => true, onSaveNew: async () => ({ ok: true, id: 'x' }), onOpen: () => {}, onClose: () => {}, onManage: () => {},
};
const render = (props: Partial<WorkspaceControlsProps> = {}) => renderToStaticMarkup(createElement(WorkspaceControls, { ...base, ...props }));

describe('WorkspaceControls markup', () => {
  it('(a) without a workspace shows "Kein Workspace" on the summary and no save entry or select', () => {
    const markup = render();
    expect(markup).toContain('Kein Workspace');
    expect(markup).toMatch(/<summary[^>]*class="workspace-save"/);
    expect(markup).toContain('aria-haspopup="menu"');
    expect(markup).not.toContain('>Speichern<');
    expect(markup).not.toContain('<select');
  });
  it('(b) active and clean shows the name and no changed badge', () => {
    const markup = render({ workspaces: [ws('1', 'dev')], activeId: '1' });
    expect(markup).toContain('dev');
    expect(markup).not.toContain('geändert');
    expect(markup).toContain('>Speichern<');
  });
  it('(c) dirty shows the badge, but not without an active workspace', () => {
    expect(render({ workspaces: [ws('1', 'dev')], activeId: '1', dirty: true })).toContain('geändert');
    expect(render({ workspaces: [ws('1', 'dev')], dirty: true })).not.toContain('geändert');
  });
  it('(d) canSave=false disables both save entries with the reason', () => {
    const markup = render({ workspaces: [ws('1', 'dev')], activeId: '1', canSave: false });
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>[^]*?Als neuen Workspace speichern …[^]*?Öffne zuerst Verbindungen\./);
    expect(markup.match(/Öffne zuerst Verbindungen\./g)).toHaveLength(2);
  });
  it('(e) lists the others sorted, without the active one', () => {
    const markup = render({ workspaces: [ws('1', 'ws10'), ws('2', 'ws2'), ws('3', 'act')], activeId: '3' });
    const list = markup.slice(markup.indexOf('Wechseln zu'));
    expect(list.indexOf('ws2')).toBeGreaterThan(-1);
    expect(list.indexOf('ws2')).toBeLessThan(list.indexOf('ws10'));
    expect(list).not.toContain('>act<');
  });
  it('(f) marks duplicates', () => {
    const markup = render({ workspaces: [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')] });
    expect(markup.match(/workspace-badge-duplicate">doppelt</g)).toHaveLength(2);
  });
  it('(g) shows the empty hint with 0 workspaces only', () => {
    expect(render()).toContain('Noch kein Workspace.');
    expect(render({ workspaces: [ws('1', 'dev')] })).not.toContain('Noch kein Workspace.');
  });
  it('(h) the list is a menu and every command is a menuitem', () => {
    const markup = render({ workspaces: [ws('1', 'dev'), ws('2', 'prod')], activeId: '1' });
    expect(markup).toContain('role="menu"');
    const buttons = markup.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button).toContain('role="menuitem"');
  });
  it('disables manage without workspaces and everything while busy', () => {
    expect(render()).toMatch(/<button[^>]*disabled=""[^>]*>[^]*?Workspaces verwalten …/);
    const busy = render({ workspaces: [ws('1', 'dev'), ws('2', 'prod')], activeId: '1', busy: true });
    for (const button of busy.match(/<button\b[^>]*>/g) ?? []) expect(button).toContain('disabled=""');
  });
  it('shows the workspace colour dot in the summary and in the switch list', () => {
    const coloured = { ...ws('1', 'dev'), color: '#60a5fa' };
    const summary = (markup: string) => markup.match(/<summary[^]*?<\/summary>/)?.[0] ?? '';
    expect(summary(render({ workspaces: [coloured], activeId: '1' }))).toContain('style="color:#60a5fa"');
    expect(summary(render({ workspaces: [ws('1', 'dev')], activeId: '1' }))).not.toContain('workspace-dot');
    expect(summary(render())).not.toContain('workspace-dot');
    const markup = render({ workspaces: [{ ...ws('1', 'a'), color: '#60a5fa' }, ws('2', 'b')] });
    expect(markup.match(/class="workspace-dot"/g)).toHaveLength(1);
    expect(markup.match(/class="workspace-dot is-empty"/g)).toHaveLength(1);
    const names = markup.match(/<span class="workspace-menu-entry-name">[^]*?<\/span>[^]*?<\/span>/g) ?? [];
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('style="color:#60a5fa"');
    expect(names[1]).toContain('workspace-dot is-empty');
  });
  it('gives every switch entry its full name as a tooltip, so truncated names stay readable', () => {
    const markup = render({ workspaces: [ws('1', 'ws-legacy'), ws('2', 'WS-LEGACY')] });
    expect(markup).toContain('title="ws-legacy"');
    expect(markup).toContain('title="WS-LEGACY"');
  });
});
