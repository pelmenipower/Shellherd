import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes, sign } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, expect, it as platformIt, it as anyIt } from 'vitest';
import { createAccount } from './account-auth.mjs';
import { createDeviceRoster } from './device-roster.mjs';
import { createDeviceIdentity, enrollmentBody } from './device-proof.mjs';
import { createUserRegistry, parseUsers, serializeUsers } from './user-registry.mjs';
import { cleanDataDirectory, initSetup, listDevices, migrateSingleAccount, newSetupCode, readConfig, revokeDevice, readServerVersion, serveConfig, setEnrollment, setPassword, startServer, startupWarnings } from '../../server/main.mjs';

const it = platformIt.runIf(process.platform === 'linux');
const main = fileURLToPath(new URL('../../server/main.mjs', import.meta.url));
const origin = 'https://sync.example.org'; const cleanup = []; let account;
const password = 'ONLY_TEST_SERVER_PASSWORD';
beforeAll(async () => { account = await createAccount('operator', password); });
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
const b64 = (n, fill) => Buffer.alloc(n, fill).toString('base64');
const wire = JSON.stringify({ format: 'shellherd-sync-object', version: 2, kind: 'version', epoch: 1, cipher: { algorithm: 'aes-256-gcm', nonce: b64(12, 2), authTag: b64(16, 3) }, payload: b64(100, 7) });
const blobName = createHash('sha256').update(wire).digest('hex') + '.blob';
const stripAccount = ({ username: _name, ...rest }) => rest;
async function temp() {
  const dir = await mkdtemp(join(tmpdir(), 'shellherd-main-')); cleanup.push(() => rm(dir, { recursive: true, force: true })); await chmod(dir, 0o700); return dir;
}
/** An old single-account install: server.json with account, devices and objects in objects/. */
async function data(extra = {}) {
  const dir = await temp();
  const config = { account, namespace: 'ns', serverId: randomBytes(32).toString('hex'), ...extra };
  await writeFile(join(dir, 'server.json'), JSON.stringify(config), { mode: 0o600 }); return { dir, config };
}
async function enrolled(dir, config, names, enrolledBy = null, where = join(dir, 'objects')) {
  await mkdir(where, { recursive: true, mode: 0o700 });
  const roster = await createDeviceRoster({ directory: where, serverId: config.serverId, namespace: config.namespace }); const ids = [];
  for (const name of names) {
    const identity = createDeviceIdentity(); ids.push(identity.id);
    const body = JSON.parse(enrollmentBody(config.serverId, config.namespace, origin, identity.id, identity.signingPublicKey, identity.publicKey, name));
    await roster.enroll({ document: [body, sign(null, Buffer.from(JSON.stringify(body)), identity.signingKey).toString('base64')], origin, enrolledBy });
  }
  return ids;
}
/** A legacy install with one device and one object. */
async function legacy(extra) {
  const { dir, config } = await data(extra); const [id] = await enrolled(dir, config, ['Laptop']);
  await writeFile(join(dir, 'objects', blobName), wire, { mode: 0o600 });
  return { dir, config, id, original: await readFile(join(dir, 'server.json'), 'utf8'), roster: await readFile(join(dir, 'objects', 'devices.json')) };
}
const run = (args, env) => spawnSync(process.execPath, [main, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 20_000, stdin: 'ignore' });
const usersOf = async dir => parseUsers(await readFile(join(dir, 'users.json'), 'utf8'), (await readConfig(join(dir, 'server.json'))).serverId);
/** Asserts the end state of a migration for a `legacy` install. */
async function expectMigrated({ dir, config, original, roster }, policy) {
  const { account: _a, passwordPolicy: _p, ...rest } = config;
  expect(JSON.parse(await readFile(join(dir, 'server.json'), 'utf8'))).toEqual(rest);
  expect(await readFile(join(dir, 'server.json.pre-users'), 'utf8')).toBe(original); expect((await stat(join(dir, 'server.json.pre-users'))).mode & 0o777).toBe(0o600);
  expect(await readFile(join(dir, 'users', config.namespace, 'devices.json'))).toEqual(roster);
  expect(await readFile(join(dir, 'users', config.namespace, blobName), 'utf8')).toBe(wire);
  await expect(stat(join(dir, 'objects'))).rejects.toMatchObject({ code: 'ENOENT' });
  const state = await usersOf(dir); expect(state.users).toHaveLength(1);
  expect(state.users[0]).toMatchObject({ username: 'operator', namespace: config.namespace, role: 'admin', createdVia: 'migrated', disabledAt: null, account: stripAccount(account) });
  expect(state.users[0].legacyPassword).toBe(policy === undefined ? true : undefined);
}

it('reads both server.json key sets and rejects a bad policy, bad keys and a missing identity', async () => {
  const { dir, config } = await data(); expect(await readConfig(join(dir, 'server.json'))).toEqual(config);
  const withPolicy = await data({ passwordPolicy: 'generated' }); expect((await readConfig(join(withPolicy.dir, 'server.json'))).passwordPolicy).toBe('generated');
  const plain = await temp(); await writeFile(join(plain, 'server.json'), JSON.stringify({ serverId: 'a'.repeat(64), namespace: 'n' }), { mode: 0o600 });
  expect(await readConfig(join(plain, 'server.json'))).toEqual({ serverId: 'a'.repeat(64), namespace: 'n' });
  const bad = await data({ passwordPolicy: 'weak' }); await expect(readConfig(join(bad.dir, 'server.json'))).rejects.toThrow();
  const missing = await temp(); await writeFile(join(missing, 'server.json'), JSON.stringify({ namespace: 'n' }), { mode: 0o600 }); await expect(readConfig(join(missing, 'server.json'))).rejects.toThrow();
});
it('migrates an old install: users.json, objects/ to users/<ns>/, backup, trimmed server.json; the old password still works', async () => {
  const install = await legacy();
  await migrateSingleAccount(install.dir); await expectMigrated(install, undefined);
  const registry = await createUserRegistry({ file: join(install.dir, 'users.json'), serverId: install.config.serverId, namespace: install.config.namespace });
  expect((await registry.verifyPassword({ username: 'operator', password }, 'local')).role).toBe('admin');
  const before = await readFile(join(install.dir, 'users.json'), 'utf8'); await migrateSingleAccount(install.dir); // idempotent
  expect(await readFile(join(install.dir, 'users.json'), 'utf8')).toBe(before); await expectMigrated(install, undefined);
}, 30_000);
it('keeps the password policy marker off legacyPassword and carries the enrollment switch over', async () => {
  const install = await legacy({ passwordPolicy: 'custom', enrollment: 'invite-only' });
  await migrateSingleAccount(install.dir); await expectMigrated(install, 'custom');
  expect((await readConfig(join(install.dir, 'server.json'))).enrollment).toBe('invite-only');
});
it('continues an interrupted migration after step 1, step 2 and step 3 with the same result', async () => {
  for (const step of [1, 2, 3]) {
    const install = await legacy(); const { dir, config } = install;
    const users = serializeUsers(config.serverId, { users: [{ username: 'operator', namespace: config.namespace, role: 'admin', account: stripAccount(account), createdAt: 1, createdVia: 'migrated', disabledAt: null, legacyPassword: true }], teamLinks: [], setup: null });
    await writeFile(join(dir, 'users.json'), users, { mode: 0o600 }); // step 1
    if (step >= 2) { await mkdir(join(dir, 'users'), { mode: 0o700 }); await rename(join(dir, 'objects'), join(dir, 'users', config.namespace)); }
    if (step >= 3) { await writeFile(join(dir, 'server.json.pre-users'), install.original, { mode: 0o600 }); const { account: _a, ...rest } = config; await writeFile(join(dir, 'server.json'), JSON.stringify(rest), { mode: 0o600 }); }
    await migrateSingleAccount(dir); await expectMigrated(install, undefined);
    expect(await readFile(join(dir, 'users.json'), 'utf8')).toBe(users); // step 1 is never redone
  }
});
it('refuses a doubled state, a missing users.json without an account and never merges', async () => {
  const both = await legacy(); await mkdir(join(both.dir, 'users', both.config.namespace), { recursive: true, mode: 0o700 });
  await expect(migrateSingleAccount(both.dir)).rejects.toMatchObject({ hint: expect.stringContaining('both exist') });
  await expect(stat(join(both.dir, 'objects', blobName))).resolves.toBeDefined();
  const { dir } = await data(); await writeFile(join(dir, 'server.json'), JSON.stringify({ serverId: 'a'.repeat(64), namespace: 'ns' }), { mode: 0o600 });
  await expect(migrateSingleAccount(dir)).rejects.toMatchObject({ hint: expect.stringContaining('users.json is missing') });
});
it('parses the serve environment: origin is required and normalized, the old variables are refused, hints are attached', () => {
  expect(serveConfig({ SHELLHERD_SERVER_ORIGIN: origin })).toEqual({ port: 8787, host: '127.0.0.1', origin, trustedProxy: false, minClient: null });
  expect(serveConfig({ SHELLHERD_SERVER_ORIGIN: origin + '/', SHELLHERD_SERVER_PORT: '9000', SHELLHERD_SERVER_TRUSTED_PROXY: '172.31.87.1' })).toMatchObject({ port: 9000, origin, trustedProxy: '172.31.87.1' });
  const hint = env => { try { serveConfig(env); } catch (error) { return error.hint; } return null; };
  expect(hint({})).toContain('SHELLHERD_SERVER_ORIGIN');
  expect(hint({ SHELLHERD_SERVER_ORIGIN: origin, SHELLHERD_SERVER_PUBLIC_URL: origin })).toContain('use SHELLHERD_SERVER_ORIGIN');
  for (const bad of ['https://Sync.example.org', 'https://sync.example.org/x', 'https://sync.example.org:443', 'sync.example.org', 'http://sync.example.org']) expect(hint({ SHELLHERD_SERVER_ORIGIN: bad }), bad).toContain('SHELLHERD_SERVER_ORIGIN');
  expect(serveConfig({ SHELLHERD_SERVER_ORIGIN: 'http://127.0.0.1:8787' }).origin).toBe('http://127.0.0.1:8787');
  for (const proxy of ['1', 'true', '', '10.0.0.0/0']) expect(hint({ SHELLHERD_SERVER_ORIGIN: origin, SHELLHERD_SERVER_TRUSTED_PROXY: proxy }), proxy).toContain('SHELLHERD_SERVER_TRUSTED_PROXY');
});
/** Two accounts with one device each, written the way the server writes them. */
async function twoUsers() {
  const dir = await temp(); const serverId = randomBytes(32).toString('hex'); const namespace = 'ns'; const config = { serverId, namespace };
  const second = randomBytes(16).toString('hex'); const hashed = stripAccount(account);
  await writeFile(join(dir, 'server.json'), JSON.stringify(config), { mode: 0o600 });
  await writeFile(join(dir, 'users.json'), serializeUsers(serverId, { users: [
    { username: 'operator', namespace, role: 'admin', account: hashed, createdAt: 1, createdVia: 'setup', disabledAt: null },
    { username: 'anna', namespace: second, role: 'member', account: hashed, createdAt: 2, createdVia: 'team:' + 'a'.repeat(16), disabledAt: null },
  ], teamLinks: [], setup: null }), { mode: 0o600 });
  const [first] = await enrolled(dir, config, ['Laptop'], null, join(dir, 'users', namespace));
  const [other] = await enrolled(dir, config, ['Phone'], first, join(dir, 'users', second));
  return { dir, config, first, other, second };
}
it('lists devices per user with ISO dates and revokes one by id in whichever account it belongs to', async () => {
  const { dir, first, other } = await twoUsers();
  const lines = await listDevices(dir); expect(lines).toHaveLength(2);
  const cells = lines.find(line => line.includes('\t' + first + '\t')).split('\t');
  expect(cells[0]).toBe('operator'); expect(cells[1]).toBe(first); expect(cells[2]).toBe('Laptop'); expect(cells[3]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/); expect(cells[4]).toBe('-'); expect(cells[5]).toBe('password'); expect(cells).toHaveLength(6);
  const guest = lines.find(line => line.includes('\t' + other + '\t')).split('\t'); expect(guest[0]).toBe('anna'); expect(guest[5]).toBe('invite:' + first);
  await revokeDevice(dir, other);
  expect((await listDevices(dir)).find(line => line.includes('\t' + other + '\t')).split('\t')[4]).toMatch(/^\d{4}-/);
  expect((await listDevices(dir)).find(line => line.includes('\t' + first + '\t')).split('\t')[4]).toBe('-'); // the other account is untouched
  await expect(revokeDevice(dir, '9'.repeat(64))).rejects.toMatchObject({ hint: expect.stringContaining('list-devices') });
  await expect(revokeDevice(dir, 'nope')).rejects.toMatchObject({ hint: expect.stringContaining('hex') });
});
it('migrates an old install on the first offline command', async () => {
  const install = await legacy(); const lines = await listDevices(install.dir);
  expect(lines).toHaveLength(1); expect(lines[0].split('\t').slice(0, 2)).toEqual(['operator', install.id]); await expectMigrated(install, undefined);
});
it('refuses a version 1 roster in the offline commands with the upgrade hint', async () => {
  const { dir, config } = await data(); await enrolled(dir, config, ['Laptop']); const file = join(dir, 'objects', 'devices.json');
  await writeFile(file, (await readFile(file, 'utf8')).replace('"version":3', '"version":1'), { mode: 0o600 });
  await expect(listDevices(dir)).rejects.toMatchObject({ hint: expect.stringContaining('re-enroll all devices') });
});
it('runs list-devices and revoke-device as commands with exit codes', async () => {
  const { dir, first } = await twoUsers(); const env = { SHELLHERD_SERVER_DATA: dir };
  const list = run(['list-devices'], env); expect(list.status).toBe(0); expect(list.stdout).toContain('operator\t' + first + '\tLaptop\t');
  expect(run(['revoke-device', '9'.repeat(64)], env).status).toBe(1);
  const revoke = run(['revoke-device', first], env); expect(revoke.status).toBe(0); expect(revoke.stdout).toBe('Device revoked.\n');
  expect(run(['list-devices'], env).stdout).toMatch(/operator\t[a-f0-9]{64}\tLaptop\t\S+\t\d{4}-/);
  expect(run(['list-devices', 'x', 'y'], env).status).toBe(1);
}, 30_000);
it('refuses to serve without the origin and prints the hint', async () => {
  const { dir } = await data(); const result = run(['serve'], { SHELLHERD_SERVER_DATA: dir });
  expect(result.status).toBe(1); expect(result.stderr).toContain('SHELLHERD_SERVER_ORIGIN');
  expect(run(['serve'], { SHELLHERD_SERVER_DATA: dir, SHELLHERD_SERVER_ORIGIN: origin, SHELLHERD_SERVER_TRUSTED_PROXY: '1' }).stderr).toContain('SHELLHERD_SERVER_TRUSTED_PROXY');
});
it('removes setup temp files older than an hour from the data directory only', async () => {
  const { dir } = await data(); const hex = () => randomBytes(16).toString('hex'); const old = [hex() + '.account-tmp', hex() + '.password-setup', hex() + '.pw-tmp', hex() + '.users-tmp']; const fresh = hex() + '.account-tmp';
  const past = new Date(Date.now() - 2 * 3600_000);
  for (const name of [...old, fresh, 'keep.txt', 'server.json.pre-users']) await writeFile(join(dir, name), 'x', { mode: 0o600 });
  for (const name of old) await utimes(join(dir, name), past, past); await utimes(join(dir, 'keep.txt'), past, past); await utimes(join(dir, 'server.json.pre-users'), past, past);
  await cleanDataDirectory(dir); expect((await readdir(dir)).sort()).toEqual([fresh, 'keep.txt', 'server.json', 'server.json.pre-users'].sort());
});
it('prints the enrollment kind as invite:<issuer> and keeps it before the ephemeral column', async () => {
  const { dir, other } = await twoUsers(); const cells = (await listDevices(dir)).find(line => line.includes('\t' + other + '\t')).split('\t'); expect(cells[5]).toMatch(/^invite:[a-f0-9]{64}$/); expect(cells).toHaveLength(6);
});
it('accepts the optional enrollment key in every combination and rejects other values and keys', async () => {
  for (const extra of [{ enrollment: 'invite-only' }, { enrollment: 'password', passwordPolicy: 'custom' }]) { const { dir, config } = await data(extra); expect(await readConfig(join(dir, 'server.json'))).toEqual(config); }
  for (const extra of [{ enrollment: 'open' }, { enrollment: 1 }, { surprise: true }]) { const { dir } = await data(extra); await expect(readConfig(join(dir, 'server.json'))).rejects.toThrow(); }
});
it('setEnrollment writes atomically and keeps every other key', async () => {
  const { dir, config } = await data({ passwordPolicy: 'generated' });
  await setEnrollment(dir, 'invite-only'); expect(await readConfig(join(dir, 'server.json'))).toEqual({ ...config, enrollment: 'invite-only' });
  expect((await readdir(dir)).sort()).toEqual(['server.json']);
  await setEnrollment(dir, 'password'); expect((await readConfig(join(dir, 'server.json'))).enrollment).toBe('password');
  await expect(setEnrollment(dir, 'open')).rejects.toThrow();
});
it('runs lock-enrollment and unlock-enrollment as commands', async () => {
  const { dir } = await data(); const env = { SHELLHERD_SERVER_DATA: dir };
  const lock = run(['lock-enrollment'], env); expect(lock.status).toBe(0); expect(lock.stdout).toBe('Enrollment set to invite-only: new devices need an enrollment code. Start the server to apply.\n');
  expect((await readConfig(join(dir, 'server.json'))).enrollment).toBe('invite-only');
  const unlock = run(['unlock-enrollment'], env); expect(unlock.status).toBe(0); expect(unlock.stdout).toBe('Enrollment set to password: the server password can enroll new devices again. Start the server to apply.\n');
  expect((await readConfig(join(dir, 'server.json'))).enrollment).toBe('password');
  expect(run(['lock-enrollment', 'x'], env).status).toBe(1);
}, 30_000);
it('parses the socket variable and ignores port, host and proxy while it is set', () => {
  expect(serveConfig({ SHELLHERD_SERVER_ORIGIN: origin, SHELLHERD_SERVER_SOCKET: '/run/shellherd/server.sock', SHELLHERD_SERVER_PORT: 'bad', SHELLHERD_SERVER_HOST: '0.0.0.0', SHELLHERD_SERVER_TRUSTED_PROXY: 'bad' })).toMatchObject({ origin, socket: '/run/shellherd/server.sock', trustedProxy: false });
  for (const bad of ['relative.sock', '', 'run/x']) { let hint; try { serveConfig({ SHELLHERD_SERVER_ORIGIN: origin, SHELLHERD_SERVER_SOCKET: bad }); } catch (error) { hint = error.hint; } expect(hint, bad).toContain('absolute path'); }
});
it('serves on a unix socket (mode 0660, stale socket replaced, regular file refused) and enforces the enrollment switch', async () => {
  const { dir, config } = await data({ enrollment: 'invite-only' }); const socket = join(dir, 's.sock'); const http = await import('node:http');
  const info = path => new Promise((resolve, reject) => http.get({ socketPath: socket, path }, r => { let b = ''; r.on('data', c => { b += c; }); r.on('end', () => resolve(JSON.parse(b))); }).on('error', reject));
  const first = await startServer({ dataDirectory: dir, origin: 'http://127.0.0.1:8787', socket });
  expect((await stat(socket)).mode & 0o777).toBe(0o660); expect(await info('/v1/info')).toMatchObject({ rendezvous: true, enrollment: 'invite-only', invites: true, objectEpochs: true, users: true, setupOpen: false }); await first.close();
  await writeFile(socket, ''); await expect(startServer({ dataDirectory: dir, origin: 'http://127.0.0.1:8787', socket })).rejects.toThrow(); await rm(socket);
  const second = await startServer({ dataDirectory: dir, origin: 'http://127.0.0.1:8787', socket }); await second.close();
  const third = await startServer({ dataDirectory: dir, origin: 'http://127.0.0.1:8787', socket }); await third.close(); // the socket path is reusable after close
  expect(config.enrollment).toBe('invite-only');
});
it('init creates users.json and server.json and returns a setup code that matches; a second init refuses', async () => {
  const dir = await temp(); const secret = await initSetup(dir);
  expect(secret).toMatch(/^[a-f0-9]{32}$/);
  const config = await readConfig(join(dir, 'server.json')); expect(Object.keys(config).sort()).toEqual(['namespace', 'serverId']);
  expect((await stat(join(dir, 'server.json'))).mode & 0o777).toBe(0o600); expect((await stat(join(dir, 'users.json'))).mode & 0o777).toBe(0o600);
  const registry = await createUserRegistry({ file: join(dir, 'users.json'), serverId: config.serverId, namespace: config.namespace });
  expect(registry.list()).toEqual([]); expect(registry.setupOpen()).toBe(true); expect(registry.matchSecret(secret)).toEqual({ kind: 'setup' });
  await expect(initSetup(dir)).rejects.toMatchObject({ hint: expect.stringContaining('already exists') });
  expect((await readdir(dir)).sort()).toEqual(['server.json', 'users.json']);
});
it('init overwrites a users.json left by an interrupted first run', async () => {
  const dir = await temp(); await writeFile(join(dir, 'users.json'), 'stale', { mode: 0o600 });
  const secret = await initSetup(dir); const config = await readConfig(join(dir, 'server.json'));
  const registry = await createUserRegistry({ file: join(dir, 'users.json'), serverId: config.serverId, namespace: config.namespace }); expect(registry.matchSecret(secret)).toEqual({ kind: 'setup' });
});
it('setup-code replaces the code of a stopped server and the old one stops matching', async () => {
  const dir = await temp(); const old = await initSetup(dir); const fresh = await newSetupCode(dir);
  expect(fresh).toMatch(/^[a-f0-9]{32}$/); expect(fresh).not.toBe(old);
  const config = await readConfig(join(dir, 'server.json'));
  const registry = await createUserRegistry({ file: join(dir, 'users.json'), serverId: config.serverId, namespace: config.namespace });
  expect(registry.matchSecret(old)).toBeNull(); expect(registry.matchSecret(fresh)).toEqual({ kind: 'setup' });
});
it('runs init, setup-code and rotate-password as commands', async () => {
  const dir = await temp(); const env = { SHELLHERD_SERVER_DATA: dir };
  const init = run(['init'], env); expect(init.status).toBe(0); expect(init.stdout).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){7}\n$/);
  expect(run(['init'], env).status).toBe(1); // server.json exists
  const next = run(['setup-code'], env); expect(next.status).toBe(0); expect(next.stdout).toMatch(/^Setup code \(valid for 24 hours, single use\): [0-9a-f]{4}(-[0-9a-f]{4}){7}\n$/);
  const again = await temp(); const flagged = run(['init', '--setup'], { SHELLHERD_SERVER_DATA: again }); expect(flagged.status).toBe(0); expect(flagged.stdout).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){7}\n$/);
  const generated = await temp(); const gone = run(['init', '--generated', 'op'], { SHELLHERD_SERVER_DATA: generated });
  expect(gone.status).toBe(1); expect(gone.stderr).toContain('init --generated is no longer supported'); await expect(stat(join(generated, 'server.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(run(['init', 'foo'], { SHELLHERD_SERVER_DATA: generated }).status).toBe(1);
  const rotate = run(['rotate-password'], env); expect(rotate.status).toBe(1); expect(rotate.stderr).toContain('Usage: rotate-password <username>'); // no account yet
  const { dir: two } = await twoUsers(); expect(run(['rotate-password'], { SHELLHERD_SERVER_DATA: two }).stderr).toContain('Usage: rotate-password <username>');
  const piped = run(['rotate-password', 'anna'], { SHELLHERD_SERVER_DATA: two }); expect(piped.status).toBe(1); expect(piped.stderr).toContain('Interactive terminal required');
  expect(run(['rotate-password', 'nobody'], { SHELLHERD_SERVER_DATA: two }).status).toBe(1);
}, 60_000);
it('setPassword replaces the hash of one user only and keeps the devices; the legacy marker goes away', async () => {
  const install = await legacy(); await migrateSingleAccount(install.dir);
  const { username, ...hashed } = await createAccount('operator', 'ANOTHER_TEST_SERVER_PASSWORD');
  await setPassword(install.dir, username, hashed);
  const state = await usersOf(install.dir); expect(state.users[0].account).toEqual(hashed); expect(state.users[0].legacyPassword).toBeUndefined();
  const registry = await createUserRegistry({ file: join(install.dir, 'users.json'), serverId: install.config.serverId, namespace: install.config.namespace });
  await expect(registry.verifyPassword({ username: 'operator', password }, 'a')).rejects.toMatchObject({ status: 401 });
  expect((await registry.verifyPassword({ username: 'operator', password: 'ANOTHER_TEST_SERVER_PASSWORD' }, 'b')).username).toBe('operator');
  await expect(setPassword(install.dir, 'nobody', hashed)).rejects.toMatchObject({ hint: expect.stringContaining('No user') });
  expect(await readFile(join(install.dir, 'users', install.config.namespace, 'devices.json'))).toEqual(install.roster);
}, 30_000);
it('warns about open password enrollment and per account about a legacy password', () => {
  const users = [{ username: 'operator', legacyPassword: true }, { username: 'anna' }];
  expect(startupWarnings({ enrollment: 'password', activeDevices: 2, users })).toEqual([
    'Warning: password enrollment is open although devices are enrolled; run lock-enrollment to accept new devices only with an enrollment code.',
    'Warning: account "operator" predates the H3.1 password policy; its password may be shorter than 20 characters. Run rotate-password operator.',
  ]);
  expect(startupWarnings({ enrollment: 'invite-only', activeDevices: 2, users })).toHaveLength(1);
  expect(startupWarnings({ enrollment: 'password', activeDevices: 0, users: [] })).toEqual([]);
});
anyIt('reads SHELLHERD_SERVER_MIN_CLIENT in both branches; empty counts as unset, an invalid value is refused', () => {
  const env = extra => ({ SHELLHERD_SERVER_ORIGIN: origin, ...extra });
  const hint = value => { try { serveConfig(env({ SHELLHERD_SERVER_MIN_CLIENT: value })); } catch (error) { return error.hint; } return null; };
  expect(serveConfig(env({ SHELLHERD_SERVER_MIN_CLIENT: '0.46.0' })).minClient).toBe('0.46.0');
  expect(serveConfig(env({ SHELLHERD_SERVER_MIN_CLIENT: '0.46.0', SHELLHERD_SERVER_SOCKET: '/run/shellherd/server.sock' })).minClient).toBe('0.46.0');
  for (const unset of [undefined, '']) {
    expect(serveConfig(env({ SHELLHERD_SERVER_MIN_CLIENT: unset })).minClient).toBeNull();
    expect(serveConfig(env({ SHELLHERD_SERVER_MIN_CLIENT: unset, SHELLHERD_SERVER_SOCKET: '/run/shellherd/server.sock' })).minClient).toBeNull();
  }
  for (const bad of ['abc', '0.46', '01.0.0', ' 0.46.0', 'latest']) expect(hint(bad), bad).toContain('SHELLHERD_SERVER_MIN_CLIENT');
});
anyIt('reads the server version from package.json and returns undefined for a missing, unreadable or invalid file', async () => {
  const { version } = JSON.parse(await readFile(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  expect(await readServerVersion()).toBe(version);
  expect(await readServerVersion(new URL('file:///nonexistent-shellherd/package.json'))).toBeUndefined();
  const dir = await temp(); const file = join(dir, 'package.json');
  for (const content of ['not json', JSON.stringify({ version: '1.2' }), JSON.stringify({})]) { await writeFile(file, content); expect(await readServerVersion(pathToFileURL(file)), content).toBeUndefined(); }
  await writeFile(file, JSON.stringify({ version: '3.4.5' })); expect(await readServerVersion(pathToFileURL(file))).toBe('3.4.5');
});
