import { describe, expect, it } from 'vitest';
import { exampleVault } from '../../shared/vault/example';
import type { FolderNode, SshConnectionNode, Vault, VaultNode } from '../../shared/vault/types';
import { materializeVault, mergePortableVaults, resolveVaultConfigurationConflicts, splitVaultForSync, validatePortableVault } from './vault-merge';

function fixture(): Vault {
  const v: Vault = structuredClone(exampleVault);
  const folder = v.nodes[0] as FolderNode;
  const first = folder.children[0] as SshConnectionNode;
  first.authentication = { method: 'password', password: 'FIXTURE_API_INITIAL' };
  folder.children.push({ ...structuredClone(first), id: 'db', host: 'db.internal', authentication: { method: 'password', password: 'FIXTURE_DB_INITIAL' } });
  v.nodes.push({ type: 'folder', id: 'other', name: 'Other', children: [] });
  return v;
}
function find(v: Vault, id: string): VaultNode {
  const walk = (nodes: VaultNode[]): VaultNode | undefined => {
    for (const n of nodes) { if (n.id === id) return n; if (n.type === 'folder') { const found = walk(n.children); if (found) return found; } }
  };
  const value = walk(v.nodes); if (!value) throw Error('Missing fixture node'); return value;
}
const ssh = (v: Vault, id = 'connection-dev-api') => find(v, id) as SshConnectionNode;
const portable = (v: Vault) => splitVaultForSync(v).portable;
const merge = (b: Vault, l: Vault, r: Vault) => mergePortableVaults(portable(b), portable(l), portable(r));

describe('experimental real Vault three-way adapter', () => {
  it('resolves an explicitly chosen whole configuration while preserving independent metadata and other edits', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).host = 'left.invalid'; ssh(l).authentication = { method: 'password', password: 'LEFT' };
    ssh(r).host = 'right.invalid'; ssh(r).authentication = { method: 'password', password: 'RIGHT' };
    ssh(l).comment = 'Independent API comment'; ssh(r, 'db').name = 'Independent DB name';
    for (const side of ['left', 'right'] as const) {
      const resolved = resolveVaultConfigurationConflicts(portable(b), portable(l), portable(r), [{ id: ssh(b).id, side }]);
      const view = materializeVault(resolved).vault!;
      expect(ssh(view).host).toBe(side === 'left' ? 'left.invalid' : 'right.invalid');
      expect(ssh(view).authentication).toEqual({ method: 'password', password: side === 'left' ? 'LEFT' : 'RIGHT' });
      expect(ssh(view).comment).toBe('Independent API comment'); expect(ssh(view, 'db').name).toBe('Independent DB name');
    }
    expect(() => resolveVaultConfigurationConflicts(portable(b), portable(l), portable(r), [])).toThrow('choices');
    expect(() => resolveVaultConfigurationConflicts(portable(b), portable(l), portable(r), [{ id: 'not-conflicted', side: 'left' }])).toThrow('choices');
  });
  it('merges independent credential edits inside the same folder, preserves inputs and ignores clock ordering', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).authentication = { method: 'password', password: 'FIXTURE_LEFT' };
    ssh(r, 'db').authentication = { method: 'password', password: 'FIXTURE_RIGHT' };
    l.updatedAt = '2099-01-01T00:00:00.000Z'; r.updatedAt = '2001-01-01T00:00:00.000Z';
    const before = structuredClone([b, l, r]); const result = merge(b, l, r);
    expect(result.conflicts).toEqual([]);
    expect([b, l, r]).toEqual(before);
    const view = materializeVault(result.portable, splitVaultForSync(b).local);
    expect(ssh(view.vault!).authentication).toEqual({ method: 'password', password: 'FIXTURE_LEFT' });
    expect(ssh(view.vault!, 'db').authentication).toEqual({ method: 'password', password: 'FIXTURE_RIGHT' });
    // A password change does not move the target (R-KS-4): no hold, the local fields stay.
    expect(ssh(view.vault!).disabled).toBeUndefined();
    expect(view.needsApproval).toEqual([]);
    expect(result.portable!.document.updatedAt).toBe(b.updatedAt);
  });

  it('combines display metadata with a unilateral configuration change and compares object keys semantically', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).host = 'changed.internal'; ssh(r).name = 'Renamed'; ssh(r, 'db').comment = 'New note';
    const result = merge(b, l, r);
    expect(result.conflicts).toEqual([]);
    const view = materializeVault(result.portable).vault!;
    expect(ssh(view).host).toBe('changed.internal'); expect(ssh(view).name).toBe('Renamed');
    // Reorder the properties of a connection only, retaining all nested values.
    const rr = structuredClone(b);
    (rr.nodes[0] as FolderNode).children[0] = Object.fromEntries(Object.entries(ssh(rr)).reverse()) as unknown as SshConnectionNode;
    expect(merge(b, b, rr).conflicts).toEqual([]);
  });

  it('never synthesizes credentials and targets from concurrent changes, and retains complete variants', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).host = 'new-target.internal'; ssh(r).authentication = { method: 'password', password: 'OTHER_SECRET' };
    const result = merge(b, l, r);
    expect(result.portable).toBeNull();
    expect(result.conflicts).toContainEqual({ scope: 'node', id: 'connection-dev-api', field: 'configuration-or-move' });
    expect(JSON.stringify(result.variants.left)).toContain('new-target.internal');
    expect(JSON.stringify(result.variants.right)).toContain('OTHER_SECRET');
    expect(JSON.stringify(result.conflicts)).not.toContain('OTHER_SECRET');
  });

  it('reports deletion versus edit and independently created ID collisions', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    (l.nodes[0] as FolderNode).children = [ssh(l)]; ssh(r, 'db').name = 'Edited DB';
    expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'node', id: 'db', field: 'delete-edit' });
    const ll = structuredClone(b); const rr = structuredClone(b);
    (ll.nodes[0] as FolderNode).children.push({ ...structuredClone(ssh(b)), id: 'collision' });
    (rr.nodes[0] as FolderNode).children.push({ ...structuredClone(ssh(b)), id: 'collision' });
    expect(merge(b, ll, rr).conflicts).toContainEqual({ scope: 'node', id: 'collision', field: 'id-collision' });
  });

  it('merges concurrent additions by ID and preserves deliberate unilateral reordering', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    (l.nodes[0] as FolderNode).children.push({ ...structuredClone(ssh(b)), id: 'new-z' });
    (r.nodes[0] as FolderNode).children.push({ ...structuredClone(ssh(b)), id: 'new-a' });
    const merged = merge(b, l, r);
    expect(merged.conflicts).toEqual([]);
    const view = materializeVault(merged.portable).vault!;
    expect((view.nodes[0] as FolderNode).children.map(n => n.id)).toEqual(['connection-dev-api', 'db', 'new-a', 'new-z']);
    const reordered = structuredClone(b); (reordered.nodes[0] as FolderNode).children.reverse();
    ssh(r, 'db').name = 'Changed display only';
    expect((materializeVault(merge(b, reordered, r).portable).vault!.nodes[0] as FolderNode).children[0].id).toBe('db');
  });

  it('rejects contradictory ordering and cross-branch folder cycles', () => {
    const b = fixture(); (b.nodes[0] as FolderNode).children.push({ ...structuredClone(ssh(b)), id: 'third' });
    const l = structuredClone(b); const r = structuredClone(b);
    const lc = (l.nodes[0] as FolderNode).children; [lc[0], lc[1]] = [lc[1], lc[0]];
    const rc = (r.nodes[0] as FolderNode).children; [rc[1], rc[2]] = [rc[2], rc[1]];
    expect(merge(b, l, r).conflicts.some(c => c.scope === 'order')).toBe(true);
    const left = fixture(); const right = fixture();
    const [la, lb] = left.nodes as FolderNode[]; lb.children.push(la); left.nodes = [lb];
    const [ra, rb] = right.nodes as FolderNode[]; ra.children.push(rb); right.nodes = [ra];
    expect(merge(fixture(), left, right).conflicts.some(c => c.scope === 'structure')).toBe(true);
  });

  it('detects dangling workspace and jump-host references introduced only by consolidation', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    (l.nodes[0] as FolderNode).children = [ssh(l)];
    if (r.workspaces[0].layout.type === 'pane') r.workspaces[0].layout.connectionIds.push('db');
    expect(merge(b, l, r).conflicts.some(c => c.scope === 'references')).toBe(true);
    const jump = structuredClone(b); ssh(jump).jumpHost = 'db';
    expect(merge(b, l, jump).conflicts.some(c => c.scope === 'references')).toBe(true);
  });

  it('handles workspace units atomically instead of splicing incompatible layouts', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    l.workspaces[0].name = 'Left'; r.workspaces[0].name = 'Right';
    expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'workspace', id: b.workspaces[0].id });
  });

  describe('workspace colour', () => {
    const wsId = (v: Vault) => v.workspaces[0].id;
    it('merges a colour with a rename without conflict', () => {
      const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
      l.workspaces[0].color = '#60a5fa'; r.workspaces[0].name = 'Renamed';
      const result = merge(b, l, r);
      expect(result.conflicts).toEqual([]);
      expect(materializeVault(result.portable!).vault!.workspaces[0]).toMatchObject({ color: '#60a5fa', name: 'Renamed' });
    });
    it('merges a colour with a layout change without conflict', () => {
      const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
      l.workspaces[0].color = '#60a5fa';
      if (r.workspaces[0].layout.type === 'pane') { r.workspaces[0].layout.connectionIds.push('db'); r.workspaces[0].layout.activeConnectionId = 'db'; }
      const result = merge(b, l, r);
      expect(result.conflicts).toEqual([]);
      const ws = materializeVault(result.portable!).vault!.workspaces[0];
      expect(ws.color).toBe('#60a5fa');
      expect(ws.layout).toEqual(r.workspaces[0].layout);
    });
    it('reports different colours as a field conflict', () => {
      const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
      l.workspaces[0].color = '#60a5fa'; r.workspaces[0].color = '#f87171';
      const result = merge(b, l, r);
      expect(result.conflicts).toContainEqual({ scope: 'workspace', id: wsId(b), field: 'color' });
      expect(result.portable).toBeNull();
    });
    it('removes the colour key when one side resets it', () => {
      const b = fixture(); b.workspaces[0].color = '#60a5fa';
      const l = structuredClone(b); const r = structuredClone(b);
      delete l.workspaces[0].color;
      const result = merge(b, l, r);
      expect(result.conflicts).toEqual([]);
      expect(materializeVault(result.portable!).vault!.workspaces[0]).not.toHaveProperty('color');
    });
    it('keeps delete versus colour edit a workspace conflict', () => {
      const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
      l.workspaces = []; r.workspaces[0].color = '#60a5fa';
      expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'workspace', id: wsId(b) });
    });
    it('round-trips a coloured workspace', () => {
      const v = fixture(); v.workspaces[0].color = '#60a5fa';
      expect(materializeVault(portable(v), splitVaultForSync(v).local).vault).toEqual(v);
    });
    it('keeps unknown workspace fields as a 0.45 device sees a later version', () => {
      const v = fixture(); (v.workspaces[0] as unknown as Record<string, unknown>).badge = 'x';
      expect(portable(v).document.workspaces).toMatchObject([{ badge: 'x' }]);
      expect(materializeVault(portable(v), splitVaultForSync(v).local).vault).toEqual(v);
    });
  });

  it('rejects duplicates, foreign Vaults, excessive nesting and broken source references', () => {
    const b = fixture();
    const duplicate = structuredClone(b); duplicate.nodes.push(structuredClone(ssh(b)));
    expect(() => portable(duplicate)).toThrow();
    const foreign = fixture(); foreign.id = 'different-vault'; expect(() => merge(b, foreign, b)).toThrow('identity');
    const broken = fixture(); ssh(broken).jumpHost = 'missing'; expect(() => portable(broken)).toThrow('reference');
    const deep = fixture(); let nested = deep.nodes;
    for (let i = 0; i < 60; i++) { const next: FolderNode = { id: 'deep' + i, type: 'folder', name: 'deep', children: [] }; nested.push(next); nested = next.children; }
    expect(() => portable(deep)).toThrow('limit');
    const unsafe = JSON.parse(JSON.stringify(b)); unsafe.workflows = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(() => portable(unsafe)).toThrow('unsafe');
  });
});

describe('device-specific binding projection', () => {
  it('keeps key paths, key passphrases, auto-upload, login commands and port bindings local', () => {
    const v = fixture(); const node = ssh(v);
    node.authentication = { method: 'privateKey', keyPath: '/home/local-only/id_ed25519', passphrase: 'LOCAL_KEY_PHRASE' };
    node.login = { commands: ['echo LOCAL_BOOT_ACTION'] };
    node.forwards = [{ id: '550e8400-e29b-41d4-a716-446655440000', kind: 'dynamic', localPort: 1080, auto: true }];
    node.autoUpload = [{ id: '550e8400-e29b-41d4-a716-446655440001', localPath: '/home/local-only/project', remotePath: '/deploy', excludes: [], enabled: true }];
    const split = splitVaultForSync(v); const wire = JSON.stringify(split.portable);
    for (const secret of ['local-only', 'LOCAL_KEY_PHRASE', 'LOCAL_BOOT_ACTION', 'autoUpload', 'forwards']) expect(wire).not.toContain(secret);
    const original = materializeVault(split.portable, split.local);
    expect(ssh(original.vault!).authentication).toEqual(node.authentication);
    expect(ssh(original.vault!).autoUpload).toEqual(node.autoUpload);
    expect(original.needsApproval).toEqual([]);
    const newDevice = materializeVault(split.portable);
    expect(newDevice.vault).toBeNull(); expect(newDevice.needsBindings).toEqual([node.id]);
    const windows = structuredClone(v); ssh(windows).authentication = { method: 'privateKey', keyPath: 'C:\\Keys\\device.pem' };
    const second = splitVaultForSync(windows);
    expect(second.portable).toEqual(split.portable);
    expect(ssh(materializeVault(split.portable, second.local).vault!).authentication).toEqual(ssh(windows).authentication);
  });

  it('invalidates approvals when a target changes or moves, but preserves them for a display rename', () => {
    const b = fixture(); ssh(b).login = { commands: ['echo LOCAL_ONLY_START'] }; const split = splitVaultForSync(b);
    const renamed = structuredClone(b); ssh(renamed).name = 'Renamed';
    expect(materializeVault(portable(renamed), split.local).needsApproval).toEqual([]);
    const moved = structuredClone(b); const node = (moved.nodes[0] as FolderNode).children.shift()!; (moved.nodes[1] as FolderNode).children.push(node);
    expect(materializeVault(portable(moved), split.local).needsApproval).toEqual([]); // Folder position is not part of the target.
    const changed = structuredClone(b); ssh(changed).host = 'different.internal';
    expect(ssh(materializeVault(portable(changed), split.local).vault!).disabled).toBe(true);
    expect(ssh(materializeVault(portable(changed), split.local).vault!).login).toEqual({ commands: ['echo LOCAL_ONLY_START'] }); // Kept, but held until released.
    expect(materializeVault(portable(changed), split.local).needsApproval).toEqual([ssh(changed).id]);
    expect(materializeVault(portable(b)).vault!.nodes).toBeDefined();
    expect(ssh(materializeVault(portable(b)).vault!).disabled).toBe(true);
  });

  it('keeps shell directories, kubeconfig paths, clipboard consent and lock policy device-specific', () => {
    const v = fixture(); v.settings.autoLockMinutes = 0; v.settings.confirmBeforeClosingSession = false;
    v.nodes.push({ id: 'shell', type: 'connection', protocol: 'bash', name: 'shell', tags: [], workingDirectory: '/local/work' });
    v.nodes.push({ id: 'cluster', type: 'connection', protocol: 'kubernetes', name: 'cluster', tags: [], accessHosts: ['db'], kubeconfig: { source: 'path', path: '/local/kube' }, production: true, readOnly: true });
    v.nodes.push({ id: 'desktop', type: 'connection', protocol: 'rdp', name: 'desktop', tags: [], host: 'desktop.internal', port: 3389, rdp: { clipboard: true } });
    const split = splitVaultForSync(v);
    expect(JSON.stringify(split.portable)).not.toContain('/local/');
    const own = materializeVault(split.portable, split.local).vault!;
    expect(own.settings.autoLockMinutes).toBe(0); expect(own.settings.confirmBeforeClosingSession).toBe(false);
    expect(find(own, 'desktop')).toMatchObject({ rdp: { clipboard: true } });
    const other = materializeVault(split.portable);
    expect(other.vault).toBeNull(); expect(other.needsBindings).toContain('cluster');
    const ordinary = splitVaultForSync(fixture());
    expect(materializeVault(ordinary.portable).vault!.settings.autoLockMinutes).toBe(15);
    expect(materializeVault(ordinary.portable).vault!.settings.confirmBeforeClosingSession).toBe(true);
    const malicious = structuredClone(split.portable) as any;
    malicious.document.nodes[0].children[0].login = { commands: ['echo remote'] };
    expect(() => validatePortableVault(malicious)).toThrow('Device fields');
    const unlocked = structuredClone(split.portable);
    (unlocked.document.settings as Record<string, unknown>).autoLockMinutes = 0;
    expect(() => validatePortableVault(unlocked)).toThrow('Device fields');
  });

  it('holds AI endpoint use until local approval and retains retired data exclusively locally', () => {
    const v = fixture(); v.workflows = { path: '/retired/local-only' };
    v.ai = { providers: [{ id: 'provider', name: 'provider', kind: 'openai', model: 'fixture', apiKey: 'PORTABLE_ENCRYPTED_API_KEY', baseUrl: 'https://provider.example/api' }], defaultProviderId: 'provider' };
    const split = splitVaultForSync(v);
    expect(JSON.stringify(split.portable)).not.toContain('retired/local-only');
    expect(materializeVault(split.portable, split.local).vault!.ai).toEqual(v.ai);
    const newDevice = materializeVault(split.portable);
    expect(newDevice.vault!.ai).toBeUndefined(); expect(newDevice.needsApproval).toContain('ai');
    // K6: a changed shared AI never wipes the device's own settings; approval is still required.
    const changed = structuredClone(v); changed.ai!.providers[0].baseUrl = 'https://changed.example/api';
    const held = materializeVault(portable(changed), split.local);
    expect(held.vault!.ai).toEqual(v.ai); expect(held.needsApproval).toContain('ai');
    expect(materializeVault(split.portable, split.local).vault!.workflows).toEqual(v.workflows);
  });

  it('keeps window geometry and executable toolbar settings local and restores them on changed documents (R-KS-4)', () => {
    const v = fixture(); v.toolbar = { mode: 'execute', items: [] };
    v.workspaces[0].windows = [{ bounds: { x: -777, y: 0, width: 900, height: 600 }, layout: structuredClone(v.workspaces[0].layout) }];
    const split = splitVaultForSync(v);
    expect(JSON.stringify(split.portable)).not.toContain('"toolbar"');
    expect(JSON.stringify(split.portable)).not.toContain('"bounds"');
    const original = materializeVault(split.portable, split.local);
    expect(original.vault!.toolbar).toEqual(v.toolbar); expect(original.vault!.workspaces[0].windows).toEqual(v.workspaces[0].windows);
    const changed = structuredClone(v); ssh(changed).name = 'New display';
    const projected = materializeVault(portable(changed), split.local);
    expect(projected.vault!.toolbar).toEqual(v.toolbar); expect(projected.vault!.workspaces[0].windows).toEqual(v.workspaces[0].windows);
    expect(projected.needsApproval).toEqual([]);
    const invalid = fixture(); if (invalid.workspaces[0].layout.type === 'pane') invalid.workspaces[0].layout.fileBrowsers = [6];
    expect(() => portable(invalid)).toThrow('index reference');
  });
});

const ITEM = { kind: 'command' as const, description: '', enabled: true, showText: true, confirm: false, icon: 'play' as const, color: '#112233', text: '', trigger: 'click' as const, intervalMs: 1000, timeoutMs: 5000, mappings: [], unknown: { icon: 'warning' as const, color: '#112233', text: '' } };
/** Toolbar, start commands, forwards, auto upload and a window: everything a device keeps for itself. */
function rich(): Vault {
  const v = fixture();
  v.toolbar = { mode: 'execute', items: [
    { ...ITEM, id: '550e8400-e29b-41d4-a716-446655440010', name: 'Scoped', command: 'uptime', connectionId: 'db' },
    { ...ITEM, id: '550e8400-e29b-41d4-a716-446655440011', name: 'Global', command: 'date' },
  ] };
  const api = ssh(v);
  api.login = { commands: ['echo LOCAL_BOOT'] };
  api.forwards = [{ id: '550e8400-e29b-41d4-a716-446655440000', kind: 'dynamic', localPort: 1080, auto: true }];
  api.autoUpload = [{ id: '550e8400-e29b-41d4-a716-446655440001', localPath: '/home/local/project', remotePath: '/deploy', excludes: [], enabled: true }];
  v.workspaces[0].windows = [{ bounds: { x: 1, y: 2, width: 900, height: 600 }, layout: { type: 'pane', connectionIds: ['connection-dev-api', 'db'], activeConnectionId: 'db' } }];
  return v;
}

describe('local parts survive a sync (R-KS-4, regression: toolbar and start commands vanished after the first sync)', () => {
  it('(a) toolbar + start commands + window -> first sync -> everything is there, deeply equal, no disabled flag added (K4)', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const result = materializeVault(split.portable, split.local);
    expect(result.vault).toEqual(v);
    expect(result.needsApproval).toEqual([]); expect(result.droppedToolbarItems).toBe(0);
    expect(Object.hasOwn(ssh(result.vault!), 'disabled')).toBe(false);
  });
  it('(b) a foreign rename keeps toolbar, windows and every node field, without approval', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const remote = structuredClone(v); ssh(remote).name = 'Renamed elsewhere';
    const result = materializeVault(portable(remote), split.local);
    expect(result.needsApproval).toEqual([]);
    const expected = structuredClone(v); ssh(expected).name = 'Renamed elsewhere';
    expect(result.vault).toEqual(expected);
  });
  it('(c) moving a node to another folder changes nothing local', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const remote = structuredClone(v); const node = (remote.nodes[0] as FolderNode).children.shift()!; (remote.nodes[1] as FolderNode).children.push(node);
    const result = materializeVault(portable(remote), split.local);
    expect(result.needsApproval).toEqual([]);
    expect(ssh(result.vault!)).toMatchObject({ login: ssh(v).login, forwards: ssh(v).forwards, autoUpload: ssh(v).autoUpload });
    expect(result.vault!.toolbar).toEqual(v.toolbar); expect(result.vault!.workspaces[0].windows).toEqual(v.workspaces[0].windows);
  });
  it('(d) a changed host keeps all fields but disables the node and asks for approval', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const remote = structuredClone(v); ssh(remote).host = 'evil.example';
    const result = materializeVault(portable(remote), split.local);
    const node = ssh(result.vault!);
    expect(node).toMatchObject({ disabled: true, host: 'evil.example', login: ssh(v).login, forwards: ssh(v).forwards, autoUpload: ssh(v).autoUpload });
    expect(result.needsApproval).toEqual([node.id]);
    expect(result.vault!.toolbar).toEqual(v.toolbar);
  });
  it('(e) a deleted connection drops only its toolbar entry and counts it; the global entry stays', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const remote = structuredClone(v); remote.toolbar = undefined; remote.workspaces[0].windows = undefined;
    (remote.nodes[0] as FolderNode).children = (remote.nodes[0] as FolderNode).children.filter(n => n.id !== 'db');
    const result = materializeVault(portable(remote), split.local);
    expect(result.droppedToolbarItems).toBe(1);
    expect(result.vault!.toolbar!.items.map(i => i.name)).toEqual(['Global']);
    expect(result.vault!.toolbar!.mode).toBe('execute');
  });
  it('(f) a window naming a remotely deleted connection is pruned instead of failing every later sync (B3)', () => {
    const v = rich(); const split = splitVaultForSync(v);
    const remote = structuredClone(v); remote.toolbar = undefined; remote.workspaces[0].windows = undefined; // The server never carries local parts.
    (remote.nodes[0] as FolderNode).children = (remote.nodes[0] as FolderNode).children.filter(n => n.id !== 'db');
    const result = materializeVault(portable(remote), split.local);
    const [window] = result.vault!.workspaces[0].windows!;
    expect(window.bounds).toEqual({ x: 1, y: 2, width: 900, height: 600 });
    expect(window.layout).toMatchObject({ type: 'pane', connectionIds: ['connection-dev-api'] });
    expect(JSON.stringify(window)).not.toContain('"db"');
  });
  it('(g) a changed shared AI keeps the device AI settings and still needs approval (K6)', () => {
    const v = fixture();
    v.ai = { providers: [{ id: 'p', name: 'p', kind: 'openai', model: 'm', apiKey: 'OWN_KEY', baseUrl: 'https://own.example/api' }], defaultProviderId: 'p' };
    const split = splitVaultForSync(v);
    const remote = structuredClone(v); remote.ai!.providers[0].baseUrl = 'https://other.example/api';
    const result = materializeVault(portable(remote), split.local);
    expect(result.vault!.ai).toEqual(v.ai); expect(result.needsApproval).toEqual(['ai']);
  });
  it('(h) a changed target keeps the private key path and passphrase of this device', () => {
    const v = fixture(); ssh(v).authentication = { method: 'privateKey', keyPath: '/home/me/id_ed25519', passphrase: 'LOCAL_PHRASE' };
    const split = splitVaultForSync(v);
    const remote = structuredClone(v); ssh(remote).host = 'moved.internal';
    const result = materializeVault(portable(remote), split.local);
    expect(ssh(result.vault!)).toMatchObject({ disabled: true, host: 'moved.internal', authentication: { method: 'privateKey', keyPath: '/home/me/id_ed25519', passphrase: 'LOCAL_PHRASE' } });
    expect(result.needsBindings).toEqual([]);
  });
  it('keeps an explicit local disabled flag when the target is unchanged', () => {
    const v = fixture(); ssh(v).disabled = true;
    const result = materializeVault(portable(v), splitVaultForSync(v).local);
    expect(ssh(result.vault!).disabled).toBe(true); expect(result.needsApproval).toEqual([]);
  });
  it('carries settings.treeActions through split and materialize and merges a one-sided change', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    l.settings.treeActions = { ssh: { doubleClick: 'files', quick: ['connect', 'files'] } };
    const view = materializeVault(portable(l), splitVaultForSync(l).local).vault!;
    expect(view.settings.treeActions).toEqual(l.settings.treeActions);
    const merged = merge(b, l, r);
    expect(merged.conflicts).toEqual([]);
    expect(materializeVault(merged.portable!).vault!.settings.treeActions).toEqual(l.settings.treeActions);
  });
  it('merges folder icon and color field by field and keeps them through split and materialize', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    (find(l, 'other') as FolderNode).icon = 'star'; (find(r, 'other') as FolderNode).color = '#60a5fa';
    const merged = merge(b, l, r);
    expect(merged.conflicts).toEqual([]);
    expect(find(materializeVault(merged.portable!).vault!, 'other')).toMatchObject({ icon: 'star', color: '#60a5fa' });
    const rr = structuredClone(b); (find(rr, 'other') as FolderNode).icon = 'server';
    expect(merge(b, l, rr).conflicts).toContainEqual({ scope: 'metadata', id: 'other', field: 'icon' });
    const styled = structuredClone(b); Object.assign(find(styled, 'other'), { icon: 'star', color: '#60a5fa' });
    expect(materializeVault(portable(styled), splitVaultForSync(styled).local).vault).toEqual(styled);
  });
  it('keeps a folder field the schema does not know, but still refuses an icon value it does not know', () => {
    const v = fixture();
    Object.assign(find(v, 'other'), { badge: 'x' });
    expect(find(materializeVault(portable(v)).vault!, 'other')).toMatchObject({ badge: 'x' });
    const w = fixture(); Object.assign(find(w, 'other'), { icon: 'rocket' });
    expect(() => validatePortableVault(w as never)).toThrow('Unsupported');
    expect(() => portable(w)).toThrow('Unsupported');
  });
});

/** A vault from a later version: unknown fields on every level the sync touches. */
function futureVault(): Vault {
  const v = fixture();
  const add = (target: unknown, extra: Record<string, unknown>) => Object.assign(target as object, extra);
  add(v, { futureRoot: { a: [1, 2] } });
  add(v.settings, { futureSettings: 1 });
  add(find(v, 'other'), { futureFolder: 'f' });
  add(ssh(v), { futureNode: { deep: true } });
  add(ssh(v).authentication, { futureAuth: 'a' });
  add(v.workspaces[0], { futureWorkspace: 'w' });
  add(v.workspaces[0].layout, { futurePane: 1 });
  return v;
}

describe('unknown fields from a later version (compatibility rule 6)', () => {
  it('accepts them, keeps them in the portable form and restores them unchanged', () => {
    const v = futureVault(); const split = splitVaultForSync(v);
    expect(() => validatePortableVault(split.portable)).not.toThrow();
    expect(split.portable.document).toMatchObject({ futureRoot: { a: [1, 2] }, settings: { futureSettings: 1 } });
    const restored = materializeVault(split.portable, split.local);
    expect(restored.vault).toEqual(v);
    expect(materializeVault(split.portable).needsApproval).not.toContain('futureNode');
  });
  it('(1) merges an unknown node field added on one side with a rename on the other', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    Object.assign(ssh(r), { future: 1 }); ssh(l).name = 'Renamed';
    const result = merge(b, l, r);
    expect(result.conflicts).toEqual([]);
    expect(ssh(materializeVault(result.portable!).vault!)).toMatchObject({ future: 1, name: 'Renamed' });
  });
  it('(2) reports an unknown field against a host change as a configuration conflict and resolves per side', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).host = 'left.invalid'; Object.assign(ssh(r), { future: 1 });
    expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'node', id: 'connection-dev-api', field: 'configuration-or-move' });
    const pick = (side: 'left' | 'right') => ssh(materializeVault(resolveVaultConfigurationConflicts(portable(b), portable(l), portable(r), [{ id: ssh(b).id, side }])).vault!);
    expect(pick('left')).not.toHaveProperty('future');
    expect(pick('right')).toMatchObject({ future: 1 });
  });
  it('(3) removes an unknown node field the other side deleted', () => {
    const b = fixture(); Object.assign(ssh(b), { future: 1 });
    const l = structuredClone(b); const r = structuredClone(b); delete (ssh(r) as unknown as Record<string, unknown>).future;
    const result = merge(b, l, r);
    expect(result.conflicts).toEqual([]);
    expect(ssh(materializeVault(result.portable!).vault!)).not.toHaveProperty('future');
  });
  it('(4) reports a deleted node against an edit of its unknown field', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    (l.nodes[0] as FolderNode).children = [ssh(l)]; Object.assign(ssh(r, 'db'), { future: 2 });
    expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'node', id: 'db', field: 'delete-edit' });
  });
  it('(5) merges an unknown root field with a rename of the vault', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    Object.assign(r, { futureRoot: 'x' }); l.name = 'Left name';
    const result = merge(b, l, r);
    expect(result.conflicts).toEqual([]);
    expect(materializeVault(result.portable!).vault).toMatchObject({ futureRoot: 'x', name: 'Left name' });
  });
  it('(6) treats an unknown settings field against a theme change as a settings conflict', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    Object.assign(r.settings, { future: 1 }); l.settings.theme = l.settings.theme === 'dark' ? 'light' : 'dark';
    expect(merge(b, l, r).conflicts).toContainEqual(expect.objectContaining({ scope: 'vault' }));
  });
  it('(7) merges an unknown workspace field with a colour and conflicts with a layout change', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    Object.assign(r.workspaces[0], { future: 1 }); l.workspaces[0].color = '#60a5fa';
    const ok = merge(b, l, r);
    expect(ok.conflicts).toEqual([]);
    expect(materializeVault(ok.portable!).vault!.workspaces[0]).toMatchObject({ future: 1, color: '#60a5fa' });
    const layout = structuredClone(b);
    if (layout.workspaces[0].layout.type === 'pane') layout.workspaces[0].layout.connectionIds.push('db');
    expect(merge(b, layout, r).conflicts).toContainEqual(expect.objectContaining({ scope: 'workspace' }));
  });
  it('(8) treats an unknown authentication field as part of the core', () => {
    const b = fixture(); const l = structuredClone(b); const r = structuredClone(b);
    ssh(l).host = 'left.invalid'; Object.assign(ssh(r).authentication, { future: 1 });
    expect(merge(b, l, r).conflicts).toContainEqual({ scope: 'node', id: 'connection-dev-api', field: 'configuration-or-move' });
  });
  it('keeps the limits of json() for unknown values', () => {
    const big = fixture(); Object.assign(big, { future: 'x'.repeat(600 * 1024) });
    expect(() => portable(big)).toThrow('limit');
    const deep = fixture(); let nested: Record<string, unknown> = {}; Object.assign(deep, { future: nested });
    for (let i = 0; i < 50; i++) { const next = {}; nested.n = next; nested = next; }
    expect(() => portable(deep)).toThrow('limit');
    const unsafe = JSON.parse(JSON.stringify(fixture())); unsafe.future = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(() => portable(unsafe)).toThrow('unsafe');
  });
  it('still rejects a value of a known enumeration it does not know', () => {
    const v = fixture(); Object.assign(ssh(v), { icon: 'future-icon' });
    expect(() => portable(v)).toThrow('Unsupported');
  });
  describe('release (K3)', () => {
    const cluster = (kube: Record<string, unknown> = {}, node: Record<string, unknown> = {}): Vault => {
      const v = fixture();
      v.nodes.push({ id: 'cluster', type: 'connection', protocol: 'kubernetes', name: 'cluster', tags: [], accessHosts: ['db'], kubeconfig: { source: 'path', path: '/local/kube', ...kube }, production: false, readOnly: false, ...node } as VaultNode);
      return v;
    };
    it('a changed unknown field in kubeconfig asks for approval and holds the node', () => {
      const local = splitVaultForSync(cluster({ future: 1 })).local;
      const view = materializeVault(portable(cluster({ future: 2 })), local);
      expect(view.needsApproval).toEqual(['cluster']);
      expect((find(view.vault!, 'cluster') as { disabled?: boolean }).disabled).toBe(true);
    });
    it('a changed unknown field at node level, in authentication or in rdp does not', () => {
      const local = splitVaultForSync(rich()).local;
      const changed = rich(); Object.assign(ssh(changed), { future: 1 }); Object.assign(ssh(changed).authentication, { future: 1 });
      const view = materializeVault(portable(changed), local);
      expect(view.needsApproval).toEqual([]);
      expect(Object.hasOwn(ssh(view.vault!), 'disabled')).toBe(false);
      const withRdp = fixture(); withRdp.nodes.push({ id: 'desktop', type: 'connection', protocol: 'rdp', name: 'desktop', tags: [], host: 'd.internal', port: 3389, rdp: { clipboard: false } });
      const rdpLocal = splitVaultForSync(withRdp).local;
      Object.assign((find(withRdp, 'desktop') as unknown as { rdp: object }).rdp, { future: 1 });
      const rdpView = materializeVault(portable(withRdp), rdpLocal);
      expect(rdpView.needsApproval).toEqual([]);
      expect((find(rdpView.vault!, 'desktop') as { disabled?: boolean }).disabled).toBeUndefined();
    });
  });
});

describe('device area stays on the device', () => {
  const withDevice = (): Vault => {
    const v = fixture();
    const add = (target: unknown, device: Record<string, unknown>) => Object.assign(target as object, { device });
    add(v, { root: 1 }); add(find(v, 'other'), { folder: { a: [1] } }); add(ssh(v), { node: 'n' }); add(v.workspaces[0], { ws: true });
    return v;
  };
  it('splits device at all four levels and restores it', () => {
    const v = withDevice(); const split = splitVaultForSync(v);
    expect(JSON.stringify(split.portable)).not.toContain('"device"');
    expect(split.local.device?.fields).toEqual({ device: { root: 1 } });
    expect(split.local.folders?.other).toEqual({ guard: '', fields: { device: { folder: { a: [1] } } } });
    expect(split.local.nodes['connection-dev-api'].fields.device).toEqual({ node: 'n' });
    expect(split.local.workspaceWindows[v.workspaces[0].id].fields.device).toEqual({ ws: true });
    expect(materializeVault(split.portable, split.local).vault).toEqual(v);
  });
  it('refuses device on each level of a portable form', () => {
    const base = portable(fixture());
    const inject = (edit: (d: Record<string, unknown>) => void) => {
      const p = structuredClone(base) as unknown as { document: Record<string, unknown> }; edit(p.document); return p;
    };
    const nodes = (d: Record<string, unknown>) => d.nodes as Record<string, unknown>[];
    const folderNode = (d: Record<string, unknown>) => nodes(d).find(n => n.id === 'other')!;
    const connection = (d: Record<string, unknown>) => (nodes(d)[0].children as Record<string, unknown>[])[0];
    for (const edit of [
      (d: Record<string, unknown>) => { d.device = {}; },
      (d: Record<string, unknown>) => { folderNode(d).device = {}; },
      (d: Record<string, unknown>) => { connection(d).device = {}; },
      (d: Record<string, unknown>) => { (d.workspaces as Record<string, unknown>[])[0].device = {}; },
    ]) expect(() => validatePortableVault(inject(edit))).toThrow('Device fields refused');
  });
  it('restores a workspace device area without windows (B3)', () => {
    const v = fixture(); Object.assign(v.workspaces[0], { device: { only: 1 } });
    expect(v.workspaces[0].windows).toBeUndefined();
    const split = splitVaultForSync(v);
    expect(split.local.workspaceWindows[v.workspaces[0].id].fields).toEqual({ device: { only: 1 } });
    expect(materializeVault(split.portable, split.local).vault).toEqual(v);
  });
  it('returns device of a connection with a changed target but disables it', () => {
    const v = withDevice(); const local = splitVaultForSync(v).local;
    const changed = withDevice(); ssh(changed).host = 'other.invalid';
    const view = materializeVault(portable(changed), local);
    expect(view.needsApproval).toEqual(['connection-dev-api']);
    expect(ssh(view.vault!)).toMatchObject({ disabled: true, device: { node: 'n' } });
  });
  it('creates neither folders nor device bindings for a vault without device', () => {
    const { local } = splitVaultForSync(fixture());
    expect(local).not.toHaveProperty('folders'); expect(local).not.toHaveProperty('device');
  });
});

describe('minAppVersion in the portable form (K5)', () => {
  it('accepts a 0.45 portable form with a root field and returns it without the field', () => {
    const split = portable(fixture());
    const incoming = structuredClone(split) as { document: Record<string, unknown> };
    incoming.document.minAppVersion = '0.32.0';
    const result = validatePortableVault(incoming);
    expect('minAppVersion' in result.document).toBe(false);
    expect(result).toEqual(split);
  });

  it('splitDocument drops the field without a binding and materializeVault does not restore it', () => {
    const vault = { ...fixture(), minAppVersion: '0.47.0' } as Vault;
    const split = splitVaultForSync(vault);
    expect('minAppVersion' in split.portable.document).toBe(false);
    expect(Object.keys(split.local)).not.toContain('minAppVersion');
    const { vault: restored } = materializeVault(split.portable, split.local);
    expect(restored && 'minAppVersion' in restored).toBe(false);
  });
});
