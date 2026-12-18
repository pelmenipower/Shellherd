import { describe, expect, it } from 'vitest';
import { mergeLocalParts } from './local-parts';
import type { ConnectionNode, Vault } from '../../shared/vault/types';
import type { ToolbarItem } from '../../shared/toolbar';

const ssh = (id: string, extra: Record<string, unknown> = {}): ConnectionNode => ({
  id, type: 'connection', name: id, tags: [], protocol: 'ssh', host: `${id}.example`, port: 22, username: 'root',
  authentication: { method: 'agent' }, ...extra,
}) as ConnectionNode;

const item = (id: string, connectionId?: string): ToolbarItem => ({
  id, kind: 'command', name: id, description: '', command: 'ls', ...(connectionId ? { connectionId } : {}), enabled: true, showText: true, confirm: false,
  icon: 'play', color: '#112233', text: '', trigger: 'click', intervalMs: 1000, timeoutMs: 1000, mappings: [], unknown: { icon: 'warning', color: '#112233', text: '' },
}) as ToolbarItem;

const vault = (patch: Partial<Vault> = {}): Vault => ({
  format: 'terminus-vault', version: 2, id: 'v1', name: 'v', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  nodes: [], workspaces: [], settings: { theme: 'dark', autoLockMinutes: 15, confirmBeforeClosingSession: true }, ...patch,
});

describe('mergeLocalParts', () => {
  it('fills only gaps of node fields and keeps existing values', () => {
    const current = vault({ nodes: [ssh('a', { workingDirectory: '/keep' })] });
    const backup = vault({ nodes: [ssh('a', { workingDirectory: '/old', login: { commands: ['id'] }, forwards: [], autoUpload: [] })] });
    const merged = mergeLocalParts(current, backup);
    const node = merged.vault.nodes[0] as unknown as Record<string, unknown>;
    expect(node.workingDirectory).toBe('/keep');
    expect(node.login).toEqual({ commands: ['id'] });
    expect(merged.nodes).toBe(1);
    expect(merged.skipped).toBe(0);
    expect(current.nodes[0]).not.toHaveProperty('login');
  });

  it('never restores disabled and never adds nodes', () => {
    const current = vault({ nodes: [ssh('a')] });
    const backup = vault({ nodes: [ssh('a', { disabled: true }), ssh('b', { login: { commands: ['x'] } })] });
    const merged = mergeLocalParts(current, backup);
    expect(merged.vault.nodes).toHaveLength(1);
    expect(merged.vault.nodes[0]).not.toHaveProperty('disabled');
    expect(merged.nodes).toBe(0);
  });

  it('skips a node whose target differs', () => {
    const current = vault({ nodes: [ssh('a', { host: 'evil.example' })] });
    const backup = vault({ nodes: [ssh('a', { login: { commands: ['rm -rf /'] } })] });
    const merged = mergeLocalParts(current, backup);
    expect(merged.vault.nodes[0]).not.toHaveProperty('login');
    expect(merged.skipped).toBe(1);
    expect(merged.nodes).toBe(0);
  });

  it('restores key path only for a missing one with the same method', () => {
    const key = (keyPath: string): Record<string, unknown> => ({ authentication: { method: 'privateKey', keyPath } });
    const merged = mergeLocalParts(vault({ nodes: [ssh('a', key(''))] }), vault({ nodes: [ssh('a', { authentication: { method: 'privateKey', keyPath: '/k', passphrase: 'p' } })] }));
    expect((merged.vault.nodes[0] as unknown as { authentication: unknown }).authentication).toEqual({ method: 'privateKey', keyPath: '/k', passphrase: 'p' });
    const kept = mergeLocalParts(vault({ nodes: [ssh('a', key('/mine'))] }), vault({ nodes: [ssh('a', key('/k'))] }));
    expect(kept.nodes).toBe(0);
  });

  it('restores toolbar entries one by one and drops unknown connection ids', () => {
    const current = vault({ nodes: [ssh('a')], toolbar: { mode: 'execute', items: [item('00000000-0000-4000-8000-000000000001')] } });
    const backup = vault({ nodes: [ssh('a')], toolbar: { mode: 'type', items: [
      item('00000000-0000-4000-8000-000000000001'), item('00000000-0000-4000-8000-000000000002', 'a'),
      item('00000000-0000-4000-8000-000000000003', 'gone'), item('00000000-0000-4000-8000-000000000004'),
    ] } });
    const merged = mergeLocalParts(current, backup);
    expect(merged.toolbar).toBe(2);
    expect(merged.vault.toolbar?.mode).toBe('execute');
    expect(merged.vault.toolbar?.items.map(i => i.id.slice(-1))).toEqual(['1', '2', '4']);
  });

  it('takes the backup mode only when the current toolbar is missing', () => {
    const merged = mergeLocalParts(vault(), vault({ toolbar: { mode: 'execute', items: [item('00000000-0000-4000-8000-000000000001')] } }));
    expect(merged.vault.toolbar?.mode).toBe('execute');
    expect(merged.toolbar).toBe(1);
  });

  it('restores windows of a workspace without windows and prunes missing connections', () => {
    const pane = { type: 'pane' as const, connectionIds: ['a', 'gone'], activeConnectionId: 'a' };
    const window = { bounds: { x: 0, y: 0, width: 10, height: 10 }, layout: pane };
    const ws = { id: 'w', name: 'w', layout: { type: 'pane' as const, connectionIds: [] } };
    const merged = mergeLocalParts(vault({ nodes: [ssh('a')], workspaces: [ws] }), vault({ nodes: [ssh('a')], workspaces: [{ ...ws, windows: [window] }] }));
    expect(merged.windows).toBe(1);
    expect(merged.vault.workspaces[0]?.windows?.[0]?.layout).toMatchObject({ connectionIds: ['a'] });
    const existing = mergeLocalParts(vault({ nodes: [ssh('a')], workspaces: [{ ...ws, windows: [] }] }), vault({ nodes: [ssh('a')], workspaces: [{ ...ws, windows: [window] }] }));
    expect(existing.windows).toBe(0);
  });

  it('restores device areas at root, folder, workspace and connection when missing and never overwrites', () => {
    const dev = (n: number): Record<string, unknown> => ({ device: { future: n } });
    const ws = { id: 'w', name: 'w', layout: { type: 'pane' as const, connectionIds: [] } };
    const folder = (extra: Record<string, unknown>): Vault['nodes'][number] => ({ id: 'f', type: 'folder', name: 'f', children: [ssh('a')], ...extra }) as Vault['nodes'][number];
    const backup = vault({ ...dev(1), nodes: [folder(dev(2))], workspaces: [{ ...ws, ...dev(3) }] } as Partial<Vault>);
    const current = vault({ nodes: [folder({})], workspaces: [ws] });
    const merged = mergeLocalParts(current, backup);
    expect(merged.device).toBe(3);
    expect(merged.vault).toMatchObject(dev(1));
    expect(merged.vault.nodes[0]).toMatchObject(dev(2));
    expect(merged.vault.workspaces[0]).toMatchObject(dev(3));
    expect(current).not.toHaveProperty('device');

    const kept = mergeLocalParts(
      vault({ ...dev(9), nodes: [folder(dev(9))], workspaces: [{ ...ws, ...dev(9) }] } as Partial<Vault>), backup);
    expect(kept.device).toBe(0);
    expect(kept.vault).toMatchObject(dev(9));
    expect(kept.vault.nodes[0]).toMatchObject(dev(9));
    expect(kept.vault.workspaces[0]).toMatchObject(dev(9));
  });

  it('restores device of a connection via the plain fields and skips it when the target differs', () => {
    const backup = vault({ nodes: [ssh('a', { device: { future: 1 } })] });
    const merged = mergeLocalParts(vault({ nodes: [ssh('a')] }), backup);
    expect(merged.vault.nodes[0]).toMatchObject({ device: { future: 1 } });
    expect(merged.nodes).toBe(1);
    expect(mergeLocalParts(vault({ nodes: [ssh('a', { device: { future: 2 } })] }), backup).nodes).toBe(0);
    const moved = mergeLocalParts(vault({ nodes: [ssh('a', { host: 'evil.example' })] }), backup);
    expect(moved.vault.nodes[0]).not.toHaveProperty('device');
    expect(moved.skipped).toBe(1);
  });

  it('refuses a backup of another vault', () => {
    expect(() => mergeLocalParts(vault(), vault({ id: 'other' }))).toThrow(expect.objectContaining({ code: 'core.backupOtherKey' }));
  });
});
