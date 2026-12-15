import { describe, expect, it } from 'vitest';
import type { ConnectionNode, FolderNode, KubernetesConnectionNode, SshConnectionNode, VaultNode, VaultSettings } from '../../shared/vault/types';
import type { HostDiscovery } from './container-tree';
import {
  DEFAULT_TREE_ACTIONS, TREE_ACTIONS, TREE_ACTION_GROUPS, TREE_ACTION_IDS, clusterTarget, clustersVia, effectiveTreeActions,
  treeActionGroup, treeActionLabel, treeActionState, treeActionsFor, treeBlockedText, visibleQuickActions, withTreeActions,
  type TreeActionContext, type TreeActionId,
} from './tree-actions';

const base = { type: 'connection' as const, tags: [] };
const ssh = (id: string, extra: Partial<SshConnectionNode> = {}): SshConnectionNode =>
  ({ ...base, id, name: id, protocol: 'ssh', host: id, port: 22, authentication: { method: 'agent' }, ...extra });
const kube = (id: string, accessHosts: string[], extra: Partial<KubernetesConnectionNode> = {}): KubernetesConnectionNode =>
  ({ ...base, id, name: id, protocol: 'kubernetes', accessHosts, kubeconfig: { source: 'auto' }, production: false, readOnly: false, ...extra });
const folder = (id: string, children: VaultNode[] = []): FolderNode => ({ id, type: 'folder', name: id, children });
const rdp = (id: string): ConnectionNode => ({ ...base, id, name: id, protocol: 'rdp', host: id, port: 3389, rdp: { clipboard: true } });

const ALL: TreeActionId[] = [...TREE_ACTION_IDS];
const ctx = (over: Partial<TreeActionContext> = {}): TreeActionContext =>
  ({ nodes: [], discovery: undefined, containers: true, searching: false, wired: new Set(ALL), ...over });
const ready = (runtimes: ('docker' | 'podman' | 'proxmox')[], refreshing?: boolean): HostDiscovery =>
  ({ status: 'ready', result: { runtimes, items: [], problems: {} }, busy: [], ...(refreshing ? { refreshing } : {}) });

describe('defaults and table', () => {
  it('has the default binding per group', () => {
    expect(DEFAULT_TREE_ACTIONS.ssh).toEqual({ doubleClick: 'connect', quick: ['connect', 'files', 'edit'] });
    for (const g of ['sftp', 'rdp', 'local', 'kubernetes'] as const) expect(DEFAULT_TREE_ACTIONS[g]).toEqual({ doubleClick: 'connect', quick: ['connect', 'edit'] });
    expect(DEFAULT_TREE_ACTIONS.folder).toEqual({ doubleClick: 'toggle', quick: ['edit', 'rename'] });
  });
  it('lists the ids per group in table order', () => {
    expect(treeActionsFor('rdp')).toEqual(['connect', 'edit', 'rename', 'none']);
    expect(treeActionsFor('folder')).toEqual(['edit', 'rename', 'connectAll', 'toggle', 'none']);
    expect(treeActionsFor('kubernetes')).toEqual(['connect', 'edit', 'rename', 'accessHost', 'none']);
    expect(treeActionsFor('ssh')).toEqual(['connect', 'files', 'edit', 'rename', 'docker', 'podman', 'cluster', 'containers', 'runtimes', 'setupCluster', 'toggle', 'none']);
  });
  it('flags rename as no double-click and none as no quick action', () => {
    expect(TREE_ACTIONS.rename.doubleClick).toBe(false);
    expect(TREE_ACTIONS.none.quick).toBe(false);
    expect(TREE_ACTIONS.none.doubleClick).toBe(true);
  });
  it('keeps the defaults inside the allowed sets', () => {
    for (const group of TREE_ACTION_GROUPS) {
      const { doubleClick, quick } = DEFAULT_TREE_ACTIONS[group];
      expect(treeActionsFor(group)).toContain(doubleClick);
      for (const id of quick) expect(TREE_ACTIONS[id].quick && treeActionsFor(group).includes(id)).toBe(true);
    }
  });
});

describe('treeActionGroup', () => {
  it('maps all protocols and folders', () => {
    expect(treeActionGroup(folder('f'))).toBe('folder');
    expect(treeActionGroup(ssh('a'))).toBe('ssh');
    expect(treeActionGroup(kube('k', []))).toBe('kubernetes');
    expect(treeActionGroup(rdp('r'))).toBe('rdp');
    expect(treeActionGroup({ ...ssh('s'), protocol: 'sftp' } as ConnectionNode)).toBe('sftp');
    for (const protocol of ['powershell', 'cmd', 'bash', 'zsh', 'fish'] as const) {
      expect(treeActionGroup({ ...base, id: 'l', name: 'l', protocol } as ConnectionNode)).toBe('local');
    }
    expect(treeActionGroup({ ...base, id: 'l', name: 'l', protocol: 'aicli', tool: 'claude' } as ConnectionNode)).toBe('local');
  });
});

describe('effectiveTreeActions', () => {
  const settings = (treeActions: VaultSettings['treeActions']): VaultSettings => ({ theme: 'dark', treeActions } as VaultSettings);
  it('returns the default without settings or binding', () => {
    expect(effectiveTreeActions(undefined, 'ssh')).toEqual(DEFAULT_TREE_ACTIONS.ssh);
    expect(effectiveTreeActions(settings(undefined), 'folder')).toEqual(DEFAULT_TREE_ACTIONS.folder);
    expect(effectiveTreeActions(settings({ ssh: {} }), 'ssh')).toEqual(DEFAULT_TREE_ACTIONS.ssh);
  });
  it('filters unknown, foreign, duplicate and non-quick ids', () => {
    const result = effectiveTreeActions(settings({ rdp: { quick: ['edit', 'bogus', 'files', 'none', 'edit', 'rename', 'connect'] } }), 'rdp');
    expect(result.quick).toEqual(['edit', 'rename', 'connect']);
  });
  it('falls back for invalid or rename double-click', () => {
    expect(effectiveTreeActions(settings({ ssh: { doubleClick: 'rename' } }), 'ssh').doubleClick).toBe('connect');
    expect(effectiveTreeActions(settings({ ssh: { doubleClick: 'nope' } }), 'ssh').doubleClick).toBe('connect');
    expect(effectiveTreeActions(settings({ rdp: { doubleClick: 'files' } }), 'rdp').doubleClick).toBe('connect');
    expect(effectiveTreeActions(settings({ folder: { doubleClick: 'files' } }), 'folder').doubleClick).toBe('toggle');
    expect(effectiveTreeActions(settings({ ssh: { doubleClick: 'files' } }), 'ssh').doubleClick).toBe('files');
    expect(effectiveTreeActions(settings({ ssh: { doubleClick: 'none' } }), 'ssh').doubleClick).toBe('none');
  });
  it('keeps an empty quick list empty', () => {
    expect(effectiveTreeActions(settings({ ssh: { quick: [] } }), 'ssh').quick).toEqual([]);
  });
});

describe('treeActionState', () => {
  const host = ssh('h');
  const off = ssh('h', { disabled: true });
  const state = (id: TreeActionId, node: VaultNode, over: Partial<TreeActionContext> = {}) => treeActionState(id, node, ctx(over));

  it('hides ids of another group', () => {
    expect(state('files', rdp('r'))).toEqual({ kind: 'hidden' });
    expect(state('connectAll', host)).toEqual({ kind: 'hidden' });
    expect(state('accessHost', host)).toEqual({ kind: 'hidden' });
  });
  it('hides ids whose handler is not wired, none needs no entry', () => {
    expect(state('files', host, { wired: new Set<TreeActionId>(['connect']) })).toEqual({ kind: 'hidden' });
    expect(state('none', host, { wired: new Set() })).toEqual({ kind: 'ready' });
  });
  it('blocks disabled connections', () => {
    for (const id of ['connect', 'files', 'containers', 'setupCluster', 'docker', 'podman', 'cluster', 'runtimes'] as const) {
      expect(state(id, off), id).toEqual({ kind: 'blocked', reason: 'disabled' });
    }
    expect(state('edit', off)).toEqual({ kind: 'ready' });
    expect(state('rename', off)).toEqual({ kind: 'ready' });
  });
  it('hides container entries without containers support', () => {
    for (const id of ['containers', 'docker', 'podman', 'runtimes', 'toggle'] as const) expect(state(id, host, { containers: false }), id).toEqual({ kind: 'hidden' });
  });
  it('docker and podman follow the discovery state', () => {
    expect(state('docker', host)).toEqual({ kind: 'ready' });
    expect(state('docker', host, { discovery: { status: 'loading' } })).toEqual({ kind: 'ready' });
    expect(state('docker', host, { discovery: ready(['docker']) })).toEqual({ kind: 'ready' });
    expect(state('docker', host, { discovery: ready(['docker'], true) })).toEqual({ kind: 'ready' });
    expect(state('docker', host, { discovery: ready(['podman']) })).toEqual({ kind: 'blocked', reason: 'noDocker' });
    expect(state('podman', host, { discovery: ready(['docker']) })).toEqual({ kind: 'blocked', reason: 'noPodman' });
    expect(state('podman', host, { discovery: ready(['podman']) })).toEqual({ kind: 'ready' });
    expect(state('docker', host, { discovery: { status: 'error', message: 'x' } })).toEqual({ kind: 'blocked', reason: 'discoveryFailed' });
    expect(state('podman', host, { discovery: { status: 'error', message: 'x' } })).toEqual({ kind: 'blocked', reason: 'discoveryFailed' });
  });
  it('cluster needs a linked cluster', () => {
    const k = kube('k', ['h']);
    expect(state('cluster', host)).toEqual({ kind: 'blocked', reason: 'noCluster' });
    expect(state('cluster', host, { nodes: [host, k] })).toEqual({ kind: 'ready' });
    expect(state('cluster', host, { nodes: [host, kube('k', ['h'], { disabled: true })] })).toEqual({ kind: 'ready' });
    expect(state('cluster', host, { nodes: [host, kube('k', [], { kubeconfig: { source: 'file', path: 'x' } })] })).toEqual({ kind: 'blocked', reason: 'noCluster' });
  });
  it('accessHost needs a direct-free cluster with an active host', () => {
    const nodes = [host, off, kube('k', ['h'])];
    expect(state('accessHost', kube('k', ['h']), { nodes })).toEqual({ kind: 'ready' });
    expect(state('accessHost', kube('k', ['x']), { nodes })).toEqual({ kind: 'blocked', reason: 'noAccessHost' });
    const direct = kube('d', [], { kubeconfig: { source: 'inline', text: 'x' } });
    expect(state('accessHost', direct, { nodes: [direct] })).toEqual({ kind: 'hidden' });
  });
  it('toggle hides during search and for unusable hosts', () => {
    expect(state('toggle', folder('f'))).toEqual({ kind: 'ready' });
    expect(state('toggle', folder('f'), { searching: true })).toEqual({ kind: 'hidden' });
    expect(state('toggle', host)).toEqual({ kind: 'ready' });
    expect(state('toggle', host, { searching: true })).toEqual({ kind: 'hidden' });
    expect(state('toggle', off)).toEqual({ kind: 'hidden' });
  });
  it('connectAll is ready for folders, edit/rename/none always ready', () => {
    expect(state('connectAll', folder('f'))).toEqual({ kind: 'ready' });
    expect(state('edit', folder('f'))).toEqual({ kind: 'ready' });
    expect(state('none', folder('f'))).toEqual({ kind: 'ready' });
  });
});

describe('visibleQuickActions', () => {
  const host = ssh('h');
  it('uses the effective list and limit', () => {
    expect(visibleQuickActions(host, undefined, ctx())).toEqual(['connect', 'files', 'edit']);
    expect(visibleQuickActions(host, undefined, ctx(), 2)).toEqual(['connect', 'files']);
  });
  it('skips hidden entries and moves up', () => {
    const wired = new Set<TreeActionId>(['connect', 'edit']);
    expect(visibleQuickActions(host, undefined, ctx({ wired }), 2)).toEqual(['connect', 'edit']);
  });
  it('keeps blocked entries', () => {
    const settings = { theme: 'dark', treeActions: { ssh: { quick: ['docker', 'edit'] } } } as unknown as VaultSettings;
    expect(visibleQuickActions(host, settings, ctx({ discovery: ready([]) }))).toEqual(['docker', 'edit']);
  });
  it('returns an empty list for quick: []', () => {
    const settings = { theme: 'dark', treeActions: { ssh: { quick: [] } } } as unknown as VaultSettings;
    expect(visibleQuickActions(host, settings, ctx())).toEqual([]);
  });
});

describe('clustersVia and clusterTarget', () => {
  const host = ssh('h');
  it('finds clusters in tree order and ignores direct kubeconfig', () => {
    const a = kube('a', ['h'], { disabled: true }), b = kube('b', ['h']), c = kube('c', ['x']);
    const direct = kube('d', ['h'], { kubeconfig: { source: 'file', path: 'x' } });
    const nodes: VaultNode[] = [folder('f', [a, c]), host, direct, b];
    expect(clustersVia(nodes, 'h').map(n => n.id)).toEqual(['a', 'b']);
    expect(clusterTarget(nodes, 'h')?.id).toBe('b');
    expect(clusterTarget([folder('f', [a])], 'h')?.id).toBe('a');
    expect(clusterTarget(nodes, 'zzz')).toBeNull();
  });
});

describe('withTreeActions', () => {
  const settings = { theme: 'dark' } as unknown as VaultSettings;
  it('stores a non-default value without mutating', () => {
    const frozen = Object.freeze({ ...settings });
    const next = withTreeActions(frozen, 'ssh', { doubleClick: 'files', quick: ['connect'] });
    expect(next.treeActions).toEqual({ ssh: { doubleClick: 'files', quick: ['connect'] } });
    expect(frozen.treeActions).toBeUndefined();
  });
  it('deletes a default group and an empty treeActions', () => {
    const stored = withTreeActions(settings, 'ssh', { doubleClick: 'files', quick: [] });
    const back = withTreeActions(stored, 'ssh', { doubleClick: 'connect', quick: ['connect', 'files', 'edit'] });
    expect('treeActions' in back).toBe(false);
  });
  it('keeps other groups when one returns to default', () => {
    let next = withTreeActions(settings, 'ssh', { doubleClick: 'files', quick: [] });
    next = withTreeActions(next, 'rdp', { doubleClick: 'none', quick: [] });
    next = withTreeActions(next, 'ssh', DEFAULT_TREE_ACTIONS.ssh);
    expect(next.treeActions).toEqual({ rdp: { doubleClick: 'none', quick: [] } });
  });
});

describe('labels', () => {
  it('labels connect per group', () => {
    expect(treeActionLabel('connect', 'ssh')).toBe('SSH verbinden');
    expect(treeActionLabel('connect', 'rdp')).toBe('Verbinden');
  });
  it('labels every id for every group it supports and every blocked reason', () => {
    for (const id of TREE_ACTION_IDS) for (const group of TREE_ACTION_GROUPS) if (treeActionsFor(group).includes(id)) expect(treeActionLabel(id, group).length).toBeGreaterThan(0);
    expect(treeActionLabel('edit', 'ssh')).toBe('Bearbeiten…');
    expect(treeActionLabel('files', 'ssh')).toBe('SFTP öffnen');
    for (const reason of ['disabled', 'noDocker', 'noPodman', 'discoveryFailed', 'noCluster', 'noAccessHost'] as const) {
      expect(treeBlockedText(reason).length).toBeGreaterThan(0);
    }
    expect(treeBlockedText('disabled')).toBe('deaktiviert');
  });
});
