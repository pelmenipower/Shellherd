import { describe, expect, it } from 'vitest';
import { EMPTY_DELTA, connectionDelta, connectionTarget } from './connection-delta';
import type { ConnectionNode, FolderNode, SshConnectionNode, Vault, VaultNode } from './types';

const ssh = (id: string, extra: Partial<SshConnectionNode> = {}): SshConnectionNode => ({
  id, type: 'connection', protocol: 'ssh', name: id, tags: [], host: `${id}.example.test`, port: 22, username: 'user',
  authentication: { method: 'password', password: 'synthetic-secret' }, ...extra,
});
const kubeNode = (extra: Record<string, unknown> = {}): ConnectionNode => ({
  id: 'k', type: 'connection', protocol: 'kubernetes', name: 'k', tags: [], accessHosts: [], kubeconfig: { source: 'auto' }, production: false, readOnly: false, ...extra,
}) as ConnectionNode;
const folder = (id: string, children: VaultNode[]): FolderNode => ({ id, type: 'folder', name: id, children });
const vaultOf = (nodes: VaultNode[]): Vault => ({
  format: 'terminus-vault', version: 2, id: 'v', name: 'v', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  nodes, workspaces: [], settings: {} as Vault['settings'],
});
const delta = (before: VaultNode[], after: VaultNode[]) => connectionDelta(vaultOf(before), vaultOf(after));

describe('connectionDelta', () => {
  it('ignores metadata and folder moves', () => {
    const a = ssh('a');
    const b = ssh('b');
    expect(delta([a, b], [
      { ...a, name: 'renamed', comment: 'c', tags: ['x'], color: '#fff', icon: 'server' as never, timeouts: { idleMinutes: 5 } },
      b,
    ])).toEqual(EMPTY_DELTA);
    expect(delta([a, b], [folder('f', [a]), b])).toEqual(EMPTY_DELTA);
  });
  it('ignores argo and harbor addresses of clusters', () => {
    const kube = kubeNode();
    expect(delta([kube], [{ ...kube, argoUrl: 'https://argo.example.test', harborUrl: 'https://harbor.example.test' } as ConnectionNode])).toEqual(EMPTY_DELTA);
  });
  it('reports target and credential changes', () => {
    const a = ssh('a');
    const changes: Partial<SshConnectionNode>[] = [
      { host: 'other.example.test' }, { port: 2222 }, { username: 'other' },
      { authentication: { method: 'password', password: 'changed' } }, { authentication: { method: 'agent' } }, { jumpHost: 'j' },
      { disabled: true },
    ];
    for (const change of changes) expect(delta([a], [{ ...a, ...change }]).changed, JSON.stringify(change)).toEqual(['a']);
  });
  it('reports rdp domain, kubeconfig consent and aicli command', () => {
    const rdp: ConnectionNode = { id: 'r', type: 'connection', protocol: 'rdp', name: 'r', tags: [], host: 'h', port: 3389, rdp: { clipboard: true } };
    expect(delta([rdp], [{ ...rdp, rdp: { clipboard: true, domain: 'D' } }]).changed).toEqual(['r']);
    const kube = kubeNode({ kubeconfig: { source: 'inline', text: 't' } });
    expect(delta([kube], [kubeNode({ kubeconfig: { source: 'inline', text: 't', execConsent: 'cmd' } })]).changed).toEqual(['k']);
    const ai: ConnectionNode = { id: 'i', type: 'connection', protocol: 'aicli', name: 'i', tags: [], tool: 'custom', command: 'one' };
    expect(delta([ai], [{ ...ai, command: 'two' }]).changed).toEqual(['i']);
  });
  it('holds a connection newly disabled, as a subset of changed', () => {
    const a = ssh('a');
    expect(delta([a], [{ ...a, disabled: true }])).toEqual({ changed: ['a'], removed: [], held: ['a'] });
    expect(delta([{ ...a, disabled: true }], [{ ...a, disabled: true }])).toEqual(EMPTY_DELTA);
    expect(delta([{ ...a, disabled: true }], [a])).toEqual({ changed: ['a'], removed: [], held: [] });
  });
  it('reports deleted connections and connections that became folders', () => {
    const a = ssh('a');
    const b = ssh('b');
    expect(delta([a, b], [b])).toEqual({ changed: [], removed: ['a'], held: [] });
    expect(delta([a, b], [folder('a', []), b])).toEqual({ changed: [], removed: ['a'], held: [] });
  });
  it('does not report new connections', () => {
    expect(delta([], [ssh('a')])).toEqual(EMPTY_DELTA);
  });
  it('marks one level of dependents of a changed jump host or access host', () => {
    const jump = ssh('jump');
    const x = ssh('x', { jumpHost: 'jump' });
    const kube = kubeNode({ accessHosts: ['jump'] });
    const other = ssh('other');
    expect(delta([jump, x, kube, other], [{ ...jump, host: 'new.example.test' }, x, kube, other]).changed).toEqual(['jump', 'k', 'x']);
  });
  it('sorts ids ascending', () => {
    const nodes = ['c', 'a', 'b'].map(id => ssh(id));
    expect(delta(nodes, nodes.map(node => ({ ...node, port: 2200 }))).changed).toEqual(['a', 'b', 'c']);
  });
});

describe('connectionTarget', () => {
  it('stays equal for password and name changes', () => {
    const a = ssh('a');
    expect(connectionTarget({ ...a, name: 'other', authentication: { method: 'password', password: 'changed' } })).toBe(connectionTarget(a));
  });
  it('changes with host and authentication method', () => {
    const a = ssh('a');
    expect(connectionTarget({ ...a, host: 'other.example.test' })).not.toBe(connectionTarget(a));
    expect(connectionTarget({ ...a, authentication: { method: 'agent' } })).not.toBe(connectionTarget(a));
  });
  it('ignores local fields, disabled and the kubeconfig path', () => {
    const a = ssh('a');
    expect(connectionTarget({ ...a, disabled: true, login: { commands: ['x'] }, forwards: [], timeouts: { idleMinutes: 1 } })).toBe(connectionTarget(a));
    expect(connectionTarget(kubeNode({ kubeconfig: { source: 'path', path: '/a' } }))).toBe(connectionTarget(kubeNode({ kubeconfig: { source: 'path', path: '/b' } })));
  });
  it('is independent of key order', () => {
    const a = ssh('a');
    const reordered = Object.fromEntries(Object.entries(a).reverse()) as unknown as ConnectionNode;
    expect(connectionTarget(reordered)).toBe(connectionTarget(a));
  });
});
