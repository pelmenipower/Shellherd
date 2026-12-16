// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VaultNode } from '../../../shared/vault/types';
import { DeleteNodeDialog } from './DeleteNodeDialog';

const ssh = (id: string, name: string, jumpHost?: string) => ({ id, type: 'connection', protocol: 'ssh', name, host: 'h', port: 22, username: 'u', jumpHost }) as unknown as VaultNode;
const folder = { id: 'f', type: 'folder', name: 'Prod', children: [ssh('a', 'web-01')] } as unknown as VaultNode;
const render = (node: VaultNode, nodes: VaultNode[]) => renderToStaticMarkup(createElement(DeleteNodeDialog, { node, nodes, busy: false, onCancel: () => {}, onConfirm: () => {} }));

describe('DeleteNodeDialog', () => {
  it('asks to delete a folder with its whole content', () => {
    const markup = render(folder, [folder]);
    expect(markup).toContain('Ordner „Prod“ löschen?');
    expect(markup).toContain('gesamte Inhalt');
    expect(markup).toContain('danger-button');
  });
  it('asks to delete a connection and names the connections using it as jump host', () => {
    const jump = ssh('j', 'bastion');
    const nodes = [jump, ssh('b', 'db-01', 'j'), ssh('c', 'db-02', 'j')];
    expect(render(jump, nodes)).toContain('Verbindung „bastion“ löschen?');
    expect(render(jump, nodes)).toContain('Sprunghost für 2 Verbindungen');
    expect(render(ssh('c', 'db-02', 'j'), nodes)).not.toContain('Sprunghost');
  });
});
