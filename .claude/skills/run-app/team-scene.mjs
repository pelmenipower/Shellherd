// Team scene (multi-user server): the visible side of "Mehrere Benutzer (Firmennetz)", runnable on Windows and Linux.
// It drives two running app instances (A = admin with the demo vault, B = a second person without a vault) against a REAL
// multi-user sync server that this script starts itself (users registry in RAM, temp directory, port 0, synthetic data only)
// behind a small HTTPS front (self-signed certificate that openssl generates per run) so the certificate path and the
// certificate fingerprint inside the invitation link are real.
// Flow and screenshots (folder shots of the instance):
//   A  team-create        sync dialog, "Neuen Zugang anlegen" with the setup code, suggested password (24 characters)
//   A  team-tab           Settings → Team (admin only), user list with the own row without buttons
//   A  team-link          invitation link shown once, "Kopieren"
//   B  team-link-cert     the link pasted into the first field: certificate step with "stimmt mit dem Einladungslink überein"
//   B  team-join          create form without a setup code (host from the link)
//   A  team-users         two users, one locked ("gesperrt", "Entsperren")
//   A  team-remove        confirm dialog "Zugang … entfernen?"
// Usage: node .claude/skills/run-app/team-scene.mjs
// Needs (see SKILL.md, "Team-Szene"): two drivers (A on 9333 with the demo vault unlocked via demo-setup.mjs; B on 9336 with its own
// empty SHELLHERD_RUN_DIR) and out/ built (npx electron-vite build). `drive:sshd` is only needed for demo-setup.mjs.
// Env: A_RUN_DIR/A_PORT (default <tmp>/shellherd-run, 9333), B_RUN_DIR/B_PORT (default <tmp>/shellherd-run-b, 9336), OPENSSL.
// The server insists on private (0700/0600) files, which Windows cannot express; on win32 the scene therefore makes the file
// mode checks of THIS process ignore the permission bits and directory fsync errors are ignored (scene process only, temp
// directory only, synthetic data).
// The certificate is new every run and the app reads its pins (profile/Shellherd/sync-trust.json) once at start: before a repeat run delete
// A's sync-trust.json and restart both drivers (B with an empty run directory), else the first connect ends as "certificateChanged".
// A is linked to this run's server; the scene removes link, sync state and beta again at the end.
// Exit codes: 0 ok, 1 step failed (with failure images), 2 driver unreachable or sync not wired, 3 openssl not found, 4 B already has a vault.
import { X509Certificate } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { findOpenssl } from './kube-fake.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
const ADMIN_USER = 'team-admin';
const MEMBER_USER = 'team-kollege';
const VAULT_PASSWORD = 'synthetic-vault-demo';
const RUN = Date.now().toString(36).slice(-5);
const NAME_A = `Gerät A ${RUN}`;
const NAME_B = `Gerät B ${RUN}`;
const DIALOG = 'dialog.sync-lab-dialog';
const SETTINGS_DIALOG = 'dialog.settings-dialog';
// Expected UI texts come from the German catalogs, so the scene follows text changes instead of duplicating literals.
const de = JSON.parse(fs.readFileSync(path.join(REPO, 'src/shared/locales/de-DE/syncLab.json'), 'utf8'));
const deApp = JSON.parse(fs.readFileSync(path.join(REPO, 'src/shared/locales/de-DE/app.json'), 'utf8'));
const team = deApp.settings.team;
const TEXT = {
  betaLabel: deApp.settings.beta.serverSync, vaultLink: deApp.settings.vaultSync.link, loadVault: deApp.settings.beta.loadVault, vaultSyncNow: deApp.settings.vaultSync.syncNow,
  syncNow: de.syncNow, noted: de.recoveryCodeNoted, recoveryTitle: de.recoveryCodeTitle, enrollCreate: de.enrollCreate, createAccount: de.createAccount,
  fromLink: de.certificate.fromLink, joinDetected: de.joinLinkDetected.split('{{')[0], signedInAdmin: de.signedInAdmin, suggestAgain: de.suggestAgain,
  close: 'Schließen', tabTeam: deApp.settings.sections.team, disable: team.disable, enable: team.enable, remove: team.remove, linkCreate: team.linkCreate, copy: team.copy, copied: team.copied,
  badgeDisabled: team.badgeDisabled, removeTitle: team.removeTitle.split('{{')[0],
};

class Fail extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = message => console.log(message);
const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
const dashed = secret => secret.match(/.{4}/g).join('-');
const hexOnly = value => value.replace(/[^0-9a-f]/gi, '').toLowerCase();
const shots = [];

function instance(label, runDirKey, portKey, runDirDefault, portDefault) {
  const runDir = process.env[runDirKey] ?? path.join(os.tmpdir(), runDirDefault);
  const port = Number(process.env[portKey] ?? portDefault);
  async function call(route, body, query = '') {
    let token;
    try { token = fs.readFileSync(path.join(runDir, 'token'), 'utf8'); }
    catch { throw new Fail(`${label}: Token fehlt in ${runDir} (Treiber nicht gestartet?)`, 2); }
    let response;
    try { response = await fetch(`http://127.0.0.1:${port}/${route}${query}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'x-driver-token': token } }); }
    catch { throw new Fail(`${label}: Treiber auf Port ${port} nicht erreichbar`, 2); }
    const reply = await response.text();
    if (!response.ok) throw new Fail(`${label} /${route}: ${reply}`);
    return JSON.parse(reply);
  }
  const side = {
    label, runDir, port, call,
    click: selector => call('click', selector),
    fill: (selector, value) => call('fill', `${selector}\n${value}`),
    evaluate: expression => call('eval', `return (${expression})`),
    shot: async name => { const file = await call('ss', undefined, `?name=${name}&crop=status`); shots.push(file); return file; },
    // Clicks the first enabled button inside `scope` whose text starts with the label (labels are catalog texts).
    clickButton: (label_, scope = DIALOG) => call('eval', `const button = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label_)}) && !b.disabled); if (!button) throw new Error('Knopf fehlt oder gesperrt: ' + ${JSON.stringify(label_)}); button.click();`),
    async waitFor(step, expression, timeout = 20000, failOnAlert = false) {
      for (const end = Date.now() + timeout; ; await pause(250)) {
        if (await call('eval', `return !!(await (${expression}))`)) return;
        // A dialog error ends the wait at once, with the app's own text instead of a bare timeout.
        if (failOnAlert) { const alert = await call('eval', `return document.querySelector('${DIALOG} .field-error[role=alert]')?.textContent?.trim() ?? ''`); if (alert) throw new Fail(`${label}: ${step}: Fehlermeldung im Dialog: ${alert}`); }
        if (Date.now() >= end) throw new Fail(`${label}: ${step} (Timeout nach ${timeout / 1000} s)`);
      }
    },
  };
  return side;
}
const A = instance('A', 'A_RUN_DIR', 'A_PORT', 'shellherd-run', 9333);
const B = instance('B', 'B_RUN_DIR', 'B_PORT', 'shellherd-run-b', 9336);

// Without a secure key store (Linux drivers run with --password-store=basic) the app reports the sync as unavailable;
// a synthetic stand-in keeps the scene runnable there (main process of the scene instance only, run directory only).
const KEYSTORE_STANDIN = `const s = electron.safeStorage;
  if (!s.isEncryptionAvailable() || (process.platform === 'linux' && s.getSelectedStorageBackend() === 'basic_text')) {
    s.isEncryptionAvailable = () => true; s.getSelectedStorageBackend = () => 'gnome_libsecret';
    s.encryptString = value => Buffer.from('synthetic:' + value); s.decryptString = bytes => bytes.toString().slice('synthetic:'.length);
  }
  return true;`;

// The settings dialog has tabs (only with a vault) and remembers the last one, so every caller names its tab.
async function openSettings(side, tab) {
  await side.waitFor('Einstellungen-Zugang', `${has('.settings-button')} || ${has('footer button.link-button')}`);
  await side.call('eval', `(document.querySelector('.settings-button') ?? document.querySelector('footer button.link-button')).click()`);
  await side.waitFor('Einstellungen', has(`${SETTINGS_DIALOG}[open]`));
  if (!await side.evaluate(has(`${SETTINGS_DIALOG} [role="tab"]`))) return;
  await side.click(`${SETTINGS_DIALOG} [role="tab"]:has-text("${tab}")`);
  await side.waitFor(`Tab ${tab}`, `document.querySelector('${SETTINGS_DIALOG} [role="tab"][aria-selected="true"]')?.textContent.trim() === ${JSON.stringify(tab)}`);
}
async function closeSettings(side) {
  await side.call('key', undefined, '?k=Escape');
  await side.waitFor('Einstellungen zu', `!${has(`${SETTINGS_DIALOG}[open]`)}`);
}
async function enableBeta(side) {
  await side.call('main', KEYSTORE_STANDIN);
  await openSettings(side, 'Allgemein');
  const box = `${SETTINGS_DIALOG} section.settings-beta-sync input[type=checkbox]`;
  await side.waitFor(`Beta-Checkbox „${TEXT.betaLabel}“`, has(box));
  await side.waitFor('Beta-Checkbox freigegeben (sonst Schlüsselspeicher nicht verfügbar)', `!document.querySelector(${JSON.stringify(box)}).disabled`);
  if (!await side.evaluate(`document.querySelector(${JSON.stringify(box)}).checked`)) await side.click(box);
  await side.waitFor('Beta im Main-Prozess an', 'window.desktopApi.syncStatus().then(s => s.beta && s.available)');
  await closeSettings(side);
  log(`${side.label}: Beta über die Checkbox eingeschaltet`);
}
// Opens the sync dialog from Settings → Vault; a side without a vault uses "Vault vom Server laden …" in the beta block.
async function openDialog(side) {
  await openSettings(side, 'Vault');
  const wanted = `[...document.querySelectorAll('${SETTINGS_DIALOG} button')].find(b => [${JSON.stringify(TEXT.vaultLink)}, ${JSON.stringify(TEXT.vaultSyncNow)}, ${JSON.stringify(TEXT.loadVault)}].some(label => b.textContent.trim().startsWith(label)))`;
  await side.waitFor('Sync-Knopf in den Einstellungen', `!!(${wanted})`);
  const linked = await side.evaluate(`${wanted}.textContent.trim().startsWith(${JSON.stringify(TEXT.vaultSyncNow)})`);
  if (linked) throw new Fail(`${side.label}: der Vault ist schon verknüpft (Verknüpfung aus einem früheren Lauf)`);
  await side.call('eval', `${wanted}.click()`);
  await side.waitFor('Sync-Dialog', has(`${DIALOG}[open]`));
}
// Types the first field (address or invitation link), connects and stops at the certificate step; confirms and trusts it.
async function connectAndTrust(side, input, fingerprint, { shot } = {}) {
  await side.fill(`${DIALOG} input[id$="-server-url"]`, input);
  await side.click(`${DIALOG} form button[type=submit]`);
    await side.waitFor('Zertifikatsschritt', has(`${DIALOG} section.sync-cert code.sync-cert-fingerprint`), 30000, true).catch(error => { throw error.message.includes(de.errors.certificateChanged) ? new Fail(`${error.message} (Pin eines früheren Laufs: sync-trust.json von A löschen, beide Treiber neu starten, siehe SKILL.md)`) : error; });
  const shown = await side.evaluate(`document.querySelector('${DIALOG} code.sync-cert-fingerprint').textContent`);
  if (hexOnly(shown) !== hexOnly(fingerprint)) throw new Fail(`${side.label}: Fingerabdruck im Dialog (${shown}) weicht vom Zertifikat (${fingerprint}) ab`);
  const fromLink = await side.evaluate(`document.querySelector('${DIALOG} section.sync-cert').textContent.includes(${JSON.stringify(TEXT.fromLink)})`);
  if (shot) await side.shot(shot);
  // A link that carries the fingerprint pre-checks the box (the comparison already happened); a typed address does not.
  const box = `${DIALOG} section.sync-cert input[type=checkbox]`;
  const checked = await side.evaluate(`document.querySelector(${JSON.stringify(box)}).checked`);
  if (checked !== fromLink) throw new Fail(`${side.label}: Haken vorbelegt: ${checked}, erwartet ${fromLink}`);
  if (!checked) await side.click(box);
  await side.waitFor('„Zertifikat vertrauen“ aktiv', `!document.querySelector('${DIALOG} section.sync-cert button.primary-button').disabled`);
  await side.click(`${DIALOG} section.sync-cert button.primary-button`);
  await side.waitFor('Einschreibung (Umschalter und Formular)', `!${has(`${DIALOG} section.sync-cert`)} && ${has(`${DIALOG} div.sync-lab-toggle[role=group]`)}`, 30000, true);
  return fromLink;
}
const toggleLabels = side => side.evaluate(`[...document.querySelectorAll('${DIALOG} div.sync-lab-toggle[role=group] button')].map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))`);

// Fills the create form (suggested password stays), submits and waits for the signed-in view. Returns the password.
async function createAccount(side, { user, device, setupCode, shot }) {
  await side.waitFor('Formular „Zugang anlegen“', has(`${DIALOG} form.sync-server-form input[id$="-create-username"]`));
  if (setupCode !== undefined) await side.fill(`${DIALOG} input[id$="-setup-code"]`, setupCode);
  else if (await side.evaluate(has(`${DIALOG} input[id$="-setup-code"]`))) throw new Fail(`${side.label}: das Formular zum Einladungslink fragt nach einem Einrichtungscode`);
  await side.fill(`${DIALOG} input[id$="-create-username"]`, user);
  const password = await side.evaluate(`document.querySelector('${DIALOG} input[id$="-create-password"]').value`);
  if (password.length !== 24) throw new Fail(`${side.label}: das vorgeschlagene Passwort hat ${password.length} statt 24 Zeichen`);
  await side.fill(`${DIALOG} input[id$="-create-device-name"]`, device);
  if (shot) await side.shot(shot);
  await side.click(`${DIALOG} form button[type=submit]`);
  await side.waitFor('angemeldet (Bereich „Am Sync-Server angemeldet“)', has(`${DIALOG} .sync-server-ready`), 30000, true);
  if (await side.evaluate(has(`${DIALOG} input[id$="-create-password"]`))) throw new Fail(`${side.label}: das Passwort steht nach dem Anlegen noch im Formular`);
  log(`${side.label}: Zugang „${user}“ angelegt`);
  return password;
}

// --- Team tab ----------------------------------------------------------------------------------------------------------------------
const TEAM = `${SETTINGS_DIALOG} div.team-settings`;
const userRows = `[...document.querySelectorAll('${TEAM} section.team-block')][0].querySelectorAll('ul.team-list li.team-row')`;
const rowOf = name => `[...${userRows}].find(li => li.querySelector('strong')?.textContent === ${JSON.stringify(name)})`;
async function openTeamTab() {
  await openSettings(A, TEXT.tabTeam);
  await A.waitFor('Team-Liste', `${has(`${TEAM} ul.team-list li.team-row`)}`, 30000);
}
async function rowButton(name, label) {
  await A.call('eval', `const button = [...${rowOf(name)}.querySelectorAll('.team-row-actions button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled); if (!button) throw new Error('Zeilenknopf fehlt: ' + ${JSON.stringify(label)}); button.click();`);
}

async function run(server) {
  for (const side of [A, B]) if (!await side.evaluate('window.desktopApi.syncLabEnabled')) throw new Fail(`${side.label}: der Sync ist nicht verdrahtet (syncLabEnabled ist false). Neu bauen: npx electron-vite build`, 2);
  if (fs.existsSync(path.join(B.runDir, 'profile', 'demo.term'))) throw new Fail(`B: ${path.join(B.runDir, 'profile', 'demo.term')} existiert schon. B mit leerem SHELLHERD_RUN_DIR neu starten.`, 4);
  if (!await A.evaluate(has('.settings-button'))) throw new Fail('A: kein entsperrter Vault (demo-setup.mjs zuerst ausführen)', 2);
  clearLink();
  await enableBeta(A);
  await enableBeta(B);

  // 1. A: the setup code creates the first account, which is the admin; the password is suggested (24 characters).
  await openDialog(A);
  const fingerprint = server.fingerprint;
  await connectAndTrust(A, server.url, fingerprint);
  const labels = await toggleLabels(A);
  if (labels.length !== 3 || !labels[0].startsWith(TEXT.enrollCreate)) throw new Fail(`A: Umschalter ${JSON.stringify(labels)}, „${TEXT.enrollCreate}“ fehlt oder steht nicht vorn`);
  if (!labels[0].endsWith('*')) throw new Fail(`A: bei offenem Setup startet der Dialog nicht in „${TEXT.enrollCreate}“ (${JSON.stringify(labels)})`);
  const adminPassword = await createAccount(A, { user: ADMIN_USER, device: NAME_A, setupCode: dashed(server.setupCode), shot: 'team-create' });
  await A.waitFor('Hinweis „Rolle: Admin“', `document.querySelector('${DIALOG}').textContent.includes(${JSON.stringify(TEXT.signedInAdmin.split('.')[0])})`);
  if (await A.evaluate(has(`${DIALOG} input[id$="-setup-code"]`))) throw new Fail('A: das Feld für den Einrichtungscode steht nach dem Anlegen noch im Dialog');
  log('A: Rolle Admin angezeigt');

  // 2. A: first sync (recovery code noted) links the vault; only then the admin gets the tab "Team".
  await A.waitFor('Abgleich-Knopf bereit', `[...document.querySelectorAll('${DIALOG} button')].some(b => b.textContent.trim().startsWith(${JSON.stringify(TEXT.syncNow)}) && !b.disabled)`, 30000, true);
  await pause(1000);
  await A.clickButton(TEXT.syncNow);
  const codeSelector = `${DIALOG} section[aria-label=${JSON.stringify(TEXT.recoveryTitle)}] .sync-lab-code`;
  await A.waitFor('Wiederherstellungscode bei A', has(codeSelector), 30000, true);
  const recovery = (await A.evaluate(`document.querySelector(${JSON.stringify(codeSelector)}).textContent`)).trim();
  await A.clickButton(TEXT.noted);
  await A.waitFor('Code nach „notiert“ aus dem DOM', `!${has(`${DIALOG} .sync-lab-code`)}`);
  await A.waitFor('Vault mit dem Server verknüpft, Admin', "window.desktopApi.syncStatus().then(s => s.vault?.mode === 'server' && s.vault.admin === true)", 40000);
  await pause(1500);
  if (await A.evaluate(has(`${DIALOG}[open]`))) { await A.clickButton(TEXT.close); await A.waitFor('Dialog bei A zu', `!${has(`${DIALOG}[open]`)}`); }
  log('A: Vault verknüpft, Admin (Tab „Team“ möglich)');

  // 3. A: Settings → Team: own row without buttons, create the invitation link, copy it.
  await openTeamTab();
  const tabs = await A.evaluate(`[...document.querySelectorAll('${SETTINGS_DIALOG} [role="tab"]')].map(t => t.textContent.trim())`);
  if (!tabs.includes(TEXT.tabTeam)) throw new Fail(`A: der Tab „${TEXT.tabTeam}“ fehlt (${JSON.stringify(tabs)})`);
  if (await A.evaluate(`${rowOf(ADMIN_USER)}.querySelectorAll('.team-row-actions button').length`) !== 0) throw new Fail('A: die eigene Zeile hat Knöpfe (Sperren/Entfernen)');
  if (await A.evaluate(`${userRows}.length`) !== 1) throw new Fail('A: die Benutzerliste enthält nicht genau einen Eintrag');
  await A.shot('team-tab');
  await A.fill(`${TEAM} input[id$="-days"]`, '7');
  await A.clickButton(TEXT.linkCreate, TEAM);
  await A.waitFor('Einladungslink angezeigt', has(`${TEAM} div.team-link-shown code.sync-lab-code`), 20000);
  const link = (await A.evaluate(`document.querySelector('${TEAM} div.team-link-shown code.sync-lab-code').textContent`)).trim();
  if (!link.startsWith('shellherd://join?') || !hexOnly(link).includes(hexOnly(fingerprint))) throw new Fail(`A: der Einladungslink hat die falsche Form oder trägt den Fingerabdruck nicht: ${link.slice(0, 40)} …`);
  await A.clickButton(TEXT.copy, TEAM);
  await A.waitFor('„Kopiert.“', `document.querySelector('${TEAM}').textContent.includes(${JSON.stringify(TEXT.copied)})`);
  await A.shot('team-link');
  log('A: Einladungslink erzeugt (mit Fingerabdruck) und kopiert');

  // 4. B: the pasted link fills server, code and certificate; the certificate step says it matches the link; no setup code field.
  await openDialog(B);
  const fromLink = await connectAndTrust(B, link, fingerprint, { shot: 'team-link-cert' });
  if (!fromLink) throw new Fail(`B: der Zertifikatsschritt nennt nicht „${TEXT.fromLink}“`);
  if (await B.evaluate(`!document.querySelector('${DIALOG}').textContent.includes(${JSON.stringify(TEXT.joinDetected)})`)) throw new Fail('B: der Hinweis „Einladungslink erkannt“ fehlt');
  await B.shot('team-join');
  await createAccount(B, { user: MEMBER_USER, device: NAME_B });
  if (await B.evaluate(`document.querySelector('${DIALOG}').textContent.includes(${JSON.stringify(TEXT.signedInAdmin.split('.')[0])})`)) throw new Fail('B: das zweite Konto zeigt „Rolle: Admin“');
  await B.clickButton(TEXT.close);
  await B.waitFor('Dialog bei B zu', `!${has(`${DIALOG}[open]`)}`);
  log(`B: Zugang „${MEMBER_USER}“ über den Einladungslink angelegt (Mitglied, kein Einrichtungscode)`);

  // 5. A: two users now; lock, unlock, remove with the confirm dialog. (Closing Settings dropped the link from the DOM.)
  await closeSettings(A);
  await openTeamTab();
  if (await A.evaluate(`!!${rowOf(MEMBER_USER)}`) !== true) throw new Fail(`A: ${MEMBER_USER} fehlt in der Benutzerliste`);
  if (await A.evaluate(has(`${TEAM} div.team-link-shown`))) throw new Fail('A: der Einladungslink steht nach dem Neuöffnen noch im DOM');
  await rowButton(MEMBER_USER, TEXT.disable);
  await A.waitFor('Benutzer gesperrt (Marke und „Entsperren“)', `${rowOf(MEMBER_USER)}.textContent.includes(${JSON.stringify(TEXT.badgeDisabled)}) && ${rowOf(MEMBER_USER)}.textContent.includes(${JSON.stringify(TEXT.enable)})`);
  await A.shot('team-users');
  await rowButton(MEMBER_USER, TEXT.enable);
  await A.waitFor('Benutzer wieder entsperrt', `!${rowOf(MEMBER_USER)}.textContent.includes(${JSON.stringify(TEXT.badgeDisabled)})`);
  await rowButton(MEMBER_USER, TEXT.remove);
  await A.waitFor('Rückfrage „Zugang entfernen?“', `document.querySelector('dialog.compact-confirm[open] h2')?.textContent.startsWith(${JSON.stringify(TEXT.removeTitle)})`);
  await A.shot('team-remove');
  await A.clickButton(TEXT.remove, 'dialog.compact-confirm[open]');
  await A.waitFor('Benutzer entfernt', `!${rowOf(MEMBER_USER)}`);
  log('A: Sperren, Entsperren und Entfernen (mit Rückfrage) geprüft');
  await closeSettings(A);

  // No CSP violation, no code or password in either console.
  for (const side of [A, B]) {
    const messages = await side.call('console');
    const violation = messages.find(message => message.text.includes('Content Security Policy'));
    if (violation) throw new Fail(`${side.label}: CSP-Meldung in der Konsole: ${violation.text}`);
    for (const secret of [server.setupCode, recovery, link, adminPassword]) if (messages.some(message => message.text.includes(secret) || hexOnly(message.text).includes(hexOnly(secret)) && hexOnly(secret).length >= 32)) throw new Fail(`${side.label}: ein Code oder Passwort steht in der Konsole`);
  }
  log('A und B: keine CSP-Meldung, kein Code in der Konsole');
}

// --- A's link in settings.json -----------------------------------------------------------------------------------------------------
const SETTINGS = path.join(A.runDir, 'profile', 'Shellherd', 'settings.json');
const samePath = (a, b) => (process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
// Removes the vault link of an earlier run (the app reads settings.json per request) and the sync state of that server.
function clearLink() {
  const vault = path.join(A.runDir, 'profile', 'demo.term');
  for (const name of ['demo.term.sync-state', 'demo.term.sync-state.lock']) fs.rmSync(path.join(A.runDir, 'profile', name), { force: true });
  if (!fs.existsSync(SETTINGS)) return;
  const current = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
  if (!current.vaultSync?.some(link => samePath(link.filePath, vault))) return;
  fs.writeFileSync(`${SETTINGS}.scene`, JSON.stringify({ ...current, vaultSync: current.vaultSync.filter(link => !samePath(link.filePath, vault)) }, null, 2));
  fs.renameSync(`${SETTINGS}.scene`, SETTINGS);
}

// --- the server --------------------------------------------------------------------------------------------------------------------
// Windows cannot express 0700/0600; the server's mode checks of this process ignore the permission bits there (temp directory only).
async function relaxModeChecks() {
  if (process.platform !== 'win32') return;
  const mask = stat => new Proxy(stat, { get: (target, key) => key === 'mode' ? target.mode & ~0o077 : typeof target[key] === 'function' ? target[key].bind(target) : target[key] });
  const lstat = fsp.lstat; fsp.lstat = async (...args) => mask(await lstat(...args));
  const probe = path.join(os.tmpdir(), `shellherd-team-probe-${process.pid}`);
  await fsp.writeFile(probe, '');
  const handle = await fsp.open(probe); const proto = Object.getPrototypeOf(handle); const stat = proto.stat;
  proto.stat = async function patched(...args) { return mask(await stat.apply(this, args)); };
  // Windows cannot fsync a directory handle (EPERM); the server does that after every rename.
  const sync = proto.sync;
  proto.sync = async function patched() { try { await sync.call(this); } catch (error) { if (error?.code !== 'EPERM') throw error; } };
  await handle.close(); await fsp.rm(probe, { force: true });
  syncBuiltinESMExports();
}
function makeCertificate(dir) {
  const openssl = findOpenssl();
  if (!openssl) throw new Fail('openssl nicht gefunden (PATH, OPENSSL, Git for Windows)', 3);
  const key = path.join(dir, 'key.pem'); const cert = path.join(dir, 'cert.pem');
  const result = spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Fail(`openssl req fehlgeschlagen: ${result.stderr}`, 3);
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const closeServer = server => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); });

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shellherd-team-scene-'));
let front; let service; let code = 0;
try {
  await relaxModeChecks();
  const { createSyncServer } = await import('../../../scripts/sync-prototype/server.mjs');
  const { createUserRegistry, memoryPersist } = await import('../../../scripts/sync-prototype/user-registry.mjs');
  const { key, cert } = makeCertificate(directory);
  const fingerprint = new X509Certificate(cert).fingerprint256;
  // HTTPS front first, so the server's configured origin is the address the app types.
  let inner = 0;
  front = https.createServer({ key, cert }, (request, response) => {
    const upstream = http.request({ host: '127.0.0.1', port: inner, method: request.method, path: request.url, headers: request.headers }, reply => { response.writeHead(reply.statusCode, reply.headers); reply.pipe(response); });
    upstream.on('error', () => { response.writeHead(502); response.end(); });
    request.pipe(upstream);
  });
  front.on('tlsClientError', () => {}); // The first, unpinned handshake of the app is rejected on purpose.
  const frontPort = await listen(front);
  const url = `https://127.0.0.1:${frontPort}`;
  const serverId = randomBytes(32).toString('hex');
  const users = await createUserRegistry({ persist: memoryPersist(), serverId, namespace: 'team-scene' });
  service = await createSyncServer({ users, serverId, namespace: 'team-scene', directory: path.join(directory, 'users'), origin: url });
  inner = Number(new URL(await service.listen(0)).port);
  const setupCode = await users.newSetupCode();
  await run({ url: `${url}/`, fingerprint, setupCode });
  log(`OK. Screenshots:\n${shots.join('\n')}`);
} catch (error) {
  code = error instanceof Fail ? error.code : 1;
  console.error(`FEHLER: ${error.stack ?? error.message}`);
  if (shots.length) console.error(`Screenshots bis dahin:\n${shots.join('\n')}`);
  if (code === 1) for (const side of [A, B]) { try { console.error(`${side.label} Fehlerbild: ${await side.shot(`team-failed-${side.label.toLowerCase()}`)}`); } catch { /* driver gone */ } }
} finally {
  if (code !== 2 && code !== 3 && code !== 4) {
    for (const side of [A, B]) {
      try { await side.call('eval', `${has('dialog.compact-confirm[open]')} && [...document.querySelectorAll('dialog.compact-confirm[open] button')][0]?.click(); [...document.querySelectorAll('${DIALOG} button')].find(b => b.textContent.trim() === ${JSON.stringify(TEXT.close)})?.click();`); } catch { /* driver gone */ }
      // Escape, never dialog.close(): React must see the close too.
      try { for (let i = 0; i < 2 && await side.evaluate(has('dialog[open]')); i++) { await side.call('key', undefined, '?k=Escape'); await pause(400); } } catch { /* driver gone */ }
    }
    try { await A.evaluate('window.desktopApi.syncSetBeta(false).then(() => true)'); } catch { /* driver gone */ }
    try { clearLink(); } catch { /* settings gone */ }
  }
  await Promise.all([front && closeServer(front), service?.close().catch(() => {})]);
  fs.rmSync(directory, { recursive: true, force: true });
}
process.exit(code);
