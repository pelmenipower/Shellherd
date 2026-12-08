// Integration test for install-server.sh against the locally built image (CI on Linux only).
// Uses uniquely named temp folders; the password is read once for enrollment and never printed.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccountStore } from './sync-prototype/account-transport.mjs';
import { probeSyncServer } from './sync-prototype/http-common.mjs';
import { createDeviceIdentity } from './sync-prototype/device-proof.mjs';

const image = process.env.SHELLHERD_SERVER_IMAGE ?? 'shellherd-server:local';
const installerPath = fileURLToPath(new URL('../install-server.sh', import.meta.url));
const base = await mkdtemp(join(tmpdir(), 'shellherd-installer-')); const suffix = randomBytes(4).toString('hex');
const localDir = join(base, 'sh-local-' + suffix); const proxyDir = join(base, 'sh-proxy-' + suffix);
const stores = [];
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
  const catLine = `  docker compose -f ${localDir}/compose.yaml run --rm -T --entrypoint cat server /data/initial-password.txt`;
  assert.equal(first.stdout.split('\n').includes(catLine), true);
  // 2. Read the password with the printed command (without the leading docker).
  const [, ...catArgs] = catLine.trim().split(' ');
  const read = await run('docker', catArgs); assert.equal(read.code, 0, 'password read failed');
  const password = read.stdout.trim(); assert.equal(password.length, 24);
  // 3. The local compose file has no proxy trust and no fixed network.
  const local = await composeConfig(localDir); const localServer = local.services.server;
  assert.equal(localServer.environment.SHELLHERD_SERVER_TRUSTED_PROXY, undefined);
  assert.equal(local.networks?.default?.ipam === undefined || Object.keys(local.networks.default.ipam).length === 0, true);
  assert.equal(localServer.read_only, true); assert.equal(localServer.ports[0].host_ip, '127.0.0.1');
  // 4. Enroll a synthetic device with the generated password.
  const info = await probe(`http://127.0.0.1:${port}/`);
  const identity = createDeviceIdentity(); const store = new AccountStore(info); stores.push(store);
  await store.enroll(identity, { username: 'shellherd', password, name: 'synthetic-installer-device', ephemeral: false }); await store.openSession(identity);
  console.log('PASS: installer --local starts the image; the generated password enrolls a device over the loopback port.');
  // 5. The first enrollment consumes the password file.
  assert.notEqual((await run('docker', catArgs)).code, 0);
  console.log('PASS: the initial password file is gone after the first enrollment.');
  // 6. A second run without a mode reuses the state: no init, same server identity.
  const again = await installer(['--image', image, '--dir', localDir]);
  assert.equal(again.code, 0, 'update run failed: ' + again.stderr);
  assert.equal(again.stdout.includes('Konfiguration vorhanden, init übersprungen.'), true);
  assert.equal((await probe(`http://127.0.0.1:${port}/`)).serverId, info.serverId);
  console.log('PASS: re-running the installer keeps the account and the server identity.');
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
} finally {
  for (const store of stores) store.close();
  for (const dir of [localDir, proxyDir]) await run('docker', ['compose', '-f', join(dir, 'compose.yaml'), 'down', '-v', '--remove-orphans']).catch(() => {});
  await rm(base, { recursive: true, force: true });
}
