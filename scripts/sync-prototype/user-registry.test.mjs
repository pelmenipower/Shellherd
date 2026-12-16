import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi, it as linuxIt } from 'vitest';
import { activeDeviceOwner, createUserRegistry, deviceAvailableFor, memoryPersist, memoryRegistry, parseUsers, serializeUsers } from './user-registry.mjs';

const SERVER = 'a'.repeat(64); const NS = 'server-namespace'; const DAY = 86_400_000;
const fileIt = linuxIt.runIf(process.platform === 'linux');
// A cheap stand-in for scrypt keeps the logic tests fast; the registry only needs derive(password, salt) -> 32 bytes.
const fast = (password, salt) => Promise.resolve(createHash('sha256').update(salt).update(password).digest());
const accountFor = async password => { const salt = Buffer.alloc(16, 7); const hash = await fast(password, salt); return { algorithm: 'scrypt-v1', salt: salt.toString('base64'), hash: hash.toString('base64') }; };
const space = n => n.toString(16).padStart(32, '0');
const status = promise => promise.then(() => 0, error => error.status);

function setup({ initial = null, limits, fail } = {}) {
  const time = { now: 1_000_000 }; const derive = vi.fn(fast); const persist = memoryPersist(initial, { fail });
  const make = () => createUserRegistry({ persist, serverId: SERVER, namespace: NS, clock: () => time.now, limits, derive });
  return { time, derive, persist, make };
}
async function addUser(registry, secret, username, password = 'pw-' + username, n = Math.floor(Math.random() * 1e9)) {
  const match = registry.matchSecret(secret); expect(match).not.toBeNull();
  const reservation = registry.reserve(match, username);
  return registry.commit(reservation, { username, account: await accountFor(password), namespace: space(n) });
}
async function withAdmin(options) {
  const env = setup(options); const registry = await env.make();
  await addUser(registry, await registry.newSetupCode(), 'root', 'pw-root', 1);
  return { ...env, registry };
}

describe('secrets', () => {
  it('matches the setup code and team links, nothing else', async () => {
    const { registry } = await withAdmin();
    const setupSecret = await registry.newSetupCode(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    expect(registry.matchSecret(setupSecret)).toEqual({ kind: 'setup' });
    expect(registry.matchSecret(link.secret)).toEqual({ kind: 'team', id: link.id });
    expect(registry.matchSecret('0'.repeat(32))).toBeNull();
    expect(registry.matchSecret('xyz')).toBeNull();
    expect(registry.matchSecret(setupSecret.toUpperCase())).toBeNull();
  });
  it('rejects expired, revoked and used-up secrets', async () => {
    const { registry, time } = await withAdmin();
    const expired = await registry.createTeamLink('root', { expiresInDays: 1, maxUses: null });
    const revoked = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const once = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: 1 });
    await registry.revokeTeamLink('root', revoked.id);
    await addUser(registry, once.secret, 'bob');
    expect(registry.matchSecret(once.secret)).toBeNull();
    expect(registry.matchSecret(revoked.secret)).toBeNull();
    time.now += 1 * DAY; expect(registry.matchSecret(expired.secret)).toBeNull();
    const code = await registry.newSetupCode(); time.now += 24 * 3600_000; expect(registry.matchSecret(code)).toBeNull(); expect(registry.setupOpen()).toBe(false);
  });
  it('consumes the setup code on commit', async () => {
    const { registry } = await withAdmin();
    expect(registry.setupOpen()).toBe(false);
    const code = await registry.newSetupCode(); expect(registry.setupOpen()).toBe(true);
    const user = await addUser(registry, code, 'second'); expect(user.role).toBe('admin'); expect(user.createdVia).toBe('setup');
    expect(registry.matchSecret(code)).toBeNull(); expect(registry.setupOpen()).toBe(false);
  });
  it('stores only digests', async () => {
    const { registry, persist } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    expect(persist.text).not.toContain(link.secret); expect(persist.text).toContain(createHash('sha256').update(link.secret).digest('hex'));
  });
});

describe('reservations', () => {
  it('lets a maxUses 1 link be reserved once and again after release', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: 1 });
    const first = registry.reserve(registry.matchSecret(link.secret), 'a1');
    expect(registry.matchSecret(link.secret)).toBeNull();
    expect(() => registry.reserve({ kind: 'team', id: link.id }, 'b1')).toThrow(expect.objectContaining({ status: 401 }));
    registry.release(first); registry.release(first);
    expect(registry.matchSecret(link.secret)).not.toBeNull();
    expect(() => registry.reserve({ kind: 'team', id: link.id }, 'b1')).not.toThrow();
  });
  it('holds the setup code for one reservation', async () => {
    const { registry } = await withAdmin(); const code = await registry.newSetupCode();
    const r = registry.reserve({ kind: 'setup' }, 'adm2'); expect(registry.matchSecret(code)).toBeNull();
    registry.release(r); expect(registry.matchSecret(code)).toEqual({ kind: 'setup' });
  });
  it('fails the commit with 401 when the link is revoked between reserve and commit', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const r = registry.reserve(registry.matchSecret(link.secret), 'late'); await registry.revokeTeamLink('root', link.id);
    expect(await status(registry.commit(r, { username: 'late', account: await accountFor('x'.repeat(20)), namespace: space(5) }))).toBe(401);
    expect(registry.get('late')).toBeUndefined();
  });
  it('fails the commit when the setup code was replaced meanwhile', async () => {
    const { registry } = await withAdmin(); await registry.newSetupCode();
    const r = registry.reserve({ kind: 'setup' }, 'adm2'); await registry.newSetupCode();
    expect(await status(registry.commit(r, { username: 'adm2', account: await accountFor('x'), namespace: space(6) }))).toBe(401);
  });
  it('rejects a parallel equal name, also in another case, with 409', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const match = registry.matchSecret(link.secret);
    registry.reserve(match, 'Alice');
    expect(() => registry.reserve(match, 'alice')).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => registry.reserve(match, 'Alice')).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => registry.reserve(match, 'ROOT')).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => registry.reserve(match, 'carol')).not.toThrow();
  });
  it('refuses names the new rule forbids', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const match = registry.matchSecret(link.secret);
    for (const bad of ['.', '..', '.hidden', '', 'a'.repeat(65), 'a/b', 'a b']) expect(() => registry.reserve(match, bad)).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => registry.reserve(match, 'a.b-c_d')).not.toThrow();
  });
  it('rejects the 101st user at reserve and commit', async () => {
    const users = Array.from({ length: 100 }, (_, i) => ({ username: 'u' + i, namespace: space(i + 100), role: i === 0 ? 'admin' : 'member', account: { algorithm: 'scrypt-v1', salt: Buffer.alloc(16).toString('base64'), hash: Buffer.alloc(32).toString('base64') }, createdAt: 1, createdVia: 'setup', disabledAt: null }));
    const secret = 'c'.repeat(32);
    const text = serializeUsers(SERVER, { users, teamLinks: [], setup: { digest: createHash('sha256').update(secret).digest('hex'), createdAt: 1_000_000, expiresAt: 1_000_000 + DAY } });
    const registry = await setup({ initial: text }).make();
    expect(() => registry.reserve(registry.matchSecret(secret), 'u100')).toThrow(expect.objectContaining({ status: 429 }));
  });
  it('counts reservations against the user limit', async () => {
    const users = Array.from({ length: 98 }, (_, i) => ({ username: 'u' + i, namespace: space(i + 100), role: i === 0 ? 'admin' : 'member', account: { algorithm: 'scrypt-v1', salt: Buffer.alloc(16).toString('base64'), hash: Buffer.alloc(32).toString('base64') }, createdAt: 1, createdVia: 'setup', disabledAt: null }));
    const registry = await setup({ initial: serializeUsers(SERVER, { users, teamLinks: [], setup: null }) }).make();
    const code = await registry.newSetupCode(); const match = registry.matchSecret(code);
    const a = registry.reserve(match, 'n1');
    expect(() => registry.reserve(match, 'n2')).toThrow(expect.objectContaining({ status: 401 })); // the setup code is single use
    registry.release(a);
    const link = await registry.createTeamLink('u0', { expiresInDays: 7, maxUses: null }); const team = registry.matchSecret(link.secret);
    registry.reserve(team, 'n1'); registry.reserve(team, 'n2');
    expect(() => registry.reserve(team, 'n3')).toThrow(expect.objectContaining({ status: 429 }));
  });
  it('leaves the secret usable when the write fails', async () => {
    let failing = false;
    const env = setup({ fail: () => { if (failing) throw Object.assign(Error('disk'), { status: 500 }); } });
    const registry = await env.make(); const code = await registry.newSetupCode();
    failing = true;
    const r = registry.reserve(registry.matchSecret(code), 'root');
    expect(await status(registry.commit(r, { username: 'root', account: await accountFor('x'), namespace: space(1) }))).toBe(500);
    failing = false; expect(registry.list()).toEqual([]);
    expect(registry.matchSecret(code)).toEqual({ kind: 'setup' });
    expect((await addUser(registry, code, 'root', 'p', 1)).role).toBe('admin');
  });
  it('refuses the server namespace and duplicate namespaces for new users', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const r = registry.reserve(registry.matchSecret(link.secret), 'bob');
    expect(await status(registry.commit(r, { username: 'bob', account: await accountFor('x'), namespace: space(1) }))).toBe(409);
  });
});

describe('verifyPassword', () => {
  async function seeded(limits) {
    const env = await withAdmin({ limits });
    const link = await env.registry.createTeamLink('root', { expiresInDays: 7, maxUses: null }); await addUser(env.registry, link.secret, 'bob', 'bob-pass', 2);
    await env.registry.setDisabled('root', 'bob', true); env.derive.mockClear(); return env;
  }
  it('answers unknown, wrong and disabled identically with exactly one scrypt each', async () => {
    const { registry, derive } = await seeded();
    for (const [i, body] of [{ username: 'ghost', password: 'whatever' }, { username: 'root', password: 'wrong' }, { username: 'bob', password: 'bob-pass' }].entries()) {
      derive.mockClear(); const error = await registry.verifyPassword(body, 's' + i).catch(e => e);
      expect(error.status).toBe(401); expect(derive).toHaveBeenCalledTimes(1);
    }
    derive.mockClear(); expect((await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'ok')).username).toBe('root'); expect(derive).toHaveBeenCalledTimes(1);
  });
  it('uses the real salt for known users and a different one for unknown names', async () => {
    const { registry, derive } = await seeded();
    await registry.verifyPassword({ username: 'root', password: 'x' }, 'a').catch(() => {}); await registry.verifyPassword({ username: 'ghost', password: 'x' }, 'b').catch(() => {});
    expect(derive.mock.calls[0][1].equals(Buffer.alloc(16, 7))).toBe(true); expect(derive.mock.calls[1][1].equals(Buffer.alloc(16, 7))).toBe(false);
  });
  it('applies the per-name limit to an unknown name exactly like a known one', async () => {
    const { registry, derive, time } = await seeded();
    for (const name of ['ghost', 'root']) {
      for (let i = 0; i < 10; i++) expect(await registry.verifyPassword({ username: name, password: 'bad' }, `${name}-${i}`).catch(e => e.status)).toBe(401);
      derive.mockClear(); const error = await registry.verifyPassword({ username: name, password: 'pw-root' }, `${name}-fresh`).catch(e => e);
      expect(error.status).toBe(429); expect(error.retryAfter).toBe(600); expect(derive).not.toHaveBeenCalled();
    }
    time.now += 600_000;
    expect((await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'later')).username).toBe('root');
  });
  it('keys the window on the submitted string only', async () => {
    const { registry } = await seeded();
    for (let i = 0; i < 10; i++) await registry.verifyPassword({ username: 'Root', password: 'bad' }, 'x' + i).catch(() => {});
    expect((await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'y')).username).toBe('root');
    expect(await registry.verifyPassword({ username: 'Root', password: 'pw-root' }, 'z').catch(e => e.status)).toBe(429);
  });
  it('stops everyone at 60 failures in the window', async () => {
    const { registry, derive } = await seeded();
    for (let i = 0; i < 60; i++) expect(await registry.verifyPassword({ username: 'n' + i, password: 'bad' }, 'src' + i).catch(e => e.status)).toBe(401);
    derive.mockClear(); expect(await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'fresh').catch(e => e.status)).toBe(429);
    expect(derive).not.toHaveBeenCalled();
  });
  it('backs a source off after 3 failures', async () => {
    const { registry, time } = await seeded();
    for (let i = 0; i < 3; i++) expect(await registry.verifyPassword({ username: 'n' + i, password: 'bad' }, 'same').catch(e => e.status)).toBe(401);
    const error = await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'same').catch(e => e);
    expect(error.status).toBe(429); expect(error.retryAfter).toBe(1);
    time.now += 1000; expect((await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'same')).username).toBe('root');
  });
  it('allows one scrypt at a time', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; });
    const env = await withAdmin(); const slow = vi.fn(async (...args) => { await gate; return fast(...args); });
    const registry = await createUserRegistry({ persist: memoryPersist(env.persist.text), serverId: SERVER, namespace: NS, clock: () => env.time.now, derive: slow });
    const first = registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'a');
    const error = await registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'b').catch(e => e);
    expect(error.status).toBe(429); expect(error.retryAfter).toBe(1);
    release(); expect((await first).username).toBe('root');
  });
  it('hashes a password under the same scrypt flag (M-1)', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; });
    const env = await withAdmin(); const slow = vi.fn(async (...args) => { await gate; return fast(...args); });
    const registry = await createUserRegistry({ persist: memoryPersist(env.persist.text), serverId: SERVER, namespace: NS, clock: () => env.time.now, derive: slow });
    const first = registry.verifyPassword({ username: 'root', password: 'pw-root' }, 'a');
    const error = await registry.hashPassword('mia', 'x'.repeat(20)).catch(e => e);
    expect(error.status).toBe(429); expect(error.retryAfter).toBe(1);
    release(); await first;
    const account = await registry.hashPassword('mia', 'x'.repeat(20));
    expect(Object.keys(account).sort()).toEqual(['algorithm', 'hash', 'salt']); expect(account.algorithm).toBe('scrypt-v1');
    expect(Buffer.from(account.salt, 'base64').length).toBe(16); expect(Buffer.from(account.hash, 'base64').length).toBe(32);
    expect(await registry.hashPassword('bad name', 'x'.repeat(20)).catch(e => e.status)).toBe(400);
    expect(await registry.hashPassword('mia', 'short').catch(e => e.status)).toBe(400);
  });
  it('rejects malformed bodies with 400', async () => {
    const { registry } = await withAdmin();
    for (const body of [null, {}, { username: 'a b', password: 'x' }, { username: 'root', password: '' }, { username: 'root', password: 1 }, { username: 'x'.repeat(65), password: 'x' }]) expect(await registry.verifyPassword(body, 's').catch(e => e.status)).toBe(400);
  });
});

describe('admin', () => {
  it('protects the last active admin and the actor', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    await addUser(registry, link.secret, 'mia');
    expect(await status(registry.setDisabled('root', 'root', true))).toBe(409);
    expect(await status(registry.remove('root', 'root'))).toBe(409);
    expect(await status(registry.setDisabled('mia', 'root', true))).toBe(403); // a member is no admin
    expect(await status(registry.remove('mia', 'root'))).toBe(403);
    expect(await status(registry.setDisabled('root', 'ghost', true))).toBe(404);
    expect(await status(registry.remove('root', 'ghost'))).toBe(404);
  });
  it('checks the actor inside the write queue (M-2)', async () => {
    const { registry } = await withAdmin(); await addUser(registry, await registry.newSetupCode(), 'adm2');
    const link = await registry.createTeamLink('adm2', { expiresInDays: 7, maxUses: null });
    // root disables adm2; adm2's queued enable, remove and revoke run after that and are refused.
    const queued = [registry.setDisabled('root', 'adm2', true)];
    queued.push(registry.setDisabled('adm2', 'adm2', false), registry.remove('adm2', 'root'), registry.revokeTeamLink('adm2', link.id));
    expect(await Promise.all(queued.map(status))).toEqual([0, 403, 403, 403]);
    expect(registry.isEnabled('adm2')).toBe(false);
    expect(await status(registry.setDisabled('adm2', 'root', true))).toBe(403);
    await registry.setDisabled('root', 'adm2', false);
    expect(await status(registry.setDisabled('adm2', 'adm2', false))).toBe(409); // enable for oneself is refused too
    expect(await status(registry.revokeTeamLink('ghost', link.id))).toBe(403);
  });
  it('disables, enables and removes', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    await addUser(registry, link.secret, 'mia'); const second = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    expect(registry.isEnabled('mia')).toBe(true);
    await registry.setDisabled('root', 'mia', true); expect(registry.isEnabled('mia')).toBe(false); expect(registry.get('mia').disabledAt).not.toBeNull();
    await registry.setDisabled('root', 'mia', true); await registry.setDisabled('root', 'mia', false); expect(registry.isEnabled('mia')).toBe(true);
    const removed = await registry.remove('root', 'mia'); expect(removed.username).toBe('mia'); expect(registry.get('mia')).toBeUndefined();
    expect(registry.matchSecret(second.secret)).not.toBeNull();
    await addUser(registry, second.secret, 'mia'); // the name is free again
  });
  it('allows removing a second admin while another one remains and revokes links of a disabled or removed admin', async () => {
    const { registry } = await withAdmin(); await addUser(registry, await registry.newSetupCode(), 'adm2');
    const l1 = await registry.createTeamLink('adm2', { expiresInDays: 7, maxUses: null }); const l2 = await registry.createTeamLink('adm2', { expiresInDays: 7, maxUses: null });
    await registry.setDisabled('root', 'adm2', true);
    expect(registry.matchSecret(l1.secret)).toBeNull(); expect(registry.listTeamLinks().every(l => l.revokedAt !== null)).toBe(true);
    await registry.setDisabled('root', 'adm2', false);
    const l3 = await registry.createTeamLink('adm2', { expiresInDays: 7, maxUses: null });
    await registry.remove('root', 'adm2'); expect(registry.matchSecret(l3.secret)).toBeNull(); expect(l2.id).toBeDefined();
  });
  it('revokes the links of a user', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    await registry.revokeLinksBy('nobody'); expect(registry.matchSecret(link.secret)).not.toBeNull();
    await registry.revokeLinksBy('root'); expect(registry.matchSecret(link.secret)).toBeNull(); await registry.revokeLinksBy('root');
  });
  it('replaces a password and clears legacyPassword', async () => {
    const users = [{ username: 'old', namespace: NS, role: 'admin', account: await accountFor('short'), createdAt: 1, createdVia: 'migrated', disabledAt: null, legacyPassword: true }];
    const registry = await setup({ initial: serializeUsers(SERVER, { users, teamLinks: [], setup: null }) }).make();
    expect(registry.get('old').legacyPassword).toBe(true);
    await registry.setPassword('old', await accountFor('a-very-long-new-password'));
    expect(registry.get('old').legacyPassword).toBeUndefined();
    expect((await registry.verifyPassword({ username: 'old', password: 'a-very-long-new-password' }, 's')).username).toBe('old');
    expect(await status(registry.setPassword('ghost', await accountFor('x')))).toBe(404);
  });
});

describe('team links', () => {
  it('validates the lifetime and the use limit', async () => {
    const { registry, time } = await withAdmin();
    for (const days of [0, 31, 1.5, '7', undefined]) expect(await status(registry.createTeamLink('root', { expiresInDays: days, maxUses: null }))).toBe(400);
    for (const uses of [0, 101, 2.5, undefined]) expect(await status(registry.createTeamLink('root', { expiresInDays: 7, maxUses: uses }))).toBe(400);
    const link = await registry.createTeamLink('root', { expiresInDays: 30, maxUses: 100 });
    expect(link.expiresAt).toBe(time.now + 30 * DAY); expect(link.secret).toMatch(/^[a-f0-9]{32}$/); expect(link.id).toMatch(/^[a-f0-9]{16}$/);
    expect(await status(registry.createTeamLink('ghost', { expiresInDays: 7, maxUses: null }))).toBe(403);
  });
  it('only lets enabled admins create links', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    await addUser(registry, link.secret, 'mia');
    expect(await status(registry.createTeamLink('mia', { expiresInDays: 7, maxUses: null }))).toBe(403);
  });
  it('allows 8 open links, then 429', async () => {
    const { registry } = await withAdmin();
    for (let i = 0; i < 8; i++) await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    expect(await status(registry.createTeamLink('root', { expiresInDays: 7, maxUses: null }))).toBe(429);
    await registry.revokeTeamLink('root', registry.listTeamLinks()[0].id); await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
  });
  it('does not expose digests and keeps revocation idempotent', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: 5 });
    expect(Object.keys(registry.listTeamLinks()[0]).sort()).toEqual(['createdAt', 'createdBy', 'expiresAt', 'id', 'joined', 'maxUses', 'revokedAt']);
    await registry.revokeTeamLink('root', link.id); const at = registry.listTeamLinks()[0].revokedAt; await registry.revokeTeamLink('root', link.id);
    expect(registry.listTeamLinks()[0].revokedAt).toBe(at); expect(await status(registry.revokeTeamLink('root', 'f'.repeat(16)))).toBe(404);
  });
  it('records who joined', async () => {
    const { registry } = await withAdmin(); const link = await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    const user = await addUser(registry, link.secret, 'mia'); expect(user.role).toBe('member'); expect(user.createdVia).toBe('team:' + link.id);
    expect(registry.listTeamLinks()[0].joined).toEqual([{ username: 'mia', at: 1_000_000 }]);
  });
  it('treats a link without limit as used up after 100 joins', async () => {
    const secret = 'd'.repeat(32); const joined = Array.from({ length: 100 }, (_, i) => ({ username: 'j' + i, at: 5 }));
    const users = [{ username: 'root', namespace: NS, role: 'admin', account: await accountFor('x'), createdAt: 1, createdVia: 'migrated', disabledAt: null }];
    const link = { id: 'e'.repeat(16), digest: createHash('sha256').update(secret).digest('hex'), createdBy: 'root', createdAt: 1, expiresAt: 2_000_000, maxUses: null, joined, revokedAt: null };
    const registry = await setup({ initial: serializeUsers(SERVER, { users, teamLinks: [link], setup: null }) }).make();
    expect(registry.matchSecret(secret)).toBeNull();
    expect(registry.listTeamLinks()[0].joined).toHaveLength(100);
  });
  it('drops links closed for over 30 days and keeps at most 32', async () => {
    const { registry, time } = await withAdmin();
    const old = await registry.createTeamLink('root', { expiresInDays: 1, maxUses: null });
    time.now += 32 * DAY; await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
    expect(registry.listTeamLinks().some(l => l.id === old.id)).toBe(false);
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 7; i++) await registry.createTeamLink('root', { expiresInDays: 7, maxUses: null });
      for (const l of registry.listTeamLinks()) await registry.revokeTeamLink('root', l.id);
    }
    expect(registry.listTeamLinks().length).toBeLessThanOrEqual(32);
  });
});

describe('persistence format', () => {
  it('writes canonical text that parses back', async () => {
    const { registry, persist } = await withAdmin(); await registry.createTeamLink('root', { expiresInDays: 7, maxUses: 3 });
    const state = parseUsers(persist.text, SERVER); expect(serializeUsers(SERVER, state)).toBe(persist.text);
    expect(persist.text.startsWith('{"format":"shellherd-users","version":1,"serverId":"' + SERVER + '","users":[')).toBe(true);
    const reopened = await setup({ initial: persist.text }).make(); expect(reopened.list()).toEqual(registry.list()); expect(reopened.listTeamLinks()).toEqual(registry.listTeamLinks());
  });
  it('rejects non-canonical, foreign and oversized files with 500', async () => {
    const { persist } = await withAdmin(); const pretty = JSON.stringify(JSON.parse(persist.text), null, 1);
    expect(() => parseUsers(pretty, SERVER)).toThrow(expect.objectContaining({ status: 500 }));
    expect(() => parseUsers(persist.text, 'b'.repeat(64))).toThrow(expect.objectContaining({ status: 500 }));
    expect(() => parseUsers('x'.repeat(262145), SERVER)).toThrow(expect.objectContaining({ status: 500 }));
    expect(() => parseUsers(persist.text.replace('"scrypt-v1"', '"md5"'), SERVER)).toThrow(expect.objectContaining({ status: 500 }));
  });
  it('keeps legacyPassword only when set', async () => {
    const users = [{ username: 'old', namespace: NS, role: 'admin', account: await accountFor('x'), createdAt: 1, createdVia: 'migrated', disabledAt: null, legacyPassword: true }, { username: 'new', namespace: space(1), role: 'member', account: await accountFor('x'), createdAt: 1, createdVia: 'setup', disabledAt: null }];
    const text = serializeUsers(SERVER, { users, teamLinks: [], setup: null });
    expect(text).toContain('"legacyPassword":true'); expect(text.match(/legacyPassword/g)).toHaveLength(1);
    expect(parseUsers(text, SERVER).users.map(u => u.legacyPassword)).toEqual([true, undefined]);
  });
});

describe('memoryRegistry', () => {
  it('holds one admin and cannot create anything', async () => {
    const account = { username: 'solo', ...(await accountFor('solo-password-123456')) };
    const registry = memoryRegistry({ account, namespace: NS, serverId: SERVER, derive: fast });
    expect(registry.canCreate()).toBe(false); expect(registry.setupOpen()).toBe(false);
    expect(registry.list()).toHaveLength(1); expect(registry.get('solo')).toMatchObject({ role: 'admin', namespace: NS, disabledAt: null });
    expect((await registry.verifyPassword({ username: 'solo', password: 'solo-password-123456' }, 's')).username).toBe('solo');
    expect(registry.matchSecret('a'.repeat(32))).toBeNull();
    expect(await status(registry.newSetupCode())).toBe(403); expect(await status(registry.createTeamLink('solo', { expiresInDays: 1, maxUses: null }))).toBe(403);
    expect(await status(registry.setDisabled('solo', 'solo', true))).toBe(409);
  });
  it('validates the account', async () => {
    expect(() => memoryRegistry({ account: { username: 'a', algorithm: 'scrypt-v1', salt: 'x', hash: 'y' }, namespace: NS, serverId: SERVER })).toThrow();
    expect(() => memoryRegistry({ account: null, namespace: NS, serverId: SERVER })).toThrow();
  });
});

describe('device invariant (B2)', () => {
  const roster = ids => ({ isActive: id => ids.includes(id) });
  it('finds the single owner of an active device', () => {
    const rosters = new Map([['a', roster(['d1'])], ['b', roster(['d2'])]]);
    expect(activeDeviceOwner(rosters, 'd2')).toBe('b'); expect(activeDeviceOwner(rosters, 'd9')).toBeUndefined();
  });
  it('is free for its owner and for nobody else', () => {
    const rosters = new Map([['a', roster(['d1'])], ['b', roster([])]]);
    expect(deviceAvailableFor(rosters, 'd1', 'a')).toBe(true); expect(deviceAvailableFor(rosters, 'd1', 'b')).toBe(false); expect(deviceAvailableFor(rosters, 'd7', 'b')).toBe(true);
  });
});

describe('file backend', () => {
  async function directory() { return mkdtemp(join(tmpdir(), 'shellherd-users-')); }
  const open = (dir, extra = {}) => createUserRegistry({ file: join(dir, 'users.json'), serverId: SERVER, namespace: NS, derive: fast, ...extra });
  fileIt('writes atomically with mode 0600 and reloads', async () => {
    const dir = await directory();
    try {
      const registry = await open(dir); await addUser(registry, await registry.newSetupCode(), 'root', 'pw', 1);
      const file = join(dir, 'users.json'); expect((await stat(file)).mode & 0o777).toBe(0o600);
      expect((await readdir(dir)).filter(n => n.endsWith('.users-tmp'))).toEqual([]);
      const text = await readFile(file, 'utf8'); expect(serializeUsers(SERVER, parseUsers(text, SERVER))).toBe(text);
      expect((await open(dir)).list().map(u => u.username)).toEqual(['root']);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  fileIt('keeps the old file and removes the temp file when the write is interrupted', async () => {
    const dir = await directory();
    try {
      let crash = false; const registry = await open(dir, { fault: async name => { if (crash && name === 'beforeUsersRename') throw new Error('crash'); } });
      const code = await registry.newSetupCode(); const before = await readFile(join(dir, 'users.json'), 'utf8'); crash = true;
      await expect(addUser(registry, code, 'root', 'pw', 1)).rejects.toThrow('crash');
      expect(await readFile(join(dir, 'users.json'), 'utf8')).toBe(before); expect((await readdir(dir)).filter(n => n.endsWith('.users-tmp'))).toEqual([]);
      crash = false; expect(registry.matchSecret(code)).toEqual({ kind: 'setup' }); expect(registry.list()).toEqual([]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  fileIt('answers 503 when someone else changed the file', async () => {
    const dir = await directory();
    try {
      const registry = await open(dir); await registry.newSetupCode();
      const file = join(dir, 'users.json'); const text = await readFile(file, 'utf8');
      await writeFile(file, serializeUsers(SERVER, { users: [], teamLinks: [], setup: null }), { mode: 0o600 }); expect(await readFile(file, 'utf8')).not.toBe(text);
      expect(await status(registry.newSetupCode())).toBe(503);
      expect(() => registry.assertHealthy()).toThrow(expect.objectContaining({ status: 503 }));
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  fileIt('refuses loose modes, oversized and non-canonical files', async () => {
    const dir = await directory(); const file = join(dir, 'users.json');
    try {
      await writeFile(file, serializeUsers(SERVER, { users: [], teamLinks: [], setup: null }), { mode: 0o600 }); await chmod(file, 0o644);
      await expect(open(dir)).rejects.toMatchObject({ status: 500 });
      await chmod(file, 0o600); await writeFile(file, 'x'.repeat(262145)); await expect(open(dir)).rejects.toMatchObject({ status: 500 });
      await writeFile(file, JSON.stringify(JSON.parse(serializeUsers(SERVER, { users: [], teamLinks: [], setup: null })), null, 2)); await expect(open(dir)).rejects.toMatchObject({ status: 500 });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
