import { describe, expect, it } from 'vitest';
import { WORKSPACE_CONNECTIONS_SHOWN, workspaceConnections } from './workspace-connections';
import type { VaultNode, Workspace, WorkspaceLayout } from './types';

const conn = (id: string, name = id) => ({ type: 'connection', id, name, protocol: 'ssh' }) as unknown as VaultNode;
const folder = (id: string, children: VaultNode[]) => ({ type: 'folder', id, name: id, children }) as unknown as VaultNode;
const pane = (...ids: string[]): WorkspaceLayout => ({ type: 'pane', connectionIds: ids });
const ws = (extra: Partial<Workspace> & { layout: WorkspaceLayout }) => extra;
const nodes = ['a', 'b', 'c', 'd', 'e'].map(id => conn(id));

describe('workspaceConnections', () => {
  it('walks split.first before split.second', () => {
    const layout: WorkspaceLayout = { type: 'split', direction: 'horizontal', ratio: 0.5, first: pane('a', 'b'), second: pane('c') };
    expect(workspaceConnections(ws({ layout }), nodes).map(e => e.id)).toEqual(['a', 'b', 'c']);
  });
  it('dedupes across views and ignores layout when views exist', () => {
    const views = [{ name: '1', layout: pane('a', 'b') }, { name: '2', layout: pane('b', 'c') }];
    expect(workspaceConnections(ws({ layout: pane('e'), views }), nodes).map(e => e.id)).toEqual(['a', 'b', 'c']);
  });
  it('includes windows after the main views', () => {
    const windows = [
      { bounds: { x: 0, y: 0, width: 1, height: 1 }, layout: pane('x'), views: [{ name: 'v', layout: pane('d') }] },
      { bounds: { x: 0, y: 0, width: 1, height: 1 }, layout: pane('e') }
    ];
    expect(workspaceConnections(ws({ layout: pane('a'), windows }), nodes).map(e => e.id)).toEqual(['a', 'd', 'e']);
  });
  it('resolves connections in nested folders', () => {
    const tree = [folder('f', [folder('g', [conn('deep', 'Tief')])])];
    expect(workspaceConnections(ws({ layout: pane('deep') }), tree)).toEqual([{ id: 'deep', name: 'Tief' }]);
  });
  it('marks missing ids and folder ids with name null', () => {
    const tree = [folder('f', []), conn('a')];
    expect(workspaceConnections(ws({ layout: pane('gone', 'f', 'gone2', 'gone') }), tree)).toEqual([
      { id: 'gone', name: null }, { id: 'f', name: null }, { id: 'gone2', name: null }
    ]);
  });
  it('skips local special tabs unless a connection has that id', () => {
    expect(workspaceConnections(ws({ layout: pane('welcome', 'local-containers', 'a') }), nodes).map(e => e.id)).toEqual(['a']);
    expect(workspaceConnections(ws({ layout: pane('welcome') }), [conn('welcome', 'W')])).toEqual([{ id: 'welcome', name: 'W' }]);
  });
  it('lists a host once for container tabs', () => {
    expect(workspaceConnections(ws({ layout: pane('a', 'a') }), nodes)).toHaveLength(1);
  });
  it('returns nothing for an empty pane', () => {
    expect(workspaceConnections(ws({ layout: pane() }), nodes)).toEqual([]);
  });
  it('keeps the name unchanged, even empty', () => {
    expect(workspaceConnections(ws({ layout: pane('a') }), [conn('a', '')])).toEqual([{ id: 'a', name: '' }]);
  });
  it('shows six names before "more"', () => {
    expect(WORKSPACE_CONNECTIONS_SHOWN).toBe(6);
  });
});
