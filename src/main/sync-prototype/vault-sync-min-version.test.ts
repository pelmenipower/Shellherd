/** minAppVersion in the sync payload (B1 writer, B2 transitive tooNew, B3 keybox, K1 import). */
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VaultSessionManager } from '../vault/session';
import { encryptVault } from '../vault/crypto';
import { writeEncryptedVaultFile } from '../vault/storage';
import type { Vault } from '../../shared/vault/types';
import { exampleVault } from '../../shared/vault/example';
import type { RequiredVersionRule } from '../../shared/vault/required-version';
import { synchronizeVault, importSyncedVault, rotateSyncKey, createInvite } from './vault-sync';
import type { VaultRemote } from './vault-sync';
import { hashWire, inviteWrapKey, keyboxWrapKey, openSyncObject, parseSyncEnvelope, sealSyncObject, versionKey } from './vault-sync-crypto';
import type { SyncContext } from './vault-sync-crypto';

const rules = vi.hoisted(() => [] as RequiredVersionRule[]);
vi.mock('../../shared/vault/required-version', async original => ({ ...(await original<typeof import('../../shared/vault/required-version')>()), REQUIRED_VERSION_RULES: rules }));
beforeEach(() => { rules.length = 0; });

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
const password = 'ONLY_LOCAL_TEST_PASSWORD';
const newPassword = 'ONLY_NEW_LOCAL_PASSWORD';
const base = { serverId: 'b'.repeat(64), namespace: 'test' };
const old: SyncContext = { ...base, appVersion: '0.46.0' };
const signal = () => new AbortController().signal;
const kindOf = (wire: string) => parseSyncEnvelope(wire)?.kind;

interface Fixture { directory: string; a: VaultSessionManager; b: VaultSessionManager; remote: VaultRemote; data: Map<string, string>; code?: string; key?: Buffer }
async function fixture(): Promise<Fixture> {
  const directory = await mkdtemp(join(tmpdir(), 'shellherd-min-version-')); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const a = new VaultSessionManager(); const b = new VaultSessionManager(); cleanup.push(() => { a.lock(); b.lock(); });
  const vault: Vault = structuredClone(exampleVault); vault.workspaces = [];
  const path = await writeEncryptedVaultFile(join(directory, 'a.term'), await encryptVault(vault, password)); await a.unlock(path, password);
  const data = new Map<string, string>();
  const remote: VaultRemote = {
    async remove(id) { return data.delete(id); }, async list() { return [...data.keys()]; },
    async get(id) { const wire = data.get(id); if (!wire) throw Error('Missing'); return wire; }, async put(wire) { const id = hashWire(wire); data.set(id, wire); return id; },
  };
  return { directory, a, b, remote, data };
}
const versionsOf = (f: Fixture) => [...f.data].filter(([, wire]) => kindOf(wire) === 'version');
async function publish(f: Fixture, ctx: SyncContext = base): Promise<void> {
  const result = await synchronizeVault(f.a, f.remote, ctx, signal()); f.code = result.recoveryCode;
  const [, wire] = [...f.data].find(([, w]) => kindOf(w) === 'keybox')!;
  const doc = openSyncObject(wire, 'keybox', keyboxWrapKey(f.code!, base, 1), base, 1) as { syncKey: string };
  f.key = versionKey(Buffer.from(doc.syncKey, 'base64'), base, 1);
}
const plain = (f: Fixture, wire: string): Record<string, unknown> => openSyncObject(wire, 'version', f.key!, base, 1) as Record<string, unknown>;
/** Seals a version as another (newer) device would and puts it into the account. */
function forge(f: Fixture, template: string, patch: Record<string, unknown>, portablePatch: Record<string, unknown> = {}): string {
  const doc = plain(f, template) as { portable: { document: Record<string, unknown> } };
  const wire = sealSyncObject('version', { ...doc, ...patch, portable: { ...doc.portable, document: { ...doc.portable.document, ...portablePatch } } }, f.key!, base, 1);
  const id = hashWire(wire); f.data.set(id, wire); return id;
}
async function rename(m: VaultSessionManager, name: string): Promise<void> { await m.save({ ...m.getSnapshot().vault, name }, m.revision()); }
const importB = (f: Fixture, ctx: SyncContext = old) => importSyncedVault(f.b, f.remote, ctx, { recoveryCode: f.code! }, newPassword, signal(), async () => join(f.directory, 'b.term'));

it('writes no minAppVersion without a matching rule and the version of an injected rule (B1)', async () => {
  const f = await fixture(); await publish(f);
  const [, wire] = versionsOf(f)[0]; expect(plain(f, wire)).not.toHaveProperty('minAppVersion');
  const g = await fixture(); rules.push({ since: '0.47.0', uses: () => true }); await publish(g);
  expect(plain(g, versionsOf(g)[0][1])).toMatchObject({ minAppVersion: '0.47.0' });
  const h = await fixture(); rules.length = 0; rules.push({ since: '0.46.0', uses: () => true }); await publish(h);
  expect(plain(h, versionsOf(h)[0][1])).not.toHaveProperty('minAppVersion');
}, 20000);

it('treats a chain through a too new state as tooNew without history and still uploads the own change (B2)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  const v2 = forge(f, w1, { parents: [v1], minAppVersion: '0.47.0' }, { name: 'From the future' });
  const v3 = forge(f, w1, { parents: [v2] }, { name: 'Normal state on top of the future' });
  await rename(f.a, 'Own change');
  const result = await synchronizeVault(f.a, f.remote, old, signal());
  expect(result).toMatchObject({ status: 'synced', tooNew: '0.47.0', versions: 2 });
  expect(result.skipped).toBe(0); expect(result.foreign).toBeUndefined();
  expect(f.data.has(v2)).toBe(true); expect(f.data.has(v3)).toBe(true); // never deleted
  const own = versionsOf(f).filter(([id]) => ![v1, v2, v3].includes(id)); expect(own).toHaveLength(1);
  expect(plain(f, own[0][1]).parents).toEqual([v1]);
  expect(f.a.getSnapshot().vault.name).toBe('Own change');
}, 20000);

it('propagates the highest need through the fixpoint and ignores unknown payload fields (B2, E10)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  const v2 = forge(f, w1, { parents: [v1], minAppVersion: '0.47.0' }); const v3 = forge(f, w1, { parents: [v1], minAppVersion: '0.49.0' });
  forge(f, w1, { parents: [v2, v3], secretExtra: 'NEVER_QUOTED', minAppVersion: 'abc' }, { name: 'Child of both' });
  const result = await synchronizeVault(f.a, f.remote, old, signal());
  expect(result).toMatchObject({ status: 'synced', tooNew: '0.49.0', versions: 1 }); expect(JSON.stringify(result)).not.toContain('NEVER_QUOTED');
}, 20000);

it('reports appTooOld instead of history when an acknowledged state is gone and a too new object exists (B2 point 4 and 6)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  // A newer device compacted v1 away; the compaction is too new, so this device cannot know it.
  const c = forge(f, w1, { parents: [v1], compacts: [v1], minAppVersion: '0.47.0' }); f.data.delete(v1);
  await expect(synchronizeVault(f.a, f.remote, old, signal())).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } });
  expect(f.data.has(c)).toBe(true);
  // An acknowledged id that is itself too new: never history either.
  const g = await fixture(); await publish(g, base); const [, wg] = versionsOf(g)[0];
  const [id1] = versionsOf(g)[0]; const tooNew = forge(g, wg, { parents: [id1], minAppVersion: '0.47.0' });
  await synchronizeVault(g.a, g.remote, base, signal()); // without a version check the state is taken over and acknowledged
  expect(g.data.has(tooNew)).toBe(true);
  await expect(synchronizeVault(g.a, g.remote, old, signal())).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } }); // a downgrade: the checkpoint holds it (X3)
}, 30000);

it('keeps the history error without a too new object and never checks without context.appVersion', async () => {
  const f = await fixture(); await publish(f); const [v1] = versionsOf(f)[0]; f.data.delete(v1);
  await expect(synchronizeVault(f.a, f.remote, old, signal())).rejects.toMatchObject({ code: 'history' });
  const g = await fixture(); await publish(g); const [id, w] = versionsOf(g)[0]; forge(g, w, { parents: [id], minAppVersion: '99.0.0' }, { name: 'Taken without a check' });
  expect(await synchronizeVault(g.a, g.remote, base, signal())).toMatchObject({ status: 'synced', versions: 2 });
}, 30000);

it('reports appTooOld when nothing readable is left for a joining device and never counts it as foreign (B2 point 7)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  forge(f, w1, { parents: [], minAppVersion: '0.47.0' }); f.data.delete(v1);
  await expect(importB(f)).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } });
}, 20000);

it('reports appTooOld instead of history when a too new compaction covers the missing parent of a joining device (M1)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  const v3 = forge(f, w1, { parents: [v1] }, { name: 'Kept in the retain window' });
  forge(f, w1, { parents: [v1], compacts: [v1], minAppVersion: '0.47.0' }); f.data.delete(v1);
  expect(f.data.has(v3)).toBe(true);
  await expect(importB(f)).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } });
}, 20000);

it('imports the readable head with a tooNew hint when other states are too new (K1)', async () => {
  const f = await fixture(); await publish(f); const [v1, w1] = versionsOf(f)[0];
  const future = forge(f, w1, { parents: [v1], minAppVersion: '0.47.0' }, { name: 'From the future' });
  const result = await importB(f);
  expect(result).toMatchObject({ status: 'synced', tooNew: '0.47.0', versions: 1 }); expect(result?.skipped).toBe(0); expect(result?.foreign).toBeUndefined();
  expect(f.data.has(future)).toBe(true);
}, 20000);

it('fails on a too new keybox for import, adoption and invite import (B3)', async () => {
  const f = await fixture(); await publish(f);
  const tooNewKeybox = (wrap: Buffer, epoch: number) => {
    for (const [id, wire] of [...f.data]) {
      if (kindOf(wire) !== 'keybox' || parseSyncEnvelope(wire)?.epoch !== epoch) continue;
      let doc: Record<string, unknown>; try { doc = openSyncObject(wire, 'keybox', wrap, base, epoch) as Record<string, unknown>; } catch { continue; }
      f.data.delete(id); const sealed = sealSyncObject('keybox', { ...doc, minAppVersion: '0.47.0' }, wrap, base, epoch); f.data.set(hashWire(sealed), sealed);
    }
  };
  // Invite keybox of the current epoch.
  const invite = await createInvite(f.a, f.remote, base, 'https://sync.example', signal());
  tooNewKeybox(inviteWrapKey(invite.code, base, 1), 1);
  await expect(importSyncedVault(f.b, f.remote, old, { inviteCode: invite.code }, newPassword, signal(), async () => join(f.directory, 'i.term'))).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } });
  // Recovery keybox of the current epoch.
  tooNewKeybox(keyboxWrapKey(f.code!, base, 1), 1);
  await expect(importB(f)).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.47.0' } });
  // Adoption: a second device that holds epoch 1 meets a rotated account.
  const g = await fixture(); await publish(g); expect(await importSyncedVault(g.b, g.remote, base, { recoveryCode: g.code! }, newPassword, signal(), async () => join(g.directory, 'b.term'))).toMatchObject({ status: 'synced' });
  const rotated = await rotateSyncKey(g.a, g.remote, base, signal());
  for (const [id, wire] of [...g.data]) {
    if (kindOf(wire) !== 'keybox' || parseSyncEnvelope(wire)?.epoch !== 2) continue;
    const wrap = keyboxWrapKey(rotated.recoveryCode, base, 2); const doc = openSyncObject(wire, 'keybox', wrap, base, 2) as Record<string, unknown>;
    g.data.delete(id); const sealed = sealSyncObject('keybox', { ...doc, minAppVersion: '0.48.0' }, wrap, base, 2); g.data.set(hashWire(sealed), sealed);
  }
  await expect(synchronizeVault(g.b, g.remote, old, signal(), { recoveryCode: rotated.recoveryCode })).rejects.toMatchObject({ code: 'appTooOld', params: { version: '0.48.0' } });
}, 60000);
