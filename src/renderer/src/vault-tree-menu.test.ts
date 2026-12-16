import { describe, expect, it, vi } from 'vitest';
import type { ConnectionNode, FolderNode, KubernetesConnectionNode, SshConnectionNode, VaultNode, VaultSettings } from '../../shared/vault/types';
import type { ContextMenuEntry } from './components/ContextMenu';
import type { HostDiscovery } from './container-tree';
import { NEW_CONNECTION_KINDS } from '../../shared/vault/connections';
import { protocolLabel } from './connection-labels';
import { TREE_ACTION_IDS, treeActionLabel, type TreeActionId } from './tree-actions';
import { treeMenuFor, type TreeMenuContext, type TreeMenuHandlers } from './vault-tree-menu';

const base = { type: 'connection' as const, tags: [] };
const ssh = (id: string, extra: Partial<SshConnectionNode> = {}): SshConnectionNode =>
  ({ ...base, id, name: id, protocol: 'ssh', host: id, port: 22, authentication: { method: 'agent' }, ...extra });
const kube = (id: string, accessHosts: string[], extra: Partial<KubernetesConnectionNode> = {}): KubernetesConnectionNode =>
  ({ ...base, id, name: id, protocol: 'kubernetes', accessHosts, kubeconfig: { source: 'auto' }, production: false, readOnly: false, ...extra });
const folder = (id: string, children: VaultNode[] = []): FolderNode => ({ id, type: 'folder', name: id, children });
const rdp = (id: string): ConnectionNode => ({ ...base, id, name: id, protocol: 'rdp', host: id, port: 3389, rdp: { clipboard: true } });
const sftp = (id: string): ConnectionNode => ({ ...base, id, name: id, protocol: 'sftp', host: id, port: 22, authentication: { method: 'agent' } } as ConnectionNode);
const local = (id: string, protocol: 'powershell' | 'aicli'): ConnectionNode => ({ ...base, id, name: id, protocol } as ConnectionNode);
const direct = (id: string): KubernetesConnectionNode => kube(id, [], { kubeconfig: { source: 'file', path: '/k' } } as Partial<KubernetesConnectionNode>);

const ready = (runtimes: ('docker' | 'podman' | 'proxmox')[]): HostDiscovery =>
  ({ status: 'ready', result: { runtimes, items: [], problems: {} }, busy: [] });

const ctxFor = (node: VaultNode, over: Partial<TreeMenuContext> = {}): TreeMenuContext =>
  ({ nodes: [node], node, settings: undefined, discovery: undefined, containers: true, searching: false, wired: new Set<TreeActionId>(TREE_ACTION_IDS), ...over });
const handlersFor = (over: Partial<TreeMenuHandlers> = {}): TreeMenuHandlers =>
  ({ run: vi.fn(), openCluster: vi.fn(), toggleDisabled: vi.fn(), remove: vi.fn(), openSettings: vi.fn(), newIn: vi.fn(), ...over });
const withQuick = (group: 'ssh' | 'folder' | 'rdp', quick: string[], doubleClick = 'connect'): VaultSettings =>
  ({ treeActions: { [group]: { quick, doubleClick } } }) as unknown as VaultSettings;

type Item = Extract<ContextMenuEntry, { kind: 'item' }>;
const items = (entries: ContextMenuEntry[]): Item[] => entries.filter((e): e is Item => e.kind === 'item');
const labels = (entries: ContextMenuEntry[]) => items(entries).map(e => e.label);
const barItems = (entries: ContextMenuEntry[]) => entries.flatMap(e => (e.kind === 'bar' ? e.items : []));
const kinds = (entries: ContextMenuEntry[]) => entries.map(e => e.kind);
const find = (entries: ContextMenuEntry[], label: string) => items(entries).find(e => e.label === label);

const L = (id: TreeActionId, group: Parameters<typeof treeActionLabel>[1] = 'ssh') => treeActionLabel(id, group);

describe('structure', () => {
  const sshMenu = (over: Partial<TreeMenuContext> = {}, handlers = handlersFor()) => {
    const node = ssh('web-01');
    return treeMenuFor(ctxFor(node, over), handlers);
  };
  it('has no doubled, leading or trailing separators for every type', () => {
    const nodes: VaultNode[] = [ssh('a'), ssh('b', { disabled: true }), sftp('c'), rdp('d'), local('e', 'powershell'), local('f', 'aicli'), kube('g', []), direct('h'), folder('i')];
    for (const node of nodes) {
      for (const settings of [undefined, withQuick('ssh', []), { treeActions: { ssh: { quick: [] }, folder: { quick: [] }, rdp: { quick: [] } } } as unknown as VaultSettings]) {
        const entries = treeMenuFor(ctxFor(node, { settings, nodes }), handlersFor());
        const k = kinds(entries);
        expect(k[0]).toBe('title');
        expect(k.at(-1)).not.toBe('separator');
        k.forEach((kind, i) => { if (kind === 'separator') { expect(k[i - 1]).not.toBe('separator'); expect(k[i + 1]).toBeDefined(); } });
      }
    }
  });
  it('starts with title (name and protocol hint) and the default bar', () => {
    const entries = sshMenu();
    expect(entries[0]).toEqual({ kind: 'title', label: 'web-01', hint: 'SSH' });
    expect(entries[1].kind).toBe('bar');
    expect(barItems(entries).map(i => i.label)).toEqual([L('connect'), L('files'), L('edit')]);
  });
  it('orders ssh groups: open, services, host functions, management, settings, delete', () => {
    const entries = sshMenu({ discovery: ready(['docker']) });
    expect(labels(entries)).toEqual([
      L('docker'), L('runtimes'), L('containers'), L('setupCluster'), L('rename'), 'Deaktivieren', 'Einstellungen…', 'Löschen…',
    ]);
    expect(entries.some(e => e.kind === 'heading' && e.label === 'Erkannte Dienste')).toBe(true);
  });
  it('shows the open group when quick actions are removed', () => {
    const entries = sshMenu({ settings: withQuick('ssh', []) });
    expect(kinds(entries)).not.toContain('bar');
    expect(labels(entries)).toEqual([L('connect'), L('files'), L('runtimes'), L('containers'), L('setupCluster'), L('edit'), L('rename'), 'Deaktivieren', 'Einstellungen…', 'Löschen…']);
  });
  it('shows each action at most once (bar plus groups)', () => {
    for (const quick of [[], ['connect'], ['docker', 'podman', 'cluster', 'runtimes'], [...TREE_ACTION_IDS]]) {
      const node = ssh('web-01');
      const cluster = kube('k1', ['web-01']);
      const entries = treeMenuFor(ctxFor(node, { nodes: [node, cluster], settings: withQuick('ssh', quick), discovery: ready(['docker', 'podman']) }), handlersFor());
      const all = [...labels(entries), ...barItems(entries).map(i => i.label)];
      expect(new Set(all).size).toBe(all.length);
    }
  });
  it('omits create entries, FTP and new folder', () => {
    const node = ssh('web-01');
    for (const n of [node, folder('f'), rdp('r')]) {
      const all = labels(treeMenuFor(ctxFor(n), handlersFor()));
      for (const kind of NEW_CONNECTION_KINDS) expect(all).not.toContain(protocolLabel(kind.protocol));
      expect(all).not.toContain('FTP');
      expect(all).not.toContain('Neuer Ordner');
      expect(all).not.toContain('SSH');
    }
  });
});

describe('types', () => {
  it('sftp, rdp and local offer connect without ssh actions', () => {
    for (const [node, group] of [[sftp('s'), 'sftp'], [rdp('r'), 'rdp'], [local('l', 'powershell'), 'local'], [local('a', 'aicli'), 'local']] as const) {
      const entries = treeMenuFor(ctxFor(node), handlersFor());
      expect(barItems(entries).map(i => i.label)).toEqual([L('connect', group), L('edit', group)]);
      const all = [...labels(entries), ...barItems(entries).map(i => i.label)];
      for (const id of ['files', 'docker', 'podman', 'cluster', 'containers', 'runtimes', 'setupCluster', 'connectAll'] as const) expect(all).not.toContain(L(id));
      expect(all).toContain('Einstellungen…');
    }
  });
  it('rdp with files configured shows no files action', () => {
    const entries = treeMenuFor(ctxFor(rdp('r'), { settings: withQuick('rdp', ['files', 'connect']) }), handlersFor());
    expect(barItems(entries).map(i => i.label)).toEqual([L('connect', 'rdp')]);
  });
  it('kubernetes via host offers access host with its name; direct has none', () => {
    const host = ssh('jump');
    const via = kube('k', ['jump']);
    const entries = treeMenuFor(ctxFor(via, { nodes: [host, via], settings: { treeActions: { kubernetes: { quick: [] } } } as unknown as VaultSettings }), handlersFor());
    expect(labels(entries).slice(0, 2)).toEqual([L('connect', 'kubernetes'), L('accessHost')]);
    expect(find(entries, L('accessHost'))?.hint).toBe('jump');
    const none = treeMenuFor(ctxFor(kube('k2', []), { settings: { treeActions: { kubernetes: { quick: [] } } } as unknown as VaultSettings }), handlersFor());
    expect(find(none, L('accessHost'))).toMatchObject({ disabled: true, hint: 'Kein aktiver Zugangs-Host.' });
    const dir = treeMenuFor(ctxFor(direct('d'), { settings: { treeActions: { kubernetes: { quick: [] } } } as unknown as VaultSettings }), handlersFor());
    expect(labels(dir)).not.toContain(L('accessHost'));
  });
  it('folder: connect all, new in, management, settings, delete; no create list', () => {
    const f = folder('Staging');
    const entries = treeMenuFor(ctxFor(f), handlersFor());
    expect(entries[0]).toEqual({ kind: 'title', label: 'Staging', hint: 'Ordner' });
    expect(barItems(entries).map(i => i.label)).toEqual([L('edit', 'folder'), L('rename', 'folder')]);
    expect(labels(entries)).toEqual([L('connectAll'), 'Neu in „Staging“…', 'Einstellungen…', 'Löschen…']);
    expect(find(entries, L('connectAll'))?.hint).toBe('öffnet jede Verbindung als Tab');
  });
  it('"Neu in" only for folders with newIn', () => {
    expect(labels(treeMenuFor(ctxFor(folder('f')), handlersFor({ newIn: undefined })))).not.toContain('Neu in „f“…');
    expect(labels(treeMenuFor(ctxFor(ssh('h')), handlersFor())).some(l => l.startsWith('Neu in'))).toBe(false);
  });
});

describe('detected services', () => {
  const services = (discovery: HostDiscovery | undefined, extra: Partial<TreeMenuContext> = {}, node: VaultNode = ssh('web-01')) => {
    const entries = treeMenuFor(ctxFor(node, { discovery, ...extra }), handlersFor());
    return { entries, shown: entries.some(e => e.kind === 'heading') };
  };
  it('lists docker and podman only for ready with the runtime', () => {
    expect(labels(services(ready(['docker', 'podman'])).entries)).toEqual(expect.arrayContaining([L('docker'), L('podman')]));
    expect(labels(services(ready(['podman'])).entries)).not.toContain(L('docker'));
    for (const d of [undefined, { status: 'loading' } as HostDiscovery, { status: 'error', message: 'x' } as HostDiscovery, ready([])]) {
      const r = services(d);
      expect(r.shown).toBe(false);
      expect(labels(r.entries)).not.toContain(L('docker'));
    }
  });
  it('omits services already in the bar', () => {
    const r = services(ready(['docker', 'podman']), { settings: withQuick('ssh', ['docker']) });
    expect(labels(r.entries)).not.toContain(L('docker'));
    expect(barItems(r.entries).map(i => i.label)).toEqual([L('docker')]);
    expect(labels(r.entries)).toContain(L('podman'));
  });
  it('lists clusters via accessHosts and drops the cluster target when cluster is in the bar', () => {
    const host = ssh('web-01');
    const a = kube('prod', ['web-01']);
    const b = kube('stage', ['web-01'], { disabled: true });
    const other = kube('x', ['other']);
    const nodes = [host, a, b, other];
    const entries = treeMenuFor(ctxFor(host, { nodes }), handlersFor());
    expect(labels(entries)).toContain('Cluster „prod“ öffnen');
    expect(find(entries, 'Cluster „stage“ öffnen')).toMatchObject({ disabled: true, hint: 'deaktiviert' });
    expect(labels(entries)).not.toContain('Cluster „x“ öffnen');
    const barred = treeMenuFor(ctxFor(host, { nodes, settings: withQuick('ssh', ['cluster']) }), handlersFor());
    expect(labels(barred)).not.toContain('Cluster „prod“ öffnen');
    expect(labels(barred)).toContain('Cluster „stage“ öffnen');
  });
  it('opens the cluster through handlers.openCluster, not run', () => {
    const host = ssh('web-01');
    const handlers = handlersFor();
    const entries = treeMenuFor(ctxFor(host, { nodes: [host, kube('prod', ['web-01'])] }), handlers);
    find(entries, 'Cluster „prod“ öffnen')!.onSelect();
    expect(handlers.openCluster).toHaveBeenCalledWith('prod');
    expect(handlers.run).not.toHaveBeenCalled();
  });
});

describe('disabled host', () => {
  it('has no service group, offers enable and blocks connect with a hint', () => {
    const host = ssh('web-01', { disabled: true });
    const entries = treeMenuFor(ctxFor(host, { nodes: [host, kube('k', ['web-01'])], discovery: ready(['docker']), settings: withQuick('ssh', []) }), handlersFor());
    expect(entries.some(e => e.kind === 'heading')).toBe(false);
    expect(labels(entries)).not.toContain(L('docker'));
    expect(labels(entries).some(l => l.startsWith('Cluster'))).toBe(false);
    expect(labels(entries)).toContain('Aktivieren');
    expect(find(entries, 'Aktivieren')?.hint).toBeUndefined();
    expect(find(entries, L('connect'))).toMatchObject({ disabled: true, hint: 'deaktiviert' });
  });
  it('shows blocked bar items with the reason', () => {
    const host = ssh('web-01', { disabled: true });
    const entries = treeMenuFor(ctxFor(host), handlersFor());
    expect(barItems(entries)[0].blocked).toBe('deaktiviert');
    expect(barItems(entries)[2].blocked).toBeUndefined();
  });
  it('shows disable hint on enabled connections', () => {
    expect(find(treeMenuFor(ctxFor(ssh('h')), handlersFor()), 'Deaktivieren')?.hint).toBe('ausgrauen, nicht mehr öffnen');
  });
});

describe('hints', () => {
  it('connect carries the double-click hint when it is the double-click, else Enter', () => {
    const settings = withQuick('ssh', [], 'connect');
    expect(find(treeMenuFor(ctxFor(ssh('h'), { settings }), handlersFor()), L('connect'))?.hint).toBe('Doppelklick · Enter');
    const files = withQuick('ssh', [], 'files');
    const entries = treeMenuFor(ctxFor(ssh('h'), { settings: files }), handlersFor());
    expect(find(entries, L('connect'))?.hint).toBe('Enter');
    expect(find(entries, L('files'))?.hint).toBe('Doppelklick');
  });
  it('blocked reason wins over the double-click hint; rename keeps F2', () => {
    const host = ssh('h', { disabled: true });
    const entries = treeMenuFor(ctxFor(host, { settings: withQuick('ssh', [], 'connect') }), handlersFor());
    expect(find(entries, L('connect'))?.hint).toBe('deaktiviert');
    expect(find(entries, L('rename'))?.hint).toBe('F2');
  });
  it('delete carries Entf', () => {
    expect(find(treeMenuFor(ctxFor(ssh('h')), handlersFor()), 'Löschen…')?.hint).toBe('Entf');
  });
});

describe('handlers', () => {
  it('passes the id to run for bar and group entries', () => {
    const handlers = handlersFor();
    const entries = treeMenuFor(ctxFor(ssh('h'), { settings: withQuick('ssh', ['connect']) }), handlers);
    barItems(entries)[0].onSelect();
    find(entries, L('files'))!.onSelect();
    find(entries, L('rename'))!.onSelect();
    expect(vi.mocked(handlers.run).mock.calls.map(c => c[0])).toEqual(['connect', 'files', 'rename']);
  });
  it('wires toggle, settings and delete; disables without handlers', () => {
    const handlers = handlersFor();
    const entries = treeMenuFor(ctxFor(ssh('h')), handlers);
    find(entries, 'Deaktivieren')!.onSelect();
    find(entries, 'Einstellungen…')!.onSelect();
    find(entries, 'Löschen…')!.onSelect();
    expect(handlers.toggleDisabled).toHaveBeenCalled();
    expect(handlers.openSettings).toHaveBeenCalledWith('ssh');
    expect(handlers.remove).toHaveBeenCalled();
    const bare = treeMenuFor(ctxFor(ssh('h')), { run: vi.fn(), openCluster: vi.fn() });
    expect(find(bare, 'Deaktivieren')?.disabled).toBe(true);
    expect(find(bare, 'Löschen…')?.disabled).toBe(true);
    expect(labels(bare)).not.toContain('Einstellungen…');
  });
  it('never calls a handler while building the menu', () => {
    const handlers = handlersFor();
    treeMenuFor(ctxFor(ssh('h')), handlers);
    treeMenuFor(ctxFor(folder('f')), handlers);
    for (const fn of Object.values(handlers)) expect(fn).not.toHaveBeenCalled();
  });
  it('hides unwired actions', () => {
    const wired = new Set<TreeActionId>(['connect', 'edit']);
    const entries = treeMenuFor(ctxFor(ssh('h'), { wired }), handlersFor());
    expect(labels(entries)).not.toContain(L('files'));
    expect(labels(entries)).not.toContain(L('rename'));
  });
});
