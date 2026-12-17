// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../shared/vault/types';
import { WorkspaceManageDialog, type WorkspaceManageDialogProps } from './WorkspaceManageDialog';

const ws = (id: string, name: string): Workspace => ({ id, name, layout: { type: 'pane', connectionIds: ['c1'] } });
const base: WorkspaceManageDialogProps = {
  workspaces: [], activeId: null, busy: false,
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
    const row = markup.slice(markup.indexOf('<li'), markup.indexOf('</li>'));
    for (const button of row.match(/<button\b[^>]*>/g) ?? []) expect(button).toContain('disabled=""');
  });
});
