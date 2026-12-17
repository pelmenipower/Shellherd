// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VaultNode, VaultSettings } from '../../../shared/vault/types';
import { VaultTree } from './VaultTree';

const ssh = (id: string, name: string, extra: object = {}) => ({ id, type: 'connection', protocol: 'ssh', name, host: 'h', port: 22, username: 'u', ...extra }) as unknown as VaultNode;
const folder = (id: string, name: string, children: VaultNode[] = []) => ({ id, type: 'folder', name, children }) as unknown as VaultNode;
const noop = () => {};
const handlers = { onSelect: noop, onConnect: noop, onEdit: noop, onRename: async () => true, onOpenFiles: noop, onConnectAll: noop, onSetupCluster: noop, onOpenContainerView: noop, onToggleDisabled: noop, onDelete: noop };
const render = (nodes: VaultNode[], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(VaultTree, { nodes, selectedNodeId: null, disabled: false, ...handlers, ...extra } as never));
const rowOf = (markup: string): string => markup.match(/<div class="vault-tree-row[^"]*"[^>]*>(.*?)<\/div>/)![1];
const svgOf = (markup: string): string => markup.match(/<svg[^>]*data-icon[^>]*>/)![0];
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>/g)].map(m => m[0]);

describe('VaultTree row', () => {
  it('renders no row buttons on an SSH row, even selected and with a configured bar', () => {
    const settings = { treeActions: { ssh: { quick: ['connect', 'docker', 'edit'] } } } as unknown as VaultSettings;
    for (const markup of [render([ssh('a', 'web-01')]), render([ssh('a', 'web-01')], { selectedNodeId: 'a', settings })]) {
      expect(markup).not.toContain('tree-row-actions');
      expect(markup).not.toContain('aria-haspopup');
      expect(markup).not.toContain('Weitere Aktionen');
      const found = buttons(rowOf(markup));
      expect(found).toHaveLength(1);
      expect(found[0]).toContain('tree-node-button');
    }
  });
  it('has exactly the toggle and the name button on a folder row', () => {
    const found = buttons(rowOf(render([folder('f', 'Prod')])));
    expect(found).toHaveLength(2);
    expect(found[0]).toContain('tree-toggle');
    expect(found[1]).toContain('tree-node-button');
  });
  it('keeps the title of a disabled connection on the name button', () => {
    const [button] = buttons(rowOf(render([ssh('a', 'web-01', { disabled: true })])));
    expect(button).toMatch(/title="[^"]*deaktiviert[^"]*"/);
  });
  it('marks the name button with data-node-id', () => {
    expect(buttons(rowOf(render([ssh('a', 'web-01')])))[0]).toContain('data-node-id="a"');
  });
  it('keeps the old Enter tooltip text out of the row', () => {
    expect(render([ssh('a', 'web-01')])).not.toContain('verbinden (Enter)');
    expect(render([ssh('a', 'web-01')])).not.toContain('Verbinden (Enter)');
  });
  it('shows the chosen folder icon with its colour on the icon only', () => {
    const markup = render([{ ...folder('f', 'Prod'), icon: 'star', color: '#60a5fa' } as VaultNode]);
    expect(markup).toContain('data-icon="star"');
    expect(markup).toContain('style="color:#60a5fa"');
    expect(rowOf(markup).match(/<[^>]*style="color:#60a5fa"[^>]*>/g)).toHaveLength(1);
    expect(svgOf(markup)).toContain('style="color:#60a5fa"');
  });
  it('renders a default folder with the folder icon and no style', () => {
    const markup = render([folder('f', 'Prod')]);
    expect(markup).toContain('data-icon="folder"');
    expect(svgOf(markup)).not.toContain('style=');
  });
  it('ignores an invalid folder colour', () => {
    expect(svgOf(render([{ ...folder('f', 'Prod'), color: 'red' } as VaultNode]))).not.toContain('style=');
  });
  it('does not pass a folder colour on to a connection below it', () => {
    const markup = render([{ ...folder('f', 'Prod', [ssh('a', 'web-01')]), color: '#60a5fa' } as VaultNode]);
    expect(markup.match(/style="color:#60a5fa"/g)).toHaveLength(1);
  });
});
