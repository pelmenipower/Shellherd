// Standalone selfhosted server. No Electron or third-party runtime dependencies.
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSyncServer } from '../scripts/sync-prototype/server.mjs';
import { INITIAL_PASSWORD_FILE } from '../scripts/sync-prototype/account-auth.mjs';
import { createDeviceRoster } from '../scripts/sync-prototype/device-roster.mjs';
import { createUserRegistry, filePersist, serializeUsers } from '../scripts/sync-prototype/user-registry.mjs';
import { originOk } from '../scripts/sync-prototype/device-proof.mjs';
import { parseTrustedProxies } from '../scripts/sync-prototype/rate-limit.mjs';
import { isVersion, maxVersion } from '../src/shared/version-compare.mjs';
const check = (ok, hint) => { if (!ok) throw Object.assign(Error('Invalid server configuration'), hint ? { hint } : {}); };
const POLICIES = ['generated', 'custom'];
const ENROLLMENTS = ['password', 'invite-only'];
const CONFIG_KEYS = new Set(['account', 'namespace', 'serverId', 'passwordPolicy', 'enrollment']);
/** Minimum client version built into this release; set only by the release of a break, in that break's spec. */
export const BUILT_IN_MIN_CLIENT = null;
/** Version from the package.json next to server/; undefined if missing, unreadable or not x.y.z. */
export async function readServerVersion(url = new URL('../package.json', import.meta.url)) {
  try { const { version } = JSON.parse(await readFile(url, 'utf8')); return isVersion(version) ? version : undefined; } catch { return undefined; }
}
const SETUP_TTL = 24 * 3600_000;
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');
// account and passwordPolicy exist only in the old single-account form, until the migration moves them to users.json.
export async function readConfig(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    check(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 16384 && (stat.mode & 0o077) === 0);
    const buffer = Buffer.alloc(16385); let used = 0;
    while (used < buffer.length) { const { bytesRead } = await file.read(buffer, used, buffer.length - used, used); if (!bytesRead) break; used += bytesRead; }
    check(used <= 16384); const config = JSON.parse(buffer.subarray(0, used).toString('utf8'));
    const keys = config && typeof config === 'object' && !Array.isArray(config) ? Object.keys(config) : [];
    check(keys.every(key => CONFIG_KEYS.has(key)) && ['namespace', 'serverId'].every(key => keys.includes(key)));
    check(typeof config.serverId === 'string' && typeof config.namespace === 'string');
    check((config.account === undefined || (config.account !== null && typeof config.account === 'object')) && (config.passwordPolicy === undefined || POLICIES.includes(config.passwordPolicy)) && (config.enrollment === undefined || ENROLLMENTS.includes(config.enrollment))); return config;
  } finally { await file.close(); }
}
async function privateDirectory(dataDirectory) {
  await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  const stat = await lstat(dataDirectory); check(stat.isDirectory() && !stat.isSymbolicLink() && (stat.mode & 0o077) === 0);
}
/** Removes leftover setup/rotation temp files older than one hour. */
export async function cleanDataDirectory(dataDirectory) {
  for (const file of await readdir(dataDirectory)) {
    if (!/^[a-f0-9]{32}\.(account-tmp|password-setup|pw-tmp|users-tmp)$/.test(file)) continue;
    try { const stat = await lstat(join(dataDirectory, file)); if (stat.isFile() && Date.now() - stat.mtimeMs > 3600_000) await unlink(join(dataDirectory, file)); } catch { /* best effort */ }
  }
}
const exists = async path => { try { await lstat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
async function syncDirectory(directory) { const dir = await open(directory, 'r'); try { await dir.sync(); } finally { await dir.close(); } }
// Atomic file write: tmp (wx 0600), fsync, rename (or an exclusive link), directory fsync.
async function writeAtomic(dataDirectory, name, text, suffix, { exclusive = false } = {}) {
  const temporary = join(dataDirectory, randomBytes(16).toString('hex') + '.' + suffix);
  try {
    const file = await open(temporary, 'wx', 0o600);
    try { await file.writeFile(text); await file.sync(); } finally { await file.close(); }
    if (exclusive) await link(temporary, join(dataDirectory, name)); else await rename(temporary, join(dataDirectory, name));
    await syncDirectory(dataDirectory);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
const writeConfig = (dataDirectory, config) => writeAtomic(dataDirectory, 'server.json', JSON.stringify(config), 'account-tmp');
/**
 * Moves an old single-account install to the user register. Each step checks its own precondition, so an interrupted run continues where it stopped:
 * 1. users.json from server.json's account, 2. objects/ becomes users/<namespace>/, 3. server.json loses account and passwordPolicy (backup first).
 */
export async function migrateSingleAccount(dataDirectory) {
  const configFile = join(dataDirectory, 'server.json'); const config = await readConfig(configFile);
  const usersFile = join(dataDirectory, 'users.json');
  if (!await exists(usersFile)) {
    check(config.account !== undefined, 'users.json is missing and server.json has no account: restore the backup or run init');
    const { algorithm, salt, hash, username } = config.account;
    const persist = filePersist({ file: usersFile }); await persist.read();
    const user = { username, namespace: config.namespace, role: 'admin', account: { algorithm, salt, hash }, createdAt: Date.now(), createdVia: 'migrated', disabledAt: null, ...(config.passwordPolicy === undefined ? { legacyPassword: true } : {}) };
    try { await persist.write(serializeUsers(config.serverId, { users: [user], teamLinks: [], setup: null })); }
    catch { check(false, 'Cannot migrate the account of server.json to users.json: check the account entry and the permissions of the data directory'); }
  }
  const objects = join(dataDirectory, 'objects'); const target = join(dataDirectory, 'users', config.namespace);
  if (await exists(objects)) {
    check(!await exists(target), 'objects/ and users/<ns>/ both exist: an older server ran after the migration; move objects/ to a backup and start again');
    await mkdir(join(dataDirectory, 'users'), { recursive: true, mode: 0o700 });
    await rename(objects, target); await syncDirectory(join(dataDirectory, 'users')); await syncDirectory(dataDirectory);
  }
  if (config.account !== undefined || config.passwordPolicy !== undefined) {
    // The backup is never deleted automatically. An existing one (an earlier interrupted run) is kept.
    const raw = await readFile(configFile);
    try { const backup = await open(join(dataDirectory, 'server.json.pre-users'), 'wx', 0o600); try { await backup.writeFile(raw); await backup.sync(); } finally { await backup.close(); } }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const { account: _account, passwordPolicy: _policy, ...rest } = config;
    await writeConfig(dataDirectory, rest);
  }
}
export async function startServer({ dataDirectory, port = 8787, host = '127.0.0.1', origin = null, trustedProxy = false, socket = null, minClient = null }) {
  check(Number.isInteger(port) && port >= 0 && port <= 65535 && (socket === null || (typeof socket === 'string' && socket.startsWith('/'))));
  await privateDirectory(dataDirectory); await cleanDataDirectory(dataDirectory);
  await migrateSingleAccount(dataDirectory);
  const { serverId, namespace, enrollment } = await readConfig(join(dataDirectory, 'server.json'));
  const users = await createUserRegistry({ file: join(dataDirectory, 'users.json'), serverId, namespace });
  const service = await createSyncServer({ users, serverId, namespace, directory: join(dataDirectory, 'users'), origin, initialPasswordFile: join(dataDirectory, INITIAL_PASSWORD_FILE), rendezvous: true, trustedProxy: socket === null ? trustedProxy : false, enrollment: enrollment ?? 'password', minClient, serverVersion: await readServerVersion() ?? null });
  try { if (socket === null) await service.listen(port, host); else await service.listenSocket(socket); return service; }
  catch (error) { await service.close(); throw error; }
}
const dashed = secret => secret.match(/.{4}/g).join('-');
/**
 * First run: creates users.json (with a 24 hour setup code, overwritable) and then server.json (exclusive). Returns the 32 hex setup code.
 * The first account is created in Shellherd with this code and becomes the admin.
 */
export async function initSetup(dataDirectory) {
  await privateDirectory(dataDirectory);
  check(!await exists(join(dataDirectory, 'server.json')), 'server.json already exists: the server is set up. Run setup-code for a new setup code.');
  const serverId = randomBytes(32).toString('hex'); const namespace = randomBytes(16).toString('hex'); const secret = randomBytes(16).toString('hex'); const now = Date.now();
  await writeAtomic(dataDirectory, 'users.json', serializeUsers(serverId, { users: [], teamLinks: [], setup: { digest: sha(secret), createdAt: now, expiresAt: now + SETUP_TTL } }), 'users-tmp');
  await writeAtomic(dataDirectory, 'server.json', JSON.stringify({ serverId, namespace }), 'account-tmp', { exclusive: true });
  return secret;
}
// Offline commands run only with the server stopped. They migrate an old install first and use the same atomic writers as the server.
async function openData(dataDirectory) {
  await privateDirectory(dataDirectory); await migrateSingleAccount(dataDirectory);
  const config = await readConfig(join(dataDirectory, 'server.json'));
  const registry = await createUserRegistry({ file: join(dataDirectory, 'users.json'), serverId: config.serverId, namespace: config.namespace });
  return { config, registry };
}
/** Replaces the setup code (valid 24 hours, single use). Returns the 32 hex code. */
export async function newSetupCode(dataDirectory) { const { registry } = await openData(dataDirectory); return registry.newSetupCode(); }
/** Replaces the password hash of one user; `account` is { algorithm, salt, hash }. */
export async function setPassword(dataDirectory, username, account) {
  const { registry } = await openData(dataDirectory);
  try { await registry.setPassword(username, account); } catch (error) { if (error?.status === 404) throw Object.assign(Error('Unknown user'), { hint: 'No user with this name (see list-devices)' }); throw error; }
}
const rosters = async dataDirectory => {
  const { config, registry } = await openData(dataDirectory);
  return Promise.all(registry.list().map(async user => ({ username: user.username, roster: await createDeviceRoster({ directory: join(dataDirectory, 'users', user.namespace), serverId: config.serverId, namespace: config.namespace }) })));
};
const iso = ms => new Date(ms).toISOString();
export async function listDevices(dataDirectory) {
  const lines = [];
  for (const { username, roster } of await rosters(dataDirectory)) for (const device of roster.list()) lines.push([username, device.id, device.name, iso(device.enrolledAt), device.revokedAt === null ? '-' : iso(device.revokedAt), device.enrolledBy === null ? 'password' : `invite:${device.enrolledBy}`, ...(device.ephemeral ? ['ephemeral'] : [])].join('\t'));
  return lines;
}
export async function revokeDevice(dataDirectory, id) {
  check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id), 'revoke-device takes a 64-character lowercase hex device id (see list-devices)');
  for (const { roster } of await rosters(dataDirectory)) if (roster.entry(id)) { await roster.revoke(id); return; }
  throw Object.assign(Error('Unknown device'), { hint: 'No device with this id (see list-devices)' });
}
/** Reads the serve environment; every configuration error carries a hint that main() prints. */
export function serveConfig(env) {
  check(env.SHELLHERD_SERVER_PUBLIC_URL === undefined, 'SHELLHERD_SERVER_PUBLIC_URL is no longer supported: use SHELLHERD_SERVER_ORIGIN');
  const rawOrigin = env.SHELLHERD_SERVER_ORIGIN;
  check(typeof rawOrigin === 'string' && rawOrigin !== '', 'Set SHELLHERD_SERVER_ORIGIN to the public origin of this server, e.g. https://sync.example.home');
  const origin = rawOrigin.endsWith('/') ? rawOrigin.slice(0, -1) : rawOrigin;
  check(originOk(origin), 'SHELLHERD_SERVER_ORIGIN must be an origin without path, in lowercase and without the default port, e.g. https://sync.example.home (plain http only for loopback or private addresses)');
  const rawMin = env.SHELLHERD_SERVER_MIN_CLIENT;
  check(rawMin === undefined || rawMin === '' || isVersion(rawMin), 'SHELLHERD_SERVER_MIN_CLIENT must be a version like 0.46.0');
  const minClient = maxVersion([BUILT_IN_MIN_CLIENT ?? undefined, rawMin === '' ? undefined : rawMin]) ?? null;
  const socket = env.SHELLHERD_SERVER_SOCKET;
  if (socket !== undefined) {
    check(typeof socket === 'string' && socket.startsWith('/') && !socket.includes('\0'), 'SHELLHERD_SERVER_SOCKET must be an absolute path, e.g. /run/shellherd/server.sock');
    return { port: 8787, host: '127.0.0.1', origin, trustedProxy: false, socket, minClient };
  }
  const port = Number(env.SHELLHERD_SERVER_PORT ?? 8787); check(Number.isInteger(port) && port > 0 && port <= 65535, 'SHELLHERD_SERVER_PORT must be a port number');
  const host = env.SHELLHERD_SERVER_HOST ?? '127.0.0.1';
  const trustedProxy = env.SHELLHERD_SERVER_TRUSTED_PROXY === undefined ? false : env.SHELLHERD_SERVER_TRUSTED_PROXY;
  if (trustedProxy !== false) parseTrustedProxies(trustedProxy); // fails with a hint; createSyncServer parses it again
  return { port, host, origin, trustedProxy, minClient };
}
// Run only with the server stopped. Keeps every other key.
export async function setEnrollment(dataDirectory, mode) {
  check(ENROLLMENTS.includes(mode));
  const config = await readConfig(join(dataDirectory, 'server.json'));
  await writeConfig(dataDirectory, { ...config, enrollment: mode });
}
/** Reads the { account } file the interactive password prompt wrote (0600, small, exact shape). */
async function readPasswordSetup(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat(); check(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 1024 && (stat.mode & 0o077) === 0);
    const setup = JSON.parse(await file.readFile('utf8'));
    check(setup && typeof setup === 'object' && Object.keys(setup).join(',') === 'account' && setup.account && typeof setup.account === 'object'); return setup.account;
  } finally { await file.close(); }
}
async function rotatePassword(dataDirectory, requested) {
  const { registry } = await openData(dataDirectory); const names = registry.list().map(user => user.username);
  const username = requested ?? (names.length === 1 ? names[0] : undefined);
  check(username !== undefined, 'Usage: rotate-password <username>');
  check(names.includes(username), 'No user with this name (see list-devices)');
  check(process.stdin.isTTY && process.stdout.isTTY, 'Interactive terminal required');
  const script = fileURLToPath(new URL('../scripts/sync-prototype/account-init.mjs', import.meta.url));
  const target = join(dataDirectory, randomBytes(16).toString('hex') + '.password-setup');
  try {
    const child = spawn(process.execPath, [script, '--password', target, username], { stdio: 'inherit' });
    process.exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => resolve(code ?? 1)); });
    if (process.exitCode === 0) {
      await setPassword(dataDirectory, username, await readPasswordSetup(target));
      console.log('Password replaced. Start the server; enrolled devices keep working.');
    }
  } finally { await unlink(target).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
/** Warnings printed at start: open password enrollment with enrolled devices, and accounts whose password predates the length rule. */
export function startupWarnings({ enrollment, activeDevices, users }) {
  const warnings = [];
  if (enrollment !== 'invite-only' && activeDevices > 0) warnings.push('Warning: password enrollment is open although devices are enrolled; run lock-enrollment to accept new devices only with an enrollment code.');
  for (const user of users) if (user.legacyPassword === true) warnings.push(`Warning: account "${user.username}" predates the H3.1 password policy; its password may be shorter than 20 characters. Run rotate-password ${user.username}.`);
  return warnings;
}
const GENERATED_GONE = 'init --generated is no longer supported: run init (it prints a one-time setup code) and create the first account in Shellherd';
async function main() {
  process.umask(0o077);
  const mode = process.argv[2] ?? 'serve';
  const maximum = { init: 5, 'rotate-password': 4, 'revoke-device': 4 }[mode] ?? 3;
  check(process.argv.length <= maximum, mode === 'init' ? 'Usage: init [--setup]' : mode === 'rotate-password' ? 'Usage: rotate-password [username]' : undefined);
  const dataDirectory = resolve(process.env.SHELLHERD_SERVER_DATA ?? './server-data');
  if (mode === 'init') {
    check(process.argv[3] !== '--generated', GENERATED_GONE);
    check(process.argv.length === 3 || process.argv[3] === '--setup', 'Usage: init [--setup]');
    console.log(dashed(await initSetup(dataDirectory))); return;
  }
  if (mode === 'setup-code') { console.log(`Setup code (valid for 24 hours, single use): ${dashed(await newSetupCode(dataDirectory))}`); return; }
  if (mode === 'rotate-password') { await rotatePassword(dataDirectory, process.argv[3]); return; }
  if (mode === 'list-devices') { for (const line of await listDevices(dataDirectory)) console.log(line); return; }
  if (mode === 'revoke-device') { await revokeDevice(dataDirectory, process.argv[3]); console.log('Device revoked.'); return; }
  if (mode === 'lock-enrollment' || mode === 'unlock-enrollment') {
    check(process.argv.length === 3); await privateDirectory(dataDirectory);
    await setEnrollment(dataDirectory, mode === 'lock-enrollment' ? 'invite-only' : 'password');
    console.log(mode === 'lock-enrollment'
      ? 'Enrollment set to invite-only: new devices need an enrollment code. Start the server to apply.'
      : 'Enrollment set to password: the server password can enroll new devices again. Start the server to apply.');
    return;
  }
  check(mode === 'serve');
  const { port, host, origin, trustedProxy, socket = null, minClient } = serveConfig(process.env);
  if (socket !== null && ['SHELLHERD_SERVER_PORT', 'SHELLHERD_SERVER_HOST', 'SHELLHERD_SERVER_TRUSTED_PROXY'].some(name => process.env[name] !== undefined)) console.error('Note: SHELLHERD_SERVER_PORT, SHELLHERD_SERVER_HOST and SHELLHERD_SERVER_TRUSTED_PROXY are ignored while SHELLHERD_SERVER_SOCKET is set.');
  const service = await startServer({ dataDirectory, port, host, origin, trustedProxy, socket, minClient });
  for (const warning of startupWarnings({ enrollment: (await readConfig(join(dataDirectory, 'server.json'))).enrollment, activeDevices: service.activeDevices(), users: service.registry.list() })) console.error(warning);
  console.log(socket === null ? `Shellherd storage and rendezvous listening on ${host}:${port}` : `Shellherd storage and rendezvous listening on unix socket ${socket}`);
  if (minClient !== null) console.log(`Clients older than ${minClient} are refused (426).`);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    if (stopping) return; stopping = true;
    void service.close().catch(() => { process.exitCode = 1; });
  });
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error?.hint ?? 'Cannot start Shellherd server. Check private data directory, configuration, port and init command.'); process.exitCode = 1; });
}
