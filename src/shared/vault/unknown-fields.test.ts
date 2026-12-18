import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { exampleVault } from './example';
import {
  AiProviderSchema, AiSettingsSchema, AuthenticationSchema, AutoUploadBindingSchema, ConnectionNodeSchema, ConnectionTimeoutsSchema,
  ContainersOptionsSchema, FolderNodeSchema, KubeconfigSchema, LoginSchema, PortForwardSchema, RdpOptionsSchema, TerminalSettingsSchema,
  TreeActionBindingSchema, TreeActionsSchema, VaultSchema, VaultSettingsSchema, ViewColorsSchema, WorkspaceSchema,
} from './schema';
import { knownNodeFields, knownVaultFields, preserveUnknownFields, shapeOf, variantShapeOf } from './unknown-fields';
import type { Vault } from './types';

type Any = Record<string, any>;
const base = () => structuredClone(exampleVault) as unknown as Any;
const vaultWith = (patch: Any): Vault => ({ ...base(), ...patch }) as unknown as Vault;
const ssh = (extra: Any = {}): Any => ({ id: 'c', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], authentication: { method: 'agent' }, ...extra });
const withNode = (node: Any, extra: Any = {}): Vault => vaultWith({ nodes: [node], ...extra });
const nodeOf = (vault: Vault): Any => (vault as unknown as Any).nodes[0];
const FWD = '11111111-1111-4111-8111-111111111111';
const kube = (kubeconfig: Any): Any => ({ id: 'c', type: 'connection', protocol: 'kubernetes', name: 'K', tags: [], accessHosts: ['h'], kubeconfig, production: false, readOnly: false });

describe('shapeOf', () => {
  it('lists declared keys, unwraps optional and rejects other schemas', () => {
    expect([...shapeOf(LoginSchema)].sort()).toEqual(['commands', 'sudo']);
    expect(shapeOf(LoginSchema.optional())).toEqual(shapeOf(LoginSchema));
    expect(() => shapeOf(z.string())).toThrow('shapeOf: not an object schema');
  });
  it('treats every anchor schema as an object schema', () => {
    for (const schema of [VaultSchema, VaultSettingsSchema, TerminalSettingsSchema, ViewColorsSchema, TreeActionsSchema, TreeActionBindingSchema,
      ConnectionTimeoutsSchema, AiSettingsSchema, AiProviderSchema, FolderNodeSchema, RdpOptionsSchema, LoginSchema, ContainersOptionsSchema,
      AutoUploadBindingSchema, WorkspaceSchema]) expect(shapeOf(schema).size).toBeGreaterThan(0);
    for (const schema of [...AuthenticationSchema.options, ...KubeconfigSchema.options, ...PortForwardSchema.options, ...ConnectionNodeSchema.options])
      expect(shapeOf(schema).size).toBeGreaterThan(0);
  });
});

describe('variantShapeOf', () => {
  it('picks the option whose discriminant accepts the value', () => {
    expect(variantShapeOf(KubeconfigSchema.options, 'source', 'inline')?.has('execConsent')).toBe(true);
    expect(variantShapeOf(KubeconfigSchema.options, 'source', 'auto')?.has('execConsent')).toBe(false);
    expect(variantShapeOf(ConnectionNodeSchema.options, 'protocol', 'zsh')?.has('workingDirectory')).toBe(true);
    expect(variantShapeOf(KubeconfigSchema.options, 'source', 'nope')).toBeUndefined();
  });
});

describe('preserveUnknownFields', () => {
  it('restores unknown fields at root, settings and nested settings anchors', () => {
    const previous = vaultWith({
      future: { a: 1 },
      settings: { ...base().settings, future: 's', terminal: { fontFamily: 'x', fontSize: 12, scrollback: 1000, cursorStyle: 'bar', cursorBlink: true, future: 't' },
        viewColors: { files: 'green', future: 'v' }, timeouts: { future: 'to' }, treeActions: { ssh: { doubleClick: 'x', future: 'b' }, future: 'ta' } },
    });
    const next = structuredClone(previous) as unknown as Any;
    delete next.future; delete next.settings.future; delete next.settings.terminal.future; delete next.settings.viewColors.future;
    delete next.settings.timeouts.future; delete next.settings.treeActions.future; delete next.settings.treeActions.ssh.future;
    expect(preserveUnknownFields(previous, next as Vault)).toEqual(previous);
  });

  it('restores unknown fields on ai, providers, folders, connections and workspaces', () => {
    const provider = { id: 'p', name: 'P', kind: 'openai', model: 'm', future: 'p' };
    const previous = withNode(
      { id: 'f', type: 'folder', name: 'F', future: 'f', children: [ssh({ future: 'c' })] },
      { ai: { providers: [provider], future: 'ai' }, workspaces: [{ id: 'w', name: 'W', layout: { type: 'pane', connectionIds: [] }, future: 'w' }] },
    );
    const next = structuredClone(previous) as unknown as Any;
    delete next.ai.future; delete next.ai.providers[0].future; delete next.nodes[0].future; delete next.nodes[0].children[0].future; delete next.workspaces[0].future;
    expect(preserveUnknownFields(previous, next as Vault)).toEqual(previous);
  });

  it('restores unknown fields of authentication, rdp, kubeconfig, login, containers, timeouts, forwards and autoUpload', () => {
    const fwd = { id: FWD, kind: 'local', localPort: 1, targetHost: 'h', targetPort: 2, auto: false, future: 'fw' };
    const up = { id: 'u', localPath: '/a', remotePath: '/b', future: 'u' };
    const sshNode = ssh({ authentication: { method: 'agent', future: 'a' }, login: { sudo: true, future: 'l' }, containers: { sudo: true, future: 'ct' },
      timeouts: { future: 't' }, forwards: [fwd], autoUpload: [up] });
    const rdp = { id: 'r', type: 'connection', protocol: 'rdp', name: 'R', host: 'h', port: 3389, tags: [], rdp: { clipboard: true, future: 'rdp' } };
    const kubeNode = { ...kube({ source: 'auto', future: 'kc' }), id: 'k', accessHosts: [] };
    const previous = vaultWith({ nodes: [sshNode, rdp, kubeNode] });
    const next = structuredClone(previous) as unknown as Any;
    const [n, r, k] = next.nodes;
    for (const o of [n.authentication, n.login, n.containers, n.timeouts, n.forwards[0], n.autoUpload[0], r.rdp, k.kubeconfig]) delete o.future;
    expect(preserveUnknownFields(previous, next as Vault)).toEqual(previous);
  });

  it('restores device on every reserved anchor', () => {
    const previous = withNode({ id: 'f', type: 'folder', name: 'F', device: { a: 1 }, children: [ssh({ device: { b: 2 } })] },
      { device: { r: 0 }, workspaces: [{ id: 'w', name: 'W', layout: { type: 'pane', connectionIds: [] }, device: { w: 3 } }] });
    const next = structuredClone(previous) as unknown as Any;
    delete next.device; delete next.nodes[0].device; delete next.nodes[0].children[0].device; delete next.workspaces[0].device;
    expect(preserveUnknownFields(previous, next as Vault)).toEqual(previous);
  });

  it('does not overwrite present or null fields, but fills undefined ones', () => {
    const previous = withNode(ssh({ future: 1 }));
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh({ future: 2 })))).future).toBe(2);
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh({ future: null })))).future).toBeNull();
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh({ future: undefined })))).future).toBe(1);
  });

  it('matches nodes by id through folders even after a move', () => {
    const previous = withNode({ id: 'f', type: 'folder', name: 'F', children: [ssh({ future: 'x' })] });
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh()))).future).toBe('x');
  });

  it('does not restore for a different node type, protocol or id', () => {
    const previous = withNode(ssh({ future: 'x' }));
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh({ protocol: 'sftp' })))).future).toBeUndefined();
    expect(nodeOf(preserveUnknownFields(previous, withNode(ssh({ id: 'other' })))).future).toBeUndefined();
    expect(nodeOf(preserveUnknownFields(previous, withNode({ id: 'c', type: 'folder', name: 'F', children: [] }))).future).toBeUndefined();
  });

  describe('revocation stays revocation', () => {
    const revoked = (previousNode: Any, nextNode: Any, path: (n: Any) => Any, key: string) => {
      const result = preserveUnknownFields(withNode(previousNode), withNode(nextNode));
      expect(path(nodeOf(result))).not.toHaveProperty(key);
    };

    it('execConsent of an inline kubeconfig', () => {
      const inline = { source: 'inline', text: 'a' };
      revoked(kube({ ...inline, execConsent: 'x' }), kube(inline), n => n.kubeconfig, 'execConsent');
    });
    it('passphrase of a private key', () => {
      const key = { method: 'privateKey', keyPath: '/k' };
      revoked(ssh({ authentication: { ...key, passphrase: 'p' } }), ssh({ authentication: key }), n => n.authentication, 'passphrase');
    });
    it('password of the rdp node', () => {
      const node = { id: 'c', type: 'connection', protocol: 'rdp', name: 'R', host: 'h', port: 3389, tags: [], rdp: { clipboard: true } };
      revoked({ ...node, password: 'p' }, node, n => n, 'password');
    });
    it.each([['disabled', true], ['jumpHost', 'j'], ['comment', 'c'], ['color', '#fff']])('%s of an ssh node', (key, value) => {
      revoked(ssh({ [key]: value }), ssh(), n => n, key);
    });
    it('apiKey of an ai provider', () => {
      const provider = { id: 'p', name: 'P', kind: 'openai', model: 'm' };
      const result = preserveUnknownFields(vaultWith({ ai: { providers: [{ ...provider, apiKey: 'k' }] } }), vaultWith({ ai: { providers: [provider] } }));
      expect((result as unknown as Any).ai.providers[0]).not.toHaveProperty('apiKey');
    });
    it('password of an ssh authentication when the method is kept', () => {
      revoked(ssh({ authentication: { method: 'password', password: 'p' } }), ssh({ authentication: { method: 'password' } }), n => n.authentication, 'password');
    });
  });

  describe('variants', () => {
    it('an authentication method change brings back neither keyPath nor passphrase', () => {
      const previous = withNode(ssh({ authentication: { method: 'privateKey', keyPath: '/k', passphrase: 'p', future: 'f' } }));
      const result = preserveUnknownFields(previous, withNode(ssh({ authentication: { method: 'agent' } })));
      expect(nodeOf(result).authentication).toEqual({ method: 'agent' });
    });
    it('K9: a known local name kept in a foreign variant is not resurrected by a method or source switch', () => {
      const agent = withNode(ssh({ authentication: { method: 'agent', keyPath: '/old' } }));
      expect(nodeOf(preserveUnknownFields(agent, withNode(ssh({ authentication: { method: 'privateKey', keyPath: '/new' } })))).authentication.keyPath).toBe('/new');
      const auto = withNode(kube({ source: 'auto', path: '/old' }));
      const switched = preserveUnknownFields(auto, withNode(kube({ source: 'file', path: '/new' })));
      expect(nodeOf(switched).kubeconfig).toEqual({ source: 'file', path: '/new' });
    });
    it('a change of kind on a forward brings nothing back', () => {
      const fwd = { id: FWD, kind: 'local', localPort: 1, targetHost: 'h', targetPort: 2, auto: false, future: 'x' };
      const dynamic = { id: FWD, kind: 'dynamic', localPort: 1, auto: false };
      const result = preserveUnknownFields(withNode(ssh({ forwards: [fwd] })), withNode(ssh({ forwards: [dynamic] })));
      expect(nodeOf(result).forwards[0]).toEqual(dynamic);
      expect(nodeOf(result).forwards[0]).not.toHaveProperty('targetHost');
      expect(nodeOf(result).forwards[0]).not.toHaveProperty('future');
    });
    it('a declared forward field left out under the same kind does not come back', () => {
      const fwd = { id: FWD, kind: 'local', localPort: 1, targetHost: 'h', targetPort: 2, auto: false, future: 'x' };
      const { targetHost: _dropped, ...without } = fwd;
      const result = preserveUnknownFields(withNode(ssh({ forwards: [fwd] })), withNode(ssh({ forwards: [without] })));
      expect(nodeOf(result).forwards[0]).not.toHaveProperty('targetHost');
      expect(nodeOf(result).forwards[0].future).toBe('x');
    });
  });

  it('skips ids that occur twice in previous', () => {
    const ws = (id: string, future: string) => ({ id, name: 'W', layout: { type: 'pane', connectionIds: [] }, future, device: { future } });
    const provider = (future: string) => ({ id: 'p', name: 'P', kind: 'openai', model: 'm', future });
    const fwd = (future: string) => ({ id: FWD, kind: 'dynamic', localPort: 1, auto: false, future });
    const up = (future: string) => ({ id: 'u', localPath: '/a', remotePath: '/b', future });
    const dup = (id: string, future: string) => ssh({ id, future, forwards: [fwd('a'), fwd('b')], autoUpload: [up('a'), up('b')] });
    const previous = vaultWith({ nodes: [dup('c', 'a'), dup('c', 'b'), dup('d', 'd')], workspaces: [ws('w', '1'), ws('w', '2'), ws('x', '3')], ai: { providers: [provider('1'), provider('2')] } });
    const next = vaultWith({
      nodes: [ssh({ forwards: [{ id: FWD, kind: 'dynamic', localPort: 1, auto: false }], autoUpload: [{ id: 'u', localPath: '/a', remotePath: '/b' }] }),
        ssh({ id: 'd', forwards: [{ id: FWD, kind: 'dynamic', localPort: 1, auto: false }], autoUpload: [{ id: 'u', localPath: '/a', remotePath: '/b' }] })],
      workspaces: [ws('w', '9'), ws('x', '9')].map(({ future: _f, device: _d, ...rest }) => rest),
      ai: { providers: [{ id: 'p', name: 'P', kind: 'openai', model: 'm' }] },
    });
    const result = preserveUnknownFields(previous, next) as unknown as Any;
    expect(result.nodes[0]).not.toHaveProperty('future');
    // node d is unique, but its forwards and uploads carry duplicate ids
    expect(result.nodes[1].future).toBe('d');
    expect(result.nodes[1].forwards[0]).not.toHaveProperty('future');
    expect(result.nodes[1].autoUpload[0]).not.toHaveProperty('future');
    expect(result.ai.providers[0]).not.toHaveProperty('future');
    expect(result.workspaces[0]).not.toHaveProperty('future');
    expect(result.workspaces[0]).not.toHaveProperty('device');
    expect(result.workspaces[1]).toMatchObject({ future: '3', device: { future: '3' } });
  });

  it('never creates absent anchors', () => {
    const previous = withNode(ssh({ login: { sudo: true, future: 1 }, containers: { future: 2 } }), { ai: { providers: [], future: 3 } });
    const next = withNode(ssh());
    delete (next as unknown as Any).ai;
    const result = preserveUnknownFields(previous, next) as unknown as Any;
    expect(result.nodes[0]).not.toHaveProperty('login');
    expect(result.nodes[0]).not.toHaveProperty('containers');
    expect(result).not.toHaveProperty('ai');
  });

  it('treats an unknown field named like an anchor on another protocol as plain data', () => {
    const local = { id: 'c', type: 'connection', protocol: 'bash', name: 'B', tags: [] };
    const result = preserveUnknownFields(withNode({ ...local, login: { future: 1 } }), withNode({ ...local, login: {} }));
    expect(nodeOf(result).login).toEqual({});
  });

  it('does not touch the prototype for a __proto__ key and skips forbidden names', () => {
    const previous = withNode(ssh());
    Object.defineProperty(previous, '__proto__', { value: { polluted: true }, enumerable: true, configurable: true, writable: true });
    Object.defineProperty(previous, 'constructor', { value: 1, enumerable: true, configurable: true, writable: true });
    const result = preserveUnknownFields(previous, withNode(ssh()));
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect((result as unknown as Any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(result, 'constructor')).toBe(false);
  });

  it('is pure and returns a deep copy', () => {
    const previous = withNode(ssh({ future: { deep: [1] } }));
    const next = withNode(ssh());
    const before = JSON.stringify([previous, next]);
    const result = preserveUnknownFields(previous, next);
    expect(JSON.stringify([previous, next])).toBe(before);
    expect(nodeOf(result).future).toEqual({ deep: [1] });
    expect(nodeOf(result).future).not.toBe(nodeOf(previous).future);
    expect(result).not.toBe(next);
  });
});

describe('knownNodeFields / knownVaultFields', () => {
  const full = (): Vault => {
    const fwd = { id: 'fw', kind: 'local', bindPort: 1, host: 'h', port: 2, future: 'fw' };
    const sshNode = ssh({ future: 'n', device: { a: 1 }, authentication: { method: 'agent', future: 'a' }, login: { future: 'l' }, containers: { future: 'c' },
      timeouts: { future: 't' }, forwards: [fwd], autoUpload: [{ id: 'u', localPath: '/a', remotePath: '/b', future: 'u' }] });
    const rdpNode = { id: 'r', type: 'connection', protocol: 'rdp', name: 'R', host: 'h', port: 3389, tags: [], rdp: { clipboard: true, future: 'rdp' } };
    const kubeNode = { ...kube({ source: 'auto', future: 'kc' }), id: 'k', accessHosts: [] };
    return vaultWith({
      future: 1, device: { r: 1 },
      settings: { ...base().settings, future: 's', terminal: { fontFamily: 'x', fontSize: 12, scrollback: 1000, cursorStyle: 'bar', cursorBlink: true, future: 't' },
        viewColors: { future: 'v' }, timeouts: { future: 't' }, treeActions: { future: 'g', ssh: { future: 'b' } } },
      ai: { providers: [{ id: 'p', name: 'P', kind: 'openai', model: 'm', future: 'p' }], future: 'ai' },
      nodes: [{ id: 'f', type: 'folder', name: 'F', future: 'f', device: { d: 1 }, children: [sshNode, rdpNode, kubeNode] }],
      workspaces: [{ id: 'w', name: 'W', layout: { type: 'pane', connectionIds: [] }, future: 'w', device: { w: 1 } }],
    });
  };

  it('knownVaultFields removes future and device everywhere and leaves the input alone', () => {
    const input = full();
    const before = JSON.stringify(input);
    const out = knownVaultFields(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(JSON.stringify(out)).not.toMatch(/future|"device"/);
    expect(out.nodes).toHaveLength(1);
    expect((out as unknown as Any).nodes[0].children).toHaveLength(3);
    expect(out.settings.theme).toBe(input.settings.theme);
  });

  it('visits duplicate workspace and provider ids each with its own schema', () => {
    const ws = (future: string) => ({ id: 'w', name: 'W', layout: { type: 'pane', connectionIds: [] }, future, device: { future } });
    const provider = (future: string) => ({ id: 'p', name: 'P', kind: 'openai', model: 'm', future });
    const out = knownVaultFields(vaultWith({ workspaces: [ws('1'), ws('2')], ai: { providers: [provider('1'), provider('2')] } }));
    expect(JSON.stringify(out)).not.toMatch(/future|"device"/);
  });

  it('knownNodeFields removes them from the node tree and leaves the input alone', () => {
    const nodes = (full() as unknown as Any).nodes;
    const before = JSON.stringify(nodes);
    const out = knownNodeFields(nodes);
    expect(JSON.stringify(nodes)).toBe(before);
    expect(JSON.stringify(out)).not.toMatch(/future|"device"/);
    expect(JSON.stringify(out)).toContain('"host":"h"');
    expect(JSON.stringify(knownNodeFields([ssh({ future: 1 }), ssh({ future: 2 })] as never))).not.toContain('future');
  });
});
