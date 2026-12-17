// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VaultNode, Workspace } from '../../../shared/vault/types';
import { WorkspaceManageDialog, type WorkspaceManageDialogProps } from './WorkspaceManageDialog';

const ws = (id: string, name: string): Workspace => ({ id, name, layout: { type: 'pane', connectionIds: ['c1'] } });
const base: WorkspaceManageDialogProps = {
  workspaces: [], activeId: null, busy: false, nodes: [], onSetColor: async () => true,
  onOpen: () => {}, onRename: async () => true, onDuplicate: async () => true, onDelete: async () => true, onClose: () => {},
};
const render = (props: Partial<WorkspaceManageDialogProps> = {}) => renderToStaticMarkup(createElement(WorkspaceManageDialog, { ...base, ...props }));

describe('WorkspaceManageDialog markup', () => {
  it('renders sorted rows with the active badge', () => {
    const markup = render({ workspaces: [ws('1', 'ws10'), ws('2', 'ws2'), ws('3', 'act')], activeId: '3' });
    expect(markup).toContain('Workspaces verwalten');
    expect(markup.indexOf('>ws2<')).toBeLessThan(markup.indexOf('>ws10<'));
    expect(markup.match(/workspace-badge-active">aktiv</g)).toHaveLength(1);
    expect(markup).toContain('Duplizieren');
    expect(markup).toContain('Löschen …');
  });
  it('shows the duplicate hint and badges', () => {
    const markup = render({ workspaces: [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')] });
    expect(markup).toContain('2 Workspaces heißen „dev“');
    expect(markup.match(/workspace-badge-duplicate">doppelt</g)).toHaveLength(2);
  });
  it('shows the empty state', () => {
    const markup = render();
    expect(markup).toContain('Noch kein Workspace gespeichert.');
    expect(markup).not.toContain('<li');
  });
  it('disables all row buttons while busy', () => {
    const markup = render({ workspaces: [ws('1', 'dev')], busy: true });
    const row = markup.slice(markup.indexOf('<li'), markup.indexOf('</div></li>'));
    const buttons = row.match(/<button\b[^>]*>/g);
    expect(buttons?.length).toBeGreaterThanOrEqual(5);
    for (const button of buttons ?? []) if (!button.includes('class="link-button workspace-manage-more"')) expect(button).toContain('disabled=""');
    expect(row).toMatch(/<input type="color"[^>]*disabled=""/);
  });
});

const conn = (id: string): VaultNode => ({ id, name: id, type: 'connection' } as unknown as VaultNode);
const wsIds = (id: string, name: string, ids: string[]): Workspace => ({ id, name, layout: { type: 'pane', connectionIds: ids } });
const idsN = (n: number) => Array.from({ length: n }, (_, i) => `n${i}`);
const listOf = (markup: string) => {
  const start = markup.indexOf('<ul class="workspace-manage-connections"');
  return markup.slice(start, markup.indexOf('</ul>', start));
};

describe('WorkspaceManageDialog connections and colour', () => {
  it('lists connection names in layout order', () => {
    const markup = render({ workspaces: [wsIds('1', 'dev', ['a', 'b'])], nodes: [conn('a'), conn('b')] });
    expect(markup).toContain('<ul class="workspace-manage-connections"');
    expect(markup).toContain('<li>a</li><li>b</li>');
    expect(markup).toContain('aria-label="Verbindungen in „dev“"');
  });
  it('truncates beyond six names', () => {
    const at = (n: number) => render({ workspaces: [wsIds('1', 'dev', idsN(n))], nodes: idsN(n).map(conn) });
    const eight = at(8);
    expect(listOf(eight).match(/<li/g)).toHaveLength(6);
    expect(eight).toContain('+ 2 weitere');
    expect(eight).toMatch(/workspace-manage-more"[^>]*aria-expanded="false"/);
    expect(at(6)).not.toContain('workspace-manage-more');
    expect(at(7)).toContain('+ 1 weitere');
  });
  it('marks deleted connections', () => {
    expect(render({ workspaces: [wsIds('1', 'dev', ['gone'])] })).toContain('<li class="is-missing">gelöschte Verbindung</li>');
  });
  it('shows no list without entries', () => {
    expect(render({ workspaces: [wsIds('1', 'dev', [])] })).not.toContain('workspace-manage-connections');
  });
  it('renders the colour row', () => {
    const plain = render({ workspaces: [ws('1', 'dev')] });
    expect(plain).toContain('class="workspace-manage-color"');
    expect(plain).toContain('<input type="color"');
    expect(plain).toContain('aria-label="Farbe von „dev“"');
    expect(plain).toContain('title="Workspace-Farbe wählen"');
    expect(plain).toContain('value="#aeb3bc"');
    expect(plain).toContain('>Standard</span>');
    expect(render({ workspaces: [{ ...ws('1', 'dev'), color: '#60a5fa' }] })).toContain('value="#60a5fa"');
  });
  it('uses distinct colour ids without the workspace id', () => {
    const markup = render({ workspaces: [ws('secret-1', 'a'), ws('secret-2', 'b')] });
    expect(new Set(markup.match(/id="[^"]*-color"/g)).size).toBe(2);
    expect(markup).not.toContain('secret-');
  });
  it('keeps colour elements out of the actions', () => {
    const markup = render({ workspaces: [ws('1', 'dev')] });
    const row = markup.slice(markup.indexOf('<li'), markup.indexOf('</div></li>'));
    expect(row.slice(row.indexOf('workspace-manage-actions'))).not.toContain('type="color"');
  });
});
