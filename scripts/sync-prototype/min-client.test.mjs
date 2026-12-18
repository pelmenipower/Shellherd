import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, expect, it as linuxIt } from 'vitest';
import { LEGACY_CLIENT, createSyncServer } from './server.mjs';
import { createUserRegistry } from './user-registry.mjs';
import { AccountStore } from './account-transport.mjs';
import { probeSyncServer } from './http-common.mjs';
import { createDeviceIdentity } from './device-proof.mjs';

// Minimum client version of the server (426) and the server version in the session reply. Linux only (file permissions, like the other server tests).
const it = linuxIt.runIf(process.platform === 'linux');
const cleanup = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
const LIMITS = { login: 1000, session: 1000, challenge: 1000, source: 100000, global: 100000, deviceWrites: 1000, invite: 1000, rendezvousToken: 10000 };
const CLIENT = 'x-shellherd-client';

async function setup(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shellherd-minclient-')); cleanup.push(() => rm(root, { recursive: true, force: true }));
  const serverId = randomBytes(32).toString('hex'); const namespace = 'server-ns';
  const registry = await createUserRegistry({ file: join(root, 'users.json'), serverId, namespace });
  const server = await createSyncServer({ users: registry, directory: join(root, 'users'), serverId, namespace, rendezvous: true, limits: LIMITS, ...options });
  cleanup.push(() => server.close());
  const url = await server.listen(); const info = await probeSyncServer(url, { allowLoopbackHttp: true });
  return { registry, url, info };
}
const http = async (ctx, method, path, { headers = {}, body } = {}) => {
  const response = await fetch(new URL(path, ctx.url), { method, headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers }, body });
  return { status: response.status, json: await response.json().catch(() => null) };
};

it('exports the version an absent header counts as', () => { expect(LEGACY_CLIENT).toBe('0.45.0'); });

it('rejects invalid options', async () => {
  for (const bad of [{ minClient: 'abc' }, { minClient: '0.46' }, { serverVersion: '01.0.0' }, { minClient: 5 }]) await expect(setup(bad), JSON.stringify(bad)).rejects.toMatchObject({ status: 400 });
});

it('ignores the header completely without minClient, even an invalid one', async () => {
  const ctx = await setup();
  expect((await http(ctx, 'GET', '/v1/devices', { headers: { [CLIENT]: 'abc' } })).status).toBe(401);
  expect((await http(ctx, 'GET', '/v1/devices')).status).toBe(401);
  const info = (await http(ctx, 'GET', '/v1/info')).json;
  expect(info.clientVersion).toBe(true); expect('minClient' in info).toBe(false);
});

it('reports the policy but never a server version on /v1/info', async () => {
  const ctx = await setup({ minClient: '0.46.0', serverVersion: '0.46.0' });
  const { json } = await http(ctx, 'GET', '/v1/info', { headers: { [CLIENT]: '0.1.0' } });
  expect(json).toMatchObject({ clientVersion: true, minClient: '0.46.0' });
  expect(JSON.stringify(json)).not.toContain('serverVersion');
});

it('refuses clients below minClient with 426 and an own body, and lets newer ones pass the check', async () => {
  const ctx = await setup({ minClient: '0.46.0', serverVersion: '0.47.0' });
  const expected = { error: 'client-too-old', minClient: '0.46.0' };
  for (const headers of [{}, { [CLIENT]: '0.45.9' }, { [CLIENT]: LEGACY_CLIENT }]) {
    const answer = await http(ctx, 'GET', '/v1/devices', { headers });
    expect(answer.status).toBe(426); expect(answer.json).toEqual(expected);
  }
  expect((await http(ctx, 'POST', '/v1/session', { body: '{}' })).status).toBe(426);
  expect((await http(ctx, 'GET', '/v1/devices', { headers: { [CLIENT]: '0.46.0' } })).status).toBe(401);
  expect((await http(ctx, 'GET', '/v1/devices', { headers: { [CLIENT]: '9999.0.0' } })).status).toBe(401);
});

it('exempts GET /v1/info and GET /v1/challenge', async () => {
  const ctx = await setup({ minClient: '0.46.0' });
  expect((await http(ctx, 'GET', '/v1/info')).status).toBe(200);
  expect((await http(ctx, 'GET', '/v1/challenge')).status).toBe(200);
});

it('answers 400 for an invalid or duplicated header when minClient is set', async () => {
  const ctx = await setup({ minClient: '0.46.0' });
  for (const value of ['abc', '0.46', '01.0.0', '0.46.0, 0.46.0', '']) {
    const answer = await http(ctx, 'GET', '/v1/devices', { headers: { [CLIENT]: value } });
    expect(answer.status, value).toBe(400); expect(answer.json).toEqual({ error: 'request-rejected' });
  }
});

it('answers other errors with the generic body, never an own one', async () => {
  const ctx = await setup({ minClient: '0.46.0' });
  const answer = await http(ctx, 'GET', '/v1/devices', { headers: { [CLIENT]: '0.46.0' } });
  expect(answer.json).toEqual({ error: 'request-rejected' });
});

it('costs only the source budget: 426 answers never start a session backoff', async () => {
  const ctx = await setup({ minClient: '0.46.0' });
  for (let attempt = 0; attempt < 30; attempt += 1) expect((await http(ctx, 'POST', '/v1/session', { body: '{}' })).status).toBe(426);
  // 30 refusals would exceed the 10 free failed proofs; a failure counted by the refusal would answer 429 here.
  expect((await http(ctx, 'POST', '/v1/session', { headers: { [CLIENT]: '0.46.0' }, body: '{}' })).status).toBe(400);
});

it('puts serverVersion only into the session reply, only when the option is set', async () => {
  for (const serverVersion of [undefined, '0.46.3']) {
    const ctx = await setup(serverVersion === undefined ? {} : { serverVersion });
    const identity = createDeviceIdentity(); const store = new AccountStore(ctx.info); cleanup.push(() => store.close());
    const code = await ctx.registry.newSetupCode();
    const created = await store.createAccount(identity, { kind: 'setup', secret: code, username: 'admin', password: 'ONLY_TEST_ACCOUNT_PASSWORD_1', name: 'laptop', ephemeral: false });
    expect(created).not.toHaveProperty('serverVersion');
    await store.openSession(identity);
    expect(await store.devices()).toBeInstanceOf(Array);
    // Raw session reply: the client class does not pass the field through yet.
    const nonce = (await http(ctx, 'GET', '/v1/challenge')).json.nonce;
    const { sign } = await import('node:crypto'); const { sessionProof } = await import('./device-proof.mjs');
    const signature = sign(null, Buffer.from(sessionProof(ctx.info.serverId, ctx.info.namespace, new URL(ctx.url).origin, nonce, identity.id)), identity.signingKey).toString('base64');
    const reply = await http(ctx, 'POST', '/v1/session', { body: JSON.stringify({ device: identity.id, nonce, signature }) });
    expect(reply.status).toBe(200);
    if (serverVersion === undefined) expect(reply.json).not.toHaveProperty('serverVersion'); else expect(reply.json.serverVersion).toBe(serverVersion);
    expect(JSON.stringify(await store.devices())).not.toContain('serverVersion');
  }
});
