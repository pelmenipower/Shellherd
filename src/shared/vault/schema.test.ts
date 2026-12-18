import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ConnectionNodeSchema,
  FolderNodeSchema,
  LOGIN_LIMITS,
  EncryptedVaultFileSchema,
  TerminalSettingsSchema,
  VaultSchema,
  VaultSettingsSchema,
  WorkspacePaneSchema,
  WorkspaceSchema,
} from './schema';
import { DEFAULT_TERMINAL_SETTINGS } from './terminal-settings';
import { exampleVault } from './example';
import type { Vault } from './types';


describe('ConnectionNodeSchema login block', () => {
    const ssh = { id: 'c', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], authentication: { method: 'agent' } };
    const ok = (commands: string[]) => ConnectionNodeSchema.safeParse({ ...ssh, login: { commands } }).success;

    it('keeps login through the parse and treats it as optional', () => {
        const login = { sudo: true, commands: ['uptime', 'df -h /'] };
        expect(ConnectionNodeSchema.parse({ ...ssh, login })).toMatchObject({ login });
        expect(ConnectionNodeSchema.parse(ssh)).not.toHaveProperty('login');
    });

    it('rejects Tab, ESC, DEL and C1 controls', () => {
        for (const bad of ['a\tb', 'a\x1bb', 'a\x7fb', 'a\u009b6n', 'a\nb', '']) expect(ok([bad])).toBe(false);
        expect(ok(['plain command'])).toBe(true);
    });

    it('keeps schema.ts free of raw control characters', () => {
        const source = readFileSync(new URL('./schema.ts', import.meta.url), 'utf8');
        expect(source).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/);
    });

    it('enforces the limits', () => {
        expect(ok(Array(LOGIN_LIMITS.lines).fill('x'.repeat(LOGIN_LIMITS.length)))).toBe(true);
        expect(ok(Array(LOGIN_LIMITS.lines + 1).fill('x'))).toBe(false);
        expect(ok(['x'.repeat(LOGIN_LIMITS.length + 1)])).toBe(false);
    });
});

describe('ConnectionNodeSchema', () => {
    it('accepts a kubernetes connection and keeps old vaults valid', () => {
        const cluster = { id: 'k1', type: 'connection', name: 'k8s', tags: [], protocol: 'kubernetes', accessHosts: ['cp1'],
            kubeconfig: { source: 'auto' }, production: true, readOnly: false };
        expect(ConnectionNodeSchema.safeParse(cluster).success).toBe(true);
        expect(ConnectionNodeSchema.safeParse({ ...cluster, accessHosts: [] }).success).toBe(false);
        expect(ConnectionNodeSchema.safeParse({ ...cluster, namespace: 'Shop' }).success).toBe(false);
    });

    it('validates direct kubeconfig sources against accessHosts', () => {
        const base = { id: 'k1', type: 'connection', name: 'k8s', tags: [], protocol: 'kubernetes', production: false, readOnly: false };
        const ok = (extra: object) => ConnectionNodeSchema.safeParse({ ...base, ...extra }).success;
        const inline = (extra: object = {}) => ({ accessHosts: [], kubeconfig: { source: 'inline', text: 'apiVersion: v1', ...extra } });
        const file = (path: string) => ({ accessHosts: [], kubeconfig: { source: 'file', path } });
        expect(ok(inline())).toBe(true);
        expect(ok(inline({ execConsent: '/bin/login --x' }))).toBe(true);
        for (const path of ['~/.kube/config', '~\\.kube\\config', 'C:\\u\\.kube\\config', '/home/u/.kube/config']) expect(ok(file(path))).toBe(true);
        expect(ok({ ...inline(), accessHosts: ['cp1'] })).toBe(false);
        expect(ok({ accessHosts: [], kubeconfig: { source: 'auto' } })).toBe(false);
        expect(ok({ ...file('/a/b'), accessHosts: ['cp1'] })).toBe(false);
        expect(ok(inline({ text: 'x'.repeat(65_537) }))).toBe(false);
        expect(ok(inline({ text: 'a\0b' }))).toBe(false);
        expect(ok(inline({ execConsent: 'x'.repeat(4097) }))).toBe(false);
        expect(ok(inline({ execConsent: 'a\nb' }))).toBe(false);
        for (const path of ['\\\\?\\x', '\\\\server\\share\\c', '//server/c', '/\\server\\share\\c', 'rel/c']) expect(ok(file(path))).toBe(false);
    });

    it('accepts optional https addresses for Argo CD and Harbor and refuses anything else there', () => {
        const cluster = { id: 'k1', type: 'connection', name: 'k8s', tags: [], protocol: 'kubernetes', accessHosts: ['cp1'],
            kubeconfig: { source: 'auto' }, production: true, readOnly: false };
        expect(ConnectionNodeSchema.parse({ ...cluster, argoUrl: 'https://argocd.example.test', harborUrl: 'https://harbor.example.test:8443/sub' }))
            .toMatchObject({ argoUrl: 'https://argocd.example.test', harborUrl: 'https://harbor.example.test:8443/sub' });
        expect(ConnectionNodeSchema.parse(cluster)).not.toHaveProperty('argoUrl');
        for (const value of ['http://argocd.example.test', 'https://u@argocd.example.test', 'https://u:p@argocd.example.test', 'https://argocd.example.test/?a=1',
            'https://argocd.example.test/#x', 'javascript:alert(1)', '', `https://argocd.example.test/${'x'.repeat(513)}`]) {
            expect(ConnectionNodeSchema.safeParse({ ...cluster, argoUrl: value }).success).toBe(false);
            expect(ConnectionNodeSchema.safeParse({ ...cluster, harborUrl: value }).success).toBe(false);
        }
        expect(ConnectionNodeSchema.safeParse({ ...cluster, argoUrl: 42 }).success).toBe(false);
    });

    it('keeps the disabled flag and treats it as optional', () => {
        const connection = { id: 'c', type: 'connection', protocol: 'cmd', name: 'CMD', tags: [] };
        expect(ConnectionNodeSchema.parse({ ...connection, disabled: true })).toMatchObject({ disabled: true });
        expect(ConnectionNodeSchema.safeParse(connection).success).toBe(true);
        expect(ConnectionNodeSchema.safeParse({ ...connection, disabled: 'yes' }).success).toBe(false);
    });

    it('accepts a valid SSH connection', () => {
        const connection = {
            id: 'connection-api',
            type: 'connection',
            protocol: 'ssh',
            name: 'API Server',
            host: 'api.example.local',
            port: 22,
            username: 'developer',
            authentication: {
                method: 'agent',
            },
            tags: ['development'],
        };

        const result = ConnectionNodeSchema.safeParse(connection);

        expect(result.success).toBe(true);
    });

    it('rejects a port represented as text', () => {
        const connection = {
            id: 'connection-api',
            type: 'connection',
            name: 'API Server',
            host: 'api.example.local',
            port: '22',
            authentication: {
                method: 'agent',
            },
            tags: [],
        };

        const result = ConnectionNodeSchema.safeParse(connection);

        expect(result.success).toBe(false)
    });

    it('rejects ports outside the valid range', () => {
        const connection = {
            id: 'connection-api',
            type: 'connection',
            name: 'API Server',
            host: 'api.example.local',
            port: 100_000,
            username: 'developer',
            authentication: {
                method: 'agent',
            },
            tags: ['development'],
        };

        const result = ConnectionNodeSchema.safeParse(connection);

        expect(result.success).toBe(false)
    });
});

describe('VaultSchema', () => {
  it('round-trips optional connection appearance without requiring it in old vaults', () => {
    const node = { id: 'appearance', type: 'connection', protocol: 'ssh', name: 'DB', host: 'example.test', port: 22, authentication: { method: 'agent' }, tags: [] };
    expect(ConnectionNodeSchema.parse(node).icon).toBeUndefined();
    const vault = VaultSchema.parse({ ...exampleVault, nodes: [{ ...node, icon: 'database', color: '#fbbf24' }] });
    expect(vault.nodes[0]).toMatchObject({ icon: 'database', color: '#fbbf24' });
    expect(ConnectionNodeSchema.safeParse({ ...node, icon: 'unknown' }).success).toBe(false);
  });
  it('accepts a complete valid vault', () => {
    const result = VaultSchema.safeParse(exampleVault);

    expect(result.success).toBe(true);
  });

  it('rejects an unsupported theme', () => {
    const invalidVault = {
      ...exampleVault,

      settings: {
        ...exampleVault.settings,
        theme: 'neon',
      },
    };

    const result = VaultSchema.safeParse(invalidVault);

    expect(result.success).toBe(false);
  });
});

describe('unknown fields are kept (compatibility rule 6)', () => {
  const ssh = { id: 'c', type: 'connection', protocol: 'ssh', name: 'S', host: 'h', port: 22, tags: [], authentication: { method: 'agent' } };
  const settings = { theme: 'dark', autoLockMinutes: 5, confirmBeforeClosingSession: true };
  const keeps = (schema: { parse(value: unknown): unknown }, value: object) => expect(schema.parse(value)).toEqual(value);
  const uuid = '3f2b1c4e-5a6d-4e7f-8a9b-0c1d2e3f4a5b';

  it('keeps future on the vault root, settings and its sub-objects, ai and providers', () => {
    const input = {
      ...exampleVault, future: 1,
      settings: { ...settings, future: 1, terminal: { ...DEFAULT_TERMINAL_SETTINGS, future: 1 }, viewColors: { files: 'red', future: 1 },
        treeActions: { ssh: { doubleClick: 'files', future: 1 }, future: 1 },
        timeouts: { idleMinutes: 5, keepaliveSeconds: 10, keepaliveCount: 3, connectSeconds: 20, future: 1 } },
      ai: { future: 1, providers: [{ id: 'p', name: 'P', kind: 'openai', model: 'm', future: 1 }] },
    };
    expect(VaultSchema.parse(input)).toEqual(input);
  });

  it('keeps future on folders, workspaces, panes, splits, views, windows and bounds', () => {
    const pane = { type: 'pane', connectionIds: [], future: 1 };
    const view = { name: 'V', layout: pane, future: 1 };
    const workspace = {
      id: 'w', name: 'W', future: 1, layout: { type: 'split', direction: 'horizontal', ratio: 0.5, first: pane, second: pane, future: 1 },
      views: [view],
      windows: [{ bounds: { x: 0, y: 0, width: 400, height: 300, future: 1 }, layout: pane, views: [view], future: 1 }],
    };
    keeps(WorkspaceSchema, workspace);
    keeps(FolderNodeSchema, { id: 'f', type: 'folder', name: 'F', future: 1, children: [] });
  });

  it('keeps future on every protocol variant and every authentication method', () => {
    for (const authentication of [{ method: 'agent', future: 1 }, { method: 'password', password: 'x', future: 1 }, { method: 'privateKey', keyPath: '/k', future: 1 }]) {
      keeps(ConnectionNodeSchema, { ...ssh, future: 1, authentication });
    }
    keeps(ConnectionNodeSchema, { ...ssh, protocol: 'sftp', future: 1 });
    keeps(ConnectionNodeSchema, { id: 'r', type: 'connection', protocol: 'rdp', name: 'R', host: 'h', port: 3389, tags: [], future: 1, rdp: { clipboard: true, future: 1 } });
    keeps(ConnectionNodeSchema, { id: 'l', type: 'connection', protocol: 'bash', name: 'L', tags: [], future: 1 });
    keeps(ConnectionNodeSchema, { id: 'a', type: 'connection', protocol: 'aicli', tool: 'claude', name: 'A', tags: [], future: 1 });
  });

  it('keeps future in login, containers, timeouts, forwards and autoUpload', () => {
    keeps(ConnectionNodeSchema, { ...ssh, login: { sudo: true, future: 1 }, containers: { sudo: true, future: 1 }, timeouts: { idleMinutes: 5, future: 1 },
      forwards: [{ id: uuid, kind: 'dynamic', localPort: 1080, auto: false, future: 1 }],
      autoUpload: [{ id: uuid, localPath: 'C:\\a', remotePath: '/a', excludes: [], enabled: true, future: 1 }] });
  });

  it('keeps future on every kubeconfig source', () => {
    const base = { id: 'k', type: 'connection', protocol: 'kubernetes', name: 'K', tags: [], production: false, readOnly: false, future: 1 };
    keeps(ConnectionNodeSchema, { ...base, accessHosts: ['h'], kubeconfig: { source: 'auto', future: 1 } });
    keeps(ConnectionNodeSchema, { ...base, accessHosts: ['h'], kubeconfig: { source: 'path', path: '/k', future: 1 } });
    keeps(ConnectionNodeSchema, { ...base, accessHosts: [], kubeconfig: { source: 'inline', text: 'a', future: 1 } });
    keeps(ConnectionNodeSchema, { ...base, accessHosts: [], kubeconfig: { source: 'file', path: '/k', future: 1 } });
  });

  it('keeps names that belong to another variant (K9)', () => {
    keeps(ConnectionNodeSchema, { ...ssh, authentication: { method: 'agent', keyPath: '/k' } });
    keeps(ConnectionNodeSchema, { id: 'k', type: 'connection', protocol: 'kubernetes', name: 'K', tags: [], production: false, readOnly: false, accessHosts: ['h'], kubeconfig: { source: 'auto', path: '/k' } });
  });

  it('still rejects what is strict or an unknown value of a known field', () => {
    const pane = { type: 'pane', connectionIds: ['a'] };
    expect(WorkspacePaneSchema.safeParse({ ...pane, containerTabs: [{ index: 0, mode: 'shell', target: { kind: 'container', id: 'x' }, future: 1 }] }).success).toBe(false);
    expect(WorkspacePaneSchema.safeParse({ ...pane, kubeTabs: [{ index: 0, view: {}, future: 1 }] }).success).toBe(false);
    expect(ConnectionNodeSchema.safeParse({ ...ssh, protocol: 'future' }).success).toBe(false);
    expect(ConnectionNodeSchema.safeParse({ id: 'k', type: 'connection', protocol: 'kubernetes', name: 'K', tags: [], production: false, readOnly: false, accessHosts: ['h'], kubeconfig: { source: 'future' } }).success).toBe(false);
    expect(ConnectionNodeSchema.safeParse({ ...ssh, icon: 'future' }).success).toBe(false);
  });

  it('does not let a __proto__ key from JSON reach the output', () => {
    const parsed = VaultSchema.parse(JSON.parse(JSON.stringify({ ...exampleVault }).replace(/^\{/, '{"__proto__":{"polluted":true},')));
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.hasOwn(parsed, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('declares device on root, folder, connection and workspace, and rejects a non-object', () => {
    const device = { future: { a: 1 } };
    expect(VaultSchema.parse({ ...exampleVault, device }).device).toEqual(device);
    expect(FolderNodeSchema.parse({ id: 'f', type: 'folder', name: 'F', children: [], device }).device).toEqual(device);
    expect(ConnectionNodeSchema.parse({ ...ssh, device })).toMatchObject({ device });
    expect(WorkspaceSchema.parse({ ...exampleVault.workspaces[0], device }).device).toEqual(device);
    expect(VaultSchema.safeParse({ ...exampleVault, device: 5 }).success).toBe(false);
    expect(FolderNodeSchema.safeParse({ id: 'f', type: 'folder', name: 'F', children: [], device: 5 }).success).toBe(false);
    expect(ConnectionNodeSchema.safeParse({ ...ssh, device: [] }).success).toBe(false);
    expect(WorkspaceSchema.safeParse({ ...exampleVault.workspaces[0], device: 'x' }).success).toBe(false);
  });
});

describe('EncryptedVaultFileSchema', () => {
  it('rejects dangerous Argon2 memory settings', () => {
    const file = {
      format: 'terminus-encrypted-vault',
      version: 1,

      kdf: {
        algorithm: 'argon2id',
        salt: 'c2FsdA==',
        memoryKiB: 10_000_000,
        iterations: 3,
        parallelism: 1,
      },

      cipher: {
        algorithm: 'aes-256-gcm',
        nonce: 'bm9uY2U=',
        authTag: 'dGFn',
      },

      payload: 'ZW5jcnlwdGVk',
    };

    const result = EncryptedVaultFileSchema.safeParse(file);

    expect(result.success).toBe(false);
  });
});

describe('WorkspacePaneSchema containerViews', () => {
  const pane = { type: 'pane', connectionIds: ['a', 'b'] };
  it('keeps old panes valid and accepts positions', () => {
    expect(WorkspacePaneSchema.safeParse(pane).success).toBe(true);
    expect(WorkspacePaneSchema.safeParse({ ...pane, containerViews: [0, 3] }).success).toBe(true);
  });
  it('rejects out-of-range positions', () => {
    expect(WorkspacePaneSchema.safeParse({ ...pane, containerViews: [64] }).success).toBe(false);
    expect(WorkspacePaneSchema.safeParse({ ...pane, containerViews: [-1] }).success).toBe(false);
    expect(WorkspacePaneSchema.safeParse({ ...pane, containerViews: [{ index: 64, runtime: 'docker' }] }).success).toBe(false);
  });
  it('accepts objects with a fixed runtime', () => {
    const ok = (containerViews: unknown[]) => WorkspacePaneSchema.safeParse({ ...pane, containerViews }).success;
    expect(ok([{ index: 0, runtime: 'docker' }])).toBe(true);
    expect(ok([{ index: 0 }])).toBe(true);
    expect(ok([0, { index: 2, runtime: 'podman' }])).toBe(true);
  });
  it('rejects unknown runtimes and extra keys', () => {
    const ok = (containerViews: unknown[]) => WorkspacePaneSchema.safeParse({ ...pane, containerViews }).success;
    expect(ok([{ index: 0, runtime: 'proxmox' }])).toBe(false);
    expect(ok([{ index: 0, extra: 1 }])).toBe(false);
  });
});

describe('autoUpload bindings', () => {
    const id = '3f2b1c4e-5a6d-4e7f-8a9b-0c1d2e3f4a5b';
    const binding = { id, localPath: 'C:\\Projekte\\app', remotePath: '/srv/app', excludes: ['.git'], enabled: true };
    const host = { id: 'c', type: 'connection', name: 'S', tags: [], host: 'h', port: 22, authentication: { method: 'agent' } };
    const ssh = (autoUpload?: unknown) => ConnectionNodeSchema.safeParse({ ...host, protocol: 'ssh', ...(autoUpload === undefined ? {} : { autoUpload }) });
    const sftp = (autoUpload?: unknown) => ConnectionNodeSchema.safeParse({ ...host, protocol: 'sftp', autoUpload });

    it('keeps vaults without bindings valid and accepts a binding on SSH and SFTP', () => {
        expect(ssh().success).toBe(true);
        expect(ssh([binding]).success).toBe(true);
        expect(sftp([binding]).success).toBe(true);
        expect(ssh([{ ...binding, localPath: '\\\\server\\share\\x' }]).success).toBe(true);
    });

    it('rejects unusable bindings', () => {
        for (const bad of [
            { ...binding, localPath: 'app' },
            { ...binding, localPath: '\\\\?\\C:\\x' },
            { ...binding, localPath: '\\\\.\\C:\\x' },
            { ...binding, localPath: '\\\\?/C:/x' },
            { ...binding, localPath: '\\\\./pipe/x' },
            { ...binding, localPath: '\\\\.\\pipe\\x' },
            { ...binding, localPath: '\\\\?' },
            { ...binding, localPath: '\\\\.' },
            { ...binding, remotePath: 'srv/app' },
            { ...binding, excludes: ['a\tb'] },
        ]) expect(ssh([bad]).success).toBe(false);
        expect(ssh([binding, { ...binding }]).success).toBe(false);
        const many = Array.from({ length: 17 }, (_, index) => ({ ...binding, id: `3f2b1c4e-5a6d-4e7f-8a9b-0c1d2e3f4a${String(index).padStart(2, '0')}` }));
        expect(ssh(many).success).toBe(false);
        expect(ssh(many.slice(0, 16)).success).toBe(true);
    });

    it('keeps unknown binding fields instead of rejecting them', () => {
        const parsed = ssh([{ ...binding, future: 1 }]);
        expect(parsed.success && parsed.data.protocol === 'ssh' ? parsed.data.autoUpload?.[0] : undefined).toEqual({ ...binding, future: 1 });
    });
});

describe('jump host and port forwards', () => {
    const uuid = (index: number) => `3f2b1c4e-5a6d-4e7f-8a9b-${String(index).padStart(12, '0')}`;
    const host = { id: 'c', type: 'connection', name: 'S', tags: [], host: 'h', port: 22, authentication: { method: 'agent' } };
    const ssh = (extra: object) => ConnectionNodeSchema.safeParse({ ...host, protocol: 'ssh', ...extra });
    const sftp = (extra: object) => ConnectionNodeSchema.safeParse({ ...host, protocol: 'sftp', ...extra });
    const local = { id: uuid(1), kind: 'local', localPort: 15432, targetHost: 'db-internal', targetPort: 5432, auto: true };
    const remote = { id: uuid(2), kind: 'remote', remotePort: 8080, targetHost: 'localhost', targetPort: 80, auto: false };
    const dynamic = { id: uuid(3), kind: 'dynamic', localPort: 1080, auto: false };

    it('accepts a jump host on SSH and SFTP and rejects an empty one', () => {
        expect(ssh({ jumpHost: 'web-01' }).success).toBe(true);
        expect(sftp({ jumpHost: 'web-01' }).success).toBe(true);
        expect(ssh({ jumpHost: '' }).success).toBe(false);
    });

    it('accepts all three forward kinds on SSH', () => {
        expect(ssh({ forwards: [local, remote, dynamic] }).success).toBe(true);
        expect(ssh({ forwards: [{ ...local, targetHost: 'a b' }] }).success).toBe(false);
    });

    it('rejects a duplicate forward id', () => {
        expect(ssh({ forwards: [local, { ...remote, id: local.id }] }).success).toBe(false);
    });

    it('allows at most 16 forwards', () => {
        const many = Array.from({ length: 17 }, (_, index) => ({ ...dynamic, id: uuid(100 + index) }));
        expect(ssh({ forwards: many.slice(0, 16) }).success).toBe(true);
        expect(ssh({ forwards: many }).success).toBe(false);
    });

    it('rejects port 0', () => {
        expect(ssh({ forwards: [{ ...local, localPort: 0 }] }).success).toBe(false);
        expect(ssh({ forwards: [{ ...remote, remotePort: 0 }] }).success).toBe(false);
    });

    it('keeps forwards on SFTP as an unknown field instead of rejecting the connection', () => {
        const parsed = sftp({ forwards: [local] });
        expect(parsed.success).toBe(true);
        expect(parsed.data).toMatchObject({ forwards: [local] });
    });
});

describe('TerminalSettingsSchema', () => {
    const ok = (patch: Record<string, unknown>) => TerminalSettingsSchema.safeParse({ ...DEFAULT_TERMINAL_SETTINGS, ...patch }).success;

    it('accepts the defaults and values on the limits', () => {
        expect(ok({})).toBe(true);
        expect(ok({ fontFamily: 'Fira Code', fontSize: 8, scrollback: 50_000, cursorStyle: 'underline', cursorBlink: false })).toBe(true);
        expect(ok({ fontSize: 32, scrollback: 1_000, cursorStyle: 'bar' })).toBe(true);
    });

    it('rejects font names with quotes, commas or more than 64 characters', () => {
        expect(ok({ fontFamily: 'A"B' })).toBe(false);
        expect(ok({ fontFamily: 'A,B' })).toBe(false);
        expect(ok({ fontFamily: 'a'.repeat(65) })).toBe(false);
        expect(ok({ fontFamily: 'a'.repeat(64) })).toBe(true);
    });

    it('rejects sizes and scrollback outside the limits', () => {
        for (const fontSize of [7, 33, 14.5]) expect(ok({ fontSize })).toBe(false);
        for (const scrollback of [999, 50_001]) expect(ok({ scrollback })).toBe(false);
    });

    it('rejects unknown cursor styles', () => {
        expect(ok({ cursorStyle: 'beam' })).toBe(false);
    });

    it('treats a missing terminal block as valid in the vault settings', () => {
        const settings = { theme: 'dark', autoLockMinutes: 10, confirmBeforeClosingSession: true };
        expect(VaultSettingsSchema.safeParse(settings).success).toBe(true);
        expect(VaultSettingsSchema.safeParse({ ...settings, terminal: DEFAULT_TERMINAL_SETTINGS }).success).toBe(true);
        expect(VaultSettingsSchema.safeParse({ ...settings, terminal: { ...DEFAULT_TERMINAL_SETTINGS, fontSize: 7 } }).success).toBe(false);
    });
});

describe('VaultSettingsSchema viewColors', () => {
    const base = { theme: 'dark', autoLockMinutes: 5, confirmBeforeClosingSession: true };
    it('accepts all seven colors', () => {
        for (const c of ['none', 'red', 'orange', 'yellow', 'green', 'blue', 'violet']) {
            expect(VaultSettingsSchema.safeParse({ ...base, viewColors: { files: c } }).success).toBe(true);
        }
    });
    it('rejects an unknown color', () => {
        expect(VaultSettingsSchema.safeParse({ ...base, viewColors: { files: 'pink' } }).success).toBe(false);
    });
    it('keeps an unknown kind instead of failing', () => {
        const parsed = VaultSettingsSchema.parse({ ...base, viewColors: { files: 'red', future: 'blue' } });
        expect(parsed.viewColors).toEqual({ files: 'red', future: 'blue' });
    });
    it('is valid without the block', () => {
        expect(VaultSettingsSchema.safeParse(base).success).toBe(true);
    });
});

describe('VaultSettingsSchema treeActions', () => {
    const base = { theme: 'dark', autoLockMinutes: 5, confirmBeforeClosingSession: true };
    it('is valid without the block', () => {
        expect(VaultSettingsSchema.safeParse(base).success).toBe(true);
    });
    it('accepts a binding per group', () => {
        const treeActions = { ssh: { doubleClick: 'files', quick: ['connect', 'files'] }, folder: { quick: [] }, rdp: {} };
        expect(VaultSettingsSchema.parse({ ...base, treeActions }).treeActions).toEqual(treeActions);
    });
    it('accepts up to 16 quick ids and rejects 17 (B3)', () => {
        const ids = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`);
        expect(VaultSettingsSchema.safeParse({ ...base, treeActions: { ssh: { quick: ids(16) } } }).success).toBe(true);
        expect(VaultSettingsSchema.safeParse({ ...base, treeActions: { ssh: { quick: ids(17) } } }).success).toBe(false);
    });
    it('keeps unknown action ids as strings but rejects empty or overlong ones', () => {
        expect(VaultSettingsSchema.parse({ ...base, treeActions: { ssh: { doubleClick: 'future', quick: ['future'] } } }).treeActions)
            .toEqual({ ssh: { doubleClick: 'future', quick: ['future'] } });
        expect(VaultSettingsSchema.safeParse({ ...base, treeActions: { ssh: { doubleClick: '' } } }).success).toBe(false);
        expect(VaultSettingsSchema.safeParse({ ...base, treeActions: { ssh: { quick: ['x'.repeat(41)] } } }).success).toBe(false);
    });
    it('keeps an unknown group instead of failing', () => {
        expect(VaultSettingsSchema.parse({ ...base, treeActions: { ssh: {}, future: {} } }).treeActions).toEqual({ ssh: {}, future: {} });
    });
    it('survives the local VaultSchema roundtrip (K13)', () => {
        const vault: Vault = structuredClone(exampleVault);
        vault.settings.treeActions = { ssh: { doubleClick: 'files', quick: ['connect', 'files', 'edit'] } };
        expect(VaultSchema.parse(vault).settings.treeActions).toEqual(vault.settings.treeActions);
    });
});

describe('FolderNodeSchema appearance', () => {
  const folder = { id: 'f', type: 'folder', name: 'F', children: [] };
  it('keeps icon and color and rejects unknown icons', () => {
    expect(FolderNodeSchema.parse({ ...folder, icon: 'star', color: '#60a5fa' })).toMatchObject({ icon: 'star', color: '#60a5fa' });
    expect(FolderNodeSchema.safeParse({ ...folder, icon: 'rocket' }).success).toBe(false);
  });
  it('parses a folder without the keys', () => {
    const parsed = FolderNodeSchema.parse(folder);
    expect(parsed).not.toHaveProperty('icon');
    expect(parsed).not.toHaveProperty('color');
  });
  it('round-trips a styled nested folder through VaultSchema', () => {
    const nodes = [{ id: 'a', type: 'folder', name: 'A', children: [{ ...folder, icon: 'archive', color: '#60a5fa' }] }];
    const input = { ...exampleVault, nodes };
    expect(VaultSchema.parse(input)).toEqual(input);
  });
});

describe('WorkspaceSchema color', () => {
  const base = exampleVault.workspaces[0];
  it('keeps color and parses a workspace without the key', () => {
    expect(WorkspaceSchema.parse({ ...base, color: '#60a5fa' })).toMatchObject({ color: '#60a5fa' });
    expect(WorkspaceSchema.parse(base)).not.toHaveProperty('color');
  });
  it('round-trips a coloured workspace through VaultSchema', () => {
    const input = { ...exampleVault, workspaces: [{ ...base, color: '#60a5fa' }, ...exampleVault.workspaces.slice(1)] };
    expect(VaultSchema.parse(input)).toEqual(input);
  });
  it('does not validate the colour format (the renderer filters)', () => {
    expect(WorkspaceSchema.safeParse({ ...base, color: 'red' }).success).toBe(true);
  });
});
