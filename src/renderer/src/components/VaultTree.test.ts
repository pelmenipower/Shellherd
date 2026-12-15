// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VaultNode, VaultSettings } from '../../../shared/vault/types';
import { VaultTree } from './VaultTree';

const ssh = (id: string, name: string, extra: object = {}) => ({ id, type: 'connection', protocol: 'ssh', name, host: 'h', port: 22, username: 'u', ...extra }) as unknown as VaultNode;
const rdp = (id: string, name: string) => ({ id, type: 'connection', protocol: 'rdp', name, host: 'h', port: 3389, username: 'u' }) as unknown as VaultNode;
const folder = (id: string, name: string, children: VaultNode[] = []) => ({ id, type: 'folder', name, children }) as unknown as VaultNode;
const noop = () => {};
const handlers = { onSelect: noop, onConnect: noop, onEdit: noop, onRename: async () => true, onOpenFiles: noop, onConnectAll: noop, onSetupCluster: noop, onOpenContainerView: noop, onToggleDisabled: noop, onDelete: noop };
const render = (nodes: VaultNode[], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(VaultTree, { nodes, selectedNodeId: null, disabled: false, ...handlers, ...extra } as never));
const actionsOf = (markup: string): string[] => [...markup.matchAll(/<span class="tree-row-actions">(.*?)<\/span>/g)].map(m => m[1]);
const labels = (html: string): string[] => [...html.matchAll(/aria-label="([^"]*)"/g)].map(m => m[1]);

describe('VaultTree row actions', () => {
  it('shows the two default quick actions of an SSH row plus the fixed more button', () => {
    const [row] = actionsOf(render([ssh('a', 'web-01')], { selectedNodeId: 'a' }));
    expect(labels(row)).toEqual(['SSH verbinden: web-01', 'SFTP öffnen: web-01', 'Weitere Aktionen für web-01']);
    expect(row).toContain('aria-haspopup="menu"');
    expect(row).toContain('aria-expanded="false"');
  });
  it('shows Bearbeiten and Umbenennen on a folder row', () => {
    const [row] = actionsOf(render([folder('f', 'Prod')]));
    expect(labels(row)).toEqual(['Bearbeiten…: Prod', 'Umbenennen: Prod', 'Weitere Aktionen für Prod']);
  });
  it('marks the connect action of a disabled host aria-disabled with the reason in the tooltip', () => {
    const [row] = actionsOf(render([ssh('a', 'web-01', { disabled: true })]));
    expect(row).toContain('aria-disabled="true"');
    expect(row).toMatch(/title="SSH verbinden — [^"]+"/);
  });
  it('renders only the more button for an empty quick list', () => {
    const settings = { treeActions: { ssh: { quick: [] } } } as unknown as VaultSettings;
    const [row] = actionsOf(render([ssh('a', 'web-01')], { settings }));
    expect(labels(row)).toEqual(['Weitere Aktionen für web-01']);
  });
  it('does not render actions of another connection type (files on RDP)', () => {
    const settings = { treeActions: { rdp: { quick: ['files', 'connect'] } } } as unknown as VaultSettings;
    const [row] = actionsOf(render([rdp('r', 'win-01')], { settings }));
    expect(labels(row)).toEqual(['Verbinden: win-01', 'Weitere Aktionen für win-01']);
  });
  it('keeps the old Enter tooltip text out of the row', () => {
    expect(render([ssh('a', 'web-01')])).not.toContain('verbinden (Enter)');
    expect(render([ssh('a', 'web-01')])).not.toContain('Verbinden (Enter)');
  });
});
