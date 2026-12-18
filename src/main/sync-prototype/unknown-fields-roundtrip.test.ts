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
    settings: { ...exampleVault.settings, future: 'settings' },
    nodes: [{
      id: 'folder', type: 'folder', name: 'F', future: 'folder', device: { note: 'folder' },
      children: [{
        id: 'ssh', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], future: 'node', device: { note: 'node' },
        authentication: { method: 'agent', future: 'auth' },
      }],
    }],
    workspaces: [{ id: 'ws', name: 'W', layout: { type: 'pane', connectionIds: ['ssh'] }, future: 'ws', device: { note: 'ws' } }],
  } as unknown as Vault;
}

describe('unknown fields round trip', () => {
  it('survives materialize, an editor rebuild without them, preserve and split unchanged', () => {
    const { portable, local } = splitVaultForSync(newerVault());
    expect(JSON.stringify(portable)).toContain('"future"');
    const previous = VaultSchema.parse(materializeVault(portable, local).vault);

    // Editor rebuild: every object is rebuilt from the known fields only (as connectionFromFields does).
    const rebuilt = structuredClone(previous) as unknown as Any;
    delete rebuilt.future; delete rebuilt.device; delete rebuilt.settings.future;
    const folder = rebuilt.nodes[0]; delete folder.future; delete folder.device;
    const ssh = folder.children[0];
    folder.children[0] = { id: ssh.id, type: 'connection', protocol: 'ssh', name: ssh.name, host: ssh.host, port: ssh.port, tags: ssh.tags, authentication: { method: 'agent' } };
    delete rebuilt.workspaces[0].future; delete rebuilt.workspaces[0].device;

    const saved = preserveUnknownFields(previous, rebuilt as unknown as Vault);
    expect(splitVaultForSync(saved).portable).toEqual(portable);
  });
});
