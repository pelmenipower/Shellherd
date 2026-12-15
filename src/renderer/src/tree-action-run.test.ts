import { describe, expect, it, vi } from 'vitest';
import type { ConnectionNode, FolderNode, KubernetesConnectionNode, SshConnectionNode, VaultNode } from '../../shared/vault/types';
import type { HostDiscovery } from './container-tree';
import { TREE_ACTION_IDS, treeBlockedText } from './tree-actions';
import type { TreeActionContext, TreeActionId } from './tree-actions';
import { ignoreRepeatClick, runTreeAction } from './tree-action-run';
import type { TreeActionRunHandlers } from './tree-action-run';
import { disabledNotice, disabledTitle } from './vault-notices';

const base = { type: 'connection' as const, tags: [] };
const ssh = (id: string, extra: Partial<SshConnectionNode> = {}): SshConnectionNode =>
  ({ ...base, id, name: id, protocol: 'ssh', host: id, port: 22, authentication: { method: 'agent' }, ...extra });
const kube = (id: string, accessHosts: string[], extra: Partial<KubernetesConnectionNode> = {}): KubernetesConnectionNode =>
  ({ ...base, id, name: id, protocol: 'kubernetes', accessHosts, kubeconfig: { source: 'auto' }, production: false, readOnly: false, ...extra });
const rdp = (id: string): ConnectionNode => ({ ...base, id, name: id, protocol: 'rdp', host: id, port: 3389, rdp: { clipboard: true } });
const folder = (id: string, children: VaultNode[] = []): FolderNode => ({ id, type: 'folder', name: id, children });

const ctx = (over: Partial<TreeActionContext> = {}): TreeActionContext =>
  ({ nodes: [], discovery: undefined, containers: true, searching: false, wired: new Set<TreeActionId>(TREE_ACTION_IDS), ...over });
const ready = (runtimes: ('docker' | 'podman' | 'proxmox')[]): HostDiscovery =>
  ({ status: 'ready', result: { runtimes, items: [], problems: {} }, busy: [] });

const handlers = () => ({
  busy: false as boolean,
  onConnect: vi.fn(), onOpenFiles: vi.fn(), onEdit: vi.fn(), beginRename: vi.fn(), onOpenView: vi.fn(), onOpenContainerView: vi.fn(),
  runtimes: vi.fn(), onSetupCluster: vi.fn(), onConnectAll: vi.fn(), toggleFolder: vi.fn(), toggleHost: vi.fn(), notify: vi.fn(),
} satisfies TreeActionRunHandlers);
const calls = (h: ReturnType<typeof handlers>): number => Object.values(h).reduce((sum, fn) => sum + (typeof fn === 'function' ? fn.mock.calls.length : 0), 0);

describe('runTreeAction', () => {
  it('passes the id of the clicked row, not of any selection', () => {
    const a = ssh('a');
    const b = ssh('b');
    const nodes = [a, b];
    const h = handlers();
    const run = (id: TreeActionId, node: VaultNode = b) => runTreeAction(node, id, ctx({ nodes, discovery: ready(['docker', 'podman']) }), h);
    run('connect'); run('files'); run('edit'); run('rename'); run('containers'); run('setupCluster'); run('runtimes'); run('toggle');
    run('docker'); run('podman');
    run('connectAll', folder('f'));
    expect(h.onConnect).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.onOpenFiles).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.onEdit).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.beginRename).toHaveBeenCalledExactlyOnceWith(b);
    expect(h.onOpenContainerView).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.onSetupCluster).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.runtimes).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.toggleHost).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.onOpenView.mock.calls).toEqual([['b', 'docker'], ['b', 'podman']]);
    expect(h.onConnectAll).toHaveBeenCalledExactlyOnceWith('f');
    expect(h.notify).not.toHaveBeenCalled();
  });
  it('toggles a folder through toggleFolder', () => {
    const h = handlers();
    runTreeAction(folder('f'), 'toggle', ctx(), h);
    expect(h.toggleFolder).toHaveBeenCalledExactlyOnceWith('f');
    expect(h.toggleHost).not.toHaveBeenCalled();
  });
  it('does nothing and says nothing while busy', () => {
    const h = { ...handlers(), busy: true };
    runTreeAction(ssh('a', { disabled: true }), 'connect', ctx(), h);
    runTreeAction(ssh('a'), 'connect', ctx(), h);
    expect(calls(h)).toBe(0);
  });
  it('announces a disabled connection and runs no handler', () => {
    const node = ssh('a', { disabled: true });
    for (const id of ['connect', 'files', 'docker'] as const) {
      const h = handlers();
      runTreeAction(node, id, ctx({ discovery: ready(['docker']) }), h);
      expect(h.notify).toHaveBeenCalledExactlyOnceWith(disabledTitle(), disabledNotice(node));
      expect(calls(h)).toBe(1);
    }
  });
  it('announces a missing runtime or a failed detection instead of opening the view', () => {
    const node = ssh('a');
    const none = handlers();
    runTreeAction(node, 'docker', ctx({ discovery: ready([]) }), none);
    expect(none.notify).toHaveBeenCalledExactlyOnceWith(treeBlockedText('noDocker'));
    expect(none.onOpenView).not.toHaveBeenCalled();
    const failed = handlers();
    runTreeAction(node, 'podman', ctx({ discovery: { status: 'error', message: 'x' } }), failed);
    expect(failed.notify).toHaveBeenCalledExactlyOnceWith(treeBlockedText('discoveryFailed'));
    expect(failed.onOpenView).not.toHaveBeenCalled();
  });
  it('ignores hidden actions such as SFTP on an RDP connection', () => {
    const h = handlers();
    runTreeAction(rdp('r'), 'files', ctx(), h);
    expect(calls(h)).toBe(0);
  });
  it('opens files without reuse', () => {
    const h = handlers();
    runTreeAction(ssh('a'), 'files', ctx(), h);
    expect(h.onOpenFiles.mock.calls).toEqual([['a']]);
  });
  it('opens the linked cluster and the first active access host', () => {
    const host = ssh('h');
    const cluster = kube('k', ['h']);
    const nodes = [host, cluster];
    const viaCluster = handlers();
    runTreeAction(host, 'cluster', ctx({ nodes }), viaCluster);
    expect(viaCluster.onConnect).toHaveBeenCalledExactlyOnceWith('k');
    const noCluster = handlers();
    runTreeAction(ssh('x'), 'cluster', ctx({ nodes }), noCluster);
    expect(noCluster.onConnect).not.toHaveBeenCalled();
    expect(noCluster.notify).toHaveBeenCalledExactlyOnceWith(treeBlockedText('noCluster'));
    const viaHost = handlers();
    runTreeAction(cluster, 'accessHost', ctx({ nodes }), viaHost);
    expect(viaHost.onConnect).toHaveBeenCalledExactlyOnceWith('h');
  });
  it('runs nothing for none', () => {
    const h = handlers();
    runTreeAction(ssh('a'), 'none', ctx(), h);
    expect(calls(h)).toBe(0);
  });
});

describe('ignoreRepeatClick', () => {
  it('runs for detail 0 and 1 and ignores the repeat clicks of a double-click', () => {
    const run = vi.fn();
    ignoreRepeatClick({ detail: 0 }, run);
    ignoreRepeatClick({ detail: 1 }, run);
    expect(run).toHaveBeenCalledTimes(2);
    ignoreRepeatClick({ detail: 2 }, run);
    ignoreRepeatClick({ detail: 3 }, run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
