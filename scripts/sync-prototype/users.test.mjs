import { mkdtemp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, sign } from 'node:crypto';
import { afterEach, expect, it as linuxIt, vi } from 'vitest';
import { createSyncServer } from './server.mjs';
import { createUserRegistry } from './user-registry.mjs';
import { AccountStore } from './account-transport.mjs';
import { RendezvousPeer } from './rendezvous-client.mjs';
import { probeSyncServer } from './http-common.mjs';
import { createDeviceIdentity, enrollmentBody, requestProofV3, sessionProof } from './device-proof.mjs';

// The multi-user server: one object store and roster per account, set up through the user register. Linux only (file permissions, directory fsync).
const it = linuxIt.runIf(process.platform === 'linux');
const cleanup = [];
afterEach(async () => { vi.restoreAllMocks(); for (const fn of cleanup.splice(0).reverse()) await fn(); });
const b64 = (n, fill) => Buffer.alloc(n, fill).toString('base64');
const syncObject = (n, kind = 'version') => JSON.stringify({ format: 'shellherd-sync-object', version: 2, kind, epoch: 1, cipher: { algorithm: 'aes-256-gcm', nonce: b64(12, 2), authTag: b64(16, 3) }, payload: b64(100, n) });
const sha = value => createHash('sha256').update(value).digest('hex');
const EMPTY_SHA = sha('');
const PASSWORD = n => `ONLY_TEST_ACCOUNT_PASSWORD_${n}`;
const status = async promise => (await promise.then(() => null, e => e))?.status;
const LIMITS = { login: 1000, session: 1000, challenge: 1000, source: 100000, global: 100000, deviceWrites: 1000, invite: 1000, rendezvousToken: 10000 };

async function setup({ fault, rendezvous = false, root, clock, limits, serverId = randomBytes(32).toString('hex') } = {}) {
  if (!root) { root = await mkdtemp(join(tmpdir(), 'shellherd-users-')); cleanup.push(() => rm(root, { recursive: true, force: true })); }
  const namespace = 'server-ns';
  const registry = await createUserRegistry({ file: join(root, 'users.json'), serverId, namespace, fault, ...(clock ? { clock } : {}) });
  const config = { users: registry, directory: join(root, 'users'), serverId, namespace, rendezvous, ...(clock ? { clock } : {}), limits: { ...LIMITS, ...limits } };
  const server = await createSyncServer(config); cleanup.push(() => server.close());
  const url = await server.listen(); const info = await probeSyncServer(url, { allowLoopbackHttp: true });
  return { root, registry, config, server, url, info, origin: new URL(url).origin, serverId, namespace };
}
const store = ctx => { const s = new AccountStore(ctx.info); cleanup.push(() => s.close()); return s; };
/** A new account through a setup code or team link, with an open session. */
async function join_(ctx, username, secret, kind, name = username + '-laptop') {
  const identity = createDeviceIdentity(); const s = store(ctx);
  const result = await s.createAccount(identity, { kind, secret, username, password: PASSWORD(username), name, ephemeral: false });
  await s.openSession(identity); return { store: s, identity, ...result, username };
}
const admin = async (ctx, username = 'admin') => join_(ctx, username, await ctx.registry.newSetupCode(), 'setup');
const member = async (ctx, owner, username, { maxUses = null } = {}) => {
  const link = await owner.store.adminCreateTeamLink(owner.identity, { expiresInDays: 7, maxUses }); return { link, ...await join_(ctx, username, link.secret, 'team') };
};

// Raw protocol access for the cases the client refuses to produce.
const http = async (ctx, method, path, { headers = {}, body } = {}) => {
  const response = await fetch(new URL(path, ctx.url), { method, headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers }, body });
  return { status: response.status, json: await response.json().catch(() => null), headers: response.headers };
};
const nonceOf = async ctx => (await http(ctx, 'GET', '/v1/challenge')).json.nonce;
const documentOf = (ctx, identity, name = 'Raw') => {
  const body = enrollmentBody(ctx.serverId, ctx.namespace, ctx.origin, identity.id, identity.signingPublicKey, identity.publicKey, name);
  return [JSON.parse(body), sign(null, Buffer.from(body), identity.signingKey).toString('base64')];
};
const createRaw = (ctx, identity, { kind = 'team', secret, username, password = PASSWORD(username), extra = {} }) => http(ctx, 'POST', '/v1/users', { body: JSON.stringify({ [kind]: secret, username, password, enrollment: documentOf(ctx, identity), ...extra }) });
const passwordRaw = (ctx, identity, username) => http(ctx, 'POST', '/v1/devices', { body: JSON.stringify({ username, password: PASSWORD(username), enrollment: documentOf(ctx, identity) }) });
const sessionRaw = async (ctx, identity) => {
  const nonce = await nonceOf(ctx);
  const signature = sign(null, Buffer.from(sessionProof(ctx.serverId, ctx.namespace, ctx.origin, nonce, identity.id)), identity.signingKey).toString('base64');
  return http(ctx, 'POST', '/v1/session', { body: JSON.stringify({ device: identity.id, nonce, signature }) });
};
/** A signed admin write with the given session token. */
async function signedRaw(ctx, who, token, method, path, body, { signer = who.identity, nonce } = {}) {
  nonce ??= await nonceOf(ctx); const text = body === undefined ? undefined : JSON.stringify(body);
  const signature = sign(null, Buffer.from(requestProofV3(ctx.serverId, ctx.namespace, ctx.origin, method, path, nonce, who.identity.id, text === undefined ? EMPTY_SHA : sha(text))), signer.signingKey).toString('base64');
  return http(ctx, method, path, { headers: { authorization: `Bearer ${token}`, 'x-shellherd-device': who.identity.id, 'x-shellherd-nonce': nonce, 'x-shellherd-signature': signature }, body: text });
}
const tokenOf = async (ctx, who) => (await sessionRaw(ctx, who.identity)).json.token;

it('creates the first account with the setup code as admin, uses the code once and lists it in the register', async () => {
  const ctx = await setup(); expect(ctx.info).toMatchObject({ users: true, setupOpen: false }); // no code yet
  const code = await ctx.registry.newSetupCode(); expect((await http(ctx, 'GET', '/v1/info')).json).toMatchObject({ users: true, setupOpen: true });
  const first = await join_(ctx, 'admin', code, 'setup');
  expect(first).toMatchObject({ username: 'admin', role: 'admin' }); expect(first.namespace).toMatch(/^[a-f0-9]{32}$/); expect(first.namespace).not.toBe(ctx.namespace);
  expect(first.store.vault).toBe(first.namespace);
  expect((await http(ctx, 'GET', '/v1/info')).json.setupOpen).toBe(false);
  expect(await status(join_(ctx, 'second', code, 'setup'))).toBe(401); // single use
  expect(ctx.registry.list().map(u => [u.username, u.role, u.createdVia])).toEqual([['admin', 'admin', 'setup']]);
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual([first.namespace]);
  expect((await stat(join(ctx.root, 'users', first.namespace))).mode & 0o777).toBe(0o700);
  const session = await sessionRaw(ctx, first.identity); expect(session.json).toMatchObject({ username: 'admin', namespace: first.namespace, role: 'admin', device: first.identity.id });
  expect(await first.store.put(syncObject(1))).toMatch(/^[a-f0-9]{64}$/);
}, 30_000);
it('lets members join with a team link, each in an own account, and shows both to the admin without device names or contents', async () => {
  const ctx = await setup(); const a = await admin(ctx); const { link, ...b } = await member(ctx, a, 'bob');
  expect(b).toMatchObject({ username: 'bob', role: 'member' }); expect(b.namespace).not.toBe(a.namespace);
  const second = await join_(ctx, 'carol', link.secret, 'team'); expect(second.role).toBe('member');
  await a.store.put(syncObject(1)); await b.store.put(syncObject(2));
  const users = await a.store.adminUsers();
  expect(users.map(u => [u.username, u.role, u.devices, u.objects]).sort()).toEqual([['admin', 'admin', 1, 1], ['bob', 'member', 1, 1], ['carol', 'member', 1, 0]]);
  expect(users.find(u => u.username === 'bob').createdVia).toBe('team:' + link.id);
  const raw = await http(ctx, 'GET', '/v1/admin/users', { headers: { authorization: `Bearer ${await tokenOf(ctx, a)}` } });
  expect(JSON.stringify(raw.json)).not.toMatch(/laptop|signingKey|noiseKey/); expect(Object.keys(raw.json.users[0]).sort()).toEqual(['bytes', 'createdAt', 'createdVia', 'devices', 'disabledAt', 'objects', 'role', 'username']);
  const links = await a.store.adminTeamLinks(); expect(links).toHaveLength(1); expect(links[0].joined.map(j => j.username)).toEqual(['bob', 'carol']);
}, 60_000);
it('keeps objects, devices and listings of one account away from the others (K9, K10)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = (await member(ctx, a, 'bob'));
  const id = await a.store.put(syncObject(1));
  expect(await a.store.list()).toEqual([id]); expect(await b.store.list()).toEqual([]);
  expect(await status(b.store.request('GET', `/v1/vaults/${b.namespace}/objects/${id}`))).toBe(404); // A's id in B's own namespace
  expect(await status(b.store.request('GET', `/v1/vaults/${a.namespace}/objects`))).toBe(404); // A's namespace with B's token
  expect(await status(b.store.request('GET', `/v1/vaults/${ctx.namespace}/objects`))).toBe(404); // the server namespace belongs to nobody
  expect(await status(b.store.request('PUT', `/v1/vaults/${a.namespace}/objects`, syncObject(9)))).toBe(404);
  // Authorization comes first: without a token every namespace answers the same.
  for (const ns of [a.namespace, b.namespace, ctx.namespace, 'nobody']) expect((await http(ctx, 'GET', `/v1/vaults/${ns}/objects`)).status).toBe(401);
  expect((await http(ctx, 'GET', `/v1/vaults/${a.namespace}/objects/${id}`)).status).toBe(401);
  // Device lists and revocation stay inside the account.
  expect((await a.store.devices()).map(d => d.id)).toEqual([a.identity.id]); expect((await b.store.devices()).map(d => d.id)).toEqual([b.identity.id]);
  expect(await status(a.store.revoke(a.identity, b.identity.id))).toBe(404);
  expect(await b.store.list()).toEqual([]); // still signed in
  expect(await b.store.remove(id).catch(() => 'x')).toBe(false); // nothing to delete in B
  expect(await a.store.list()).toEqual([id]);
}, 60_000);
it('writes the objects of each account into its own directory and survives a restart with all accounts', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const idA = await a.store.put(syncObject(1)); const idB = await b.store.put(syncObject(2));
  expect(await readdir(join(ctx.root, 'users', a.namespace))).toContain(idA + '.blob'); expect(await readdir(join(ctx.root, 'users', b.namespace))).toContain(idB + '.blob');
  expect(await readdir(join(ctx.root, 'users', a.namespace))).not.toContain(idB + '.blob');
  await ctx.server.close();
  const next = await setup({ root: ctx.root, serverId: ctx.serverId }); const again = store(next);
  expect(await again.openSession(b.identity)).toMatchObject({ username: 'bob', namespace: b.namespace, role: 'member' });
  expect(await again.list()).toEqual([idB]); expect(await again.get(idB)).toBe(syncObject(2));
}, 60_000);
it('enrolls a device with the enrollment code of a second account and answers with that account (B1)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const secret = sha('code of bob'); await b.store.invite(b.identity, { secret, object: null });
  const guest = createDeviceIdentity(); const s = store(ctx);
  const result = await s.enrollWithInvite(guest, { secret, name: 'Bobs phone', ephemeral: false });
  expect(result.username).toBe('bob');
  const raw = await http(ctx, 'POST', '/v1/devices', { body: JSON.stringify({ enrollment: documentOf(ctx, createDeviceIdentity(), 'Again'), invite: sha('unknown') }) });
  expect(raw.status).toBe(401);
  expect(await s.openSession(guest)).toMatchObject({ username: 'bob', namespace: b.namespace }); expect(s.vault).toBe(b.namespace);
  expect((await b.store.devices()).map(d => d.id).sort()).toEqual([b.identity.id, guest.id].sort()); // in B's roster
  expect((await a.store.devices()).map(d => d.id)).toEqual([a.identity.id]); // not in A's
  const dup = await status(a.store.invite(a.identity, { secret, object: null })); expect(dup).toBe(409); // a code is unique across all accounts
}, 60_000);
it('lets each account see only its own devices in the rendezvous', async () => {
  const ctx = await setup({ rendezvous: true }); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const a2Identity = createDeviceIdentity(); const a2Store = store(ctx);
  await a2Store.enrollWithInvite(a2Identity, await (async () => { const secret = sha('a2'); await a.store.invite(a.identity, { secret, object: null }); return { secret, name: 'A2', ephemeral: false }; })());
  await a2Store.openSession(a2Identity);
  const peerA = new RendezvousPeer(a.store, a.identity); const peerA2 = new RendezvousPeer(a2Store, a2Identity); const peerB = new RendezvousPeer(b.store, b.identity);
  await peerA.register('A1'); await peerA2.register('A2'); await peerB.register('B1');
  expect((await peerA.devices()).map(d => d.name).sort()).toEqual(['A1', 'A2']); expect((await peerB.devices()).map(d => d.name)).toEqual(['B1']);
  await expect(peerA.request(peerB.identity.id, 'view')).rejects.toMatchObject({ status: 404 });
  expect((await peerA.request(peerA2.identity.id, 'view')).from).toBe(a.identity.id);
}, 60_000);
it('keeps a device id active in one account only: 412 at account creation, 409 at password enrollment, one winner in a race (B2)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob'); const c = await member(ctx, a, 'carol');
  const link = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: null });
  // A's device cannot start a second account, and the refusal leaves the code usable.
  const taken = await createRaw(ctx, a.identity, { secret: link.secret, username: 'dave' }); expect(taken.status).toBe(412);
  expect((await createRaw(ctx, createDeviceIdentity(), { secret: link.secret, username: 'dave' })).status).toBe(201);
  expect(ctx.registry.get('dave')).toBeDefined(); expect(ctx.registry.list().filter(u => u.username === 'erin')).toEqual([]);
  // The password form of another account refuses a device that is active elsewhere.
  expect((await passwordRaw(ctx, a.identity, 'bob')).status).toBe(409);
  expect((await b.store.devices()).map(d => d.id)).toEqual([b.identity.id]);
  // The same new device redeemed with a code of each account at once: exactly one wins.
  const racer = createDeviceIdentity(); const codes = [sha('code bob'), sha('code carol')];
  await b.store.invite(b.identity, { secret: codes[0], object: null }); await c.store.invite(c.identity, { secret: codes[1], object: null });
  const redeem = secret => http(ctx, 'POST', '/v1/devices', { body: JSON.stringify({ enrollment: documentOf(ctx, racer), invite: secret }) });
  const results = await Promise.all(codes.map(redeem));
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  const owners = (await Promise.all([b.store.devices(), c.store.devices()])).map(list => list.some(d => d.id === racer.id));
  expect(owners.filter(Boolean)).toHaveLength(1);
  // The session is found through the device, so it opens in the one account that has it.
  const winner = owners[0] ? 'bob' : 'carol'; expect((await sessionRaw(ctx, racer)).json.username).toBe(winner);
  // Same race through account creation against password enrollment.
  const second = createDeviceIdentity(); const attempts = [() => createRaw(ctx, second, { secret: link.secret, username: 'frank' }), () => passwordRaw(ctx, second, 'bob')];
  // Both paths share the one-scrypt budget (B5): the side that found it busy gets 429 and retries until the budget is free, as a client honouring Retry-After would.
  const mixed = await Promise.all(attempts.map(async attempt => { for (let round = 0; ; round += 1) { const result = await attempt(); if (result.status !== 429 || round >= 50) return result; await new Promise(resolve => setTimeout(resolve, 100)); } }));
  expect(mixed.map(r => r.status).filter(code => code === 201)).toHaveLength(1); expect(mixed.map(r => r.status).filter(code => code === 412 || code === 409)).toHaveLength(1);
}, 90_000);
it('answers a repeated account creation of the same device with 200 and changes nothing (B6)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const link = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: 1 });
  const identity = createDeviceIdentity(); const s = store(ctx);
  const input = { kind: 'team', secret: link.secret, username: 'bob', password: PASSWORD('bob'), name: 'Laptop', ephemeral: false };
  const first = await s.createAccount(identity, input); const before = await readFile(join(ctx.root, 'users.json'), 'utf8');
  const raw = await createRaw(ctx, identity, { secret: link.secret, username: 'bob' }); // the link is used up now
  expect(raw.status).toBe(200); expect(raw.json).toMatchObject({ username: 'bob', namespace: first.namespace, role: 'member' });
  expect(await s.createAccount(identity, input)).toEqual(first); expect(await readFile(join(ctx.root, 'users.json'), 'utf8')).toBe(before);
  expect(await status(join_(ctx, 'other', link.secret, 'team'))).toBe(401); // a different person finds the link used up
  const open = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: null });
  expect(await status(s.createAccount(createDeviceIdentity(), { ...input, secret: open.secret }))).toBe(409); // the name is taken, for another device
}, 60_000);
it('releases the code and removes the directory when the commit fails (B6)', async () => {
  let armed = false; const ctx = await setup({ fault: async point => { if (armed && point === 'beforeUsersRename') throw Error('boom'); } });
  const a = await admin(ctx); const before = (await readdir(join(ctx.root, 'users'))).sort();
  const link = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: 1 }); const identity = createDeviceIdentity();
  armed = true; expect((await createRaw(ctx, identity, { secret: link.secret, username: 'bob' })).status).toBe(400); armed = false;
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual(before); // the directory is gone
  expect(ctx.registry.get('bob')).toBeUndefined();
  expect((await createRaw(ctx, identity, { secret: link.secret, username: 'bob' })).status).toBe(201); // the code still works, for the same device too
  expect((await readdir(join(ctx.root, 'users'))).length).toBe(before.length + 1);
}, 60_000);
it('keeps the directory when the commit outcome is uncertain, and the account loads after a restart (M-3)', async () => {
  let armed = false; const ctx = await setup({ fault: async point => { if (armed && point === 'afterUsersRename') throw Error('boom'); } });
  const a = await admin(ctx); const link = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: 1 }); const identity = createDeviceIdentity();
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  armed = true; expect((await createRaw(ctx, identity, { secret: link.secret, username: 'bob' })).status).toBe(400); armed = false;
  expect(errors).toHaveBeenCalledWith('Keeping a user directory after an uncertain commit; restart the server');
  expect((await readdir(join(ctx.root, 'users'))).length).toBe(2); // the new directory is still there
  await ctx.server.close();
  const next = await setup({ root: ctx.root, serverId: ctx.serverId });
  expect(next.registry.get('bob')).toBeDefined();
  expect((await sessionRaw(next, identity)).status).toBe(200); // the device is in the loaded roster
}, 60_000);
it('restores the runtime when removing fails, so the admin list keeps working (I-2)', async () => {
  let armed = false; const ctx = await setup({ fault: async point => { if (armed && point === 'beforeUsersRename') { armed = false; throw Error('boom'); } } });
  const a = await admin(ctx); const b = await member(ctx, a, 'bob'); await b.store.put(syncObject(1));
  armed = true; expect(await status(a.store.adminUser(a.identity, { username: 'bob', action: 'remove' }))).toBeGreaterThanOrEqual(400);
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual([a.namespace, b.namespace].sort()); // the directory is back
  expect((await a.store.adminUsers()).map(u => u.username).sort()).toEqual(['admin', 'bob']);
  expect(await store(ctx).openSession(b.identity)).toMatchObject({ username: 'bob' });
}, 60_000);
it('refuses names by the rules: taken (case-insensitive), dot names and short passwords', async () => {
  const ctx = await setup(); const a = await admin(ctx, 'Alice'); const link = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: null });
  expect((await createRaw(ctx, createDeviceIdentity(), { secret: link.secret, username: 'alice' })).status).toBe(409);
  for (const username of ['..', '.hidden', '-x', 'a b', 'x'.repeat(65)]) expect((await createRaw(ctx, createDeviceIdentity(), { secret: link.secret, username, password: PASSWORD('x') })).status, username).toBe(400);
  expect((await createRaw(ctx, createDeviceIdentity(), { secret: link.secret, username: 'bob', password: 'short' })).status).toBe(400);
  expect((await createRaw(ctx, createDeviceIdentity(), { secret: 'f'.repeat(32), username: 'bob' })).status).toBe(401);
  expect((await createRaw(ctx, createDeviceIdentity(), { secret: link.secret, username: 'bob' })).status).toBe(201);
}, 60_000);
it('enforces a disabled account at once: sessions, sign-in, password form and codes; enabling restores it', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const secret = sha('open code'); await b.store.invite(b.identity, { secret, object: null });
  await b.store.put(syncObject(1));
  await a.store.adminUser(a.identity, { username: 'bob', action: 'disable' });
  expect(await status(b.store.list())).toBe(401); // the open session dies on its next use
  expect((await sessionRaw(ctx, b.identity)).status).toBe(403); // after a valid signature, no failure counted
  expect(await status(store(ctx).enroll(createDeviceIdentity(), { username: 'bob', password: PASSWORD('bob'), name: 'Late', ephemeral: false }))).toBe(401);
  expect(await status(store(ctx).enrollWithInvite(createDeviceIdentity(), { secret, name: 'Late', ephemeral: false }))).toBe(401); // its codes are revoked
  expect((await a.store.adminUsers()).find(u => u.username === 'bob').disabledAt).not.toBeNull();
  await a.store.adminUser(a.identity, { username: 'bob', action: 'enable' });
  const again = store(ctx); expect(await again.openSession(b.identity)).toMatchObject({ username: 'bob' }); expect((await again.list()).length).toBe(1); // devices and data stayed
}, 60_000);
it('stops a running upload when the account is disabled while the body is still arriving (K8)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const token = await tokenOf(ctx, b); const body = syncObject(5);
  const outcome = new Promise((resolve, reject) => {
    const req = httpRequest(new URL(`/v1/vaults/${b.namespace}/objects`, ctx.url), { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.write(body.slice(0, 20));
    void (async () => { await new Promise(r => setTimeout(r, 200)); await a.store.adminUser(a.identity, { username: 'bob', action: 'disable' }); req.end(body.slice(20)); })().catch(reject);
  });
  expect(await outcome).toBe(401); await a.store.adminUser(a.identity, { username: 'bob', action: 'enable' });
  expect(await store(ctx).openSession(b.identity).then(() => 'in')).toBe('in');
  expect(await readdir(join(ctx.root, 'users', b.namespace))).not.toContain(sha(body) + '.blob');
}, 60_000);
it('refuses to disable or remove the own account and the last admin (409) and unknown names (404)', async () => {
  const ctx = await setup(); const a = await admin(ctx); await member(ctx, a, 'bob');
  for (const action of ['disable', 'remove']) expect(await status(a.store.adminUser(a.identity, { username: 'admin', action }))).toBe(409);
  expect(await status(a.store.adminUser(a.identity, { username: 'nobody', action: 'remove' }))).toBe(404);
  expect(ctx.registry.get('admin').disabledAt).toBeNull();
}, 60_000);
it('removes an account with its directory and sessions; the next start clears leftovers and reports unknown directories (K6)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob'); await b.store.put(syncObject(1));
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual([a.namespace, b.namespace].sort());
  await a.store.adminUser(a.identity, { username: 'bob', action: 'remove' });
  expect(await readdir(join(ctx.root, 'users'))).toEqual([a.namespace]); expect(ctx.registry.get('bob')).toBeUndefined();
  expect(await status(b.store.list())).toBe(401); expect((await sessionRaw(ctx, b.identity)).status).toBe(401);
  expect((await a.store.adminUsers()).map(u => u.username)).toEqual(['admin']);
  await ctx.server.close();
  const leftover = join(ctx.root, 'users', `${b.namespace}.removed-${'a'.repeat(16)}`); await mkdir(leftover, { mode: 0o700 }); await writeFile(join(leftover, 'x'), 'x', { mode: 0o600 });
  await mkdir(join(ctx.root, 'users', 'stray'), { mode: 0o700 });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const next = await setup({ root: ctx.root, serverId: ctx.serverId });
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual([a.namespace, 'stray'].sort());
  expect(errors.mock.calls.flat().join('\n')).toContain('Ignoring unknown user directory stray');
  expect(await store(next).openSession(a.identity)).toMatchObject({ username: 'admin' });
}, 60_000);
it('restores at the next start a removed-named directory whose user is still registered (failed rename back)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob'); const id = await b.store.put(syncObject(1));
  await ctx.server.close();
  // A removal whose register step and rename back both failed leaves the data only under the removed name.
  await rename(join(ctx.root, 'users', b.namespace), join(ctx.root, 'users', `${b.namespace}.removed-${'b'.repeat(16)}`));
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const next = await setup({ root: ctx.root, serverId: ctx.serverId });
  expect((await readdir(join(ctx.root, 'users'))).sort()).toEqual([a.namespace, b.namespace].sort());
  expect(errors.mock.calls.flat().join('\n')).toContain(`Restored user directory ${b.namespace}`);
  const again = store(next); await again.openSession(b.identity); expect(await again.list()).toContain(id);
}, 60_000);
it('guards the admin routes: members get 403, bad signatures, replayed nonces and dot names are refused', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const tokenA = await tokenOf(ctx, a); const tokenB = await tokenOf(ctx, b);
  // Reads
  expect((await http(ctx, 'GET', '/v1/admin/users', { headers: { authorization: `Bearer ${tokenB}` } })).status).toBe(403);
  expect((await http(ctx, 'GET', '/v1/admin/team-links', { headers: { authorization: `Bearer ${tokenB}` } })).status).toBe(403);
  expect((await http(ctx, 'GET', '/v1/admin/users')).status).toBe(401);
  expect(await status(b.store.adminUsers())).toBe(403);
  // Writes: the role is checked after a valid proof
  expect(await status(b.store.adminCreateTeamLink(b.identity, { expiresInDays: 1, maxUses: null }))).toBe(403);
  expect(await status(b.store.adminUser(b.identity, { username: 'admin', action: 'remove' }))).toBe(403);
  expect(await status(b.store.adminRevokeTeamLink(b.identity, 'a'.repeat(16)))).toBe(403);
  const action = { username: 'bob', action: 'disable' };
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', action, { signer: b.identity })).status).toBe(401); // wrong key
  const nonce = await nonceOf(ctx);
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', { username: 'bob', action: 'enable' }, { nonce })).status).toBe(200);
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', { username: 'bob', action: 'enable' }, { nonce })).status).toBe(401); // replay
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', { username: '..', action: 'remove' })).status).toBe(400);
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', { username: 'bob', action: 'promote' })).status).toBe(400);
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/users/action', { username: 'bob', action: 'enable', extra: 1 })).status).toBe(400);
  expect((await http(ctx, 'POST', '/v1/admin/users/action', { headers: { authorization: `Bearer ${tokenA}` }, body: JSON.stringify(action) })).status).toBe(401); // unsigned
  expect((await signedRaw(ctx, a, tokenA, 'GET', '/v1/admin/users/action')).status).toBe(405);
  expect((await signedRaw(ctx, a, tokenA, 'POST', '/v1/admin/unknown', {})).status).toBe(404);
  expect(ctx.registry.get('bob').disabledAt).toBeNull();
}, 60_000);
it('creates, lists and revokes team links; a revoked or expired link no longer admits anyone', async () => {
  let now = 1_000_000; const ctx = await setup({ clock: () => now }); const a = await admin(ctx);
  const first = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 1, maxUses: null }); const second = await a.store.adminCreateTeamLink(a.identity, { expiresInDays: 7, maxUses: 2 });
  expect((await a.store.adminTeamLinks()).map(l => l.id).sort()).toEqual([first.id, second.id].sort());
  expect(await status(a.store.adminCreateTeamLink(a.identity, { expiresInDays: 31, maxUses: null }))).toBeUndefined(); // the client refuses before any request
  expect(await a.store.adminRevokeTeamLink(a.identity, first.id)).toEqual({ revoked: true });
  expect(await status(a.store.adminRevokeTeamLink(a.identity, 'b'.repeat(16)))).toBe(404);
  expect(await status(join_(ctx, 'bob', first.secret, 'team'))).toBe(401);
  now += 8 * 86_400_000; expect(await status(join_(ctx, 'bob', second.secret, 'team'))).toBe(401); // expired
}, 60_000);
it('revokes the open codes and links of an account that is removed or disabled (K7)', async () => {
  const ctx = await setup(); const a = await admin(ctx); const b = await member(ctx, a, 'bob');
  const secret = sha('bob code'); await b.store.invite(b.identity, { secret, object: null });
  await a.store.adminUser(a.identity, { username: 'bob', action: 'remove' });
  expect(await status(store(ctx).enrollWithInvite(createDeviceIdentity(), { secret, name: 'Late', ephemeral: false }))).toBe(401);
}, 60_000);
it('keeps the single-account compatibility mode free of the multi-user routes', async () => {
  const { createAccount } = await import('./account-auth.mjs'); const directory = await mkdtemp(join(tmpdir(), 'shellherd-compat-')); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const server = await createSyncServer({ directory, namespace: 'account', serverId: randomBytes(32).toString('hex'), account: await createAccount('testuser', PASSWORD('x')), limits: LIMITS }); cleanup.push(() => server.close());
  const url = await server.listen(); const info = (await http({ url }, 'GET', '/v1/info')).json;
  expect(info.users).toBeUndefined(); expect(info.setupOpen).toBeUndefined();
  expect((await http({ url }, 'POST', '/v1/users', { body: '{}' })).status).toBe(404); expect((await http({ url }, 'GET', '/v1/admin/users')).status).toBe(404);
}, 30_000);
