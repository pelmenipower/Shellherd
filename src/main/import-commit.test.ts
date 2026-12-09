import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { AppError } from '../shared/errors';
import type { ImportSecrets } from '../shared/import';
import { exampleVault } from '../shared/vault/example';
import type { RdpConnectionNode, SftpConnectionNode, SshConnectionNode, Vault, VaultNode } from '../shared/vault/types';
import type { VaultSessionResult } from '../shared/ipc';
import { commitImport } from './import-commit';
import type { ImportCommitDeps } from './import-commit';
import { ImportSession } from './import-session';

const PW = 'master';
const LEGACY = { legacy: true, engine: '', mode: '', iterations: 0 } as const;

function encryptLegacy(plain: string, password: string): string {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-128-cbc', createHash('md5').update(password, 'utf8').digest(), iv);
  return Buffer.concat([iv, cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
}

const base = { type: 'connection' as const, tags: [] as string[], host: 'h.example.com', port: 22 };
const ssh = (over: Partial<SshConnectionNode> = {}): SshConnectionNode => ({ ...base, id: randomUUID(), name: 'ssh', protocol: 'ssh', authentication: { method: 'agent' }, ...over });
const sftp = (): SftpConnectionNode => ({ ...base, id: randomUUID(), name: 'sftp', protocol: 'sftp', authentication: { method: 'agent' } });
const rdp = (): RdpConnectionNode => ({ ...base, id: randomUUID(), name: 'rdp', protocol: 'rdp', port: 3389, rdp: { clipboard: false } });

const vaultWith = (nodes: VaultNode[]): Vault => ({ ...structuredClone(exampleVault), nodes });

function setup(blobs: Record<string, string>) {
  const session = new ImportSession();
  const gen = session.begin('f.xml', 'text');
  const secrets: ImportSecrets = { params: LEGACY, blobs: new Map(Object.entries(blobs).map(([k, v]) => [k, encryptLegacy(v, PW)])) };
  session.keep(gen, secrets, PW);
  return session;
}

function deps(current: Vault, saved: Vault[] = [], fail = false): ImportCommitDeps {
  return {
    current: () => current,
    save: async (vault, base): Promise<VaultSessionResult> => {
      if (fail) throw new AppError('core.invalidRequest');
      saved.push(vault);
      return { filePath: 'v.term', vault, revision: base + 1 };
    },
  };
}

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try { await p; } catch (e) { return e instanceof AppError ? e.code : 'other'; }
  return undefined;
}

const find = (vault: Vault, id: string): VaultNode => vault.nodes.find(n => n.id === id) as VaultNode;

describe('commitImport', () => {
  it('injects passwords into SSH, SFTP and the top level of RDP', async () => {
    const a = ssh({ authentication: { method: 'agent' } }); const b = sftp(); const c = rdp();
    const session = setup({ ka: 'pa', kb: 'pb', kc: 'pc' });
    const saved: Vault[] = [];
    const result = await commitImport(session, { vault: vaultWith([a, b, c]), passwords: { [a.id]: 'ka', [b.id]: 'kb', [c.id]: 'kc' }, baseRevision: 1 }, deps(vaultWith([]), saved));
    expect(result).toMatchObject({ filePath: 'v.term', passwordsImported: 3, passwordsFailed: 0 });
    const v = saved[0];
    expect((find(v, a.id) as SshConnectionNode).authentication).toEqual({ method: 'password', password: 'pa' });
    expect((find(v, b.id) as SftpConnectionNode).authentication).toEqual({ method: 'password', password: 'pb' });
    const r = find(v, c.id) as RdpConnectionNode;
    expect(r.password).toBe('pc');
    expect(r.rdp).not.toHaveProperty('password');
    expect(session.pending()).toBeUndefined();
  });

  it('counts undecryptable blobs as failed and leaves those nodes alone', async () => {
    const a = ssh(); const b = ssh();
    const session = new ImportSession();
    const gen = session.begin('f', 't');
    session.keep(gen, { params: LEGACY, blobs: new Map([['ka', encryptLegacy('pa', PW)], ['kb', 'AAAA']]) }, PW);
    const saved: Vault[] = [];
    const result = await commitImport(session, { vault: vaultWith([a, b]), passwords: { [a.id]: 'ka', [b.id]: 'kb' }, baseRevision: 1 }, deps(vaultWith([]), saved));
    expect(result.passwordsImported).toBe(1);
    expect(result.passwordsFailed).toBe(1);
    expect((find(saved[0], b.id) as SshConnectionNode).authentication).toEqual({ method: 'agent' });
  });

  it('rejects invalid requests with invalidRequest and clears the slot', async () => {
    const a = ssh();
    const folder: VaultNode = { id: randomUUID(), type: 'folder', name: 'f', children: [] };
    const local: VaultNode = { ...base, id: randomUUID(), name: 'l', protocol: 'bash' } as VaultNode;
    const b = ssh();
    const existing = ssh();
    const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
    const many = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [randomUUID(), `k${i}`]));
    const cases: Array<[string, unknown]> = [
      ['unknown id', { vault: vaultWith([a]), passwords: { [randomUUID()]: 'ka' }, baseRevision: 1 }],
      ['folder id', { vault: vaultWith([a, folder]), passwords: { [folder.id]: 'ka' }, baseRevision: 1 }],
      ['local shell id', { vault: vaultWith([a, local]), passwords: { [local.id]: 'ka' }, baseRevision: 1 }],
      ['existing id', { vault: vaultWith([existing]), passwords: { [existing.id]: 'ka' }, baseRevision: 1 }],
      ['duplicate key', { vault: vaultWith([a, b]), passwords: { [a.id]: 'ka', [b.id]: 'ka' }, baseRevision: 1 }],
      ['too many', { vault: vaultWith([a]), passwords: many, baseRevision: 1 }],
      ['broken vault', { vault: { nope: true }, passwords: { [a.id]: 'ka' }, baseRevision: 1 }],
      ['cyclic vault', { vault: cyclic, passwords: { [a.id]: 'ka' }, baseRevision: 1 }],
      ['not an object', 'x'],
      ['missing baseRevision', { vault: vaultWith([a]), passwords: { [a.id]: 'ka' } }],
      ['zero baseRevision', { vault: vaultWith([a]), passwords: { [a.id]: 'ka' }, baseRevision: 0 }],
      ['bad id', { vault: vaultWith([a]), passwords: { notauuid: 'ka' }, baseRevision: 1 }],
    ];
    for (const [label, request] of cases) {
      const session = setup({ ka: 'pa' });
      const code = await codeOf(commitImport(session, request, deps(vaultWith([existing]))));
      expect(code, label).toBe('core.invalidRequest');
      expect(session.generation, label).toBeGreaterThan(0);
      await expect(session.takePasswords(['ka']), label).rejects.toBeInstanceOf(AppError);
    }
  });

  it('rejects when the generation changed while decrypting', async () => {
    const a = ssh();
    const session = setup({ ka: 'pa' });
    const original = session.takePasswords.bind(session);
    session.takePasswords = async keys => { const r = await original(keys); session.clear(); return r; };
    const saved: Vault[] = [];
    expect(await codeOf(commitImport(session, { vault: vaultWith([a]), passwords: { [a.id]: 'ka' }, baseRevision: 1 }, deps(vaultWith([]), saved)))).toBe('core.invalidRequest');
    expect(saved).toHaveLength(0);
  });

  it('keeps the slot when saving fails and clears it on success', async () => {
    const a = ssh();
    const session = setup({ ka: 'pa' });
    const request = { vault: vaultWith([a]), passwords: { [a.id]: 'ka' }, baseRevision: 1 };
    expect(await codeOf(commitImport(session, request, deps(vaultWith([]), [], true)))).toBe('core.invalidRequest');
    const retry = await commitImport(session, request, deps(vaultWith([])));
    expect(retry.passwordsImported).toBe(1);
    expect(await codeOf(commitImport(session, request, deps(vaultWith([]))))).toBe('core.invalidRequest');
  });

  it('passes baseRevision to save and returns the new revision', async () => {
    const a = ssh();
    const bases: number[] = [];
    const d = deps(vaultWith([]));
    const result = await commitImport(setup({ ka: 'pa' }), { vault: vaultWith([a]), passwords: { [a.id]: 'ka' }, baseRevision: 4 }, { ...d, save: async (v, b) => { bases.push(b); return d.save(v, b); } });
    expect(bases).toEqual([4]);
    expect(result.revision).toBe(5);
  });

  it('works without passwords and without secrets', async () => {
    const a = ssh();
    const session = new ImportSession();
    const result = await commitImport(session, { vault: vaultWith([a]), passwords: {}, baseRevision: 1 }, deps(vaultWith([])));
    expect(result).toMatchObject({ passwordsImported: 0, passwordsFailed: 0 });
  });
});
