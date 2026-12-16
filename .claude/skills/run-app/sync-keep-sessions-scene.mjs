// Sync-keeps-sessions scene: proves that an incoming sync never closes tabs or sessions and marks the affected ones (0.38.0).
// Two app instances (A = device with the demo vault, B = second device without a vault) and an own sync server like sync-scene.mjs.
// Flow: A adds web-02, web-03 and db-01 and links the vault (enrollment with the server password, recovery code noted); B loads it
// with an enrollment code. A opens six SSH tabs (web-01 x2, web-02 x2, db-01, web-03) and sets the fetch interval to one minute.
// B changes the user of web-02 (target -> held), only the comment of web-01 (no marker), the password of web-03 (changed) and deletes
// db-01 (removed), then syncs. A applies the changes by itself (interval): the tab count stays 6, no tab id changes, `.tab-changed`
// sits on both web-02 tabs (held) and on db-01 (removed) and web-03 (changed), not on web-01. The web-03 tab shows the bar with
// "Neu verbinden" (screenshot sync-keep-sessions.png); the web-02 tab shows the release hint without a button, and "Verbinden" in the
// tree refuses with "Verbindung deaktiviert". Clicking "Neu verbinden" clears the marker. No CSP message in either console.
// Usage: node .claude/skills/run-app/sync-keep-sessions-scene.mjs
// Needs two fresh drivers (A on 9333 with the unlocked demo vault from `demo-setup.mjs`, B on 9336 with an empty run directory),
// `sshd.mjs` on 127.0.0.1:2222 (ci-sync-scene.mjs starts it). Linux only (the server wants a 0700 directory).
// Env: A_RUN_DIR/A_PORT (default <tmp>/shellherd-run, 9333), B_RUN_DIR/B_PORT (default <tmp>/shellherd-run-b, 9336).
// Exit codes: 0 ok, 1 step failed, 2 driver unreachable or the sync not wired, 4 B already has a vault file.
// Synthetic data only; no real vault or profile is touched.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAccount } from '../../../scripts/sync-prototype/account-auth.mjs';
import { createSyncServer } from '../../../scripts/sync-prototype/server.mjs';

const USER = 'demo';
const PASSWORD = 'synthetic-sync-keep-demo';
const NEW_VAULT_PASSWORD = 'synthetic-new-vault-pass';
const SSH_PASSWORD = 'synthetic-demo';
const RUN = Date.now().toString(36).slice(-5);
const NAME_A = `Gerät A ${RUN}`;
const NAME_B = `Gerät B ${RUN}`;
const LOCALES = path.join(import.meta.dirname, '../../../src/shared/locales/de-DE');
const readCatalog = name => JSON.parse(fs.readFileSync(path.join(LOCALES, `${name}.json`), 'utf8'));
const de = readCatalog('syncLab');
const deApp = readCatalog('app');
const deTerminal = readCatalog('terminal');
const TEXT = {
  betaLabel: deApp.settings.beta.serverSync, vaultLink: deApp.settings.vaultSync.link, loadVault: deApp.settings.beta.loadVault, vaultSyncNow: deApp.settings.vaultSync.syncNow,
  syncNow: de.syncNow, noted: de.recoveryCodeNoted, synced: de.synced, activeVault: de.activeVault.split(':')[0], close: 'Schließen',
  recoveryTitle: de.recoveryCodeTitle, inviteTitle: de.inviteCodeTitle, inviteDevice: de.inviteDevice, inviteDone: de.inviteCodeDone, withInvite: de.enrollWithInvite,
  openSession: de.openSession, intervalLabel: deApp.settings.vaultSync.interval.label,
  changedTitle: deTerminal.changed.title, heldTitle: deTerminal.changed.heldTitle, tabChanged: deTerminal.changed.tabChanged, tabHeld: deTerminal.changed.tabHeld,
  tabRemoved: deTerminal.changed.tabRemoved, reconnect: deTerminal.disconnected.reconnect, disabledTitle: deApp.notices.disabledTitle,
  changedNotice: deApp.notices.syncConnectionsChanged_other.replace('{{count}}', '3'),
};

class Fail extends Error { constructor(message, code = 1) { super(message); this.code = code; } }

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
  return {
    label, runDir, port, call,
    click: selector => call('click', selector),
    rclick: selector => call('rclick', selector),
    key: name => call('key', undefined, `?k=${encodeURIComponent(name)}`),
    fill: (selector, value) => call('fill', `${selector}\n${value}`),
    evaluate: expression => call('eval', `return (${expression})`),
    shot: name => call('ss', undefined, `?name=${name}`),
    // Menu entries carry hints in child spans, so they are matched by their leading text.
    menuItem: text => call('eval', `const item = [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.trim().startsWith(${JSON.stringify(text)}) && !i.disabled); if (!item) throw new Error('Menüeintrag fehlt: ' + ${JSON.stringify(text)}); item.click();`),
    // Clicks the first enabled button of the open sync dialog whose text starts with the given label.
    clickButton: text => call('eval', `const button = [...document.querySelectorAll('${DIALOG} button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}) && !b.disabled); if (!button) throw new Error('Knopf fehlt oder gesperrt: ' + ${JSON.stringify(text)}); button.click();`),
    async waitFor(step, expression, timeout = 20000, failOnAlert = false) {
      for (const end = Date.now() + timeout; ; await pause(250)) {
        if (await call('eval', `return !!(await (${expression}))`)) return;
        // A dialog error ends the wait at once, with the app's own text instead of a bare timeout.
        if (failOnAlert) { const alert = await call('eval', `return document.querySelector('dialog.sync-lab-dialog .field-error[role=alert]')?.textContent?.trim() ?? ''`); if (alert) throw new Fail(`${label}: ${step}: Fehlermeldung im Dialog: ${alert}`); }
        if (Date.now() >= end) throw new Fail(`${label}: ${step} (Timeout nach ${timeout / 1000} s)`);
      }
    },
  };
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const DIALOG = 'dialog.sync-lab-dialog';
const A = instance('A', 'A_RUN_DIR', 'A_PORT', 'shellherd-run', 9333);
const B = instance('B', 'B_RUN_DIR', 'B_PORT', 'shellherd-run-b', 9336);
const log = message => console.log(message);
const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
const dialogText = `(document.querySelector('${DIALOG}')?.textContent ?? '')`;
const shots = [];

// Terminal tabs (the welcome tab is fixed and not counted). Duplicates are labelled "web-01 (1)", so names match by prefix.
const TABS = `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')]`;
const tabsOf = name => `${TABS}.filter(b => (b.querySelector('.tab-name')?.textContent ?? '').startsWith(${JSON.stringify(name)}))`;
const connectedOf = name => `${tabsOf(name)}.filter(b => b.querySelector('.tab-status-connected')).length`;
const markersOf = (name, label) => `${tabsOf(name)}.filter(b => b.querySelector('.tab-changed')?.getAttribute('aria-label') === ${JSON.stringify(label)}).length`;
const tabIds = `${TABS}.map(b => b.dataset.tabId).sort().join(',')`;

// Linux drivers run with --password-store=basic: without a secure key store the app reports the sync as unavailable.
// A synthetic stand-in keeps the scene able to run there (main process only, run directory only).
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
  await side.waitFor('Einstellungen', has('dialog.settings-dialog[open]'));
  if (!await side.evaluate(has('dialog.settings-dialog [role="tab"]'))) return;
  await side.click(`dialog.settings-dialog [role="tab"]:has-text("${tab}")`);
  await side.waitFor(`Tab ${tab}`, `document.querySelector('dialog.settings-dialog [role="tab"][aria-selected="true"]')?.textContent.trim() === ${JSON.stringify(tab)}`);
}
async function closeSettings(side) {
  await side.key('Escape');
  await side.waitFor('Einstellungen zu', `!${has('dialog.settings-dialog[open]')}`);
}

// Switches the beta on through the checkbox in Settings → General (the user path) and waits until the main process agrees.
async function enableBeta(side) {
  await side.call('main', KEYSTORE_STANDIN);
  await openSettings(side, 'Allgemein');
  const box = 'dialog.settings-dialog section.settings-beta-sync input[type=checkbox]';
  await side.waitFor(`Beta-Checkbox „${TEXT.betaLabel}“`, has(box));
  await side.waitFor('Beta-Checkbox freigegeben (sonst Schlüsselspeicher nicht verfügbar)', `!document.querySelector(${JSON.stringify(box)}).disabled`);
  if (!await side.evaluate(`document.querySelector(${JSON.stringify(box)}).checked`)) await side.click(box);
  await side.waitFor('Beta im Main-Prozess an', 'window.desktopApi.syncStatus().then(s => s.beta && s.available)');
  await closeSettings(side);
  log(`${side.label}: Beta über die Checkbox eingeschaltet`);
}

// Opens the sync dialog from Settings → Vault; returns 'link', 'load' or 'auto' (see sync-scene.mjs).
async function openDialog(side) {
  await openSettings(side, 'Vault');
  const buttons = `[...document.querySelectorAll('dialog.settings-dialog button')]`;
  const wanted = `${buttons}.find(b => [${JSON.stringify(TEXT.vaultLink)}, ${JSON.stringify(TEXT.vaultSyncNow)}, ${JSON.stringify(TEXT.loadVault)}].some(text => b.textContent.trim().startsWith(text)))`;
  await side.waitFor('Sync-Knopf in den Einstellungen', `!!(${wanted})`);
  const mode = await side.evaluate(`${wanted}.textContent.trim().startsWith(${JSON.stringify(TEXT.vaultSyncNow)}) ? 'auto' : ${wanted}.textContent.trim().startsWith(${JSON.stringify(TEXT.loadVault)}) ? 'load' : 'link'`);
  await side.call('eval', `${wanted}.click()`);
  await side.waitFor('Sync-Dialog', has(`${DIALOG}[open]`));
  return mode;
}

async function connect(side, url, mode = 'link') {
  if (mode === 'auto') {
    await side.waitFor('Dialog verbunden (automatischer Abgleich)', `${has(`${DIALOG} .sync-server-ready`)} || ${has(`${DIALOG} input[type=password]`)} || ${has(`${DIALOG} .field-error[role=alert]`)}`, 30000);
    return;
  }
  await side.fill(`${DIALOG} input[id$="-server-url"]`, url);
  await side.click(`${DIALOG} form button[type=submit]`);
  await side.waitFor('Server verbunden', `!${has(`${DIALOG} input[id$="-server-url"]`)} && (${has(`${DIALOG} input[type=password]`)} || ${has(`${DIALOG} section.sync-server-form button.primary-button`)})`);
}

async function enroll(side, name) {
  await side.waitFor('Einschreibeformular', has(`${DIALOG} input[type=password]`));
  await side.fill(`${DIALOG} input[autocomplete=username]`, USER);
  await side.fill(`${DIALOG} input[type=password]`, PASSWORD);
  await side.fill(`${DIALOG} input[id$="-device-name"]`, name);
  await side.click(`${DIALOG} form button[type=submit]`);
  await side.waitFor('angemeldet (Bereich „Am Sync-Server angemeldet“)', has(`${DIALOG} .sync-server-ready`));
  log(`${side.label}: eingeschrieben als „${name}“`);
}

const hexOnly = value => value.replace(/[^0-9a-f]/gi, '').toLowerCase();
async function readCode(side, title) {
  const selector = `${DIALOG} section[aria-label=${JSON.stringify(title)}] .sync-lab-code`;
  await side.waitFor(`Code „${title}“ bei ${side.label}`, has(selector), 20000, true);
  const shown = (await side.evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`)).trim();
  if (hexOnly(shown).length !== 32) throw new Fail(`${side.label}: Anzeige des Codes „${title}“ hat nicht 32 Hex-Zeichen`);
  return shown;
}

// Adds an SSH connection on the demo vault (same form path as demo-setup.mjs).
async function addSsh(side, name) {
  await side.call('eval', `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Alle Verbindungen')?.click()`);
  await side.click('button:text-is("Neu")');
  await side.menuItem('SSH');
  await side.fill('input[id$="-name"]', name);
  await side.fill('input[id$="-host"]', '127.0.0.1');
  await side.fill('input[id$="-port"]', '2222');
  await side.fill('input[id$="-username"]', 'demo');
  await side.call('eval', `const select = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.text === 'Passwort'));
    const option = [...select.options].find(o => o.text === 'Passwort');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, option.value);
    select.dispatchEvent(new Event('change', { bubbles: true }));`);
  await side.fill('input[id$="-password"]', SSH_PASSWORD);
  await side.click('button:has-text("Verbindung speichern")');
  await side.waitFor(`Verbindung ${name} im Baum`, `[...document.querySelectorAll('.vault-tree-row')].some(r => r.textContent.includes(${JSON.stringify(name)}))`);
  await pause(800);
}

const row = name => `.vault-tree-row >> text=${name} >> nth=0`;
const showAll = side => side.call('eval', `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Alle Verbindungen')?.click()`);
// The connection editor has tabs and remembers the last one: steps pick their tab explicitly.
async function editorTab(side, label) {
  await side.click(`section.node-editor [role="tab"]:text-is(${JSON.stringify(label)})`);
  await side.waitFor(`Editor-Tab ${label}`, `[...document.querySelectorAll('section.node-editor [role="tab"]')].some(t => t.textContent.trim() === ${JSON.stringify(label)} && t.getAttribute('aria-selected') === 'true')`);
}
// Opens the editor of a connection through its context menu entry "Bearbeiten".
async function openEditor(side, name) {
  await showAll(side);
  await side.rclick(row(name));
  await side.menuItem('Bearbeiten');
  await side.waitFor(`Editor ${name}`, has('input[id$="-name"]'));
  await editorTab(side, 'Verbindung');
}
const saveEditor = async side => { await side.click('button[type=submit]:has-text("Verbindung speichern")'); await pause(800); };
// Fills a text field by the start of its label (comment); inputs are set through the native setter so React sees the change.
const labelled = (side, text, value) => side.call('eval', `const label = [...document.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(text)}));
  const el = label?.control ?? label?.querySelector('input, textarea'); if (!el) throw new Error('Feld fehlt: ' + ${JSON.stringify(text)});
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true }));`);

// Opens a tab for the connection: the row is selected, Enter connects.
async function openTab(side, name, expectedTotal) {
  await showAll(side);
  await side.click(row(name));
  await side.key('Enter');
  await side.waitFor(`Tab ${name} (${expectedTotal}. Tab)`, `${TABS}.length === ${expectedTotal}`, 30000);
}

async function run(url) {
  for (const side of [A, B]) if (!await side.evaluate('window.desktopApi.syncLabEnabled')) throw new Fail(`${side.label}: der Sync ist nicht verdrahtet (syncLabEnabled ist false). Neu bauen: npx electron-vite build`, 2);
  if (fs.existsSync(path.join(B.runDir, 'profile', 'demo.term'))) throw new Fail(`B: ${path.join(B.runDir, 'profile', 'demo.term')} existiert schon. B mit leerem SHELLHERD_RUN_DIR neu starten.`, 4);
  for (const name of ['demo.term.sync-state', 'demo.term.sync-state.lock']) fs.rmSync(path.join(A.runDir, 'profile', name), { force: true });

  await enableBeta(A);
  await enableBeta(B);

  // 1. A: the three extra connections, then link, enroll, first sync, recovery code noted.
  for (const name of ['web-02', 'web-03', 'db-01']) await addSsh(A, name);
  log('A: web-02, web-03 und db-01 angelegt');
  await openDialog(A);
  await connect(A, url);
  await enroll(A, NAME_A);
  await A.waitFor('Vault-Name bei A', `${dialogText}.includes(${JSON.stringify(TEXT.activeVault)})`);
  await pause(1000);
  await A.clickButton(TEXT.syncNow);
  const recovery = await readCode(A, TEXT.recoveryTitle);
  await A.clickButton(TEXT.noted);
  await A.waitFor('Code aus dem DOM', `!${has(`${DIALOG} .sync-lab-code`)}`);
  await A.waitFor('Synchronisiert oder Dialog zu bei A', `${dialogText}.includes(${JSON.stringify(TEXT.synced)}) || !${has(`${DIALOG}[open]`)}`, 20000, true);
  if (await A.evaluate(has(`${DIALOG}[open]`))) await A.clickButton(TEXT.close);
  await A.waitFor('Dialog bei A zu', `!${has(`${DIALOG}[open]`)}`);

  // 2. A invites B; B loads the vault with the enrollment code and a new local password.
  await openDialog(A);
  await connect(A, url, 'auto');
  await A.waitFor('Einladen-Knopf bei A', `[...document.querySelectorAll('${DIALOG} button')].some(b => b.textContent.trim().startsWith(${JSON.stringify(TEXT.inviteDevice)}) && !b.disabled)`, 30000, true);
  await A.clickButton(TEXT.inviteDevice);
  const invite = await readCode(A, TEXT.inviteTitle);
  await A.clickButton(TEXT.inviteDone);
  await A.waitFor('Anmeldecode aus dem DOM', `!${has(`${DIALOG} .sync-lab-code`)}`);
  await A.clickButton(TEXT.close);
  await A.waitFor('Dialog bei A zu', `!${has(`${DIALOG}[open]`)}`);
  if (await openDialog(B) !== 'load') throw new Fail('B: ohne Vault muss der Dialog über „Vault vom Server laden …“ öffnen');
  await connect(B, url);
  await B.clickButton(TEXT.withInvite);
  await B.waitFor('Anmeldecode-Feld bei B', has(`${DIALOG} input[id$="-enroll-code"]`));
  await B.fill(`${DIALOG} input[id$="-enroll-code"]`, invite);
  await B.fill(`${DIALOG} input[id$="-invite-device-name"]`, NAME_B);
  await B.click(`${DIALOG} form button[type=submit]`);
  await B.waitFor('B angemeldet', has(`${DIALOG} .sync-server-ready`), 20000, true);
  await B.fill(`${DIALOG} input[id$="-new-password"]`, NEW_VAULT_PASSWORD);
  await B.fill(`${DIALOG} input[id$="-repeat-password"]`, NEW_VAULT_PASSWORD);
  await B.click(`${DIALOG} form button[type=submit]`);
  await B.waitFor('Vault bei B offen (alle Verbindungen sichtbar)', `!${has(`${DIALOG}[open]`)} && ['web-01', 'web-02', 'web-03', 'db-01'].every(name => [...document.querySelectorAll('.vault-tree-row')].some(r => r.textContent.includes(name)))`, 60000, true);
  log('B: Vault geladen, mit dem Server verknüpft');
  if (hexOnly(recovery).length !== 32) throw new Fail('Wiederherstellungscode nicht gelesen');

  // 3. A: six SSH tabs, all connected; the tab ids are the reference for "nothing was reset".
  // The sync dialog was opened from Settings, which are open again behind it and would catch the clicks.
  if (await A.evaluate(has('dialog.settings-dialog[open]'))) await closeSettings(A);
  const names = ['web-01', 'web-01', 'web-02', 'web-02', 'db-01', 'web-03'];
  for (const [index, name] of names.entries()) await openTab(A, name, index + 1);
  await A.waitFor('sechs verbundene Tabs bei A', `${TABS}.filter(b => b.querySelector('.tab-status-connected')).length === 6`, 60000);
  const idsBefore = await A.evaluate(tabIds);
  log('A: sechs SSH-Tabs verbunden');

  // 4. A: fetch interval one minute (Settings → Vault, select of the block "Synchronisierung").
  await openSettings(A, 'Vault');
  const select = 'dialog.settings-dialog select[id$="-sync-interval"]';
  await A.waitFor(`Intervall-Auswahl „${TEXT.intervalLabel}“`, has(select));
  await A.call('eval', `const el = document.querySelector(${JSON.stringify(select)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '1'); el.dispatchEvent(new Event('change', { bubbles: true }));`);
  await A.waitFor('Intervall 1 im Main-Prozess', 'window.desktopApi.syncStatus().then(s => s.intervalMinutes === 1)');
  await closeSettings(A);

  // 5. B: web-02 user (target -> held), web-01 comment only (no marker), web-03 password (changed), db-01 deleted; then a manual sync.
  if (await B.evaluate(has('dialog.settings-dialog[open]'))) await closeSettings(B);
  await openEditor(B, 'web-02');
  await B.fill('input[id$="-username"]', 'demo-neu');
  await saveEditor(B);
  await openEditor(B, 'web-01');
  await editorTab(B, 'Allgemein');
  await labelled(B, 'Kommentar', `nur Kommentar ${RUN}`);
  await saveEditor(B);
  await openEditor(B, 'web-03');
  await B.fill('input[id$="-password"]', 'synthetic-demo-changed');
  await saveEditor(B);
  await showAll(B);
  await B.rclick(row('db-01'));
  await B.menuItem('Bearbeiten');
  await B.waitFor('Editor db-01', has('section.node-editor .editor-action-bar .danger-button'));
  await B.click('section.node-editor .editor-action-bar .danger-button');
  await B.click('dialog.compact-confirm[open] .primary-button, dialog.compact-confirm[open] .danger-button');
  await B.waitFor('db-01 bei B entfernt', `![...document.querySelectorAll('.vault-tree-row')].some(r => r.textContent.includes('db-01'))`);
  await openDialog(B);
  await connect(B, url, 'auto');
  await B.waitFor('B hat hochgeladen (synchronisiert)', `${dialogText}.includes(${JSON.stringify(TEXT.synced)})`, 40000, true);
  await B.clickButton(TEXT.close);
  log('B: web-02 (Benutzer), web-01 (Kommentar), web-03 (Passwort) geändert, db-01 gelöscht, hochgeladen');

  // 6. A applies the changes by itself (interval one minute): nothing closes, the markers show up.
  await A.waitFor('Marker nach dem automatischen Abgleich bei A (Intervall 1 min)', `${markersOf('web-02', TEXT.tabHeld)} === 2 && ${markersOf('db-01', TEXT.tabRemoved)} === 1 && ${markersOf('web-03', TEXT.tabChanged)} === 1`, 120000);
  const noticeSeen = await A.evaluate(`document.body.textContent.includes(${JSON.stringify(TEXT.changedNotice)})`);
  log(noticeSeen ? 'A: Hinweis „3 Verbindungen wurden durch den Abgleich geändert“ sichtbar' : 'A: Hinweis zur Änderung nicht mehr sichtbar (verschwindet von selbst)');
  if (await A.evaluate(`${TABS}.length`) !== 6) throw new Fail('A: der Tab-Zähler ist nicht mehr 6');
  if (await A.evaluate(tabIds) !== idsBefore) throw new Fail('A: Tab-IDs haben sich geändert (Tabs wurden zurückgesetzt)');
  if (await A.evaluate(`${TABS}.filter(b => b.querySelector('.tab-status-connected')).length`) !== 6) throw new Fail('A: nicht mehr alle sechs Tabs sind verbunden');
  if (await A.evaluate(`${tabsOf('web-01')}.some(b => b.querySelector('.tab-changed'))`)) throw new Fail('A: web-01 (nur Kommentar geändert) trägt einen Marker');
  if (await A.evaluate(`${TABS}.filter(b => b.querySelector('.tab-changed')).length`) !== 4) throw new Fail('A: erwartet genau vier Marker (web-02 x2, db-01, web-03)');
  log('A: Tab-Zähler 6, keine neuen Tab-IDs, alle Sitzungen verbunden, Marker an web-02 x2 (Freigabe nötig), db-01 (gelöscht), web-03 (geändert), keiner an web-01');

  // 7. web-03: the bar with the reconnect button (screenshot); web-02: release hint without a button; the tree refuses "Verbinden".
  await A.click(`.terminal-tab:not([data-fixed]):has(.tab-changed[aria-label=${JSON.stringify(TEXT.tabChanged)}])`);
  await A.waitFor('Leiste „Verbindung wurde geändert – neu verbinden“ mit Knopf', `[...document.querySelectorAll('.connect-changed')].some(bar => bar.textContent.includes(${JSON.stringify(TEXT.changedTitle)}) && [...bar.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(TEXT.reconnect)}))`);
  shots.push(await A.shot('sync-keep-sessions'));
  await A.click(`.terminal-tab:not([data-fixed]):has(.tab-changed[aria-label=${JSON.stringify(TEXT.tabHeld)}]) >> nth=0`);
  await A.waitFor('Freigabe-Hinweis ohne Knopf', `[...document.querySelectorAll('.connect-changed')].some(bar => bar.textContent.includes(${JSON.stringify(TEXT.heldTitle)}) && bar.querySelectorAll('button').length === 0)`);
  await showAll(A);
  await A.click(row('web-02'));
  await A.key('Enter');
  await A.waitFor('Hinweis „Verbindung deaktiviert“', `document.body.textContent.includes(${JSON.stringify(TEXT.disabledTitle)})`);
  if (await A.evaluate(`${TABS}.length`) !== 6) throw new Fail('A: „Verbinden“ an der deaktivierten Verbindung hat einen Tab geöffnet');
  log('A: Freigabe-Hinweis ohne Knopf, „Verbinden“ an web-02 liefert „Verbindung deaktiviert“');

  // 8. "Neu verbinden" at web-03 clears the marker (the fake accepts only the old password, so the new connection may fail on its own).
  await A.click(`.terminal-tab:not([data-fixed]):has(.tab-changed[aria-label=${JSON.stringify(TEXT.tabChanged)}])`);
  await A.call('eval', `const bar = [...document.querySelectorAll('.connect-changed')].find(b => b.textContent.includes(${JSON.stringify(TEXT.changedTitle)})); [...bar.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(TEXT.reconnect)}).click();`);
  await A.waitFor('Marker an web-03 nach „Neu verbinden“ weg', `${markersOf('web-03', TEXT.tabChanged)} === 0`);
  if (await A.evaluate(`${TABS}.length`) !== 6) throw new Fail('A: „Neu verbinden“ hat die Tab-Zahl geändert');
  log('A: „Neu verbinden“ löscht den Marker an web-03, Tab-Zähler weiter 6');

  for (const side of [A, B]) {
    const messages = await side.call('console');
    const violation = messages.find(message => message.text.includes('Content Security Policy'));
    if (violation) throw new Fail(`${side.label}: CSP-Meldung in der Konsole: ${violation.text}`);
  }
  log('A und B: keine CSP-Meldung');
}

async function cleanup() {
  for (const side of [A, B]) {
    try { await side.call('eval', `[...document.querySelectorAll('${DIALOG} button')].find(b => b.textContent.trim() === ${JSON.stringify(TEXT.close)})?.click()`); } catch { /* driver gone */ }
  }
}

// The server: fresh temp directory (0700), port 0, own namespace, synthetic account only.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shellherd-sync-keep-'));
let service;
let code = 0;
try {
  service = await createSyncServer({ directory: path.join(directory, 'server'), serverId: randomBytes(32).toString('hex'), namespace: 'sync-keep', account: await createAccount(USER, PASSWORD) });
  await run(await service.listen(0));
  log(`OK. Screenshots:\n${shots.join('\n')}`);
} catch (error) {
  code = error instanceof Fail ? error.code : 1;
  console.error(`FEHLER: ${error.message}`);
  if (shots.length) console.error(`Screenshots bis dahin:\n${shots.join('\n')}`);
  if (code === 1) for (const side of [A, B]) { try { console.error(`${side.label} Fehlerbild: ${await side.shot(`sync-keep-failed-${side.label.toLowerCase()}`)}`); } catch { /* driver gone */ } }
} finally {
  if (code !== 2 && code !== 4) await cleanup();
  await service?.close().catch(() => {});
  fs.rmSync(directory, { recursive: true, force: true });
}
process.exit(code);
