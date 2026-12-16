// Integration test for install-server.sh against the locally built image (CI on Linux only).
// Uses uniquely named temp folders; the one-time setup code is parsed from the installer output and never printed here.
import { spawn } from 'node:child_process';
import { X509Certificate, createCipheriv, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { connect as tlsConnect } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccountStore } from './sync-prototype/account-transport.mjs';
import { probeSyncServer } from './sync-prototype/http-common.mjs';
import { createDeviceIdentity } from './sync-prototype/device-proof.mjs';

const image = process.env.SHELLHERD_SERVER_IMAGE ?? 'shellherd-server:local';
const installerPath = fileURLToPath(new URL('../install-server.sh', import.meta.url));
const base = await mkdtemp(join(tmpdir(), 'shellherd-installer-')); const suffix = randomBytes(4).toString('hex');
const localDir = join(base, 'sh-local-' + suffix); const proxyDir = join(base, 'sh-proxy-' + suffix); const httpsDir = join(base, 'sh-https-' + suffix);
const stores = [];
const SETUP_LINE = /^Einrichtungscode \(24 Stunden gültig, genau einmal\): ([0-9a-f]{4}(?:-[0-9a-f]{4}){7})$/m;
// A valid encrypted sync object (version 2) over synthetic content; the server only validates the envelope.
const syntheticWire = text => {
  const nonce = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', randomBytes(32), nonce); cipher.setAAD(Buffer.from('shellherd-installer-check'));
  const payload = Buffer.concat([cipher.update(text), cipher.final()]);
  return JSON.stringify({ format: 'shellherd-sync-object', version: 2, kind: 'version', epoch: 1, cipher: { algorithm: 'aes-256-gcm', nonce: nonce.toString('base64'), authTag: cipher.getAuthTag().toString('base64') }, payload: payload.toString('base64') });
};
// Resolves with the exit code and output; never rejects on a non-zero exit.
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] }); const out = []; const err = [];
  child.on('error', reject); child.stdout.on('data', chunk => out.push(chunk)); child.stderr.on('data', chunk => err.push(chunk));
  child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
});
const installer = args => run('bash', [installerPath, ...args]);
const composeConfig = async dir => {
  const result = await run('docker', ['compose', '-f', join(dir, 'compose.yaml'), 'config', '--format', 'json']);
  assert.equal(result.code, 0, 'compose config failed: ' + result.stderr); return JSON.parse(result.stdout);
};
const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer(); probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Fails loudly when a port is taken: the HTTPS run is never skipped silently. Probes by connecting (binding 80 needs root).
const requireFreePort = port => new Promise((resolve, reject) => {
  const socket = connect({ host: '127.0.0.1', port });
  socket.setTimeout(2000, () => socket.destroy(new Error('timeout')));
  socket.once('connect', () => { socket.destroy(); reject(new Error('Port ' + port + ' is not free; the HTTPS installer run needs ports 80 and 443.')); });
  socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(new Error('Port ' + port + ' could not be probed (' + error.code + '); the HTTPS installer run needs ports 80 and 443.')));
});
// One TLS handshake against ip:443 that trusts only the given root; resolves with the peer certificate.
const handshake = (ip, ca) => new Promise((resolve, reject) => {
  const socket = tlsConnect({ host: ip, port: 443, ca, minVersion: 'TLSv1.2' }, () => {
    const raw = socket.getPeerCertificate(true).raw; const authorized = socket.authorized; const error = socket.authorizationError;
    socket.end(); authorized ? resolve(new X509Certificate(raw)) : reject(new Error('certificate not trusted by the Caddy root: ' + error));
  });
  socket.once('error', reject);
});
const getJson = (ip, ca) => new Promise((resolve, reject) => {
  const req = httpsRequest({ host: ip, port: 443, path: '/v1/info', ca, agent: false, timeout: 5000 }, response => {
    const chunks = []; response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (error) { reject(error); } });
  });
  req.once('error', reject); req.once('timeout', () => req.destroy(new Error('timeout')));
  req.end();
});
async function probe(url) {
  for (let attempt = 0; attempt < 50; attempt++) {
    try { return await probeSyncServer(url, { allowLoopbackHttp: true }); }
    catch (error) { if (attempt === 49) throw error; await pause(100); }
  }
}
try {
  const port = await freePort(); const proxyPort = await freePort();
  // 1. Local mode with the local image.
  const first = await installer(['--local', '--image', image, '--dir', localDir, '--port', String(port)]);
  assert.equal(first.code, 0, 'local install failed: ' + first.stderr + first.stdout);
  const setupMatch = SETUP_LINE.exec(first.stdout); assert.ok(setupMatch, 'the installer did not print a setup code:\n' + first.stdout);
  assert.equal(first.stdout.includes('initial-password'), false); assert.equal(first.stdout.includes('lock-enrollment'), false);
  const setupSecret = setupMatch[1].replaceAll('-', '');
  // 2. The setup code creates the first account, which is the admin (generated password, never printed).
  const info = await probe(`http://127.0.0.1:${port}/`);
  const adminIdentity = createDeviceIdentity(); const admin = new AccountStore(info); stores.push(admin);
  const adminPassword = randomBytes(24).toString('hex');
  const created = await admin.createAccount(adminIdentity, { kind: 'setup', secret: setupSecret, username: 'installer-admin', password: adminPassword, name: 'synthetic-admin-device', ephemeral: false });
  assert.equal(created.role, 'admin'); assert.equal(created.username, 'installer-admin');
  assert.equal((await admin.openSession(adminIdentity)).role, 'admin');
  // The setup code works exactly once.
  const replay = new AccountStore(info); stores.push(replay);
  await assert.rejects(() => replay.createAccount(createDeviceIdentity(), { kind: 'setup', secret: setupSecret, username: 'installer-late', password: randomBytes(24).toString('hex'), name: 'synthetic-late-device', ephemeral: false }), error => error.status === 401);
  // 3. The local compose file has no proxy trust and no fixed network.
  const local = await composeConfig(localDir); const localServer = local.services.server;
  assert.equal(localServer.environment.SHELLHERD_SERVER_TRUSTED_PROXY, undefined);
  assert.equal(local.networks?.default?.ipam === undefined || Object.keys(local.networks.default.ipam).length === 0, true);
  assert.equal(localServer.read_only, true); assert.equal(localServer.ports[0].host_ip, '127.0.0.1');
  console.log('PASS: installer --local starts the image; the printed setup code creates the admin account over the loopback port, once.');
  // 4. A team link lets a second person create an own account with an own namespace; storage is isolated per user.
  const link = await admin.adminCreateTeamLink(adminIdentity, { expiresInDays: 1, maxUses: 2 });
  const memberIdentity = createDeviceIdentity(); const member = new AccountStore(info); stores.push(member);
  const joined = await member.createAccount(memberIdentity, { kind: 'team', secret: link.secret, username: 'installer-member', password: randomBytes(24).toString('hex'), name: 'synthetic-member-device', ephemeral: false });
  assert.equal(joined.role, 'member'); assert.notEqual(joined.namespace, admin.vault); assert.equal(member.vault, joined.namespace);
  await member.openSession(memberIdentity);
  const adminObject = await admin.put(syntheticWire('SYNTHETIC_ADMIN_CONTENT'));
  assert.deepEqual(await admin.list(), [adminObject]); assert.deepEqual(await member.list(), []);
  const users = await admin.adminUsers();
  assert.deepEqual(users.map(user => user.username + ':' + user.role).sort(), ['installer-admin:admin', 'installer-member:member']);
  console.log('PASS: a team link creates a member with an own namespace; storage is isolated and the admin sees both users.');
  // 5. Removing the member ends the member session at once (K8).
  await admin.adminUser(adminIdentity, { username: 'installer-member', action: 'remove' });
  await assert.rejects(() => member.list(), error => error.status === 401);
  assert.deepEqual((await admin.adminUsers()).map(user => user.username), ['installer-admin']);
  console.log('PASS: removing a user invalidates the open session of that user.');
  // 6. A second run without a mode reuses the state: no init, no new code, same server identity, and the printed setup-code command works.
  const again = await installer(['--image', image, '--dir', localDir]);
  assert.equal(again.code, 0, 'update run failed: ' + again.stderr);
  assert.equal(again.stdout.includes('Konfiguration vorhanden, init übersprungen.'), true);
  assert.equal(SETUP_LINE.test(again.stdout), false);
  const composeBase = `docker compose -f ${localDir}/compose.yaml`;
  const codeCommand = `  ${composeBase} stop server && ${composeBase} run --rm -T server setup-code && ${composeBase} up -d`;
  assert.equal(again.stdout.split('\n').includes(codeCommand), true, 'the installer did not print the setup-code command:\n' + again.stdout);
  const composeArgs = ['compose', '-f', join(localDir, 'compose.yaml')];
  assert.equal((await run('docker', [...composeArgs, 'stop', 'server'])).code, 0);
  const fresh = await run('docker', [...composeArgs, 'run', '--rm', '-T', 'server', 'setup-code']);
  assert.equal(fresh.code, 0, 'setup-code failed: ' + fresh.stderr);
  assert.match(fresh.stdout, /^Setup code \(valid for 24 hours, single use\): [0-9a-f]{4}(?:-[0-9a-f]{4}){7}$/m);
  assert.equal((await run('docker', [...composeArgs, 'up', '-d'])).code, 0);
  assert.equal((await probe(`http://127.0.0.1:${port}/`)).serverId, info.serverId);
  console.log('PASS: re-running the installer keeps the server identity, prints no new code and names a working setup-code command.');
  // 7. Proxy mode: the public origin is checked by field, the probe helper would reject a mismatching origin.
  const origin = 'https://shellherd.example.org';
  const proxy = await installer(['--origin', origin, '--image', image, '--dir', proxyDir, '--port', String(proxyPort)]);
  assert.equal(proxy.code, 0, 'proxy install failed: ' + proxy.stderr + proxy.stdout);
  let body;
  for (let attempt = 0; attempt < 50 && !body; attempt++) {
    try { const response = await fetch(`http://127.0.0.1:${proxyPort}/v1/info`); if (response.ok) body = await response.json(); } catch { /* retry */ }
    if (!body) await pause(100);
  }
  assert.equal(body?.rendezvous, true); assert.equal(body.origin, origin);
  const proxyConfig = await composeConfig(proxyDir); const proxyServer = proxyConfig.services.server; const proxyNetwork = proxyConfig.networks.default;
  assert.equal(proxyServer.environment.SHELLHERD_SERVER_TRUSTED_PROXY, '172.31.87.1');
  assert.equal(proxyNetwork.ipam.config[0].gateway, '172.31.87.1');
  console.log('PASS: installer --origin publishes the origin and trusts exactly the gateway of the fixed network.');
  // 8. Origin and mode change in the same folder: the project network is recreated with the fixed IPAM.
  // The proxy project from step 7 must go first, otherwise both networks overlap on 172.31.87.0/24.
  const down = await run('docker', ['compose', '-f', join(proxyDir, 'compose.yaml'), 'down', '-v', '--remove-orphans']);
  assert.equal(down.code, 0, 'proxy project removal failed: ' + down.stderr);
  const newOrigin = 'https://shellherd2.example.org';
  const changed = await installer(['--origin', newOrigin, '--image', image, '--dir', localDir]);
  assert.equal(changed.code, 0, 'origin change failed: ' + changed.stderr + changed.stdout);
  assert.equal(changed.stdout.includes('Die Origin ändert sich'), true);
  let changedBody;
  for (let attempt = 0; attempt < 50 && !changedBody; attempt++) {
    try { const response = await fetch(`http://127.0.0.1:${port}/v1/info`); if (response.ok) changedBody = await response.json(); } catch { /* retry */ }
    if (!changedBody) await pause(100);
  }
  assert.equal(changedBody?.origin, newOrigin);
  assert.equal((await composeConfig(localDir)).networks.default.ipam.config[0].gateway, '172.31.87.1');
  console.log('PASS: switching a local installation to --origin recreates the network and publishes the new origin.');
  // 9. HTTPS mode with Caddy and the internal certificate, chosen automatically for an IP address (K17).
  // The projects of steps 1 to 8 must go first: they hold 172.31.87.0/24 and the loopback ports.
  for (const dir of [localDir, proxyDir]) {
    const gone = await run('docker', ['compose', '-f', join(dir, 'compose.yaml'), 'down', '-v', '--remove-orphans']);
    assert.equal(gone.code, 0, 'project removal failed: ' + gone.stderr);
  }
  await requireFreePort(80); await requireFreePort(443);
  const addresses = (await run('hostname', ['-I'])).stdout.trim().split(/\s+/);
  const ip = addresses.find(address => /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(address));
  assert.ok(ip, 'no IPv4 address found in hostname -I: ' + addresses.join(' '));
  const secure = await installer(['--https', ip, '--image', image, '--dir', httpsDir]);
  assert.equal(secure.code, 0, 'https install failed: ' + secure.stderr + secure.stdout);
  const printed = secure.stdout.split('\n').map(line => /^Zertifikat: intern, Fingerabdruck SHA-256: ([0-9A-F]{2}(?::[0-9A-F]{2}){31})$/.exec(line)).find(Boolean)?.[1];
  assert.ok(printed, 'the installer did not print a fingerprint line:' + '\n' + secure.stdout);
  // The HTTPS run prints a fresh one-time setup code and no password commands.
  assert.match(secure.stdout, SETUP_LINE, 'the installer did not print a setup code:\n' + secure.stdout);
  assert.equal(secure.stdout.includes('initial-password'), false); assert.equal(secure.stdout.includes('lock-enrollment'), false);
  assert.equal(secure.stdout.split('\n').includes('Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.'), true);
  const httpsConfig = await composeConfig(httpsDir); const { server: httpsServer, caddy } = httpsConfig.services;
  assert.equal(httpsServer.ports, undefined, 'the server must publish no host port in HTTPS mode');
  assert.equal(httpsServer.networks.default.ipv4_address, '172.31.87.3'); assert.equal(caddy.networks.default.ipv4_address, '172.31.87.2');
  assert.equal(httpsServer.environment.SHELLHERD_SERVER_TRUSTED_PROXY, '172.31.87.2'); assert.equal(httpsServer.environment.SHELLHERD_SERVER_ORIGIN, 'https://' + ip);
  assert.deepEqual(caddy.ports.map(entry => entry.published + ':' + entry.target), ['443:443']);
  const validate = await run('docker', ['run', '--rm', '-v', join(httpsDir, 'Caddyfile') + ':/etc/caddy/Caddyfile:ro', caddy.image, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile']);
  assert.equal(validate.code, 0, 'caddy validate failed: ' + validate.stderr);
  console.log('PASS: installer --https renders a valid Caddyfile and a compose file without a server port and with fixed addresses.');
  // 10. The certificate Caddy really serves: trusted through the Caddy root, as long-lived as promised, equal to the printed fingerprint.
  const rootPem = await run('docker', ['compose', '-f', join(httpsDir, 'compose.yaml'), 'exec', '-T', 'caddy', 'cat', '/data/caddy/pki/authorities/local/root.crt']);
  assert.equal(rootPem.code, 0, 'reading the Caddy root failed: ' + rootPem.stderr);
  const leaf = await handshake(ip, rootPem.stdout);
  assert.equal(leaf.fingerprint256, printed, 'the served leaf differs from the printed fingerprint');
  const hours = (Date.parse(leaf.validTo) - Date.parse(leaf.validFrom)) / 3600000;
  assert.equal(hours >= 26000, true, 'the leaf lives only ' + hours + ' h; sign_with_root must keep the full lifetime');
  const httpsInfo = await getJson(ip, rootPem.stdout);
  assert.equal(httpsInfo.origin, 'https://' + ip); assert.equal(httpsInfo.rendezvous, true);
  console.log('PASS: the served certificate chains to the Caddy root, lives at least 26000 h and matches the printed fingerprint.');
  // 11. An update run without arguments keeps mode, certificate and fingerprint (run containers must not collide with the fixed addresses).
  const update = await installer(['--image', image, '--dir', httpsDir]);
  assert.equal(update.code, 0, 'https update run failed: ' + update.stderr + update.stdout);
  assert.equal(update.stdout.includes('Zertifikat: intern, Fingerabdruck SHA-256: ' + printed), true);
  assert.equal((await handshake(ip, rootPem.stdout)).fingerprint256, printed);
  console.log('PASS: re-running the HTTPS installer keeps the certificate and prints the same fingerprint.');
} finally {
  for (const store of stores) store.close();
  for (const dir of [localDir, proxyDir, httpsDir]) await run('docker', ['compose', '-f', join(dir, 'compose.yaml'), 'down', '-v', '--remove-orphans']).catch(() => {});
  await rm(base, { recursive: true, force: true });
}
