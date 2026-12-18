import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, expect, it as linuxIt } from 'vitest';
import { createSyncServer } from './server.mjs';
import { createUserRegistry } from './user-registry.mjs';
import { AccountStore } from './account-transport.mjs';
import { probeSyncServer } from './http-common.mjs';
import { createDeviceIdentity } from './device-proof.mjs';

// Integration: real server against the real client classes (min client version, 426, server version). Linux only like the other server tests.
// The host path up to syncClientTooOld (params.version) is covered by src/main/sync-prototype/lab-host.test.ts.
const it = linuxIt.runIf(process.platform === 'linux');
const cleanup = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
const LIMITS = { login: 1000, session: 1000, challenge: 1000, source: 100000, global: 100000, deviceWrites: 1000, invite: 1000, rendezvousToken: 10000 };

async function setup(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shellherd-minversion-')); cleanup.push(() => rm(root, { recursive: true, force: true }));
  const serverId = randomBytes(32).toString('hex'); const namespace = 'server-ns';
  const registry = await createUserRegistry({ file: join(root, 'users.json'), serverId, namespace });
  const server = await createSyncServer({ users: registry, directory: join(root, 'users'), serverId, namespace, rendezvous: true, limits: LIMITS, ...options });
  cleanup.push(() => server.close());
  const url = await server.listen(); const info = await probeSyncServer(url, { allowLoopbackHttp: true });
  return { registry, url, info };
}
const account = async (ctx, clientVersion) => {
  const identity = createDeviceIdentity(); const store = new AccountStore(ctx.info, clientVersion === undefined ? {} : { clientVersion }); cleanup.push(() => store.close());
  return { identity, store, code: await ctx.registry.newSetupCode() };
};
const create = ({ identity, store, code }) => store.createAccount(identity, { kind: 'setup', secret: code, username: 'admin', password: 'ONLY_TEST_ACCOUNT_PASSWORD_1', name: 'laptop', ephemeral: false });

it('without minClient everything works as before, with and without the client header', async () => {
  for (const version of ['0.46.0', undefined]) {
    const ctx = await setup();
    expect('minClient' in ctx.info).toBe(false);
    const a = await account(ctx, version);
    await create(a); await a.store.openSession(a.identity);
    expect(await a.store.devices()).toBeInstanceOf(Array);
  }
});

it('a client below minClient sees minClient in the probe and gets 426 with the version from the body', async () => {
  const ctx = await setup({ minClient: '0.46.0', serverVersion: '0.46.0' });
  expect(ctx.info.minClient).toBe('0.46.0');
  const a = await account(ctx, '0.45.9');
  await expect(create(a)).rejects.toMatchObject({ status: 426, minClient: '0.46.0' });
  const ok = await account(ctx, '0.46.0');
  await create(ok); await ok.store.openSession(ok.identity);
});

it('a client without the header counts as 0.45.0', async () => {
  const ctx = await setup({ minClient: '0.46.0' });
  const a = await account(ctx);
  await expect(create(a)).rejects.toMatchObject({ status: 426, minClient: '0.46.0' });
  const old = await setup({ minClient: '0.45.0' });
  const b = await account(old); await create(b); await b.store.openSession(b.identity);
});

it('serverVersion arrives in the session reply of the client, never in /v1/info', async () => {
  const ctx = await setup({ minClient: '0.46.0', serverVersion: '0.47.1' });
  expect(JSON.stringify(await (await fetch(new URL('/v1/info', ctx.url))).json())).not.toContain('serverVersion');
  const a = await account(ctx, '0.46.0');
  await create(a);
  expect(await a.store.openSession(a.identity)).toMatchObject({ signedIn: true, serverVersion: '0.47.1' });
});
