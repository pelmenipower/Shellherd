import { describe, expect, it } from 'vitest';
import { exampleVault } from '../../shared/vault/example';
import { VaultSchema } from '../../shared/vault/schema';
import { preserveUnknownFields } from '../../shared/vault/unknown-fields';
import type { Vault } from '../../shared/vault/types';
import { materializeVault, splitVaultForSync } from './vault-merge';

type Any = Record<string, any>;

/** A vault as a newer device writes it: unknown fields at every level, device areas on the four reserved anchors. */
function newerVault(): Vault {
  return {
    ...structuredClone(exampleVault),
    future: { root: 1 },
    device: { note: 'root' },
    settings: { ...exampleVault.settings, future: 'settings', terminal: { fontFamily: 'x', fontSize: 12, scrollback: 1000, cursorStyle: 'bar', cursorBlink: true, future: 'terminal' } },
    nodes: [{
      id: 'folder', type: 'folder', name: 'F', future: 'folder', device: { note: 'folder' },
      children: [{
        id: 'ssh', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], future: 'node', device: { note: 'node' },
        authentication: { method: 'privateKey', keyPath: '/new/key', future: 'auth' },
      }],
    }],
    workspaces: [{ id: 'ws', name: 'W', layout: { type: 'pane', connectionIds: ['ssh'] }, future: 'ws', device: { note: 'ws' } }],
  } as unknown as Vault;
}

/** The same vault as an older device holds it: no unknown fields, but its own device area, window and private key. */
function olderVault(): Vault {
  return {
    ...structuredClone(exampleVault),
    device: { note: 'old root' },
    nodes: [{
      id: 'folder', type: 'folder', name: 'F', device: { note: 'old folder' },
      children: [{
        id: 'ssh', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], device: { note: 'old node' },
        authentication: { method: 'privateKey', keyPath: '/old/key' },
        forwards: [{ id: '11111111-1111-4111-8111-111111111111', kind: 'dynamic', localPort: 1080, auto: false, future: 'forward' }],
      }],
    }],
    workspaces: [{
      id: 'ws', name: 'W', layout: { type: 'pane', connectionIds: ['ssh'] }, device: { note: 'old ws' },
      windows: [{ bounds: { x: 1, y: 2, width: 800, height: 600 }, layout: { type: 'pane', connectionIds: ['ssh'] } }],
    }],
  } as unknown as Vault;
}

describe('unknown fields round trip', () => {
  it('survives an older device materializing a newer state, an editor rebuild, preserve and split unchanged', () => {
    const { portable } = splitVaultForSync(newerVault());
    expect(JSON.stringify(portable)).toContain('"future"');
    const { local } = splitVaultForSync(olderVault());
    const materialized = materializeVault(portable, local);
    expect(materialized.needsBindings).toEqual([]);
    const previous = VaultSchema.parse(materialized.vault);
    const prev = previous as unknown as Any;
    // The device areas and the private key are the older device's own, the unknown fields are the newer device's.
    expect(prev.device).toEqual({ note: 'old root' });
    expect(prev.nodes[0].device).toEqual({ note: 'old folder' });
    expect(prev.nodes[0].children[0].device).toEqual({ note: 'old node' });
    expect(prev.nodes[0].children[0].authentication.keyPath).toBe('/old/key');
    expect(prev.workspaces[0].device).toEqual({ note: 'old ws' });
    expect(prev.workspaces[0].windows).toHaveLength(1);
    expect(prev.settings.terminal.future).toBe('terminal');
    expect(prev.nodes[0].children[0].forwards[0].future).toBe('forward');

    // Editor rebuild: every object is rebuilt from the known fields only (as connectionFromFields does).
    const rebuilt = structuredClone(previous) as unknown as Any;
    delete rebuilt.future; delete rebuilt.device; delete rebuilt.settings.future; delete rebuilt.settings.terminal.future;
    const folder = rebuilt.nodes[0]; delete folder.future; delete folder.device;
    const ssh = folder.children[0];
    const forward = { ...ssh.forwards[0] }; delete forward.future;
    folder.children[0] = {
      id: ssh.id, type: 'connection', protocol: 'ssh', name: ssh.name, host: ssh.host, port: ssh.port, tags: ssh.tags,
      authentication: { method: 'privateKey', keyPath: ssh.authentication.keyPath }, forwards: [forward],
    };
    delete rebuilt.workspaces[0].future; delete rebuilt.workspaces[0].device;

    const saved = preserveUnknownFields(previous, rebuilt as unknown as Vault);
    const resplit = splitVaultForSync(saved);
    expect(resplit.portable).toEqual(portable);
    expect(resplit.local).toEqual(splitVaultForSync(previous).local);
  });
});
