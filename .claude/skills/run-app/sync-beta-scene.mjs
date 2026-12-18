// Sync-beta scene (K20): the visible side of the server sync, runnable on Windows and Linux without Docker and without a sync server.
// It drives ONE running app instance (A, the demo vault unlocked) against local fakes that this script starts itself:
//   - an HTTPS server (127.0.0.1, port 0) with a self-signed certificate that openssl generates at run time (nothing secret in the repo)
//     that answers /v1/info like a Shellherd sync server (enough for the probe, the certificate path and the "not enrolled" state),
//   - an HTTP server that answers /v1/info with 302 (K13 c: must end as "connection", the redirect target is never requested),
//   - a closed port (offline).
// Steps and screenshots (folder shots of the instance, all with the status bar cropped):
//   1 sync-beta-settings    Settings → General with the beta block, switched on with the checkbox
//   2 sync-beta-vault       Settings → Vault with the linked state (the scene writes the link into settings.json)
//   3 sync-beta-chip        header chip "attention" after the automatic run at unlock (certificate not trusted)
//   4 sync-beta-cert        click on the chip → dialog with the certificate step (fingerprint = the fingerprint of the generated certificate)
//   5 sync-beta-offline     header chip "offline" (link to a closed port)
//   (after 4d: sync-beta-client-too-old and sync-beta-server-too-old, chip title and dialog text with the version; 0 account requests after minClient)
//   (Linux only, before 1: sync-beta-unavailable, the locked checkbox)
// B4 proof (rejection → certificate step → confirm → connect → close → reopen without a prompt) and the 302 proof run on the way.
// Usage: node .claude/skills/run-app/sync-beta-scene.mjs
// Needs: a driver (`npm run drive`, default port 9333) with the demo vault unlocked (`demo-setup.mjs`) and out/ built (`npx electron-vite build`).
// Env: A_RUN_DIR/A_PORT (default SHELLHERD_RUN_DIR / DRIVER_PORT, else <tmp>/shellherd-run, 9333), OPENSSL (path to openssl).
// m-6: on Linux the scene first looks at the unavailable state (checkbox locked + hint) before it replaces safeStorage (K23, shot sync-beta-unavailable).
// m-7: the HTTPS stub also answers POST /v1/devices with 401 and checks content-length against the received body (the scene enrolls once after the pin).
// Synthetic data only. The scene switches the beta on, adds a link for the demo vault and removes both again at the end.
// A pin of a former run (same app instance) turns the first connect into "certificateChanged"; for a first-run look restart the driver.
// Linux drivers run with --password-store=basic, where the app reports the sync as unavailable; the scene then replaces
// electron.safeStorage in the main process with a synthetic stand-in (run directory only).
// Exit codes: 0 ok, 1 step failed, 2 driver unreachable or sync not wired, 3 openssl not found.
import { X509Certificate } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { findOpenssl } from './kube-fake.mjs';
import { normalizeSyncServerUrl } from '../../../src/shared/sync-server-url.mjs';

const RUN_DIR = process.env.A_RUN_DIR ?? process.env.SHELLHERD_RUN_DIR ?? path.join(os.tmpdir(), 'shellherd-run');
const PORT = Number(process.env.A_PORT ?? process.env.DRIVER_PORT ?? 9333);
const PROFILE = path.join(RUN_DIR, 'profile');
const SETTINGS = path.join(PROFILE, 'Shellherd', 'settings.json');
const TRUST = path.join(PROFILE, 'Shellherd', 'sync-trust.json');
const VAULT_PASSWORD = 'synthetic-vault-demo';
const DIALOG = 'dialog.sync-lab-dialog';
const de = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../src/shared/locales/de-DE/syncLab.json'), 'utf8'));
const deApp = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../src/shared/locales/de-DE/app.json'), 'utf8'));
const TEXT = { betaLabel: deApp.settings.beta.serverSync, close: 'Schließen', connection: de.errors.connection, certificate: de.errors.certificate, notEnrolled: de.chip.reasonNotEnrolled, authentication: de.errors.authentication, unavailable: deApp.settings.beta.unavailable };
const SERVER_PASSWORD = 'synthetic-server-pass';

class Fail extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = message => console.log(message);
const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
const hexOnly = value => value.replace(/[^0-9a-f]/gi, '').toLowerCase();
const shots = [];

async function call(route, body, query = '') {
  let token;
  try { token = fs.readFileSync(path.join(RUN_DIR, 'token'), 'utf8'); }
  catch { throw new Fail(`Token fehlt in ${RUN_DIR} (Treiber nicht gestartet?)`, 2); }
  let response;
  try { response = await fetch(`http://127.0.0.1:${PORT}/${route}${query}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'x-driver-token': token } }); }
  catch { throw new Fail(`Treiber auf Port ${PORT} nicht erreichbar`, 2); }
  const reply = await response.text();
  if (!response.ok) throw new Fail(`/${route}: ${reply}`);
  return JSON.parse(reply);
}
const evaluate = expression => call('eval', `return (${expression})`);
const click = selector => call('click', selector);
const shot = async name => { shots.push(await call('ss', undefined, `?name=${name}&crop=status`)); };
async function waitFor(step, expression, timeout = 20000) {
  for (const end = Date.now() + timeout; ; await pause(250)) {
    if (await call('eval', `return !!(await (${expression}))`)) return;
    if (Date.now() >= end) throw new Fail(`${step} (Timeout nach ${timeout / 1000} s; Status ${JSON.stringify(await evaluate('window.desktopApi.syncStatus()').catch(() => null))})`);
  }
}
// Clicks the first enabled button of the open sync dialog whose text starts with the label.
const clickDialogButton = label => call('eval', `const button = [...document.querySelectorAll('${DIALOG} button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}) && !b.disabled); if (!button) throw new Error('Knopf fehlt oder gesperrt: ' + ${JSON.stringify(label)}); button.click();`);
const status = () => evaluate('window.desktopApi.syncStatus()');
const phase = async () => (await status()).vault?.phase;

// Linux drivers run with --password-store=basic: without a secure key store the app reports the sync as unavailable.
const KEYSTORE_STANDIN = `const s = electron.safeStorage;
  if (!s.isEncryptionAvailable() || (process.platform === 'linux' && s.getSelectedStorageBackend() === 'basic_text')) {
    s.isEncryptionAvailable = () => true; s.getSelectedStorageBackend = () => 'gnome_libsecret';
    s.encryptString = value => Buffer.from('synthetic:' + value); s.decryptString = bytes => bytes.toString().slice('synthetic:'.length);
  }
  return true;`;

// --- fakes ---------------------------------------------------------------------------------------------------------------------------

const INFO = (origin, extra = {}) => JSON.stringify({ service: 'shellherd-sync-prototype', protocol: 1, serverId: 'ab'.repeat(32), namespace: 'sync-beta-scene', maxObjectBytes: 1048576, origin, deviceEnrollment: true, authentication: 'enrolled-device', deviceSessions: true, invites: true, objectEpochs: true, ...extra });

function makeCertificate(dir) {
  const openssl = findOpenssl();
  if (!openssl) throw new Fail('openssl nicht gefunden (PATH, OPENSSL, Git for Windows)', 3);
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  const result = spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Fail(`openssl req fehlgeschlagen: ${result.stderr}`, 3);
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const closeServer = server => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); });
async function freePort() { const server = net.createServer(); const port = await listen(server); await new Promise(resolve => server.close(resolve)); return port; }

// --- helpers on the app ---------------------------------------------------------------------------------------------------------------

function settingsFile() { return fs.existsSync(SETTINGS) ? JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) : {}; }
const samePath = (a, b) => (process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
// The app reads settings.json per request, so a link written while it runs counts at the next run.
function writeLink(filePath, vaultId, serverUrl) {
  const current = settingsFile();
  const rest = (current.vaultSync ?? []).filter(link => !samePath(link.filePath, filePath));
  const next = serverUrl ? { ...current, vaultSync: [{ filePath, vaultId, serverUrl }, ...rest] } : { ...current, vaultSync: rest };
  fs.writeFileSync(`${SETTINGS}.scene`, JSON.stringify(next, null, 2));
  fs.renameSync(`${SETTINGS}.scene`, SETTINGS);
}
// What the unlock hook does in the real app: the vault is already open, so this only restarts the automatic run.
const unlockAgain = filePath => evaluate(`window.desktopApi.unlockVault(${JSON.stringify({ filePath, password: VAULT_PASSWORD })}).then(() => true)`);
async function waitPhase(step, wanted, timeout = 20000) {
  await waitFor(`${step} (Phase ${wanted})`, `window.desktopApi.syncStatus().then(s => s.vault?.mode === 'server' && s.vault.phase === ${JSON.stringify(wanted)})`, timeout);
}
const chip = phaseName => `button.sync-badge[data-phase="${phaseName}"]`;

// The settings dialog has tabs and remembers the last one; the beta block sits in Allgemein (the default here).
async function openSettings(tab = 'Allgemein') {
  await waitFor('Einstellungen-Zugang', has('.settings-button'));
  await call('eval', `document.querySelector('.settings-button').click()`);
  await waitFor('Einstellungen', has('dialog.settings-dialog[open]'));
  await settingsTab(tab);
}
async function settingsTab(tab) {
  if (!await evaluate(has('dialog.settings-dialog [role="tab"]'))) return;
  await click(`dialog.settings-dialog [role="tab"]:has-text("${tab}")`);
  await waitFor(`Tab ${tab}`, `document.querySelector('dialog.settings-dialog [role="tab"][aria-selected="true"]')?.textContent.trim() === ${JSON.stringify(tab)}`);
}
async function closeSettings() {
  await call('key', undefined, '?k=Escape');
  await waitFor('Einstellungen zu', `!${has('dialog.settings-dialog[open]')}`);
}
async function closeDialog() {
  await clickDialogButton(TEXT.close);
  await waitFor('Sync-Dialog zu', `!${has(`${DIALOG}[open]`)}`);
  // The dialog may return to the settings dialog; close that too.
  await pause(600);
  if (await evaluate(has('dialog.settings-dialog[open]'))) await closeSettings();
}

// --- scene ----------------------------------------------------------------------------------------------------------------------------

async function run(servers) {
  if (!await evaluate('window.desktopApi.syncLabEnabled')) throw new Fail('der Sync ist nicht verdrahtet (syncLabEnabled ist false). Neu bauen: npx electron-vite build', 2);
  // K23 (m-6): without a secure key store the checkbox is locked and the hint is visible. Only afterwards the stand-in is installed.
  const initial = await status();
  if (!initial.available) {
    await openSettings();
    const lockedBox = 'dialog.settings-dialog section.settings-beta-sync input[type=checkbox]';
    await waitFor('Beta-Block ohne Schlüsselspeicher', has(lockedBox));
    if (!await evaluate(`document.querySelector(${JSON.stringify(lockedBox)}).disabled`)) throw new Fail('K23: die Beta-Checkbox ist ohne Schlüsselspeicher nicht gesperrt');
    if (!(await evaluate(`document.querySelector('dialog.settings-dialog section.settings-beta-sync').textContent`)).includes(TEXT.unavailable)) throw new Fail('K23: der Hinweis „kein sicherer Schlüsselspeicher“ fehlt');
    await evaluate(`document.querySelector('dialog.settings-dialog section.settings-beta-sync').scrollIntoView({ block: 'center' })`);
    await pause(300);
    await shot('sync-beta-unavailable');
    log('K23: ohne Schlüsselspeicher gesperrt, Hinweis sichtbar');
    await closeSettings();
  }
  await call('main', KEYSTORE_STANDIN);
  if (!await evaluate(has('.settings-button'))) throw new Fail('kein entsperrter Vault (demo-setup.mjs zuerst ausführen)', 2);

  // Start state: beta off, no link. The vault id comes from the unlock reply; the vault is open already.
  await evaluate('window.desktopApi.syncSetBeta(false).then(() => true)');
  const demo = path.join(PROFILE, 'demo.term');
  const { filePath, vault } = await evaluate(`window.desktopApi.unlockVault(${JSON.stringify({ filePath: demo, password: VAULT_PASSWORD })}).then(r => ({ filePath: r.filePath, vault: { id: r.vault.id } }))`);
  const tlsUrl = normalizeSyncServerUrl(servers.tlsUrl, { loopback: true, private: true });
  writeLink(filePath, vault.id, tlsUrl);

  // 1. Beta on through the checkbox (the user path). Shot of Settings → General.
  await openSettings();
  const box = 'dialog.settings-dialog section.settings-beta-sync input[type=checkbox]';
  await waitFor(`Beta-Checkbox „${TEXT.betaLabel}“`, has(box));
  if (await evaluate(`document.querySelector(${JSON.stringify(box)}).disabled`)) throw new Fail('die Beta-Checkbox ist gesperrt (Schlüsselspeicher nicht verfügbar?)');
  if (await evaluate(`document.querySelector(${JSON.stringify(box)}).checked`)) throw new Fail('Beta war schon an (Startzustand verletzt)');
  await click(box);
  await waitFor('Beta im Main-Prozess an', 'window.desktopApi.syncStatus().then(s => s.beta && s.available)');
  await evaluate(`document.querySelector('dialog.settings-dialog section.settings-beta-sync').scrollIntoView({ block: 'center' })`);
  await pause(300);
  await shot('sync-beta-settings');
  log('1: Beta über die Checkbox eingeschaltet');

  // 2. The linked vault: the automatic run at switch-on ends in "attention" (the certificate is not trusted yet).
  await waitPhase('Auto-Lauf nach dem Einschalten', 'attention', 30000);
  const vaultBlock = 'dialog.settings-dialog section.settings-vault-sync';
  await settingsTab('Vault');
  await waitFor('Vault-Block (verknüpft)', has(vaultBlock));
  await evaluate(`document.querySelector(${JSON.stringify(vaultBlock)}).scrollIntoView({ block: 'center' })`);
  await pause(300);
  if (!(await evaluate(`document.querySelector(${JSON.stringify(vaultBlock)}).textContent`)).includes(new URL(tlsUrl).origin.replace(/\/$/, ''))) throw new Fail('der Vault-Block nennt die Server-URL nicht');
  await shot('sync-beta-vault');
  log('2: Vault-Block im verknüpften Zustand');
  await closeSettings();

  // 3. Unlock triggers an automatic run: it must not pin, only report; the chip turns red with the reason as title.
  await unlockAgain(filePath);
  await waitFor('Chip „attention“ in der Kopfzeile', has(chip('attention')), 30000);
  const reason = (await status()).vault?.reason;
  if (reason !== 'certificate' && reason !== 'certificateChanged') throw new Fail(`Chip: Grund ${reason}, erwartet certificate oder certificateChanged`);
  if (await evaluate(`document.querySelector(${JSON.stringify(chip('attention'))}).title`) !== de.errors[reason]) throw new Fail('Chip: der Titel nennt nicht den Zertifikatsgrund');
  if (fs.existsSync(TRUST) && JSON.parse(fs.readFileSync(TRUST, 'utf8')).servers?.some(s => s.host === '127.0.0.1' && s.fingerprint === servers.fingerprint)) throw new Fail('der Auto-Lauf hat das Zertifikat gepinnt (nur der Dialog darf das)');
  await shot('sync-beta-chip');
  log(`3: Chip „Aktion nötig“ (${reason}), nichts gepinnt`);

  // 4. Click on the chip: the dialog connects by itself and stops at the certificate step. B4 proof, part 1.
  await click(chip('attention'));
  await waitFor('Zertifikatsschritt im Dialog', has(`${DIALOG} section.sync-cert code.sync-cert-fingerprint`), 30000);
  const shown = await evaluate(`document.querySelector('${DIALOG} code.sync-cert-fingerprint').textContent`);
  if (hexOnly(shown) !== hexOnly(servers.fingerprint)) throw new Fail(`Fingerabdruck im Dialog (${shown}) weicht vom Zertifikat (${servers.fingerprint}) ab`);
  const trustButton = `${DIALOG} section.sync-cert button.primary-button`;
  if (!await evaluate(`document.querySelector(${JSON.stringify(trustButton)}).disabled`)) throw new Fail('„Zertifikat vertrauen“ ist ohne den Haken schon aktiv');
  await shot('sync-beta-cert');
  log('4: Zertifikatsschritt mit dem Fingerabdruck des erzeugten Zertifikats');

  // B4 proof, part 2: confirm, the dialog connects again with the same URL and gets through; closing and reopening asks nothing.
  await click(`${DIALOG} section.sync-cert input[type=checkbox]`);
  await waitFor('„Zertifikat vertrauen“ nach dem Haken aktiv', `!document.querySelector(${JSON.stringify(trustButton)}).disabled`);
  await click(trustButton);
  await waitFor('Verbindung nach dem Vertrauen (Einschreibeformular)', `!${has(`${DIALOG} section.sync-cert`)} && ${has(`${DIALOG} input[type=password]`)}`, 30000);
  const pins = JSON.parse(fs.readFileSync(TRUST, 'utf8')).servers ?? [];
  if (!pins.some(pin => pin.host === '127.0.0.1' && pin.fingerprint === servers.fingerprint)) throw new Fail('sync-trust.json enthält den bestätigten Fingerabdruck nicht');
  log('4b: bestätigt, erneut verbunden (Einschreibeformular), Pin gespeichert');
  // The stub is no multi-user server: the toggle offers the password path (selected) and the invite code, no "Neuen Zugang anlegen".
  const toggle = await evaluate(`[...document.querySelectorAll('${DIALOG} div.sync-lab-toggle[role=group] button')].map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))`);
  if (toggle.length !== 2 || toggle[0] !== `${de.enrollWithPassword}*` || toggle[1] !== de.enrollWithInvite) throw new Fail(`Umschalter ${JSON.stringify(toggle)}, erwartet Passwort (gewählt) und Anmeldecode`);
  // m-7: a POST body over the pinned TLS connection; the stub answers 401, the dialog shows the authentication error.
  await call('fill', `${DIALOG} input[autocomplete=username]
scene-user`);
  await call('fill', `${DIALOG} input[type=password]
${SERVER_PASSWORD}`);
  await call('fill', `${DIALOG} input[id$="-device-name"]
Scene-Gerät`);
  await click(`${DIALOG} form button[type=submit]`);
  await waitFor('Fehler „Zugangsdaten falsch“ nach der Einschreibung', `${has(`${DIALOG} .field-error[role=alert]`)} && document.querySelector('${DIALOG} .field-error[role=alert]').textContent.trim() === ${JSON.stringify(TEXT.authentication)}`, 30000);
  if (servers.postHits.length < 1) throw new Fail('POST /v1/devices: der Stub hat nie einen Körper erhalten');
  const badPost = servers.postHits.find(hit => !hit.complete);
  if (badPost) throw new Fail(`POST /v1/devices: content-length ${badPost.declared} passt nicht zum Körper (${badPost.received} Bytes)`);
  log('4b2: Einschreibung über die gepinnte Verbindung: Stub antwortet 401, Dialog zeigt den Authentifizierungsfehler, Körper vollständig');
  await closeDialog();
  await click(chip('attention'));
  await waitFor('Wiederöffnen ohne Rückfrage (Einschreibeformular)', has(`${DIALOG} input[type=password]`), 30000);
  await pause(1000);
  if (await evaluate(has(`${DIALOG} section.sync-cert`))) throw new Fail('beim erneuten Öffnen erscheint der Zertifikatsschritt noch einmal');
  log('4c: Schließen und erneutes Öffnen ohne Zertifikatsfrage');
  await closeDialog();

  // The automatic run now gets through the TLS check and stops at "not enrolled".
  await unlockAgain(filePath);
  await waitFor('Chip mit Grund „Gerät nicht angemeldet“', `window.desktopApi.syncStatus().then(s => s.vault?.phase === 'attention' && s.vault.reason === 'notEnrolled')`, 30000);
  if (await evaluate(`document.querySelector(${JSON.stringify(chip('attention'))}).title`) !== TEXT.notEnrolled) throw new Fail('Chip: der Titel nennt „nicht angemeldet“ nicht');
  log('4d: Auto-Lauf mit dem gemerkten Pin: Phase attention, Grund notEnrolled');

  // Too old: client (minClient above the app) and server (no invites = before 0.34.0). Both stop at the probe, before any account request.
  const tooOld = async (step, extra, reason, version, shotName) => {
    servers.infoExtra = extra;
    await unlockAgain(filePath);
    await waitFor(`${step}: Phase attention mit Grund ${reason}`, `window.desktopApi.syncStatus().then(s => s.vault?.phase === 'attention' && s.vault.reason === ${JSON.stringify(reason)})`, 30000);
    const expected = de.errors[reason].replace('{{version}}', version);
    if (await evaluate(`document.querySelector(${JSON.stringify(chip('attention'))}).title`) !== expected) throw new Fail(`${step}: der Chip-Titel ist nicht „${expected}“`);
    await click(chip('attention'));
    const alert = `${DIALOG} .field-error[role=alert]`;
    await waitFor(`${step}: Dialog zeigt den Text`, `${has(alert)} && document.querySelector(${JSON.stringify(alert)}).textContent.trim() === ${JSON.stringify(expected)}`, 30000);
    await shot(shotName);
    await closeDialog();
    log(`${step}: Chip und Dialog nennen ${version}`);
  };
  await tooOld('Client zu alt', { clientVersion: true, minClient: '99.0.0' }, 'syncClientTooOld', '99.0.0', 'sync-beta-client-too-old');
  const afterClientCheck = servers.afterMinClient.length;
  await tooOld('Server zu alt', { invites: undefined }, 'syncServerTooOld', '0.34.0', 'sync-beta-server-too-old');
  servers.infoExtra = {};
  if (afterClientCheck !== 0) throw new Fail(`minClient: ${afterClientCheck} Anfragen außer /v1/info (${servers.afterMinClient.join(', ')}), erwartet 0`);
  log('minClient: 0 Anfragen außer /v1/info, die Probe stoppt vor der ersten Kontoanfrage');

  // K13 (c): a server that answers /v1/info with 302 must end as "connection"; the redirect is never followed.
  const redirect = await evaluate(`(async () => { const clientId = crypto.randomUUID(); const reply = await window.desktopApi.syncLabAction({ kind: 'connect', clientId, serverUrl: ${JSON.stringify(servers.redirectUrl)} }); await window.desktopApi.syncLabAction({ kind: 'close', clientId }); return reply; })()`);
  if (redirect.ok || redirect.code !== 'connection') throw new Fail(`302: erwartet connection, erhalten ${JSON.stringify(redirect)}`);
  if (servers.redirectHits.elsewhere !== 0) throw new Fail('302: die Weiterleitung wurde verfolgt');
  if (servers.redirectHits.info < 1) throw new Fail('302: der Server wurde gar nicht erreicht (Test sagt nichts)');
  log('302: Antwort 302 endet als „connection“, die Weiterleitung wird nicht verfolgt');

  // 5. Offline: the link points to a port that is closed.
  writeLink(filePath, vault.id, normalizeSyncServerUrl(`https://127.0.0.1:${servers.closedPort}/`, { loopback: true, private: true }));
  await unlockAgain(filePath);
  await waitFor('Chip „offline“ in der Kopfzeile', has(chip('offline')), 30000);
  await shot('sync-beta-offline');
  log('5: Chip „offline“ (geschlossener Port)');

  // No CSP violation in the console since the start.
  const violation = (await call('console')).find(message => message.text.includes('Content Security Policy'));
  if (violation) throw new Fail(`CSP-Meldung in der Konsole: ${violation.text}`);
  log('Keine CSP-Meldung in der Konsole');
}

// Back to the start state: link removed, beta off.
async function cleanup() {
  try { writeLink(path.join(PROFILE, 'demo.term'), 'x', undefined); } catch { /* settings gone */ }
  try { await evaluate('window.desktopApi.syncSetBeta(false).then(() => true)'); } catch { /* driver gone */ }
  try { if (await evaluate(`${has(`${DIALOG}[open]`)} || ${has('dialog.settings-dialog[open]')}`)) await call('key', undefined, '?k=Escape'); } catch { /* driver gone */ }
}

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shellherd-sync-beta-'));
const servers = { infoExtra: {}, afterMinClient: [], redirectHits: { info: 0, elsewhere: 0 }, postHits: [] };
let tlsServer; let redirectServer;
let code = 0;
try {
  const { key, cert } = makeCertificate(directory);
  servers.fingerprint = new X509Certificate(cert).fingerprint256;
  tlsServer = https.createServer({ key, cert }, (request, response) => {
    if (request.url === '/v1/info') { response.writeHead(200, { 'content-type': 'application/json' }); response.end(INFO(`https://127.0.0.1:${tlsServer.address().port}`, servers.infoExtra)); }
    else if (request.method === 'POST' && request.url === '/v1/devices') {
      if (servers.infoExtra.minClient !== undefined) servers.afterMinClient.push(`${request.method} ${request.url}`);
      const chunks = [];
      request.on('data', chunk => chunks.push(chunk));
      request.on('end', () => {
        const received = Buffer.concat(chunks).length;
        servers.postHits.push({ declared: request.headers['content-length'], received, complete: received > 0 && Number(request.headers['content-length']) === received });
        response.writeHead(401, { 'content-type': 'application/json' }); response.end('{"error":"unauthorized"}');
      });
    }
    else { if (servers.infoExtra.minClient !== undefined) servers.afterMinClient.push(`${request.method} ${request.url}`); response.writeHead(404); response.end(); }
  });
  tlsServer.on('tlsClientError', () => {}); // A rejected handshake is the point of the scene.
  servers.tlsUrl = `https://127.0.0.1:${await listen(tlsServer)}/`;
  redirectServer = http.createServer((request, response) => {
    if (request.url === '/v1/info') { servers.redirectHits.info += 1; response.writeHead(302, { location: '/elsewhere' }); response.end(); }
    else { servers.redirectHits.elsewhere += 1; response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); }
  });
  servers.redirectUrl = `http://127.0.0.1:${await listen(redirectServer)}/`;
  servers.closedPort = await freePort();
  await run(servers);
  log(`OK. Screenshots:\n${shots.join('\n')}`);
} catch (error) {
  code = error instanceof Fail ? error.code : 1;
  console.error(`FEHLER: ${error.message}`);
  if (shots.length) console.error(`Screenshots bis dahin:\n${shots.join('\n')}`);
  if (code === 1) { try { console.error(`Fehlerbild: ${await call('ss', undefined, '?name=sync-beta-failed&crop=status')}`); } catch { /* driver gone */ } }
} finally {
  if (code !== 2) await cleanup();
  await Promise.all([tlsServer && closeServer(tlsServer), redirectServer && closeServer(redirectServer)]);
  fs.rmSync(directory, { recursive: true, force: true });
}
process.exit(code);
