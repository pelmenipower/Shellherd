// Scenario script: takes the component screenshots (SFTP, containers, Kubernetes, settings, AI assistant, lock screen, secondary-window lock, login commands, welcome tab, import sources, update hint) through the running driver.
// Usage: node .claude/skills/run-app/screens.mjs [sftp|containers|kubernetes|kube-forward|kube-logs|container-logs|kube-ai|kube-links|kube-direct|settings|assistant|masking|lock|lock-secondary|login-commands|welcome|auth-prompt|jump-form|editor-tabs|folder-appearance|forwards|file-drop|files-entry|container-shell-tab|terminal-search|terminal-link|terminal-link-osc8|settings-terminal|files-cwd|views|close-view|workspaces|tree-actions|tab-activity|broadcast|import|update|recent|theme-light|vault-path|host-keys|hello …] [--readme]   (no argument = all)
// --readme copies sftp, containers, kubernetes, settings and assistant to docs/images/screenshot-<name>.png
// Needs the driver, the test server (`npm run drive:sshd`) and the unlocked demo vault (`demo-setup.mjs`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { AI_REQUEST_LOG, DEMO_KEPT, DEMO_SECRETS } from './ai-fake.mjs';
import { KUBE_REQUEST_LOG } from './kube-fake.mjs';
import { ARGO_HOST, HARBOR_DIGEST, HARBOR_HOST, KUBE_SECRETS } from './kube-fixtures.mjs';

const PORT = Number(process.env.DRIVER_PORT ?? 9333);
const RUN_DIR = process.env.SHELLHERD_RUN_DIR ?? path.join(os.tmpdir(), 'shellherd-run');
const SHOTS = process.env.SCREENSHOT_DIR ?? path.join(RUN_DIR, 'shots');
const REPO = path.resolve(import.meta.dirname, '../../..');
const README_SHOTS = new Set(['sftp', 'containers', 'kubernetes', 'settings', 'assistant']);

async function call(route, body, query = '') {
  const response = await fetch(`http://127.0.0.1:${PORT}/${route}${query}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'x-driver-token': fs.readFileSync(path.join(RUN_DIR, 'token'), 'utf8') } });
  const text = await response.text();
  if (!response.ok) throw new Error(`/${route}: ${text}`);
  return JSON.parse(text);
}
const click = selector => call('click', selector);
const rclick = selector => call('rclick', selector);
const fill = (selector, value) => call('fill', `${selector}\n${value}`);
const key = name => call('key', undefined, `?k=${encodeURIComponent(name)}`);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Menu entries carry hints in child spans, so they are matched by their leading text.
const menuItem = label => call('eval', `const item = [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.trim().startsWith(${JSON.stringify(label)}) && !i.disabled);
  if (!item) throw new Error('Menüeintrag fehlt: ' + ${JSON.stringify(label)}); item.click();`);
const evaluate = expression => call('eval', `return (${expression})`);
// Layout menu buttons carry no role; matched by their full text.
const menuButton = label => call('eval', `const item = [...document.querySelectorAll('.pane-layout-menu button')].find(b => b.textContent.trim() === ${JSON.stringify(label)});
  if (!item) throw new Error('Menüknopf fehlt: ' + ${JSON.stringify(label)}); item.click();`);

// Polls a renderer expression until it is truthy; the failure names the step, not just "timeout".
async function waitFor(step, expression, { timeout = 20000, every = 250 } = {}) {
  for (const end = Date.now() + timeout; ; await pause(every)) {
    if (await call('eval', `return !!(${expression})`)) return;
    if (Date.now() >= end) throw new Error(`${step} (Timeout nach ${timeout / 1000} s)`);
  }
}
// The settings dialog has tabs and remembers the last one: every scene picks its own tab right after the dialog opens.
async function settingsTab(label) {
  await click(`dialog.settings-dialog [role="tab"]:has-text(${JSON.stringify(label)})`);
  await waitFor(`Einstellungs-Tab ${label}`, `[...document.querySelectorAll('dialog.settings-dialog [role="tab"]')].some(t => t.textContent.trim() === ${JSON.stringify(label)} && t.getAttribute('aria-selected') === 'true')`);
}
// The connection editor has tabs and remembers the last one: steps pick their tab explicitly.
async function editorTab(label) {
  await click(`section.node-editor [role="tab"]:text-is(${JSON.stringify(label)})`);
  await waitFor(`Editor-Tab ${label}`, `[...document.querySelectorAll('section.node-editor [role="tab"]')].some(t => t.textContent.trim() === ${JSON.stringify(label)} && t.getAttribute('aria-selected') === 'true')`);
}
const count = selector => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
// The path comes from the driver; README images never show the real local container tree.
// keepStatus: the update badge lives in the status bar, so those shots keep it (the vault path is a temp path).
const shot = async (name, keepStatus = false) => {
  if (readme && README_SHOTS.has(name) && await evaluate(`!!document.querySelector('.local-containers')`))
    throw new Error('„Dieser Computer“ (lokale Container) in der Seitenleiste – kein README-Bild');
  shots.push(await call('ss', undefined, `?name=${name}${keepStatus ? '' : '&crop=status'}`));
};

// Content protection of every visible window, read in the main process (one flag per window, main window first).
const contentProtection = () => call('main', 'return electron.BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.isVisible()).map(w => w.isContentProtected());');

// Hovers the first occurrence of `link` in the visible terminal. xterm caches the link answer per row, so the mouse first
// rests on the bottom row (empty in these scenes); a move straight from the typed line would reuse the empty answer.
async function hoverLink(link) {
  const corner = await evaluate(`(() => { const r = document.querySelector('.terminal-panel:not([hidden]) .xterm-screen').getBoundingClientRect(); return { x: r.left + 5, y: r.bottom - 5 }; })()`);
  await call('move', undefined, `?x=${corner.x}&y=${corner.y}`);
  const point = await call('eval', `const rows = document.querySelector('.terminal-panel:not([hidden]) .xterm-rows');
  const walker = document.createTreeWalker(rows, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.textContent.indexOf(${JSON.stringify(link)});
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at); range.setEnd(node, Math.min(node.textContent.length, at + ${link.length}));
    const box = range.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }
  throw new Error('Link nicht im Terminal gefunden');`);
  await call('move', undefined, `?x=${point.x}&y=${point.y}`);
}

// Closes open dialogs and every terminal tab (confirming the close dialog if one appears) so each block starts from the same state.
// Regression: xterm's helper textarea was 64 px high (global textarea rule) and scrolled the clipped host,
// hiding the top rows under the search bar. The first row must start below the bar and the textarea stay one row high.
async function rowsBelowSearchBar(scope, label) {
  const geometry = await evaluate(`(() => { const root = document.querySelector(${JSON.stringify(scope)});
    const bar = root.querySelector('.terminal-search')?.getBoundingClientRect(); const row = root.querySelector('.xterm-rows > div')?.getBoundingClientRect();
    const area = root.querySelector('.xterm-helper-textarea')?.getBoundingClientRect();
    return { bar: bar ? Math.round(bar.bottom) : null, row: row ? Math.round(row.top) : null, rowHeight: row ? Math.round(row.height) : 0, area: area ? Math.round(area.height) : 0 }; })()`);
  if (geometry.bar === null || geometry.row === null) throw new Error(`${label}: Suchleiste oder Zeilen fehlen ${JSON.stringify(geometry)}`);
  if (geometry.row < geometry.bar - 1) throw new Error(`${label}: erste Zeile liegt unter der Suchleiste ${JSON.stringify(geometry)}`);
  if (geometry.area > geometry.rowHeight * 2) throw new Error(`${label}: Hilfs-Textarea zu hoch ${JSON.stringify(geometry)}`);
}

async function closeTabs() {
  // demo-setup may leave the settings dialog open; it would intercept every click.
  if (await evaluate(`!!document.querySelector('dialog[open]')`)) { await key('Escape'); await pause(300); }
  // The assistant panel persists between runs and would squeeze every other view; the assistant block reopens it.
  if (await evaluate(`document.querySelector('.assistant-toggle')?.getAttribute('aria-pressed') === 'true'`)) { await click('.assistant-toggle'); await pause(300); }
  for (const end = Date.now() + 10000; await evaluate(count('.terminal-tab-close')) > 0; await pause(250)) {
    if (Date.now() > end) throw new Error('Tabs lassen sich nicht schließen (Timeout nach 10 s)');
    if (await evaluate(`!!document.querySelector('dialog.compact-confirm[open]')`)) {
      await click('dialog.compact-confirm[open] .primary-button, dialog.compact-confirm[open] .danger-button');
    } else await click('.terminal-tab-close');
  }
}

// Log search helpers (kube-logs, container-logs): the bar status, the auto-scroll checkbox and the main-process clipboard.
const DOCKER_LOG_HEAD = 60; // initial lines of the docker-logs fake in sshd.mjs
const SEARCH_STATUS = '.terminal-search-status';
// @xterm/addon-search 0.16 never sets `xterm-find-active-result-decoration` (it passes `false` to its own style callback), so the
// active match is the decoration with the inline `outline` (activeMatchBorder); plain matches get no border.
const ACTIVE_DECORATION = '.xterm-find-result-decoration[style*="outline"]';
const followChecked = () => evaluate(`document.querySelector('.kube-dock-follow input').checked`);
// Copy-on-select goes through the 'clipboard:write-text' handler in main. It is recorded there and never forwarded, so a regression
// cannot overwrite the real clipboard (it is not writable under Wayland without focus anyway), and the check does not depend on it.
const spyClipboard = () => call('main', `const h = electron.ipcMain._invokeHandlers; const orig = h?.get('clipboard:write-text'); if (!orig) return false;
  globalThis.__clipWrites = []; globalThis.__clipRestore = () => h.set('clipboard:write-text', orig);
  h.set('clipboard:write-text', async (event, text) => { globalThis.__clipWrites.push(String(text)); });
  return true;`);
const clipboardWrites = () => call('main', `return globalThis.__clipWrites ?? null;`);
const unspyClipboard = () => call('main', `globalThis.__clipRestore?.(); globalThis.__clipRestore = undefined; return true;`);
// "x von n" status of the search bar; returns { index, total } or throws with the text seen.
async function searchCount(step) {
  const text = await evaluate(`document.querySelector('${SEARCH_STATUS}')?.textContent ?? ''`);
  const match = /^(\d+) von ([\d.]+)$/.exec(text.trim());
  if (!match) throw new Error(`${step}: Zähler „x von n“ erwartet, gefunden: „${text}“`);
  return { index: Number(match[1]), total: Number(match[2].replaceAll('.', '')) };
}
// First visible row of the dock terminal: it must stay put while auto-scroll is off (xterm 6 scrolls without a native viewport offset).
const dockView = () => evaluate(`document.querySelector('.kube-dock-terminal .xterm-rows > div')?.textContent ?? ''`);
// Real wheel input at the centre of the dock terminal; positive deltaY scrolls up. A synthetic DOM WheelEvent does not move xterm's scrollbar.
const wheelUp = async () => {
  const at = await evaluate(`(() => { const r = document.querySelector('.kube-dock-terminal .xterm-screen').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  await call('main', `electron.BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'mouseWheel', x: ${at.x}, y: ${at.y}, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true }); return true;`);
};
// "#n" of the last non-empty visible row (the docker-logs fake numbers its lines).
const lastRowNumber = () => evaluate(`(() => { const rows = [...document.querySelectorAll('.kube-dock-terminal .xterm-rows > div')].map(r => r.textContent.trim()).filter(Boolean); return Number(/#(\\d+)\\s*$/.exec(rows.at(-1) ?? '')?.[1] ?? -1); })()`);

// True when the path lies in the user's home directory (its names then show the Windows user name).
const insideHome = p => { const rel = path.relative(os.homedir(), p); return !rel.startsWith('..') && !path.isAbsolute(rel); };

// Local pane target: a synthetic folder whose path shows no user name (outside the home directory), else the block fails.
function localTarget() {
  const candidates = [path.join(RUN_DIR, 'local'), process.env.PUBLIC && path.join(process.env.PUBLIC, 'shellherd-demo-local')].filter(Boolean);
  const dir = candidates.find(p => !insideHome(p));
  if (!dir) throw new Error('Kein Ort für die lokale Spalte ohne Benutzernamen: SHELLHERD_RUN_DIR außerhalb des Benutzerordners setzen (z. B. C:\\shellherd-run).');
  fs.mkdirSync(dir, { recursive: true });
  // Leftover of an aborted run; auto-upload would otherwise upload it.
  fs.rmSync(path.join(dir, 'big.bin'), { force: true });
  fs.writeFileSync(path.join(dir, 'readme.txt'), 'Demo files\nfor the local pane\n');
  fs.writeFileSync(path.join(dir, 'deploy.sh'), '#!/bin/sh\necho deploy\n');
  fs.writeFileSync(path.join(dir, 'notes.md'), '# Notes\n\n- synthetic\n- demo\n');
  return { target: dir, segment: path.basename(dir) };
}

// Import and update scenes: sources from import-fixtures.mjs (the driver writes them to RUN_DIR/import).
const IMPORT_DIR = path.join(RUN_DIR, 'import');
const VAULT_FILE = path.join(RUN_DIR, 'profile', 'demo.term');
const SETTINGS_FILE = path.join(RUN_DIR, 'profile', 'Shellherd', 'settings.json');
const UPDATE_FLAG = path.join(RUN_DIR, 'update-available');
const UPDATE_LAUNCH_LOG = path.join(RUN_DIR, 'update-launch.json');
// Replaces the native open dialog in the main process; the driver's stub answers with the demo vault.
const setOpenDialog = file => call('main', `electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(file)}] });`);
// Opens the import menu entry by its leading text and waits until the dialog shows its preview or error.
async function openImport(menuLabel, step) {
  await click('button:text-is("Neu")');
  await menuItem(menuLabel);
  await waitFor(`Import-Dialog ${step}`, `document.querySelector('dialog.import-dialog[open] .import-list, dialog.import-dialog[open] .field-error')`);
  await pause(300);
}
// Cancel button of the import dialog (form actions, not the close button of the error state, which has the same class).
const cancelImport = async () => {
  await click('dialog.import-dialog[open] .form-actions .secondary-button');
  await waitFor('Import-Dialog geschlossen', `!document.querySelector('dialog.import-dialog[open]')`);
};
// Earlier runs leave their import folder behind; its candidates would then all be duplicates and nothing is left to import.
// Best effort: the import is already done, so a failed cleanup only warns and the block stays green.
async function removeImportFolder(name) {
  const present = `[...document.querySelectorAll('.vault-tree-row')].some(r => r.textContent.includes(${JSON.stringify(name)}))`;
  if (!await evaluate(present)) return;
  try {
    // A plain click only selects the row; the folder editor opens through the context menu entry "Bearbeiten".
    await rclick(`.vault-tree-row >> text=${name} >> nth=0`);
    await menuItem('Bearbeiten');
    await waitFor(`Ordner-Editor ${name}`, `document.querySelector('section.node-editor .editor-action-bar .danger-button')`);
    await click('section.node-editor .editor-action-bar .danger-button');
    await click('dialog.compact-confirm[open] .primary-button, dialog.compact-confirm[open] .danger-button');
    await waitFor(`Ordner ${name} entfernt`, `!${present}`);
  } catch (error) {
    console.warn(`Warnung: Aufräumen von ${name} fehlgeschlagen (${error.message}). Der Importordner bleibt im Baum.`);
  }
}

const shots = [];
// The web-01 tab (not the fixed welcome tab) is connected; proves a session is alive.
const connectedTab = `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].some(b => b.querySelector('.tab-name')?.textContent === 'web-01' && b.querySelector('.tab-status-connected'))`;
// Sidebar row by name: the tab bar shows the same name, so the row is named explicitly.
const web01 = '.vault-tree-row >> text=web-01 >> nth=0';
// Connected web-01 tabs; duplicates are labelled "web-01 (1)", so the name is matched by prefix.
const web01Connected = `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].filter(b => /^web-01/.test(b.querySelector('.tab-name')?.textContent ?? '') && b.querySelector('.tab-status-connected')).length`;

// Tree helpers of the file view entry scenes: a host's <li> (own row only), its expand chevron and the first child entry.
const hostItem = name => `[...document.querySelectorAll('.vault-tree li')].find(li => li.querySelector(':scope > .vault-tree-row .tree-node-text')?.textContent.trim() === ${JSON.stringify(name)})`;
const hostChevron = name => `${hostItem(name)}?.querySelector(':scope > .vault-tree-row .tree-toggle')`;
const filesEntryOf = name => `${hostItem(name)}?.querySelector(':scope > .container-children-wrap > .container-children > li:first-child')`;
const filesEntryText = name => `(${filesEntryOf(name)}?.textContent ?? '').trim()`;
// Tabs by exact name; connected = status dot of the connected state.
const tabNamed = name => `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].filter(b => b.querySelector('.tab-name')?.textContent === ${JSON.stringify(name)})`;
const tabConnected = name => `${tabNamed(name)}.some(b => b.querySelector('.tab-status-connected'))`;
const tabActive = name => `${tabNamed(name)}.some(b => b.getAttribute('aria-selected') === 'true')`;
// Expands a host only when it is collapsed and records it, so the scene can collapse it again.
async function expandHost(name, opened) {
  await waitFor(`Chevron ${name}`, `!!${hostChevron(name)}`);
  if (await evaluate(`${hostChevron(name)}.getAttribute('aria-expanded') === 'false'`)) {
    await evaluate(`${hostChevron(name)}.click()`);
    opened.push(name);
  }
  await waitFor(`Dateiansicht-Eintrag unter ${name}`, `${filesEntryText(name)} === 'SFTP'`);
}
const collapseHosts = async opened => {
  for (const name of opened) {
    if (await evaluate(`${hostChevron(name)}?.getAttribute('aria-expanded') === 'true'`)) await evaluate(`${hostChevron(name)}.click()`);
  }
};
const blocks = {
  async sftp() {
    const { target, segment } = localTarget();
    await click('text=files-01 >> nth=0');
    await key('Enter');
    await waitFor('SFTP-Liste', `${count('.file-pane-remote [role=row][data-name]')} >= 5 && document.querySelector('.file-pane-remote nav[aria-label="Pfad"]')?.textContent.includes('demo')`);
    // Double click on the nav itself (not on a segment button) switches the path bar to an input.
    await evaluate(`document.querySelector('.file-pane-local nav[aria-label="Pfad"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await fill('.file-pane-local input[aria-label="Pfad"]', target);
    await key('Enter');
    await waitFor('lokale Spalte', `document.querySelector('.file-pane-local nav[aria-label="Pfad"]')?.textContent.includes(${JSON.stringify(segment)})`);
    // The demo vault survives runs, so a leftover binding (aborted run) is removed first and the block ends by removing its own.
    const removeBinding = async () => {
      await evaluate(`[...document.querySelectorAll('.file-sync-list .transfer-job button')].find(b => b.textContent.trim() === 'Entfernen')?.click()`);
      await waitFor('Bindung entfernen', `!document.querySelector('.file-sync-list .transfer-job')`);
    };
    if (await evaluate(`!!document.querySelector('.file-sync-list .transfer-job')`)) await removeBinding();
    await pause(300);
    await shot('sftp');
    // Type-to-jump: a click on a fixed row focuses the list, then "n" must land on notes.md.
    await click('.file-pane-remote [role=row][data-name="backups"]');
    await key('n');
    await waitFor('Typeahead', `!!document.querySelector('.file-pane-remote .file-row.is-cursor[data-name="notes.md"]')`);
    await shot('sftp-typeahead');
    // Go-to field, hidden files and filter (server pane only). The menu entry decides what a click does, so a leftover switch from an aborted run is fixed too.
    const setServerHidden = async label => {
      await click('.file-pane-remote button[aria-haspopup="menu"]');
      if (await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(i => i.textContent.trim().startsWith(${JSON.stringify(label)}))`)) await menuItem(label);
      else await key('Escape');
    };
    try {
      // Go-to field: a missing folder keeps the field open with the error.
      await click('.file-pane-remote [role=row][data-name="backups"]');
      await key('Control+l');
      await fill('.file-pane-remote input[aria-label="Pfad"]', '/etc/nginx/fehlt');
      await key('Enter');
      await waitFor('Fehler am Pfadfeld', `!!document.querySelector('.file-pane-remote .file-path .field-error')`);
      await pause(300);
      await shot('sftp-goto');
      // Relative path, then "~" back to the home folder.
      await fill('.file-pane-remote input[aria-label="Pfad"]', 'www');
      await key('Enter');
      await waitFor('Ordner www', `document.querySelector('.file-pane-remote nav[aria-label="Pfad"]')?.textContent.includes('www')`);
      await key('Control+l');
      await fill('.file-pane-remote input[aria-label="Pfad"]', '~');
      await key('Enter');
      await waitFor('Basisordner mit notes.md', `!!document.querySelector('.file-pane-remote [role=row][data-name="notes.md"]')`);
      // Hidden files off: dot names gone, footer counts them.
      await setServerHidden('Versteckte Dateien ausblenden');
      await waitFor('ausgeblendete Dateien', `${count('.file-pane-remote [role=row][data-name=".bashrc"]')} === 0 && (document.querySelector('.file-pane-remote .file-pane-footer')?.textContent ?? '').includes('ausgeblendet')`);
      await pause(300);
      await shot('sftp-hidden');
      // Filter "ba": only backups stays; .bashrc is hidden; the hidden count depends on what earlier runs uploaded.
      await click('.file-pane-remote [role=row][data-name="backups"]');
      await key('Control+f');
      await fill('.file-pane-remote .file-filter input', 'ba');
      await waitFor('Filter ba', `${count('.file-pane-remote [role=row][data-name]')} === 1 && (document.querySelector('.file-pane-remote .file-pane-footer')?.textContent ?? '').includes(' ausgeblendet')`);
      await pause(300);
      await shot('sftp-filter');
    } finally {
      // Back to the old state: no filter, hidden files shown (the demo profile keeps localStorage).
      if (await evaluate(`${count('.file-pane-remote .file-filter input')} > 0`)) { await click('.file-pane-remote .file-filter input'); await key('Escape'); }
      await setServerHidden('Versteckte Dateien anzeigen');
    }
    // Transfer rate, cancel, resume, verify: a large random upload (random, so the content comparison means something); the rate vanishes at the end, so shots follow their wait at once.
    const queue = '.transfer-queue:not(.file-sync-list):not(.edit-list)';
    const bigLocal = path.join(target, 'big.bin');
    const bigServer = path.join(RUN_DIR, 'sftp', 'home', 'demo', 'big.bin');
    const rate = `/\\d\\s?[KMG]B\\/s/.test(document.querySelector('${queue}')?.innerText ?? '')`;
    const logRate = async () => console.log(`Rate: ${await evaluate(`(document.querySelector('${queue}')?.innerText.match(/\\d[\\d,.]*\\s?[KMG]B\\/s/) ?? [''])[0]`)}`);
    // Buttons of the big.bin job row, matched by their text.
    const jobButton = (label, row = '.transfer-job') => `[...document.querySelectorAll('${queue} ${row}')].filter(j => j.textContent.includes('big.bin')).flatMap(j => [...j.querySelectorAll('button')]).find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`;
    const sha256 = file => new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      fs.createReadStream(file).on('data', chunk => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
    });
    try {
      // 512 MiB; if the window for the cancel gets too tight, use 1 GiB.
      fs.writeFileSync(bigLocal, randomBytes(512 * 1024 * 1024));
      // The local pane has no watcher: refresh before the row exists.
      await click('.file-pane-local button[aria-label="Aktualisieren"]');
      await waitFor('große Datei lokal', `!!document.querySelector('.file-pane-local [role=row][data-name="big.bin"]')`);
      await click('.file-pane-local [role=row][data-name="big.bin"]');
      await click('.file-pane-local .file-pane-actions button:first-child');
      await waitFor('Rate', rate, { timeout: 60000, every: 100 });
      await logRate();
      await waitFor('Abbrechen-Knopf', jobButton('Abbrechen'), { timeout: 5000, every: 50 });
      await evaluate(`${jobButton('Abbrechen')}.click()`);
      await waitFor('Fortsetzen und Teildatei verwerfen', `${jobButton('Fortsetzen')} && ${jobButton('Teildatei verwerfen')}`);
      await pause(300);
      await shot('sftp-transfer-canceled');
      await evaluate(`${jobButton('Fortsetzen')}.click()`);
      await waitFor('fortgesetzt', `document.querySelector('${queue}')?.innerText.includes('fortgesetzt ab') && ${rate}`, { timeout: 60000, every: 100 });
      await logRate();
      await shot('sftp-transfer');
      await waitFor('Upload fertig', `!!${jobButton('Prüfen', '.transfer-job.is-done')}`, { timeout: 300000 });
      const [local, server] = await Promise.all([sha256(bigLocal), sha256(bigServer)]);
      if (local !== server) throw new Error(`SHA-256 weicht ab: lokal ${local}, Server ${server}`);
      await evaluate(`${jobButton('Prüfen', '.transfer-job.is-done')}.click()`);
      await waitFor('Prüfsumme', `[...document.querySelectorAll('${queue} .transfer-job.is-done')].some(j => j.textContent.includes('big.bin') && j.textContent.includes('Prüfsumme stimmt'))`, { timeout: 120000 });
      await shot('sftp-transfer-verified');
    } finally {
      // Only our own test file, no recursion.
      for (const file of [bigLocal, bigServer, `${bigServer}.part`]) fs.rmSync(file, { force: true });
    }
    await click('.file-pane-local button[aria-label="Aktualisieren"]');
    await click('.file-pane-remote button[aria-label="Aktualisieren"]');
    await waitFor('große Datei entfernt', `!document.querySelector('[role=row][data-name="big.bin"]')`);
    await click(`${queue} header button`);
    // Gear menu in the local pane header: binds the folder shown there.
    await click('.file-pane-local button[aria-haspopup="menu"]');
    await menuItem('Auto-Upload');
    await waitFor('Auto-Upload-Dialog', `document.querySelector('dialog.file-sync-dialog[open]')`);
    await pause(300);
    await shot('sftp-auto-upload-dialog');
    // BusyButton carries hidden placeholder labels, so match by class: the dialog has one primary button.
    await click('dialog.file-sync-dialog[open] .primary-button');
    await waitFor('Zeile Überwacht', `[...document.querySelectorAll('.file-sync-list .transfer-job')].some(j => j.textContent.includes('Überwacht'))`);
    // The server column refreshes throttled after uploads; show the uploaded file.
    await waitFor('hochgeladene Datei', `!!document.querySelector('.file-pane-remote [role=row][data-name="readme.txt"]')`);
    await pause(300);
    await shot('sftp-auto-upload');
    await removeBinding();
  },
  async containers() {
    await rclick('text=web-01 >> nth=0');
    await menuItem('Container-Ansicht öffnen');
    await waitFor('Container-Tabelle', `${count('.kube-table tbody tr')} >= 6`);
    await pause(300);
    await shot('containers');
    // Regression: the embedded log terminal must follow the dock height (it kept its first 24 rows before).
    await click('.kube-table tbody tr >> nth=0');
    await call('eval', `[...document.querySelectorAll('.kube-dock-tab')].find(b => b.textContent.trim().startsWith('Logs')).click()`);
    await waitFor('Log-Terminal', `!!document.querySelector('.kube-dock-terminal .xterm-screen')`);
    await pause(500);
    const height = selector => evaluate(`Math.round(document.querySelector('${selector}').getBoundingClientRect().height)`);
    const before = await height('.kube-dock-terminal .terminal-container');
    await call('eval', `const h = document.querySelector('.kube-dock-handle'); const r = h.getBoundingClientRect(); const x = r.left + 50, y = r.top + 3;
      h.setPointerCapture = () => {}; h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 1 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y - 200, pointerId: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y - 200, pointerId: 1 }));`);
    await pause(500);
    const after = await height('.kube-dock-terminal .terminal-container');
    const panel = await height('.kube-dock-terminal .terminal-panel');
    if (!(after >= before + 150 && after <= panel)) throw new Error(`Log-Terminal folgt der Dock-Höhe nicht: vorher ${before}, nachher ${after}, Panel ${panel}`);
  },
  // docker logs of `api` in the dock (sshd.mjs fake: 60 lines, then one per second): search, auto-scroll checkbox, copy-on-select.
  async 'container-logs'() {
    const search = '.terminal-search input';
    const option = label => `.terminal-search-option[aria-label="${label}"]`;
    const setTheme = setting => call('eval', `await window.desktopApi.setTheme('${setting}'); return true;`);
    await rclick('text=web-01 >> nth=0');
    await menuItem('Container-Ansicht öffnen');
    await waitFor('Container-Tabelle', `${count('.kube-table tbody tr')} >= 6`);
    await click('.kube-table tbody tr >> nth=0');
    await waitFor('Zeile api', `document.querySelector('.kube-dock-hint')?.textContent.trim() === 'api'`);
    await key('l');
    await waitFor('Log-Terminal mit Zeilen', `(document.querySelector('.kube-dock-terminal .xterm-rows')?.textContent ?? '').includes('GET')`);
    await waitFor('Häkchen an', `document.querySelector('.kube-dock-follow input')?.checked === true`);
    if (!await spyClipboard()) throw new Error('clipboard:write-text im Main-Prozess nicht erfassbar');
    try {
      // Positive control: a write through the same channel is recorded, so "no write" below means something.
      await evaluate(`window.desktopApi.writeClipboardText('probe')`);
      if (JSON.stringify(await clipboardWrites()) !== '["probe"]') throw new Error('Zwischenablage-Beobachter erfasst Schreibzugriffe nicht');
      await call('main', `globalThis.__clipWrites.length = 0; return true;`);
      await click('.kube-dock-terminal .xterm-helper-textarea');
      await key('Control+F');
      await waitFor('Suchfeld fokussiert', `document.activeElement?.matches('${search}')`);
      await call('type', 'ERROR');
      await waitFor('Zähler und Decorations', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ') && !!document.querySelector('${ACTIVE_DECORATION}')`);
      const found = await searchCount('Container');
      if (found.index !== 1 || found.total < 6) throw new Error(`Container: Zähler ${found.index} von ${found.total}, erwartet 1 von ≥ 6`);
      if (await followChecked()) throw new Error('Container: Häkchen nach dem Sprung noch an');
      // Held view: the first row and the scroll offset stay while new lines arrive.
      const held = await dockView();
      await pause(2500);
      const still = await dockView();
      if (still !== held) throw new Error(`Container: Ansicht bewegt sich bei ausgeschaltetem Häkchen: „${held}“ → „${still}“`);
      // Regex: a valid pattern counts, an invalid one marks the input and names the error.
      await click(option('Regulärer Ausdruck'));
      await fill(search, 'ERR(OR|)');
      await waitFor('Regex-Zähler', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ')`);
      await fill(search, 'ERR(');
      await waitFor('ungültiger Regex', `document.querySelector('${search}')?.getAttribute('aria-invalid') === 'true' && document.querySelector('${SEARCH_STATUS}')?.textContent.includes('Ungültiger')`);
      await fill(search, 'ERROR');
      await waitFor('gültig wieder', `!document.querySelector('${search}')?.hasAttribute('aria-invalid') && document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ')`);
      // On: jump to the end and follow the newest line.
      await click('.kube-dock-follow input');
      await waitFor('Häkchen an', `document.querySelector('.kube-dock-follow input').checked`);
      await waitFor('Ansicht am Ende', `(() => { const rows = [...document.querySelectorAll('.kube-dock-terminal .xterm-rows > div')].map(r => r.textContent.trim()).filter(Boolean); return Number(/#(\\d+)\\s*$/.exec(rows.at(-1) ?? '')?.[1] ?? -1) >= ${DOCKER_LOG_HEAD - 1}; })()`, { timeout: 5000 });
      const newest = await lastRowNumber();
      await waitFor('neuere Zeile unten', `(() => { const rows = [...document.querySelectorAll('.kube-dock-terminal .xterm-rows > div')].map(r => r.textContent.trim()).filter(Boolean); return Number(/#(\\d+)\\s*$/.exec(rows.at(-1) ?? '')?.[1] ?? -1) > ${newest}; })()`, { timeout: 5000 });
      // Off at the bottom: xterm alone would keep following, the controller holds the view.
      await click('.kube-dock-follow input');
      const bottom = await dockView();
      await pause(2500);
      const bottomStill = await dockView();
      if (bottomStill !== bottom) throw new Error(`Container: Ansicht läuft am Ende trotz ausgeschaltetem Häkchen weiter: „${bottom}“ → „${bottomStill}“`);
      await click('.kube-dock-follow input');
      await waitFor('wieder am Ende', `document.querySelector('.kube-dock-follow input').checked`);
      // Scrolling up switches it off.
      await wheelUp();
      await waitFor('Hochscrollen schaltet aus', `document.querySelector('.kube-dock-follow input').checked === false`, { timeout: 5000 });
      // Back to a visible current match for the shot.
      await click(search);
      await key('Enter');
      await waitFor('aktiver Treffer', `!!document.querySelector('${ACTIVE_DECORATION}')`);
      await pause(300);
      await rowsBelowSearchBar('.kube-dock-terminal', 'Log-Terminal');
      await shot('container-logs-search');
      // B3: a pure option change with the same term recounts the matches (Aa on turns "error" into no hits, off brings them back).
      await click(option('Regulärer Ausdruck'));
      await waitFor('Regex aus', `document.querySelector('${option('Regulärer Ausdruck')}')?.getAttribute('aria-pressed') === 'false'`);
      await fill(search, 'error');
      await waitFor('Zähler ohne Groß-/Kleinschreibung', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ') && !!document.querySelector('${ACTIVE_DECORATION}')`);
      const insensitive = await searchCount('Optionswechsel');
      await click(option('Groß-/Kleinschreibung beachten'));
      await waitFor('Aa an: keine Treffer', `document.querySelector('${SEARCH_STATUS}')?.textContent.trim() === 'Keine Treffer' && !document.querySelector('${ACTIVE_DECORATION}')`);
      await click(option('Groß-/Kleinschreibung beachten'));
      await waitFor('Aa aus: Treffer zurück', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ') && !!document.querySelector('${ACTIVE_DECORATION}')`);
      const again = await searchCount('Optionswechsel zurück');
      if (again.total !== insensitive.total) throw new Error(`Optionswechsel: Trefferzahl ${insensitive.total} → ${again.total}, erwartet gleich`);
      // B4 positive case: a real mouse selection across a GET row still copies while the search is open (exactly one write).
      await call('main', `globalThis.__clipWrites.length = 0; return true;`);
      const row = await evaluate(`(() => { const r = [...document.querySelectorAll('.kube-dock-terminal .xterm-rows > div')].find(d => d.textContent.startsWith('GET /api/orders')); if (!r) return null; const b = r.getBoundingClientRect(); return { x1: Math.round(b.left + 2), x2: Math.round(b.right - 2), y: Math.round(b.top + b.height / 2) }; })()`);
      if (!row) throw new Error('Mausauswahl: keine GET-Zeile sichtbar');
      await call('main', `const wc = electron.BrowserWindow.getAllWindows()[0].webContents;
        wc.sendInputEvent({ type: 'mouseDown', x: ${row.x1}, y: ${row.y}, button: 'left', clickCount: 1 });
        wc.sendInputEvent({ type: 'mouseMove', x: ${Math.round((row.x1 + row.x2) / 2)}, y: ${row.y}, button: 'left', modifiers: ['leftButtonDown'] });
        wc.sendInputEvent({ type: 'mouseMove', x: ${row.x2}, y: ${row.y}, button: 'left', modifiers: ['leftButtonDown'] });
        wc.sendInputEvent({ type: 'mouseUp', x: ${row.x2}, y: ${row.y}, button: 'left', clickCount: 1 });
        return true;`);
      for (let i = 0; ; i++) {
        if ((await clipboardWrites()).length) break;
        if (i >= 20) throw new Error('Mausauswahl bei offener Suche wurde nicht kopiert');
        await pause(250);
      }
      await pause(400);
      const copied = await clipboardWrites();
      if (copied.length !== 1 || !copied[0].startsWith('GET /api/orders')) throw new Error(`Mausauswahl: erwartet ein Schreiben mit „GET /api/orders …“, gefunden ${JSON.stringify(copied).slice(0, 120)}`);
      // From here on the search itself must stay silent again.
      await call('main', `globalThis.__clipWrites.length = 0; return true;`);
      await fill(search, 'ERROR');
      await waitFor('Zähler ERROR', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ')`);
      // Light scheme: the match colours apply at the next search action.
      await setTheme('light');
      try {
        await waitFor('prefers-color-scheme: light', `matchMedia('(prefers-color-scheme: light)').matches`, { timeout: 5000 });
        await click(search);
        await key('Enter');
        await waitFor('aktiver Treffer (hell)', `!!document.querySelector('${ACTIVE_DECORATION}')`);
        await pause(300);
        await shot('container-logs-search-light');
      } finally {
        await setTheme('dark');
      }
      // K1/K8: another target starts with the checkbox on and a closed search.
      await call('eval', `const dock = document.querySelector('.kube-dock-follow input'); if (dock.checked) dock.click(); return true;`);
      await waitFor('Häkchen aus', `document.querySelector('.kube-dock-follow input').checked === false`);
      await click('.kube-table tbody tr:has-text("worker")');
      await waitFor('Zeile worker', `document.querySelector('.kube-dock-hint')?.textContent.trim() === 'worker'`);
      if (!await evaluate(`!!document.querySelector('.kube-dock-terminal .xterm-screen')`)) await key('l');
      await waitFor('Log-Terminal worker', `(document.querySelector('.kube-dock-terminal .xterm-rows')?.textContent ?? '').includes('worker')`);
      await waitFor('Häkchen wieder an', `document.querySelector('.kube-dock-follow input')?.checked === true`);
      if (await evaluate(`!!document.querySelector('.kube-dock-terminal .terminal-search')`)) throw new Error('Zielwechsel: Suchleiste noch offen');
      // Copy-on-select: neither the open search nor the trailing logs touched the clipboard after the mouse selection above.
      const writes = await clipboardWrites();
      if (writes.length) throw new Error(`Copy-on-select schreibt bei offener Suche in die Zwischenablage: ${JSON.stringify(writes).slice(0, 120)}`);
    } finally {
      await unspyClipboard();
    }
  },
  async kubernetes() {
    if (!await evaluate(`document.body.innerText.includes('prod-k8s')`)) {
      // A skipped block would leave an outdated README image in place.
      if (readme) throw new Error('prod-k8s fehlt im Baum – ohne Cluster kein README-Bild (Testserver ohne Kubernetes?).');
      console.log('Kubernetes übersprungen: prod-k8s fehlt im Baum (Testserver ohne Kubernetes?).'); return;
    }
    await click('text=prod-k8s >> nth=0');
    await key('Enter');
    await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
    await pause(1500); // first metrics round
    await shot('kubernetes');
  },
  // Direct cluster (kubeconfig file in the run dir, no SSH tunnel): edit form in file mode, then the tab with plain "bereit".
  async 'kube-direct'() {
    if (!await evaluate(`document.body.innerText.includes('lokal-k8s')`)) { console.log('Kubernetes direkt übersprungen: lokal-k8s fehlt im Baum (kubeconfig-direct.yaml fehlt?).'); return; }
    await rclick('.vault-tree-row >> text=lokal-k8s >> nth=0');
    await menuItem('Bearbeiten');
    await waitFor('Formular direkt', `document.querySelector('input[type=radio][value=file]')?.checked && document.querySelector('input[id$="-kubeconfigPath"]')?.value.includes('kubeconfig-direct.yaml')`);
    await editorTab('Verbindung');
    // The path lies in the run dir; a home-based RUN_DIR would show the user name.
    if (insideHome(RUN_DIR)) console.log('Warnung: RUN_DIR liegt im Benutzerordner, kube-direct-form.png zeigt den Pfad mit dem Benutzernamen.');
    await pause(300);
    await shot('kube-direct-form');
    await closeTabs();
    await click('.vault-tree-row >> text=lokal-k8s >> nth=0');
    await key('Enter');
    await waitFor('Kubernetes-Ansicht direkt', `document.querySelector('.kube-view:not([hidden]) .kube-status')?.textContent.trim() === 'bereit' && ${count('.kube-table tbody tr')} >= 5`);
    await pause(1500); // first metrics round
    await shot('kube-direct');
    await closeTabs();
  },
  // Port forwards from the cluster tab: pod dialog, pod and service forward proven by an HTTP GET, a service without a ready pod, stop.
  async 'kube-forward'() {
    if (!await evaluate(`document.body.innerText.includes('prod-k8s')`)) { console.log('Port-Weiterleitung übersprungen: prod-k8s fehlt im Baum.'); return; }
    const dialogOpen = `!!document.querySelector('dialog.kube-forward[open]')`;
    const items = () => evaluate(`[...document.querySelectorAll('.kube-view:not([hidden]) .forward-item')].map(item => item.innerText)`);
    // Local port of the bar entry whose target text is `target` (e.g. "svc/api:80").
    const portOf = async target => {
      const line = (await items()).find(text => text.includes(`→ ${target}`));
      const port = Number(/127\.0\.0\.1:(\d+)/.exec(line ?? '')?.[1]);
      if (!port) throw new Error(`Leiste ohne ${target}: ${JSON.stringify(await items())}`);
      return port;
    };
    // The timeout keeps a forward that accepts TCP but never answers from hanging the block.
    const get = async port => (await fetch(`http://127.0.0.1:${port}/run-app`, { headers: { connection: 'close' }, signal: AbortSignal.timeout(5000) })).text();
    // Starts a forward from the row menu; an empty local port lets Shellherd pick a free one.
    const forward = async (rowText, step) => {
      await rclick(`.kube-table tbody tr:has-text("${rowText}")`);
      await menuItem('Port weiterleiten');
      await waitFor(`Dialog ${step}`, dialogOpen);
      await fill('dialog.kube-forward input[name=local]', '');
      await click('dialog.kube-forward .primary-button');
      await waitFor(`Weiterleitung ${step}`, `!(${dialogOpen})`);
    };
    try {
      await click('text=prod-k8s >> nth=0');
      await key('Enter');
      await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
      // 1. Pod: the dialog offers the declared port and names the production cluster.
      await rclick('.kube-table tbody tr:has-text("api-6d8f9b7c5-x7k2p")');
      await menuItem('Port weiterleiten');
      await waitFor('Dialog Pod', `${dialogOpen} && document.querySelector('dialog.kube-forward select[name=port]')?.value === '8080' && document.querySelector('dialog.kube-forward')?.innerText.includes('Produktions-Cluster')`);
      await pause(300);
      await shot('kube-forward-dialog');
      await fill('dialog.kube-forward input[name=local]', '');
      await click('dialog.kube-forward .primary-button');
      await waitFor('Leiste mit Pod', `(document.querySelector('.kube-view:not([hidden]) .forward-bar')?.innerText ?? '').includes('api-6d8f9b7c5-x7k2p:8080')`);
      const podPort = await portOf('api-6d8f9b7c5-x7k2p:8080');
      if (!(await get(podPort)).includes('synthetic pod page /run-app')) throw new Error('Pod-Weiterleitung liefert die Seite nicht');
      // 2. Service api:80 resolves to the first ready api pod on its named targetPort.
      await click('.kube-kind-tabs button:has-text("Services")');
      await waitFor('Services', `${count('.kube-table tbody tr')} >= 2`);
      await forward('10.96.12.40', 'Service api');
      const servicePort = await portOf('svc/api:80');
      if (!(await get(servicePort)).includes('synthetic pod page /run-app')) throw new Error('Service-Weiterleitung liefert die Seite nicht');
      await waitFor('Service aufgelöst', `(document.querySelector('.kube-view:not([hidden]) .forward-bar')?.innerText ?? '').includes('über api-6d8f9b7c5-h5t8w:8080')`);
      await pause(300);
      await shot('kube-forward');
      // 3. checkout has no ready pod: the connection fails and the bar says why.
      await forward('10.96.33.7', 'Service checkout');
      await get(await portOf('svc/checkout:8080')).catch(() => '');
      await waitFor('Fehler in der Leiste', `(document.querySelector('.kube-view:not([hidden]) .forward-bar')?.innerText ?? '').includes('keinen bereiten Pod')`);
      await pause(300);
      await shot('kube-forward-error');
      // 4. Stop: every entry goes, the bar disappears and the pod port refuses connections.
      for (const end = Date.now() + 10000; await evaluate(count('.kube-view:not([hidden]) .forward-bar')) > 0; await pause(200)) {
        if (Date.now() > end) throw new Error('Weiterleitungen lassen sich nicht stoppen');
        await click('.kube-view:not([hidden]) .forward-item button:has-text("Stoppen") >> nth=0');
      }
      if (await get(podPort).then(() => true, () => false)) throw new Error('Port antwortet nach dem Stoppen noch');
    } finally {
      // Closing the cluster tab ends its remaining forwards (they live only as long as the tab).
      await closeTabs();
    }
  },
  // Logs of all pods of a deployment and the RBAC pre-check against the synthetic rules (shop: no patch on workloads).
  async 'kube-logs'() {
    if (!await evaluate(`document.body.innerText.includes('prod-k8s')`)) { console.log('Logs aller Pods übersprungen: prod-k8s fehlt im Baum.'); return; }
    const view = '.kube-view:not([hidden])';
    const disabledWith = (label, reason) => `[...document.querySelectorAll('[role=menuitem]')].some(i => i.disabled && i.textContent.includes(${JSON.stringify(label)}) && i.textContent.includes(${JSON.stringify(reason)}))`;
    const enabled = label => `[...document.querySelectorAll('[role=menuitem]')].some(i => !i.disabled && i.textContent.trim().startsWith(${JSON.stringify(label)}))`;
    try {
      await click('text=prod-k8s >> nth=0');
      await key('Enter');
      await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
      await click('.kube-kind-tabs button:has-text("Deployments")');
      await waitFor('Deployments', `${count('.kube-table tbody tr')} >= 3`);
      // 1. RBAC: restart and scale are greyed out with the reason from the synthetic rules. Nothing is clicked.
      await rclick('.kube-table tbody tr:has-text("shop/api:2.4.1")');
      const reason = 'Keine Berechtigung: patch auf deployments in shop';
      await waitFor('Neustart und Skalieren gesperrt', `${disabledWith('Rollout neu starten', reason)} && ${disabledWith('Skalieren', reason)}`);
      await waitFor('Menü im Fenster', `document.querySelector('[role=menu]').getBoundingClientRect().bottom <= innerHeight`);
      await pause(300);
      await shot('kube-rbac-menu');
      // 2. Logs of all three api pods, merged by time, three colours.
      await menuItem('Logs aller Pods');
      await waitFor('drei Quellen', `${count(`${view} .kube-logs-chip`)} === 3 && ${count(`${view} .kube-logs-line`)} >= 45`);
      await waitFor('drei Farben', `new Set([...document.querySelectorAll('${view} .kube-logs-line .kube-logs-src')].map(e => e.className)).size === 3`);
      await pause(300);
      await shot('kube-logs-all');
      // 3. Following: new lines arrive every 2 s per pod.
      const before = await evaluate(count(`${view} .kube-logs-line`));
      await waitFor('neue Zeilen', `${count(`${view} .kube-logs-line`)} > ${before}`, { timeout: 8000 });
      // 4. Filter: only ERROR lines, matches marked.
      await fill(`${view} .kube-logs-filter`, 'ERROR');
      await waitFor('Filter', `${count(`${view} .kube-logs-line mark`)} > 0 && [...document.querySelectorAll('${view} .kube-logs-line')].every(l => l.textContent.includes('ERROR'))`);
      await pause(300);
      await shot('kube-logs-all-filter');
      // 4b. Search over the filtered list: magnifier, regex option, one current match, the jump switched auto-scroll off and the list holds.
      await click('.kube-dock-search');
      await waitFor('Suchleiste', `!!document.querySelector('${view} .terminal-search input')`);
      await click(`${view} .terminal-search-option[aria-label="Regulärer Ausdruck"]`);
      if (await evaluate(`document.querySelector('${view} .terminal-search-option[aria-label="Regulärer Ausdruck"]').getAttribute('aria-pressed')`) !== 'true') throw new Error('Option „.*“ nicht gedrückt');
      await fill(`${view} .terminal-search input`, 'ERR(OR|)');
      await waitFor('Zähler und aktueller Treffer', `document.querySelector('${SEARCH_STATUS}')?.textContent.includes(' von ') && ${count(`${view} mark.is-current`)} === 1`);
      const found = await searchCount('Liste');
      if (found.index !== 1 || found.total < 1) throw new Error(`Liste: Zähler ${found.index} von ${found.total}, erwartet 1 von n ≥ 1`);
      if (await followChecked()) throw new Error('Liste: Häkchen „Automatisch scrollen“ nach dem Sprung noch an');
      const linesBefore = await evaluate(count(`${view} .kube-logs-line`));
      await pause(2500);
      if (await evaluate(count(`${view} .kube-logs-line`)) !== linesBefore) throw new Error('Liste: Zeilenzahl ändert sich trotz ausgeschaltetem Häkchen');
      await waitFor('Hinweis neue Zeilen', `!!document.querySelector('${view} .kube-logs-state') && document.querySelector('${view} .kube-logs-state')?.textContent.includes('neue Zeile')`, { timeout: 6000 });
      await shot('kube-logs-search');
      // Light scheme: many non-current matches are visible at once in the list (E6). The colours apply at the next search action.
      await call('eval', `await window.desktopApi.setTheme('light'); return true;`);
      try {
        await waitFor('prefers-color-scheme: light', `matchMedia('(prefers-color-scheme: light)').matches`, { timeout: 5000 });
        await click(`${view} .terminal-search input`);
        await key('Enter');
        await waitFor('aktueller Treffer (hell)', `${count(`${view} mark.is-current`)} === 1`);
        await pause(300);
        await shot('kube-logs-search-light');
      } finally {
        await call('eval', `await window.desktopApi.setTheme('dark'); return true;`);
        await waitFor('prefers-color-scheme: dark', `!matchMedia('(prefers-color-scheme: light)').matches`, { timeout: 5000 });
      }
      // The filter text stays; Escape closes the search bar.
      await key('Escape');
      await waitFor('Suchleiste zu', `!document.querySelector('${view} .terminal-search')`);
      // 5. Fallback: monitoring answers incomplete, so nothing is greyed out there. The contextBridge API is frozen,
      // so the answers are recorded at the main-process handler; "nothing greyed out" only counts once monitoring answered.
      const installed = await call('main', `const h = electron.ipcMain._invokeHandlers; const orig = h?.get('k8s:access'); if (!orig) return false;
        globalThis.__accessAnswers = []; globalThis.__accessRestore = () => h.set('k8s:access', orig);
        h.set('k8s:access', async (event, request) => { const denied = await orig(event, request); globalThis.__accessAnswers.push({ namespace: request?.namespace, denied }); return denied; });
        return true;`);
      if (!installed) throw new Error('kubeAccess nicht erfassbar');
      try {
        await evaluate(`(() => { const s = document.querySelector('${view} .kube-ns select'); s.value = 'monitoring'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        await click('.kube-kind-tabs button:has-text("StatefulSets")');
        await waitFor('StatefulSets', `${count('.kube-table tbody tr')} >= 1`);
        for (let i = 0; ; i++) {
          if (await call('main', `return globalThis.__accessAnswers.some(a => a.namespace === 'monitoring');`)) break;
          if (i >= 50) throw new Error('Keine Rechte-Antwort für monitoring');
          await pause(200);
        }
      } finally {
        await call('main', 'globalThis.__accessRestore?.(); return true;');
      }
      await rclick('.kube-table tbody tr:has-text("postgres")');
      await pause(300);
      await waitFor('nichts gesperrt', enabled('Rollout neu starten'));
      await key('Escape');
    } finally {
      await closeTabs();
    }
  },
  // "Mit KI analysieren" on the crash-looping checkout pod: preview before sending, the request through the masking, an answer whose commands have no buttons.
  async 'kube-ai'() {
    if (!await evaluate(`document.body.innerText.includes('prod-k8s')`)) { console.log('KI-Analyse übersprungen: prod-k8s fehlt im Baum.'); return; }
    const log = path.join(RUN_DIR, AI_REQUEST_LOG);
    const kubeLog = path.join(RUN_DIR, 'kube', KUBE_REQUEST_LOG);
    const sent = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
    const kubeAsked = () => (fs.existsSync(kubeLog) ? fs.readFileSync(kubeLog, 'utf8') : '').split('\n').filter(Boolean);
    fs.rmSync(log, { force: true });
    fs.rmSync(kubeLog, { force: true });
    try {
      await click('text=prod-k8s >> nth=0');
      await key('Enter');
      await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
      // 1. Entry in the row menu of the crash-looping pod; the panel opens with the preview and the prefilled question.
      await rclick('.kube-table tbody tr:has-text("checkout-7f9c6b8d4-m2n5z")');
      await menuItem('Mit KI analysieren');
      await waitFor('Vorschau', `(document.querySelector('.assistant-diagnose')?.innerText ?? '').includes('Logs checkout-7f9c6b8d4-m2n5z/main (vorheriger Container)')
        && document.querySelector('.assistant-input textarea')?.value === 'Warum startet dieser Pod immer wieder neu?'`);
      if (sent().trim()) throw new Error('Vor dem Senden ging schon etwas an die KI');
      await pause(300);
      await shot('kube-ai-preview');
      // 2. Send; the answer has a reading and a changing command, neither with a button, the changing one marked.
      await click('.assistant-input button[type=submit]');
      await waitFor('KI-Antwort', `!document.querySelector('.assistant-typing') && [...document.querySelectorAll('.assistant-message.is-assistant .assistant-command code')].some(c => c.textContent.includes('rollout restart'))`);
      if (await evaluate(count('.assistant-message.is-assistant .assistant-command button')) !== 0) throw new Error('Ein Befehl im Cluster-Tab hat einen Knopf');
      if (await evaluate(`[...document.querySelectorAll('.assistant-panel button')].some(b => ['Eintippen', 'Kopieren'].includes(b.textContent.trim()))`)) throw new Error('Eintippen oder Kopieren im Cluster-Tab');
      if (!await evaluate(`[...document.querySelectorAll('.assistant-command.is-mutating code')].some(c => c.textContent.includes('rollout restart'))`)) throw new Error('Ändernder Befehl nicht markiert');
      if (await evaluate(`[...document.querySelectorAll('.assistant-command.is-mutating code')].some(c => c.textContent.includes('get endpoints'))`)) throw new Error('Lesender Befehl als ändernd markiert');
      await waitFor('Maskiert-Hinweis', `[...document.querySelectorAll('.assistant-note')].some(n => n.textContent.startsWith('Vertrauliche Werte maskiert:'))`);
      await pause(300);
      await shot('kube-ai-answer');
      // 3. What went out: status, events and both logs; never a synthetic secret, not even base64-encoded.
      const body = sent();
      const user = body.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
        .flatMap(request => request.messages.filter(m => m.role === 'user').map(m => m.content)).join('\n');
      for (const needle of ['CrashLoopBackOff', 'BackOff', 'previous container', 'connection refused', '<Secret checkout-db/password>', 'DB_PASSWORD: <hidden>']) {
        if (!user.includes(needle)) throw new Error(`Kontext ohne ${needle}`);
      }
      const leaks = Object.entries(KUBE_SECRETS).filter(([, value]) => body.includes(value) || body.includes(Buffer.from(value).toString('base64'))).map(([name]) => name);
      if (leaks.length) throw new Error(`Geheimnis erreicht den KI-Fake: ${leaks.join(', ')}`);
      // 4. Shellherd asked the cluster only by GET (the rules review aside) and never for secrets or config maps.
      const asked = kubeAsked();
      if (asked.some(line => /\/secrets|\/configmaps/.test(line))) throw new Error('Shellherd hat Secrets oder ConfigMaps gelesen');
      if (asked.some(line => !line.startsWith('GET ') && !line.startsWith('POST /apis/authorization.k8s.io/v1/selfsubjectrulesreviews'))) throw new Error('Schreibende Anfrage an den Cluster');
      if (!asked.some(line => line.includes('/log?') && line.includes('previous=true'))) throw new Error('Vorheriger Container nicht gelesen');
    } finally {
      await closeTabs();
    }
  },
  // Argo CD and Harbor links: addresses from the cluster entry, the browser replaced by the driver; the Self-Heal hint in the confirmation, read by GET only.
  // The entry gets synthetic .test addresses; finally puts back the addresses the scene found.
  async 'kube-links'() {
    if (!await evaluate(`document.body.innerText.includes('prod-k8s')`)) { console.log('Argo/Harbor übersprungen: prod-k8s fehlt im Baum.'); return; }
    const kubeLog = path.join(RUN_DIR, 'kube', KUBE_REQUEST_LOG);
    const opened = () => call('main', 'return globalThis.__shellherdOpened ?? []');
    const openedUntil = async (step, test) => {
      for (const end = Date.now() + 5000; ; await pause(200)) {
        const list = await opened();
        if (test(list)) return list;
        if (Date.now() > end) throw new Error(`${step}: ${JSON.stringify(list)}`);
      }
    };
    const menuHas = (label, extra = '') => `[...document.querySelectorAll('[role=menuitem]')].some(i => i.textContent.includes(${JSON.stringify(label)})${extra})`;
    // Saved: the submit button is disabled (no longer dirty) and not busy. The field error alone vanishes already on typing.
    const saved = `(() => { const save = document.querySelector('button[type=submit].busy-button'); return !!save && save.disabled && !save.hasAttribute('aria-busy') && !document.querySelector('[id$="-argoUrl-error"]'); })()`;
    // Addresses the entry had before this scene; null until the edit form has been read, so nothing is restored if the scene never touched the entry.
    let original = null;
    const restore = async () => {
      if (!original) return;
      await closeTabs();
      if (!await evaluate(`!!document.querySelector('input[id$="-argoUrl"]')`)) {
        await rclick('.vault-tree-row >> text=prod-k8s >> nth=0');
        await menuItem('Bearbeiten');
        await waitFor('Formular zum Zurücksetzen', `!!document.querySelector('input[id$="-argoUrl"]')`);
      }
      await editorTab('Cluster');
      await fill('input[id$="-argoUrl"]', original.argo);
      await fill('input[id$="-harborUrl"]', original.harbor);
      // Nothing to save when the entry already holds the old addresses (the button stays disabled then).
      if (await evaluate(`!document.querySelector('button[type=submit].busy-button').disabled`)) {
        await click('button[type=submit]:has-text("Verbindung speichern")');
        await waitFor('Ausgangszustand gespeichert', saved);
      }
    };
    const before = (await opened()).length;
    try {
      // 1. Both addresses in the cluster entry; http is refused at the field, a trailing slash is normalized away.
      await rclick('.vault-tree-row >> text=prod-k8s >> nth=0');
      await menuItem('Bearbeiten');
      await waitFor('Formular', `!!document.querySelector('input[id$="-argoUrl"]')`);
      await editorTab('Cluster');
      original = await evaluate(`({ argo: document.querySelector('input[id$="-argoUrl"]').value, harbor: document.querySelector('input[id$="-harborUrl"]').value })`);
      await fill('input[id$="-argoUrl"]', `http://${ARGO_HOST}`);
      await fill('input[id$="-harborUrl"]', `https://${HARBOR_HOST}`);
      await click('button[type=submit]:has-text("Verbindung speichern")');
      await waitFor('Feldfehler http', `(document.querySelector('[id$="-argoUrl-error"]')?.textContent ?? '').includes('https')`);
      await fill('input[id$="-argoUrl"]', `https://${ARGO_HOST}/`);
      await pause(300);
      await evaluate(`document.querySelector('input[id$="-argoUrl"]').scrollIntoView({ block: 'center' })`);
      await shot('cluster-links-form');
      await click('button[type=submit]:has-text("Verbindung speichern")');
      await waitFor('Gespeichert', saved);
      await closeTabs();
      fs.rmSync(kubeLog, { force: true });
      await click('.vault-tree-row >> text=prod-k8s >> nth=0');
      await key('Enter');
      await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
      // 2. Pod api: Harbor link to the running digest. checkout's image lies elsewhere: entry greyed out with the host.
      await rclick('.kube-table tbody tr:has-text("api-6d8f9b7c5-x7k2p")');
      await waitFor('Harbor im Pod-Menü', menuHas('In Harbor öffnen', ` && i.textContent.includes(${JSON.stringify(HARBOR_HOST)}) && !i.disabled`));
      await pause(300);
      await shot('kube-harbor-menu');
      await menuItem('In Harbor öffnen');
      await openedUntil('Harbor-Link', list => list.length === before + 1);
      const harbor = (await opened()).at(-1);
      if (harbor !== `https://${HARBOR_HOST}/harbor/projects/shop/repositories/api/artifacts-tab/artifacts/${HARBOR_DIGEST}`) throw new Error(`Harbor-Link falsch: ${harbor}`);
      await rclick('.kube-table tbody tr:has-text("checkout-7f9c6b8d4-m2n5z")');
      await waitFor('Harbor gesperrt', menuHas('In Harbor öffnen', ` && i.disabled && i.textContent.includes('Image liegt nicht in ${HARBOR_HOST}')`));
      await key('Escape');
      // 3. Deployments: api is tracked by label and opens in Argo CD; checkout's forged tracking id is ignored.
      await click('.kube-kind-tabs button:has-text("Deployments")');
      await waitFor('Deployments', `${count('.kube-table tbody tr')} >= 3`);
      await rclick('.kube-table tbody tr:has-text("checkout")');
      await waitFor('Menü checkout', `document.querySelectorAll('[role=menuitem]').length > 0`);
      if (await evaluate(`document.querySelector('[role=menu]')?.textContent.includes('Argo CD') ?? false`)) throw new Error('Gefälschte Tracking-Annotation erzeugt einen Argo-Eintrag');
      await key('Escape');
      await rclick('.kube-table tbody tr:has-text("api")');
      await waitFor('Argo im Menü', `document.querySelector('[role=menu]')?.textContent.includes('Argo CD: App shop') && ${menuHas('In Argo CD öffnen', ` && i.textContent.includes(${JSON.stringify(ARGO_HOST)})`)}`);
      await pause(300);
      await shot('kube-argo-menu');
      await menuItem('In Argo CD öffnen');
      const links = await openedUntil('Argo-Link', list => list.length === before + 2);
      if (links.at(-1) !== `https://${ARGO_HOST}/applications/shop`) throw new Error(`Argo-Link falsch: ${links.at(-1)}`);
      // 4. CronJob (annotation tracking): the confirmation reads the application and says Self-Heal reverts; cancelled, nothing changes.
      // Scale on a Deployment is greyed out in shop (RBAC: no patch on workloads), so the CronJob's suspend shows the same hint.
      await click('.kube-kind-tabs button:has-text("CronJobs")');
      await waitFor('CronJobs', `${count('.kube-table tbody tr')} >= 1`);
      await rclick('.kube-table tbody tr:has-text("nightly-report")');
      await menuItem('Anhalten');
      await waitFor('Self-Heal im Dialog', `(document.querySelector('dialog.kube-confirm[open] .kube-confirm-argo.is-warn')?.textContent ?? '').includes('mit Self-Heal')
        && document.querySelector('dialog.kube-confirm[open] .kube-confirm-argo').textContent.includes('Synced, Healthy')`);
      await pause(300);
      await shot('kube-argo-selfheal');
      await click('dialog.kube-confirm[open] .kube-confirm-cancel');
      await waitFor('Dialog zu', `!document.querySelector('dialog.kube-confirm[open]')`);
      // 5. Only GETs (the rules review aside), the application read exactly once; every opened link on the two .test hosts.
      const asked = fs.readFileSync(kubeLog, 'utf8').split('\n').filter(Boolean);
      if (asked.some(line => !line.startsWith('GET ') && !line.startsWith('POST /apis/authorization.k8s.io/v1/selfsubjectrulesreviews'))) throw new Error('Schreibende Anfrage an den Cluster');
      if (asked.filter(line => line === 'GET /apis/argoproj.io/v1alpha1/namespaces/argocd/applications/shop').length !== 1) throw new Error('Application nicht genau einmal gelesen');
      const all = (await opened()).slice(before);
      if (all.length !== 2 || all.some(url => !url.startsWith(`https://${ARGO_HOST}/`) && !url.startsWith(`https://${HARBOR_HOST}/`))) throw new Error(`Unerwartete Links: ${JSON.stringify(all)}`);
    } finally {
      await restore();
    }
  },
  async settings() {
    await click('.settings-button');
    await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
    await settingsTab('Allgemein');
    await evaluate(`document.querySelector('dialog.settings-dialog').scrollTop = 0`);
    await pause(300);
    await shot('settings');
    // The sync block (fetch interval, restore button) only shows for a vault linked to a server; shot when present.
    await settingsTab('Vault');
    if (await evaluate(`!!document.querySelector('dialog.settings-dialog select[id$="-sync-interval"]')`)) { await pause(300); await shot('settings-vault-sync'); }
    await settingsTab('KI-Assistent');
    await click('dialog.settings-dialog button:has-text("Anbieter verwalten")');
    await waitFor('Anbieterliste', `${count('.ai-provider-list li')} >= 1`);
    await pause(300);
    await shot('ai-settings');
    await click('dialog.ai-settings-dialog > .form-actions .primary-button');
    await waitFor('Dialog schließen', `!document.querySelector('dialog.ai-settings-dialog[open]')`);
    if (await evaluate(`!!document.querySelector('dialog.settings-dialog[open]')`)) await key('Escape');
    await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
  },
  async assistant() {
    await click('text=web-01 >> nth=0');
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await pause(1500);
    await click('.xterm-helper-textarea >> nth=0');
    await call('type', 'df -h /');
    await key('Enter');
    await pause(500);
    // The panel may already be open (state persists between runs); a click would close it.
    if (!await evaluate(`document.querySelector('.assistant-toggle')?.getAttribute('aria-pressed') === 'true'`)) await click('.assistant-toggle');
    await waitFor('Assistent-Eingabe', `document.querySelector('.assistant-input textarea:not([disabled])')`);
    await fill('.assistant-input textarea', 'Ist die Platte zu voll?');
    await click('.assistant-input button[type=submit]');
    await waitFor('KI-Antwort', `!document.querySelector('.assistant-typing') && [...document.querySelectorAll('.assistant-message.is-assistant .assistant-command code')].some(c => c.textContent.includes('du -xh'))`);
    await pause(300);
    await shot('assistant');
  },
  // Masking: the demo server's terminal output and a question go to the AI fake, which logs every request body. Nothing synthetic may reach the log.
  // Masking is switched off through the provider form for a positive control, then on again in finally.
  async masking() {
    const log = path.join(RUN_DIR, AI_REQUEST_LOG);
    const sent = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
    const ask = async (question, done) => {
      await fill('.assistant-input textarea', question);
      await click('.assistant-input button[type=submit]');
      await waitFor('KI-Antwort', `!document.querySelector('.assistant-typing') && (${done})`);
    };
    // Masking on/off through the provider form: Settings → Anbieter verwalten → Bearbeiten.
    const setMasking = async (on, shotName) => {
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab('KI-Assistent');
      await click('dialog.settings-dialog button:has-text("Anbieter verwalten")');
      await waitFor('Anbieterliste', `${count('.ai-provider-list li')} >= 1`);
      await click('.ai-provider-list li:has-text("Demo-KI") button:has-text("Bearbeiten")');
      await waitFor('Formular', `document.querySelector('.ai-check input')`);
      if (await evaluate(`document.querySelector('.ai-check input').checked`) !== on) await click('.ai-check input');
      if (shotName) { await pause(300); await shot(shotName); }
      await click('.ai-form button[type=submit]');
      await waitFor('Liste', `${count('.ai-provider-list li')} >= 1 && !document.querySelector('.ai-form')`);
      await click('dialog.ai-settings-dialog > .form-actions .primary-button');
      await waitFor('Dialog schließen', `!document.querySelector('dialog.ai-settings-dialog[open]')`);
      if (await evaluate(`!!document.querySelector('dialog.settings-dialog[open]')`)) await key('Escape');
      await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
    };
    fs.rmSync(log, { force: true });
    await click('text=web-01 >> nth=0');
    await key('Enter');
    await waitFor('verbundener web-01-Tab', connectedTab);
    await pause(800);
    await click('.xterm-helper-textarea >> nth=0');
    await call('type', 'cat ~/.env');
    await key('Enter');
    await pause(500);
    if (!await evaluate(`document.querySelector('.assistant-toggle')?.getAttribute('aria-pressed') === 'true'`)) await click('.assistant-toggle');
    await waitFor('Assistent-Eingabe', `document.querySelector('.assistant-input textarea:not([disabled])')`);
    await ask('Warum klappt die Datenbankverbindung nicht?', `document.body.innerText.includes('Enthält maskierte Werte')`);
    await waitFor('Maskiert-Hinweis', `[...document.querySelectorAll('.assistant-note')].some(n => n.textContent.startsWith('Vertrauliche Werte maskiert:'))`);
    const masked = sent();
    const leaks = Object.entries(DEMO_SECRETS).filter(([, value]) => masked.includes(value)).map(([name]) => name);
    if (leaks.length) throw new Error(`Geheimnis erreicht den KI-Fake: ${leaks.join(', ')}`);
    const lost = DEMO_KEPT.filter(value => !masked.includes(value));
    if (lost.length) throw new Error(`Falsch maskiert: ${lost.join(', ')}`);
    // Only user messages count: the system prompt always names [SECRET_1] as an example.
    const userText = masked.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).flatMap(body => body.messages.filter(m => m.role === 'user').map(m => m.content)).join('\n');
    if ((userText.match(/\[SECRET_\d+\]/g) ?? []).length < 14) throw new Error('Zu wenige Platzhalter in den Nutzer-Nachrichten');
    await pause(300);
    await shot('assistant-masked');
    try {
      await setMasking(false, 'ai-provider-masking');
      await waitFor('Hinweis Maskierung aus', `document.body.innerText.includes('Maskierung ist für diesen Anbieter aus')`);
      const before = sent().length;
      await ask('Und ohne Maskierung?', `[...document.querySelectorAll('.assistant-message.is-assistant .assistant-command code')].some(c => c.textContent.includes('du -xh'))`);
      // Positive control: with masking off the screen goes out unchanged.
      if (!sent().slice(before).includes(DEMO_SECRETS.dbPassword)) throw new Error('Schalter wirkt nicht: Klartext fehlt im Protokoll');
      await pause(300);
      await shot('assistant-masking-off');
    } finally {
      await setMasking(true);
      fs.rmSync(log, { force: true });
    }
    const catalog = await evaluate('window.desktopApi.aiCatalog()');
    if (!catalog.providers.every(p => p.masking)) throw new Error('Maskierung nach der Szene nicht wieder an');
    await closeTabs();
  },
  async lock() {
    await click('text=web-01 >> nth=0');
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', connectedTab);
    // Marks the visible terminal node: if it survives the lock, it was not remounted.
    await evaluate(`(document.querySelector('.terminal-panel:not([hidden]) .xterm').dataset.lockProbe = '1')`);
    await pause(1000);
    await click('.lock-button');
    await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
    if (!await evaluate(`document.querySelector('.vault-shell').inert === true`)) throw new Error('Shell ist nicht inert');
    const protectedNow = await contentProtection();
    if (!protectedNow.length || protectedNow.includes(false)) throw new Error(`Fensterschutz fehlt während der Sperre: ${JSON.stringify(protectedNow)}`);
    // Escape must not close the lock screen.
    await key('Escape'); await pause(300); await key('Escape'); await pause(300);
    if (!await evaluate(`!!document.querySelector('dialog.lock-screen[open]')`)) throw new Error('Escape schließt den Sperrbildschirm');
    // A modal opened later must not cover the lock screen: it raises itself again.
    await evaluate(`(() => { const d = document.createElement('dialog'); d.id = 'lock-probe'; document.body.appendChild(d); d.showModal(); })()`);
    await pause(300);
    const onTop = await evaluate(`!!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog.lock-screen')`);
    await evaluate(`document.getElementById('lock-probe')?.remove()`);
    if (!onTop) throw new Error('Sperrbildschirm liegt nicht oben (Neuanhebung)');
    // The switch confirmation is a child of the lock screen; raising the lock screen must close it, or the next click would do nothing.
    await click('.lock-screen .form-actions .secondary-button');
    await waitFor('Wechsel-Rückfrage', `document.querySelector('.lock-screen dialog[open]')`);
    await evaluate(`(() => { const d = document.createElement('dialog'); d.id = 'lock-probe'; document.body.appendChild(d); d.showModal(); })()`);
    await pause(300);
    const confirmClosed = await evaluate(`!document.querySelector('.lock-screen dialog[open]')`);
    if (!confirmClosed) { await evaluate(`document.getElementById('lock-probe')?.remove()`); throw new Error('Wechsel-Rückfrage bleibt nach der Neuanhebung offen'); }
    await click('.lock-screen .form-actions .secondary-button');
    const confirmReopened = await evaluate(`!!document.querySelector('.lock-screen dialog[open]')`);
    await key('Escape'); await pause(300);
    await evaluate(`document.getElementById('lock-probe')?.remove()`);
    if (!confirmReopened) throw new Error('Wechsel-Rückfrage öffnet nach der Neuanhebung nicht erneut');
    await pause(300);
    await shot('lock-screen');
    await fill('.lock-screen input[type=password]', 'falsches-passwort');
    await click('.lock-screen .primary-button');
    await waitFor('Fehlermeldung', `document.querySelector('.lock-screen .error-message')?.offsetParent`);
    // After a failed attempt the field is empty and keeps the focus, so typing can continue at once.
    if (!await evaluate(`document.activeElement === document.querySelector('.lock-screen input[type=password]') && document.querySelector('.lock-screen input[type=password]').value === ''`)) throw new Error('Passwortfeld nach Fehlversuch nicht leer oder ohne Fokus');
    await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
    await click('.lock-screen .primary-button');
    await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.xterm[data-lock-probe]') && ${connectedTab}`, { timeout: 30000 });
    if (!await evaluate(`document.querySelector('.vault-shell').inert === false`)) throw new Error('Shell bleibt nach dem Entsperren inert');
    if (!(await contentProtection()).every(v => v === false)) throw new Error('Fensterschutz bleibt nach dem Entsperren');
  },
  // Detached window: locks with the main window, shows a form-less lock screen, and is usable again after unlocking in the main window.
  async 'lock-secondary'() {
    await click('.view-add');
    await click('text=web-01 >> nth=0');
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', connectedTab);
    await rclick('.view-tab.is-active');
    await menuItem('In neues Fenster verschieben');
    let main = 0, secondary = -1;
    for (const end = Date.now() + 20000; secondary < 0; await pause(250)) {
      const urls = await call('windows');
      secondary = urls.findIndex(url => url.includes('role=secondary'));
      main = urls.findIndex(url => !url.includes('role=secondary'));
      if (secondary < 0 && Date.now() > end) throw new Error('Nebenfenster (Timeout nach 20 s)');
    }
    const use = index => call('use', undefined, `?i=${index}`);
    try {
      await use(secondary);
      await waitFor('Terminal im Nebenfenster', `document.querySelector('.xterm')`);
      await waitFor('verbundener web-01-Tab im Nebenfenster', connectedTab);
      await click('.xterm-helper-textarea >> nth=0');
      await evaluate(`(document.querySelector('.terminal-panel:not([hidden]) .xterm').dataset.lockProbe = '1')`);
      await use(main);
      await click('.lock-button');
      await use(secondary);
      await waitFor('Sperrbildschirm im Nebenfenster', `document.querySelector('dialog.lock-screen[open]')`);
      if (!await evaluate(`document.querySelector('.vault-shell').inert === true`)) throw new Error('Nebenfenster ist nicht inert');
      const protectedNow = await contentProtection();
      if (protectedNow.length < 2 || protectedNow.includes(false)) throw new Error(`Fensterschutz fehlt im gesperrten Nebenfenster: ${JSON.stringify(protectedNow)}`);
      if (!await evaluate(`!document.querySelector('.lock-screen form')`)) throw new Error('Sperrbildschirm im Nebenfenster zeigt ein Formular');
      await call('ss', undefined, '?name=lock-secondary'); shots.push(path.join(SHOTS, 'lock-secondary.png'));
      await use(main);
      await waitFor('Sperrbildschirm im Hauptfenster', `document.querySelector('dialog.lock-screen[open]')`);
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]')`, { timeout: 30000 });
      await use(secondary);
      await waitFor('Nebenfenster entsperrt', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.xterm[data-lock-probe]') && ${connectedTab}`, { timeout: 30000 });
      if (!await evaluate(`document.querySelector('.vault-shell').inert === false`)) throw new Error('Nebenfenster bleibt nach dem Entsperren inert');
      if (!(await contentProtection()).every(v => v === false)) throw new Error('Fensterschutz bleibt nach dem Entsperren');
      await waitFor('Fokus im Nebenfenster-Terminal', `document.activeElement?.classList.contains('xterm-helper-textarea')`, { timeout: 5000 });
    } finally {
      // Closing the last tab closes the window, so the page may vanish mid-cleanup.
      try { await use(secondary); await closeTabs(); } catch { /* window already closed */ }
      for (const end = Date.now() + 10000; (await call('windows')).length > 1 && Date.now() < end; await pause(250));
      await use(0);
    }
  },
  // ops-01: root shell (sudo -i) with start commands; then the tab menu renames the tab without touching the session.
  async 'login-commands'() {
    const screen = `(document.querySelector('.terminal-panel:not([hidden]) .xterm-rows')?.textContent ?? '')`;
    await click('text=ops-01 >> nth=0');
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('Root-Prompt und Startbefehle', `${screen}.includes('root@web-01') && ${screen}.includes('load average')`, { timeout: 30000 });
    await pause(500);
    const uptimes = () => evaluate(`${screen}.split('load average').length - 1`);
    const before = await uptimes();
    await shot('login-commands');
    // Focus return: Escape gives the focus back to the tab, a click into the terminal keeps it there.
    await rclick('.terminal-tab:not([data-fixed])');
    await key('Escape');
    await pause(300);
    if (!await evaluate(`document.activeElement?.id.startsWith('tab-')`)) throw new Error('Fokus ging nach Escape nicht auf den Tab zurück');
    await rclick('.terminal-tab:not([data-fixed])');
    await click('.terminal-panel:not([hidden]) .xterm');
    await pause(300);
    if (!await evaluate(`!!document.activeElement?.closest('.xterm')`)) throw new Error('Fokus wurde nach Klick ins Terminal dem Tab zurückgegeben');
    await rclick('.terminal-tab:not([data-fixed])');
    await menuItem('Umbenennen');
    await fill('input.view-rename', 'Deploy');
    await key('Enter');
    await waitFor('Tab umbenannt', `document.querySelector('.terminal-tab:not([data-fixed]) .tab-name')?.textContent === 'Deploy'`);
    await pause(300);
    if (await uptimes() !== before) throw new Error('Umbenennen hat die Sitzung neu gestartet');
    await shot('tab-renamed');
  },
  // mfa-01 has a stored password, so only the second round (verification code) reaches the dialog; Escape cancels it.
  async 'auth-prompt'() {
    await click('text=mfa-01 >> nth=0');
    await key('Enter');
    await waitFor('Anmeldedialog', `document.querySelector('dialog[open] input[type=password]')`, { timeout: 30000 });
    await pause(300);
    await shot('auth-prompt');
    await key('Escape');
    await waitFor('Anmeldedialog geschlossen', `!document.querySelector('dialog[open] input[type=password]')`);
  },
  // Edit form of app-intern: jump host selection (tab Verbindung) and port forward editor (tab Weiterleitungen).
  async 'jump-form'() {
    await rclick('text=app-intern >> nth=0');
    await menuItem('Bearbeiten');
    await waitFor('Formular', `document.querySelector('section.node-editor [role=tablist]')`);
    await editorTab('Verbindung');
    await call('eval', `[...document.querySelectorAll('label')].find(l => l.textContent.trim().startsWith('Sprunghost'))?.scrollIntoView({ block: 'start' });`);
    await pause(300);
    await shot('jump-form');
    await editorTab('Weiterleitungen');
    await pause(300);
    await shot('forwards-form');
  },
  // Tabbed editor (0.40.0): tab set per type, keyboard, error jump, delete button in the bar, tab memory. Saves nothing.
  async 'editor-tabs'() {
    const fail = (step, expected, seen) => { throw new Error(`${step}: erwartet ${expected}, beobachtet ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`); };
    const visible = selector => evaluate(`!!document.querySelector(${JSON.stringify(selector)})?.offsetParent`);
    const tabTexts = () => evaluate(`[...document.querySelectorAll('section.node-editor [role=tab]')].map(t => t.textContent.trim())`);
    const activeTab = () => evaluate(`document.querySelector('section.node-editor [role=tab][aria-selected=true]')?.textContent.trim() ?? null`);
    const expectTabs = async (step, expected) => { const seen = await tabTexts(); if (JSON.stringify(seen) !== JSON.stringify(expected)) fail(step, JSON.stringify(expected), seen); };
    const expectActive = async (step, expected) => { const seen = await activeTab(); if (seen !== expected) fail(step, `aktiver Tab ${expected}`, String(seen)); };
    const openEdit = async name => {
      await rclick(`.vault-tree-row >> text=${name} >> nth=0`);
      await menuItem('Bearbeiten');
      await waitFor(`Editor ${name}`, `document.querySelector('section.node-editor [role=tablist]')`);
    };
    const cancel = async () => {
      await click('section.node-editor button.secondary-button:has-text("Abbrechen")');
      await waitFor('Editor geschlossen', `!document.querySelector('section.node-editor')`, { timeout: 8000 });
    };
    const inTree = name => evaluate(`document.body.innerText.includes(${JSON.stringify(name)})`);

    // 1. Tab set, no details, delete button first in the bar.
    await openEdit('web-01');
    await editorTab('Verbindung');
    await expectTabs('Schritt 1: Tabs von web-01', ['Verbindung', 'Sitzung', 'Weiterleitungen', 'Allgemein']);
    const details = await evaluate(count('section.node-editor details'));
    if (details !== 0) fail('Schritt 1: Aufklapper im Editor', '0 details', details);
    const del = await evaluate(`(() => { const b = document.querySelector('section.node-editor .editor-action-bar')?.firstElementChild; return { cls: b?.matches('button.danger-button') ?? false, text: b?.textContent.trim() ?? null, shown: !!b?.offsetParent }; })()`);
    if (!del.cls || del.text !== 'Löschen…' || !del.shown) fail('Schritt 1: Löschknopf als erstes Kind der Leiste', 'button.danger-button „Löschen…“ sichtbar', del);
    await pause(300);
    await shot('editor-tabs');

    // 2. Keyboard on the tab list.
    await evaluate(`(document.querySelector('section.node-editor [role=tab][aria-selected=true]').focus(), true)`);
    for (const [pressed, expected] of [['ArrowRight', 'Sitzung'], ['ArrowLeft', 'Verbindung'], ['End', 'Allgemein'], ['Home', 'Verbindung']]) {
      await key(pressed);
      await waitFor(`Taste ${pressed}`, `document.querySelector('section.node-editor [role=tab][aria-selected=true]')?.textContent.trim() === ${JSON.stringify(expected)}`, { timeout: 4000 });
      const focused = await evaluate(`document.activeElement?.getAttribute('role') === 'tab' && document.activeElement.textContent.trim() === ${JSON.stringify(expected)}`);
      if (!focused) fail(`Schritt 2: ${pressed}`, `Fokus auf Tab ${expected}`, 'Fokus woanders');
    }

    // 3. A field keeps its value across tab switches; a save error jumps to the field in its tab.
    await editorTab('Sitzung');
    await fill('input[id$="-keepaliveSeconds"]', 'abc');
    await editorTab('Verbindung');
    const kept = await evaluate(`document.querySelector('input[id$="-keepaliveSeconds"]')?.value`);
    if (kept !== 'abc') fail('Schritt 3: Wert bleibt beim Tabwechsel', 'abc', String(kept));
    await click('button[type=submit]:has-text("Verbindung speichern")');
    await waitFor('Sprung in den Tab Sitzung', `document.querySelector('section.node-editor [role=tab][aria-selected=true]')?.textContent.trim() === 'Sitzung' && document.activeElement?.id.endsWith('-keepaliveSeconds') && !!document.querySelector('[id$="-keepaliveSeconds-error"]')`, { timeout: 8000 });
    await pause(300);
    await shot('editor-tabs-error');

    // 4. Back to the saved state: the editor is clean again.
    await fill('input[id$="-keepaliveSeconds"]', '');
    await waitFor('Editor nicht geändert', `document.querySelector('button[type=submit].busy-button')?.disabled`, { timeout: 8000 });

    // 5. The delete button opens the dialog; cancelling keeps the connection.
    await click('section.node-editor .editor-action-bar .danger-button');
    await waitFor('Löschdialog', `(document.querySelector('dialog.compact-confirm[open]')?.textContent ?? '').includes('web-01')`, { timeout: 8000 });
    await click('dialog.compact-confirm[open] .secondary-button');
    await waitFor('Löschdialog zu', `!document.querySelector('dialog.compact-confirm[open]')`, { timeout: 8000 });
    if (!await inTree('web-01')) fail('Schritt 5: web-01 nach Abbrechen', 'weiter im Baum', 'fehlt');

    // 6. Tab memory: the last tab the user picked opens next, types without it fall back to "Verbindung".
    await editorTab('Weiterleitungen');
    await cancel();
    await openEdit('app-intern');
    await expectActive('Schritt 6: Gedächtnis bei app-intern', 'Weiterleitungen');

    // 3b. (runs here because app-intern is open) An invalid forward jumps to "Weiterleitungen" and focuses its port field. Saves nothing.
    await fill('input[id$="-listenPort"] >> nth=0', '0');
    await editorTab('Allgemein');
    await click('button[type=submit]:has-text("Verbindung speichern")');
    await waitFor('Sprung in den Tab Weiterleitungen', `document.querySelector('section.node-editor [role=tab][aria-selected=true]')?.textContent.trim() === 'Weiterleitungen' && document.activeElement?.id.endsWith('-listenPort') && !!document.querySelector('[id$="-forwards-error"]')`, { timeout: 8000 });
    await fill('input[id$="-listenPort"] >> nth=0', '15432');
    await waitFor('Editor nicht geändert (Weiterleitung)', `document.querySelector('button[type=submit].busy-button')?.disabled`, { timeout: 8000 });
    await editorTab('Weiterleitungen'); // the tab memory must end on a tab files-01 lacks
    await cancel();
    await openEdit('files-01');
    await expectTabs('Schritt 6: Tabs von files-01', ['Verbindung', 'Sitzung', 'Allgemein']);
    await expectActive('Schritt 6: Rückfall bei files-01', 'Verbindung');
    await cancel();

    // 7. Cluster: context in "Verbindung", namespace and links in "Cluster".
    if (await inTree('prod-k8s')) {
      await openEdit('prod-k8s');
      await expectTabs('Schritt 7: Tabs von prod-k8s', ['Verbindung', 'Cluster', 'Allgemein']);
      await expectActive('Schritt 7: Rückfall bei prod-k8s', 'Verbindung');
      if (!await visible('input[id$="-context"]')) fail('Schritt 7: Context', 'sichtbar im Tab Verbindung', 'verborgen');
      await editorTab('Cluster');
      for (const id of ['namespace', 'argoUrl']) if (!await visible(`input[id$="-${id}"]`)) fail(`Schritt 7: ${id}`, 'sichtbar im Tab Cluster', 'verborgen');
      await cancel();
    } else console.log('editor-tabs: prod-k8s fehlt im Baum, Cluster-Schritt übersprungen.');

    // 8. Folder editor: no tabs, no collapsible section, delete button first in the bar.
    if (await inTree('Staging')) {
      await rclick('.vault-tree-row >> text=Staging >> nth=0');
      await menuItem('Bearbeiten');
      await waitFor('Ordner-Editor', `document.querySelector('section.node-editor .editor-action-bar .danger-button')`);
      const folder = await evaluate(`(() => { const e = document.querySelector('section.node-editor'); const b = e.querySelector('.editor-action-bar')?.firstElementChild; return { tabs: e.querySelectorAll('[role=tablist]').length, details: e.querySelectorAll('details').length, first: b?.matches('.danger-button') ?? false, text: b?.textContent.trim() ?? null }; })()`);
      if (folder.tabs !== 0 || folder.details !== 0 || !folder.first || folder.text !== 'Löschen…') fail('Schritt 8: Ordner-Editor', 'keine Tabs, kein details, „Löschen…“ zuerst', folder);
      await click('section.node-editor button.secondary-button:has-text("Abbrechen")');
      await waitFor('Ordner-Editor geschlossen', `!document.querySelector('section.node-editor')`, { timeout: 8000 });
    } else console.log('editor-tabs: Ordner Staging fehlt im Baum, Ordner-Schritt übersprungen.');
    // The last picked tab stays; the following blocks choose their own.
  },
  // Folder icon and colour (0.42.0): folder editor block, tree icon in both themes, persistence over lock/unlock, reset.
  async 'folder-appearance'() {
    const fail = (step, expected, seen) => { throw new Error(`${step}: erwartet ${expected}, beobachtet ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`); };
    const setTheme = setting => call('eval', `await window.desktopApi.setTheme('${setting}'); return true;`);
    const STAR = '.vault-tree-row [data-icon="star"]';
    const starColor = `getComputedStyle(document.querySelector('${STAR}')).color === 'rgb(96, 165, 250)'`;
    const openEdit = async () => {
      await rclick('.vault-tree-row >> text=Staging >> nth=0');
      await menuItem('Bearbeiten');
      await waitFor('Ordner-Editor', `document.querySelector('section.node-editor .connection-appearance')`);
    };
    const closeEditor = async () => {
      await click('section.node-editor button.secondary-button:has-text("Abbrechen")');
      await waitFor('Ordner-Editor geschlossen', `!document.querySelector('section.node-editor')`, { timeout: 8000 });
    };
    // React tracks the input value: the native setter plus an input event is what triggers onChange (B4).
    const setColor = value => call('eval', `const el = document.querySelector('section.node-editor input[type=color]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
    const save = async () => {
      await click('section.node-editor button.primary-button:has-text("Änderungen speichern")');
      await pause(500);
    };

    // 1. The folder must exist: this block is an acceptance test, never skipped.
    if (!await evaluate(`document.body.innerText.includes('Staging')`)) fail('Schritt 1: Ordner Staging', 'im Baum', 'fehlt');
    try {
      // 2./3. Editor block with 20 icons, default pressed, no tabs, no details, delete first.
      await openEdit();
      const initial = await evaluate(`(() => { const e = document.querySelector('section.node-editor'); const b = e.querySelector('.editor-action-bar')?.firstElementChild;
        return { icons: e.querySelectorAll('.connection-icon-options button').length, pressed: [...e.querySelectorAll('.connection-icon-options button[aria-pressed=true]')].map(x => x.title),
          value: e.querySelector('.connection-color-value')?.textContent.trim(), colors: e.querySelectorAll('input[type=color]').length,
          tabs: e.querySelectorAll('[role=tablist]').length, details: e.querySelectorAll('details').length, first: b?.matches('.danger-button') ?? false }; })()`);
      if (initial.icons !== 20 || JSON.stringify(initial.pressed) !== '["Ordner"]' || initial.value !== 'Standard' || initial.colors !== 1 || initial.tabs !== 0 || initial.details !== 0 || !initial.first)
        fail('Schritt 3: Ordner-Editor', '20 Symbole, „Ordner“ gedrückt, „Standard“, 1 Farbwähler, keine Tabs/details, Löschen zuerst', initial);

      // 4. Star and blue.
      await click('section.node-editor .connection-icon-options button[title="Stern"]');
      await setColor('#60a5fa');
      await waitFor('Farbwert #60a5fa', `document.querySelector('section.node-editor .connection-color-value')?.textContent.trim() === '#60a5fa'`, { timeout: 5000 });
      const picked = await evaluate(`document.querySelector('section.node-editor input[type=color]').value`);
      if (picked !== '#60a5fa') fail('Schritt 4: Farbwähler', '#60a5fa', String(picked));
      await pause(300);
      await shot('folder-appearance-editor');

      // 5. Save: the tree shows the star in blue.
      await save();
      await waitFor('Stern in Blau im Baum', `document.querySelector('${STAR}') && ${starColor}`, { timeout: 8000 });

      // 6. Tree shots in dark and light.
      await closeEditor();
      await pause(300);
      await shot('folder-appearance-tree');
      await setTheme('light');
      try {
        await waitFor('prefers-color-scheme: light', `matchMedia('(prefers-color-scheme: light)').matches`, { timeout: 5000 });
        await pause(400);
        if (!await evaluate(starColor)) fail('Schritt 6: Farbe im hellen Thema', 'rgb(96, 165, 250)', 'abweichend');
        await shot('folder-appearance-tree-light');
      } finally { await setTheme('dark'); }

      // 7. Lock and unlock: the colour survives.
      await click('.lock-button');
      await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.vault-tree')`, { timeout: 30000 });
      await waitFor('Stern nach Entsperren', `document.querySelector('${STAR}') && ${starColor}`, { timeout: 8000 });
    } finally {
      // 8. Reset so that the following blocks see the original vault.
      try {
        await setTheme('dark');
        if (await evaluate(`!!document.querySelector('section.node-editor')`)) await closeEditor().catch(() => {});
        if (await evaluate(`!!document.querySelector('${STAR}')`)) {
          await openEdit();
          await click('section.node-editor .connection-icon-options button[title="Ordner"]');
          await click('section.node-editor button:has-text("Standardfarbe")');
          await save();
          await waitFor('Standardordner im Baum', `document.querySelector('.vault-tree-row [data-icon="folder"]') && !document.querySelector('${STAR}')`, { timeout: 8000 });
          if (await evaluate(`!!document.querySelector('.vault-tree-row [data-icon="folder"]').getAttribute('style')`)) console.error('Aufräumen: Ordnersymbol trägt noch ein style-Attribut');
          await closeEditor();
        }
      } catch (error) { console.error(`Aufräumen (Ordner zurücksetzen): ${error.message}`); }
    }
  },
  // app-intern through web-01: the bar shows the automatic local forward as active and the SOCKS forward as off.
  async forwards() {
    await click('text=app-intern >> nth=0');
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener app-intern-Tab', `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].some(b => b.querySelector('.tab-name')?.textContent === 'app-intern' && b.querySelector('.tab-status-connected'))`, { timeout: 30000 });
    await waitFor('Weiterleitungsleiste', `(document.querySelector('.terminal-panel:not([hidden])')?.innerText ?? '').includes('localhost:15432') && (document.querySelector('.terminal-panel:not([hidden])')?.innerText ?? '').includes('aktiv')`, { timeout: 30000 });
    await pause(300);
    await shot('forwards');
  },
  async welcome() {
    await click('.terminal-tab-add');
    await click('.connection-picker-welcome');
    await waitFor('Willkommensseite', `document.querySelector('.welcome-page')`);
    await pause(300);
    await shot('welcome');
  },
  // The ".term hier loslassen" hint must go away when a file is dropped on an area that handles the drop itself
  // and stops propagation (SFTP server pane, vault tree). A probe element plays that area; no file is opened.
  async 'file-drop'() {
    const hint = `document.querySelector('.file-drop-hint')`;
    await call('eval', `const probe = document.createElement('div'); probe.id = 'drop-probe'; document.body.append(probe);
      probe.addEventListener('dragover', event => { event.preventDefault(); event.stopPropagation(); });
      probe.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); });
      const files = () => { const data = new DataTransfer(); data.items.add(new File(['x'], 'probe.txt')); return data; };
      window.__dropProbeFiles = files;
      probe.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: files() }));
      window.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: files() }));
      return true;`);
    await waitFor('Hinweis erscheint', `!!${hint}`, { timeout: 3000 });
    await call('eval', `document.getElementById('drop-probe').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dropProbeFiles() })); return true;`);
    try {
      await waitFor('Hinweis verschwindet nach Drop auf einen eigenen Bereich', `!${hint}`, { timeout: 3000 });
    } finally {
      await call('eval', `document.getElementById('drop-probe')?.remove(); delete window.__dropProbeFiles; window.dispatchEvent(new DragEvent('dragleave', { bubbles: true })); return true;`);
    }
  },
  // Search bar over the output of uptime: Strg+Umschalt+F opens it, typing selects the first match.
  async 'terminal-search'() {
    await click(web01);
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
    await click('.xterm-helper-textarea >> nth=0');
    await call('type', 'uptime');
    await key('Enter');
    await pause(500);
    await key('Control+Shift+F');
    await waitFor('Suchfeld fokussiert', `document.activeElement?.matches('.terminal-search input')`);
    await call('type', 'load');
    await waitFor('Suchleiste mit Treffer', `!!document.querySelector('.terminal-search') && document.querySelector('.terminal-search-status')?.textContent.includes(' von ') && !!document.querySelector('${ACTIVE_DECORATION}')`);
    await searchCount('terminal-search');
    // Fill the screen so the cursor (and xterm's helper textarea) sits on the last row, then type: the host must not scroll.
    await click('.xterm-helper-textarea >> nth=0');
    for (let i = 0; i < 40; i++) await key('Enter');
    await call('type', 'x');
    await pause(500);
    await rowsBelowSearchBar('.split-terminal-stage .terminal-panel:not([hidden])', 'Terminal');
    await key('Control+Shift+F');
    await call('type', 'load');
    await pause(300);
    await shot('terminal-search');
  },
  // cat ~/LIESMICH prints two https links; the hover hint names Strg+Klick. The mouse goes to the middle of the first link.
  async 'terminal-link'() {
    await click(web01);
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
    await click('.xterm-helper-textarea >> nth=0');
    await call('type', 'cat ~/LIESMICH');
    await key('Enter');
    await waitFor('Link im Terminal', `(document.querySelector('.terminal-panel:not([hidden]) .xterm-rows')?.textContent ?? '').includes('https://intranet.demo/handbuch')`);
    await hoverLink('https://intranet.demo/handbuch');
    await waitFor('Link-Hinweis', `!!document.querySelector('.terminal-link-hint')`);
    await pause(300);
    await shot('terminal-link');
  },
  // cat ~/LINKS prints an OSC-8 link: the text is intranet.demo, the target status.intranet.demo, so the hint must name the target host.
  async 'terminal-link-osc8'() {
    await click(web01);
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
    await click('.xterm-helper-textarea >> nth=0');
    await call('type', 'cat ~/LINKS');
    await key('Enter');
    await waitFor('OSC-8-Link im Terminal', `(document.querySelector('.terminal-panel:not([hidden]) .xterm-rows')?.textContent ?? '').includes('https://intranet.demo/login')`);
    await hoverLink('https://intranet.demo/login');
    await waitFor('Link-Hinweis mit Ziel-Host', `(document.querySelector('.terminal-link-hint')?.textContent ?? '').includes('status.intranet.demo')`);
    await pause(300);
    await shot('terminal-link-osc8');
  },
  // Terminal section of the settings dialog: font, size, scrollback, cursor and blink.
  async 'settings-terminal'() {
    await click('.settings-button');
    await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
    await settingsTab('Terminal');
    await pause(300);
    await shot('settings-terminal');
    await key('Escape');
    await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
  },
  // Two tabs of web-01 in one view: the first runs a slow command, the second is selected at once; the ring marks the first when its output arrives.
  async 'tab-activity'() {
    await click(web01);
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
    await click(web01);
    await key('Enter');
    await waitFor('zwei verbundene web-01-Tabs', `${web01Connected} === 2`, { timeout: 30000 });
    await click('.terminal-tab:not([data-fixed]) >> nth=0');
    await click('.terminal-panel:not([hidden]) .xterm');
    await call('type', 'sleep 3; echo fertig');
    await key('Enter');
    await pause(300);
    await click('.terminal-tab:not([data-fixed]) >> nth=1');
    await waitFor('Ring am ersten Tab', `!!document.querySelector('.terminal-tab[data-activity]')`, { timeout: 15000 });
    await pause(300);
    await shot('tab-activity');
  },
  // Two web-01 panes side by side in one view; the broadcast mode sends one command to both and shows the warning line and chips.
  async broadcast() {
    await click(web01);
    await key('Enter');
    await waitFor('Terminal', `document.querySelector('.xterm')`);
    await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
    await click('button[aria-label^="Layout für Bereich"] >> nth=0');
    await waitFor('Layoutmenü', `document.querySelector('.pane-layout-menu')`);
    await menuButton('Nebeneinander teilen');
    await waitFor('zweiter Bereich', `document.querySelectorAll('.pane-chrome').length === 2`);
    // The split leaves the old pane empty; "Hier verbinden" focuses it, so the next sidebar Enter connects there.
    await waitFor('leerer Bereich', `!!document.querySelector('.empty-pane button')`);
    await click('.empty-pane button');
    await click(web01);
    await key('Enter');
    await waitFor('zwei verbundene web-01-Tabs', `${web01Connected} === 2`, { timeout: 30000 });
    await click('button[aria-label^="Layout für Bereich"] >> nth=0');
    await waitFor('Layoutmenü', `document.querySelector('.pane-layout-menu')`);
    await menuButton('Eingabe an alle Bereiche senden');
    await waitFor('An-alle-Kennzeichen in beiden Bereichen', `document.querySelectorAll('.broadcast-chip').length === 2`);
    await click('.terminal-panel:not([hidden]) .xterm >> nth=0');
    await call('type', 'uptime');
    await key('Enter');
    await waitFor('uptime in beiden Bereichen', `[...document.querySelectorAll('.terminal-panel:not([hidden]) .xterm-rows')].filter(rows => rows.textContent.includes('load average')).length === 2`, { timeout: 10000 });
    await pause(300);
    await shot('broadcast');
    await click('.broadcast-chip >> nth=0');
    await waitFor('Eingabe an alle beendet', `document.querySelectorAll('.broadcast-chip').length === 0`);
  },
  // Import menu for all four sources. Only OpenSSH is imported; the other dialogs are cancelled, so no registry or file beyond the fixtures is read.
  async import() {
    // Test hooks first: without them the PuTTY and WinSCP entries would read the real registry.
    await call('main', `const missing = ['SHELLHERD_PUTTY_REG_FILE', 'SHELLHERD_WINSCP_REG_FILE'].filter(name => !process.env[name]);
      if (missing.length) throw new Error('Import-Block abgebrochen, fehlt: ' + missing.join(', ') + ' (sonst läse der Block die echte Registry).');`);
    try {
      await removeImportFolder('OpenSSH-Import');
      await setOpenDialog(path.join(IMPORT_DIR, 'ssh_config'));
      await openImport('Aus OpenSSH', 'OpenSSH');
      await shot('import-openssh');
      await click('dialog.import-dialog[open] .form-actions .primary-button');
      await waitFor('Import abgeschlossen', `!document.querySelector('dialog.import-dialog[open]')`);
      await waitFor('Ergebnis-Meldung', `[...document.querySelectorAll('.toast-title')].some(t => t.textContent.includes('importiert'))`);
      await waitFor('Importordner im Baum', `[...document.querySelectorAll('.vault-tree-row')].some(r => r.textContent.includes('OpenSSH-Import'))`);
      await shot('import-result');
      await openImport('Aus PuTTY', 'PuTTY');
      await shot('import-putty');
      await cancelImport();
      await openImport('Aus WinSCP', 'WinSCP');
      await shot('import-winscp');
      await cancelImport();
      await setOpenDialog(path.join(IMPORT_DIR, 'confCons.xml'));
      await openImport('Aus mRemoteNG', 'mRemoteNG');
      // The opt-in for passwords must be visible and off by default.
      await waitFor('Häkchen Passwörter', `!!document.querySelector('dialog.import-dialog[open] .import-secrets input')`);
      if (await evaluate(`document.querySelector('dialog.import-dialog[open] .import-secrets input').checked`)) throw new Error('import: Häkchen „Passwörter mit importieren“ ist vorab an');
      await shot('import-mremoteng');
      await cancelImport();
      // Master password flow: a wrong password shows an inline error, the right one opens the preview with password badges.
      await setOpenDialog(path.join(IMPORT_DIR, 'confCons-master.xml'));
      await click('button:text-is("Neu")');
      await menuItem('Aus mRemoteNG');
      await waitFor('Master-Passwort-Formular', `!!document.querySelector('dialog.import-dialog[open] .import-master input')`);
      await fill('dialog.import-dialog[open] .import-master input', 'falsch-geraten');
      await click('dialog.import-dialog[open] form .primary-button');
      await waitFor('Inline-Fehler Master-Passwort', `!!document.querySelector('dialog.import-dialog[open] .field-error[role=alert]')`);
      await pause(300);
      await shot('import-mremoteng-password');
      await fill('dialog.import-dialog[open] .import-master input', 'demo-master');
      await click('dialog.import-dialog[open] form .primary-button');
      await waitFor('Vorschau nach Master-Passwort', `!!document.querySelector('dialog.import-dialog[open] .import-list')`);
      if (!await evaluate(`[...document.querySelectorAll('dialog.import-dialog[open] .import-badge')].some(e => e.textContent === 'mit Passwort')`)) throw new Error('import: keine Passwort-Markierung in der Vorschau');
      await cancelImport();
    } finally {
      if (await evaluate(`!!document.querySelector('dialog.import-dialog[open]')`)) { await key('Escape'); await pause(300); }
      await setOpenDialog(VAULT_FILE);
      await removeImportFolder('OpenSSH-Import');
      await removeImportFolder('mRemoteNG-Import');
    }
  },
  // Update hint: the fake release route offers the next minor version while RUN_DIR/update-available exists. The check runs at most once a day,
  // so the settings lose checkedAt, latest and the skip from the last run first. A reload does not load the new bundle, so the vault is locked and unlocked
  // instead: unlocking asks for the update again.
  async update() {
    fs.writeFileSync(UPDATE_FLAG, '');
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        const settings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
        if (settings.update) { delete settings.update.checkedAt; delete settings.update.skipped; delete settings.update.latest; }
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
      }
      await click('.lock-button');
      await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.vault-shell').inert === false`, { timeout: 30000 });
      await waitFor('Update-Knopf', `!!document.querySelector('.update-button')`, { timeout: 30000 });
      await pause(300);
      await shot('update-hint', true);
      await click('.update-button');
      await waitFor('Update-Menü', `!!document.querySelector('.context-menu[role=menu]')`);
      await pause(300);
      await shot('update-menu', true);
      // Install hook: the main process writes the launch plan to a file instead of spawning; the app stays open.
      fs.rmSync(UPDATE_LAUNCH_LOG, { force: true });
      await menuItem('Jetzt aktualisieren');
      await waitFor('Bestätigungsdialog', `!!document.querySelector('dialog.confirm-dialog[open]')`);
      await pause(300);
      await shot('update-confirm', true);
      await click('.confirm-dialog .primary-button');
      for (let i = 0; i < 100 && !fs.existsSync(UPDATE_LAUNCH_LOG); i++) await pause(100);
      if (!fs.existsSync(UPDATE_LAUNCH_LOG)) throw new Error('update: update-launch.json wurde nicht geschrieben (Hook inaktiv?)');
      const log = JSON.parse(fs.readFileSync(UPDATE_LAUNCH_LOG, 'utf8'));
      const [major, minor] = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version.split('.').map(Number);
      const win = process.platform === 'win32';
      const problems = [];
      if (log.kind !== (win ? 'setup' : 'deb')) problems.push(`kind ${log.kind}`);
      if (log.version !== `${major}.${minor + 1}.0`) problems.push(`version ${log.version}`);
      if (typeof log.script !== 'string' || !log.script.endsWith(win ? 'install.ps1' : 'install.sh')) problems.push(`script ${log.script}`);
      if (!win && !(Array.isArray(log.args) && log.args.includes('--from-app'))) problems.push('args ohne --from-app');
      if (win && !(log.env?.SHELLHERD_UPDATE_SCRIPT === log.script && log.env?.SHELLHERD_UPDATE_TARGET === 'setup')) problems.push('env SHELLHERD_UPDATE_SCRIPT/TARGET');
      fs.rmSync(UPDATE_LAUNCH_LOG, { force: true });
      if (problems.length) throw new Error(`update: Startprotokoll falsch: ${problems.join(', ')}`);
      await waitFor('Dialog zu, App läuft', `!document.querySelector('dialog.confirm-dialog[open]') && !!document.querySelector('.update-button')`, { timeout: 10000 });
      await click('.update-button');
      await waitFor('Update-Menü', `!!document.querySelector('.context-menu[role=menu]')`);
      fs.rmSync(UPDATE_FLAG, { force: true });
      await menuItem('Diese Version überspringen');
      await waitFor('Update-Knopf verschwunden', `!document.querySelector('.update-button')`);
    } finally {
      fs.rmSync(UPDATE_FLAG, { force: true });
    }
  },
  // Start list "Zuletzt benutzt": three synthetic entries (one missing), then demo.term is picked and unlocked. Main reads the list on every call,
  // so settings.json is enough. The file dialog is cancelled for the switch, else it would answer with demo.term and skip the list.
  async recent() {
    if (readme) throw new Error('recent: Der Startbildschirm zeigt Pfade mit dem Benutzernamen – kein README-Bild (R-A8)');
    if (insideHome(RUN_DIR)) console.warn(`Warnung: RUN_DIR liegt im Benutzerordner (${RUN_DIR}). Die Liste zeigt dann den Windows-Benutzernamen; Screenshot nicht teilen.`);
    const vaults = path.join(RUN_DIR, 'vaults');
    const teamOps = path.join(vaults, 'team-ops.term');
    const archive = path.join(vaults, 'archiv-2025.term'); // deliberately absent: "Datei nicht gefunden"
    fs.mkdirSync(vaults, { recursive: true });
    if (!fs.existsSync(teamOps)) fs.writeFileSync(teamOps, '');
    fs.rmSync(archive, { force: true });
    const settings = fs.existsSync(SETTINGS_FILE) ? JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) : {};
    const now = Date.now();
    settings.recentVaults = [
      { filePath: teamOps, openedAt: now },
      { filePath: VAULT_FILE, openedAt: now - 86400000 },
      { filePath: archive, openedAt: now - 30 * 86400000 },
    ];
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    await click('.lock-button');
    await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
    await click('.lock-screen .secondary-button');
    await waitFor('Wechsel-Rückfrage', `document.querySelector('dialog.compact-confirm[open]')`);
    await call('main', `electron.dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });`);
    try {
      await click('dialog.compact-confirm[open] .primary-button, dialog.compact-confirm[open] .danger-button');
      await waitFor('Liste „Zuletzt benutzt“', `${count('.recent-vault-open')} === 3`);
      await pause(300);
      await shot('start-recent');
      await click('.recent-vault-open:has-text("demo.term")');
      await waitFor('demo.term gewählt', `document.querySelector('.recent-vault-open[aria-pressed="true"]')?.textContent.includes('demo.term')`);
      await fill('input[type=password]', 'synthetic-vault-demo');
      await click('button.primary-button[type=submit]');
      await waitFor('Vault entsperrt', `!!document.querySelector('.workspace-save')?.offsetParent`, { timeout: 30000 });
    } finally {
      await setOpenDialog(VAULT_FILE);
    }
  },
  // Light scheme: setTheme sets nativeTheme.themeSource, and prefers-color-scheme must follow in the renderer (R-B3).
  // If it stays dark, Playwright emulates the scheme (V2): the block names the main value and fails, since light shots would show dark.
  async 'theme-light'() {
    const setTheme = setting => call('eval', `await window.desktopApi.setTheme('${setting}'); return true;`);
    try {
      await setTheme('light');
      try {
        await waitFor('prefers-color-scheme: light', `matchMedia('(prefers-color-scheme: light)').matches`, { timeout: 5000 });
      } catch {
        const source = await call('main', 'return electron.nativeTheme.themeSource;');
        throw new Error(source === 'light'
          ? 'prefers-color-scheme bleibt dunkel, obwohl nativeTheme hell ist (Playwright-Emulation, V2): Treiber per colorScheme lösen, nicht im Produkt'
          : `setTheme(light) setzt nativeTheme nicht auf hell (themeSource = ${source})`);
      }
      await click(web01);
      await key('Enter');
      await waitFor('Terminal', `document.querySelector('.xterm')`);
      await waitFor('verbundener web-01-Tab', `${web01Connected} === 1`);
      await click('.xterm-helper-textarea >> nth=0');
      await call('type', 'cat ~/LIESMICH');
      await key('Enter');
      await waitFor('Ausgabe im Terminal', `(document.querySelector('.terminal-panel:not([hidden]) .xterm-rows')?.textContent ?? '').includes('https://intranet.demo/handbuch')`);
      await pause(300);
      await shot('light-terminal');
      await click('text=files-01 >> nth=0');
      await key('Enter');
      await waitFor('SFTP-Liste', `${count('.file-pane-remote [role=row][data-name]')} >= 5`);
      // Local pane on the synthetic folder, as the sftp block does; without a safe folder the shot is skipped, never the real user folder.
      let local = null;
      try { local = localTarget(); } catch (error) { console.log(`light-sftp übersprungen: ${error.message}`); }
      if (local) {
        await evaluate(`document.querySelector('.file-pane-local nav[aria-label="Pfad"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
        await fill('.file-pane-local input[aria-label="Pfad"]', local.target);
        await key('Enter');
        await waitFor('lokale Spalte', `document.querySelector('.file-pane-local nav[aria-label="Pfad"]')?.textContent.includes(${JSON.stringify(local.segment)})`);
        await pause(300);
        await shot('light-sftp');
      }
      if (await evaluate(`document.body.innerText.includes('prod-k8s')`)) {
        await click('text=prod-k8s >> nth=0');
        await key('Enter');
        await waitFor('Kubernetes-Ansicht', `document.body.innerText.includes('bereit über web-01') && ${count('.kube-table tbody tr')} >= 5`);
        await pause(1500); // first metrics round
        await shot('light-kubernetes');
      } else console.log('Kubernetes übersprungen: prod-k8s fehlt im Baum.');
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab('Allgemein');
      await call('eval', `document.querySelector('dialog.settings-dialog select[aria-label="Farbschema der Oberfläche"]')?.scrollIntoView({ block: 'center' });`);
      await pause(300);
      await shot('light-settings');
      await key('Escape');
      await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
    } finally {
      await setTheme('dark');
    }
  },
  // Vault path release (no screenshot): UNC and foreign paths are refused, a dropped local path is returned normalized. Only 127.0.0.1 is ever named.
  async 'vault-path'() {
    const result = await evaluate(`(async () => {
      const msg = p => p.then(() => 'ok', e => String(e?.message ?? e));
      return [
        await msg(window.desktopApi.unlockVault({ filePath: '\\\\\\\\127.0.0.1\\\\nope\\\\x.term', password: 'x' })),
        await msg(window.desktopApi.unlockVault({ filePath: '//127.0.0.1/nope/x.term', password: 'x' })),
        await msg(window.desktopApi.unlockVault({ filePath: 'C:\\\\nope\\\\never-granted.term', password: 'x' })),
        await msg(window.desktopApi.dropVaultFile('\\\\\\\\127.0.0.1\\\\nope\\\\x.term')),
        await window.desktopApi.dropVaultFile('C:/nope/x.term'),
      ];
    })()`);
    if (!result.slice(0, 4).every(text => text.includes('vaultPathNotAllowed'))) throw new Error(`Freigabeliste greift nicht: ${JSON.stringify(result)}`);
    if (result[4] !== 'C:\\nope\\x.term') throw new Error(`Drop vom Laufwerk nicht freigegeben: ${result[4]}`);
  },
  // Server keys: the demo server is confirmed once, then the known_hosts fixture is imported (1 revoked, 3 skipped, a conflict on 127.0.0.1:2222).
  // Imported and revoked entries are removed before and after the import; confirmed ones stay.
  async 'host-keys'() {
    const cleanup = () => evaluate(`(async () => { for (const h of await window.desktopApi.knownHostsList()) if (h.origin !== 'confirmed') await window.desktopApi.knownHostsRemove(h.id); })()`);
    await cleanup();
    if (!await evaluate(`(async () => (await window.desktopApi.knownHostsList()).some(h => h.origin === 'confirmed'))()`)) {
      await click(web01);
      await key('Enter');
      await waitFor('Terminal', `document.querySelector('.xterm')`);
      await waitFor('verbundener web-01-Tab', connectedTab);
      await closeTabs();
    }
    await click('.settings-button');
    await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
    await settingsTab('Verbindungen');
    await click('dialog.settings-dialog button:has-text("Server-Schlüssel verwalten")');
    await waitFor('Server-Schlüssel-Dialog', `document.querySelector('dialog.known-hosts-dialog[open]') && ${count('.known-hosts-list li')} >= 1`);
    await pause(300);
    await shot('host-keys');
    const status = () => evaluate(`document.querySelector('.known-hosts-dialog [role=status]')?.textContent ?? ''`);
    await setOpenDialog(path.join(IMPORT_DIR, 'known_hosts'));
    try {
      await click('dialog.known-hosts-dialog button:has-text("Aus known_hosts importieren")');
      await waitFor('Import-Ergebnis', `(document.querySelector('.known-hosts-dialog [role=status]')?.textContent ?? '').includes('übersprungen')`);
      // Either the demo server is confirmed (conflict on 127.0.0.1:2222) or it is not (5 new); the revoked and skipped counts are the same.
      const message = await status();
      const confirmedCase = message.includes('4 neu') && message.includes('1 schon bekannt') && message.includes('127.0.0.1:2222');
      if (!(message.includes('1 widerrufen') && message.includes('3 übersprungen') && (confirmedCase || message.includes('5 neu')))) throw new Error(`Import-Zahlen weichen ab: ${message}`);
      // Layout guard (I-1): only the list scrolls, and the close button stays inside the viewport.
      const layout = await evaluate(`(() => {
        const list = document.querySelector('.known-hosts-list');
        const close = document.querySelector('dialog.known-hosts-dialog > .form-actions .primary-button');
        return { overflowY: list ? getComputedStyle(list).overflowY : 'none', closeInView: !!close && close.getBoundingClientRect().bottom <= innerHeight };
      })()`);
      if (layout.overflowY !== 'auto' || !layout.closeInView) throw new Error(`Server-Schlüssel-Dialog scrollt falsch: ${JSON.stringify(layout)}`);
      await pause(300);
      await shot('host-keys-import');
      await fill('dialog.known-hosts-dialog .known-hosts-tools input', 'build');
      await waitFor('Suche nach build', `${count('.known-hosts-list li')} === 1`);
      await pause(300);
      await shot('host-keys-search');
      await fill('dialog.known-hosts-dialog .known-hosts-tools input', '');
      await waitFor('Liste ohne Suche', `${count('.known-hosts-list li')} > 1`);
      const names = await evaluate(`document.querySelector('.known-hosts-list')?.textContent ?? ''`);
      if (!names.includes('Gehashter Hostname') || !names.includes('Alle Hosts')) throw new Error(`Gehashter Hostname oder Alle Hosts fehlt in der Liste: ${names}`);
    } finally {
      await setOpenDialog(VAULT_FILE);
      await cleanup();
    }
    // Closing the server key dialog returns to the settings, focus on its button (the settings dialog remounts).
    await click('dialog.known-hosts-dialog > .form-actions .primary-button');
    await waitFor('zurück in den Einstellungen', `document.querySelector('dialog.settings-dialog[open]') && !document.querySelector('dialog.known-hosts-dialog[open]') && document.activeElement?.textContent === 'Server-Schlüssel verwalten'`);
    await key('Escape');
    await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
  },
  // Windows Hello with the run-app fake: unavailable hint, enable, lock screen, cancel, unlock, stale key, open screen.
  // The fake (driver.mjs) replaces the helper, so no real Hello prompt appears. finally: fake back to ok, Hello off for the demo vault.
  async hello() {
    if (insideHome(RUN_DIR)) console.warn(`Warnung: RUN_DIR liegt im Benutzerordner (${RUN_DIR}). hello-open.png zeigt dann den Windows-Benutzernamen; Screenshot nicht teilen.`);
    const fake = mode => call('main', `process.env.SHELLHERD_HELLO_FAKE = ${JSON.stringify(mode)}; return true`);
    if (await call('main', 'return process.env.SHELLHERD_HELLO_FAKE ?? null') === null) throw new Error('hello: SHELLHERD_HELLO_FAKE fehlt – Treiber neu starten');
    const lockOpen = `!!document.querySelector('dialog.lock-screen[open]')`;
    const helloButton = text => `[...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(text)}))`;
    const lockButton = helloButton('Mit Windows Hello entsperren');
    const unlockWithPassword = async () => {
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren mit Passwort', `!document.querySelector('dialog.lock-screen[open]')`, { timeout: 30000 });
    };
    try {
      await fake('ok');
      await evaluate(`window.desktopApi.helloDisable()`);   // clean start after an aborted run
      // 1. Without Windows Hello: hint only.
      await fake('unavailable');
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab('Vault');
      await waitFor('Hinweis ohne Windows Hello', `document.querySelector('dialog.settings-dialog[open]')?.textContent.includes('Windows Hello ist auf diesem Gerät nicht eingerichtet')`);
      await key('Escape');
      await waitFor('Einstellungen geschlossen', `!document.querySelector('dialog.settings-dialog[open]')`);
      // 2. Enable in the settings.
      await fake('ok');
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab('Vault');
      await click('dialog.settings-dialog label:has-text("Mit Windows Hello entsperren") input');
      await waitFor('Eingeschaltet', `document.querySelector('dialog.settings-dialog [role=status]')?.textContent.includes('Windows Hello ist für diesen Vault eingeschaltet')`);
      // The Vault tab is selected, so the shot shows the setting without scrolling.
      await pause(300);
      await shot('hello-setting');
      await key('Escape');
      await waitFor('Einstellungen geschlossen', `!document.querySelector('dialog.settings-dialog[open]')`);
      // 3. Lock screen: the button takes the focus; a cancel stays silent.
      await click('.lock-button');
      await waitFor('Hello-Knopf', `${lockOpen} && !!${lockButton} && document.activeElement === ${lockButton}`);
      await pause(300);
      await shot('hello-lock');
      await fake('cancel');
      await evaluate(`${lockButton}.click()`);
      await waitFor('Abbruch verarbeitet', `!!${lockButton} && !${lockButton}.hasAttribute('aria-disabled')`);
      if (!await evaluate(`${lockOpen} && !document.querySelector('.lock-screen .error-message') && document.activeElement === ${lockButton}`)) throw new Error('Abbruch zeigt einen Fehler, entsperrt oder verliert den Fokus');
      // 4. Unlock with Windows Hello.
      await fake('ok');
      await evaluate(`${lockButton}.click()`);
      await waitFor('Mit Windows Hello entsperrt', `!${lockOpen}`, { timeout: 30000 });
      // 5. Re-created Hello key: message, button gone, password still works.
      await fake('reset');
      await click('.lock-button');
      await waitFor('Hello-Knopf', `${lockOpen} && !!${lockButton}`);
      await evaluate(`${lockButton}.click()`);
      await waitFor('Meldung', `document.querySelector('.lock-screen .error-message')?.textContent.includes('passt nicht mehr')`);
      await waitFor('Hello-Knopf weg', `!${lockButton}`);
      await pause(300);
      await shot('hello-stale');
      await fake('ok');
      await unlockWithPassword();
      // 5b. Switched off in the settings and locked again: no stale button, the password field keeps the focus.
      await evaluate(`window.desktopApi.helloDisable()`);
      await click('.lock-button');
      await waitFor('Sperrbildschirm ohne Hello', lockOpen);
      await pause(500);   // a stale button would vanish after the fresh status arrives (~200 ms)
      if (await evaluate(`!${lockButton} && document.activeElement === document.querySelector('.lock-screen input[type=password]')`) !== true) throw new Error('Ohne Hello verliert das Passwortfeld den Fokus oder zeigt einen veralteten Knopf');
      await unlockWithPassword();
      // 6. Open screen: "Andere Vault-Datei" → the file dialog returns the demo vault → "Mit Windows Hello öffnen".
      await evaluate(`window.desktopApi.helloEnable()`);
      await click('.lock-button');
      await waitFor('Sperrbildschirm', lockOpen);
      await click('.lock-screen .form-actions .secondary-button');
      await click('button:has-text("Trennen und wechseln")');
      await waitFor('Öffnen mit Hello', `!!${helloButton('Mit Windows Hello öffnen')}`);
      await pause(300);
      await shot('hello-open');
      await evaluate(`${helloButton('Mit Windows Hello öffnen')}.click()`);
      await waitFor('Vault offen', `!!document.querySelector('.lock-button')`, { timeout: 30000 });
    } finally {
      await fake('ok');
      if (await evaluate(lockOpen)) await unlockWithPassword();
      await evaluate(`window.desktopApi.helloDisable().catch(() => {})`);
    }
  },
  // File view entry under SSH hosts: reuse by click/Enter, new tab by menu, every discovery state, jump host; hosts are collapsed again at the end.
  async 'files-entry'() {
    const opened = [];
    const filesTab = n => n === 1 ? 'web-01 · Dateien' : `web-01 · Dateien (${n})`;
    // Count inside the panel of the named tab: hidden panels stay mounted, a document-wide count would always match.
    const panelOf = name => `document.getElementById(${tabNamed(name)}[0]?.getAttribute('aria-controls') ?? '')`;
    const rowsIn = name => `(${panelOf(name)}?.querySelectorAll('.file-pane-remote [role=row][data-name]').length ?? 0) >= 5`;
    try {
      await expandHost('web-01', opened);
      if (await evaluate(`${count('.terminal-tab:not([data-fixed])')} !== 0`)) throw new Error('Vor dem Klick ist schon ein Tab offen');
      await evaluate(`${filesEntryOf('web-01')}.querySelector('button').click()`);
      await waitFor('Dateien-Tab verbunden', `${tabConnected(filesTab(1))} && ${rowsIn(filesTab(1))}`);
      if (await evaluate(`${tabNamed('web-01')}.length !== 0`)) throw new Error('Es gibt einen Terminal-Tab web-01, die Dateiansicht darf keinen öffnen');
      // Another tab becomes active, then Enter on the focused entry must focus the open file tab instead of opening a new one.
      await click('text=files-01 >> nth=0');
      await key('Enter');
      await waitFor('Anderer Tab aktiv', `${count('.terminal-tab:not([data-fixed])')} === 2 && !${tabActive(filesTab(1))}`);
      await evaluate(`${filesEntryOf('web-01')}.querySelector('button').focus()`);
      await key('Enter');
      await waitFor('Dateien-Tab wieder aktiv', tabActive(filesTab(1)));
      if (await evaluate(`${tabNamed(filesTab(1))}.length !== 1 || ${tabNamed(filesTab(2))}.length !== 0`)) throw new Error('Enter hat einen neuen Dateien-Tab geöffnet statt den offenen zu fokussieren');
      // Context menu: always a further tab.
      await rclick('.vault-tree li:has(> .vault-tree-row .tree-toggle[aria-label*="von web-01"]) .container-row >> nth=0');
      await menuItem('SFTP öffnen');
      await waitFor('Zweiter Dateien-Tab verbunden', `${tabConnected(filesTab(2))} && ${rowsIn(filesTab(2))}`);
      await pause(300);
      await shot('files-entry');
      // Error path: the entry stays first and opens a file tab that shows the error card.
      await expandHost('legacy-app', opened);
      await waitFor('Erkennungsfehler unter legacy-app', `!!${hostItem('legacy-app')}?.querySelector('.tree-error')`);
      if (await evaluate(`${filesEntryText('legacy-app')} !== 'SFTP'`)) throw new Error('Der Eintrag ist bei Erkennungsfehler nicht mehr das erste li');
      await evaluate(`${filesEntryOf('legacy-app')}.querySelector('button').click()`);
      await waitFor('Fehlerkarte im Dateien-Tab', `!!${panelOf('legacy-app · Dateien')}?.querySelector('.connect-error')`);
      // Jump host: app-intern is reached over web-01.
      await expandHost('app-intern', opened);
      await evaluate(`${filesEntryOf('app-intern')}.querySelector('button').click()`);
      await waitFor('Dateien-Tab über Sprunghost', `${tabConnected('app-intern · Dateien')} && ${rowsIn('app-intern · Dateien')}`, { timeout: 30000 });
    } finally {
      await collapseHosts(opened);
    }
  },
  // SFTP opened from a terminal starts in the terminal's folder (cd /etc/nginx; sshd.mjs remembers the cd per connection); from the tree menu with a file tab active it starts in home.
  async 'files-cwd'() {
    const opened = [];
    const filesTab = n => n === 1 ? 'web-01 · Dateien' : `web-01 · Dateien (${n})`;
    const panelOf = name => `document.getElementById(${tabNamed(name)}[0]?.getAttribute('aria-controls') ?? '')`;
    const pathOf = name => `(${panelOf(name)}?.querySelector('.file-pane-remote nav[aria-label="Pfad"]')?.textContent ?? '')`;
    try {
      await click('text=web-01 >> nth=0');
      await key('Enter');
      await waitFor('Terminal', `document.querySelector('.xterm')`);
      await waitFor('verbundener web-01-Tab', tabConnected('web-01'));
      await pause(1500);
      await click('.xterm-helper-textarea >> nth=0');
      await call('type', 'cd /etc/nginx');
      await key('Enter');
      await pause(800);
      await click('button[aria-label="Dateien dieser SSH-Verbindung in Bereich 1 öffnen"]');
      await waitFor('Dateien-Tab im Terminal-Ordner', `${tabConnected(filesTab(1))} && ${pathOf(filesTab(1))}.includes('nginx') && !${pathOf(filesTab(1))}.includes('demo')`, { timeout: 30000 });
      await pause(300);
      await shot('files-cwd');
      // The active tab is now the file tab, so the tree entry has no terminal to ask and starts in home.
      await expandHost('web-01', opened);
      await rclick('.vault-tree li:has(> .vault-tree-row .tree-toggle[aria-label*="von web-01"]) .container-row >> nth=0');
      await menuItem('SFTP öffnen');
      await waitFor('Zweiter Dateien-Tab im Home-Ordner', `${tabConnected(filesTab(2))} && ${pathOf(filesTab(2))}.includes('demo')`, { timeout: 30000 });
    } finally {
      await collapseHosts(opened);
      await closeTabs();
    }
  },
  // View colours: settings tab Ansichten, then the red SFTP edge on the tree sub-entry and the file tab (defaults: files red, containers blue, Kubernetes yellow).
  async views() {
    const opened = [];
    await click('.settings-button');
    await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
    await settingsTab('Ansichten');
    await waitFor('Farbfelder', `${count('dialog.settings-dialog .view-swatch')} === 35`);
    await pause(300);
    await shot('settings-views');
    await key('Escape');
    await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
    try {
      await expandHost('web-01', opened);
      await evaluate(`${filesEntryOf('web-01')}.querySelector('button').click()`);
      await waitFor('Dateien-Tab verbunden', `${tabConnected('web-01 · Dateien')}`);
      if (!await evaluate(`${filesEntryOf('web-01')}.querySelector('.container-row')?.getAttribute('data-view-color') === 'red'`)) throw new Error('Die SFTP-Zeile hat keine rote Kante');
      if (!await evaluate(`${tabNamed('web-01 · Dateien')}[0]?.closest('.terminal-tab-item')?.getAttribute('data-view-color') === 'red'`)) throw new Error('Der Dateien-Tab hat keine rote Kante');
      await pause(300);
      await shot('views-edge');
    } finally {
      await collapseHosts(opened);
    }
  },
  // Container shell as a tab from the dock placeholder (no shell in the dock) and from the row menu (sshd.mjs fake: echo shell root@<name>:/# ).
  async 'container-shell-tab'() {
    const rows = id => `document.querySelector('${id}')?.textContent ?? ''`;
    const tabPrompt = (name, prompt) => `${tabConnected(name)} && [...document.querySelectorAll('.terminal-panel .xterm-rows')].some(r => r.textContent.includes(${JSON.stringify(prompt)}))`;
    await rclick('text=web-01 >> nth=0');
    await menuItem('Container-Ansicht öffnen');
    await waitFor('Container-Tabelle', `${count('.kube-table tbody tr')} >= 6`);
    await click('.kube-table tbody tr >> nth=0');
    await waitFor('Zeile api', `document.querySelector('.kube-dock-hint')?.textContent.trim() === 'api'`);
    await key('s');
    await waitFor('Platzhalter mit Tab-Knopf', `(document.querySelector('.kube-placeholder')?.textContent ?? '').includes('Die Shell startet erst auf Knopfdruck') && [...document.querySelectorAll('.kube-placeholder button')].some(b => b.textContent.trim() === 'Shell als Tab öffnen')`);
    if (await evaluate(`!!document.querySelector('.kube-dock-terminal')`)) throw new Error('Dock-Terminal vor dem Knopfdruck vorhanden');
    // Both placeholder buttons (Shell öffnen primary, Shell als Tab öffnen secondary) side by side.
    if (!await evaluate(`[...document.querySelectorAll('.kube-placeholder button')].some(b => b.textContent.trim() === 'Shell öffnen')`)) throw new Error('Platzhalter ohne Knopf „Shell öffnen“');
    await pause(300);
    await shot('container-shell-placeholder');
    await evaluate(`[...document.querySelectorAll('.kube-placeholder button')].find(b => b.textContent.trim() === 'Shell als Tab öffnen').click()`);
    await waitFor('Tab api @ web-01 mit Prompt', tabPrompt('api @ web-01', 'root@api:/#'));
    await pause(300);
    await shot('container-shell-tab');
    // Back to the view tab: the placeholder must still stand (checked before any selection change, which would reset the arm state anyway).
    await evaluate(`${tabNamed('web-01 · Container')}.concat([...document.querySelectorAll('.terminal-tab:not([data-fixed])')].filter(b => b.querySelector('.tab-status-connected') && !/@/.test(b.textContent)))[0].click()`);
    await waitFor('Container-Ansicht wieder aktiv', `!!document.querySelector('.kube-table')`);
    if (!await evaluate(`(document.querySelector('.kube-placeholder')?.textContent ?? '').includes('Die Shell startet erst auf Knopfdruck')`)) throw new Error('Platzhalter nach dem Tab-Wechsel nicht mehr da');
    if (await evaluate(`!!document.querySelector('.kube-dock-terminal')`)) throw new Error('Dock-Terminal nach dem Tab-Wechsel vorhanden');
    await rclick('.kube-table tbody tr:has-text("worker") >> nth=0');
    await menuItem('Shell als Tab öffnen');
    await waitFor('Tab worker @ web-01 verbunden', tabConnected('worker @ web-01'));
    // The new tab must be the visible one (like the api tab above), not a background tab behind the view tab.
    if (!await evaluate(tabActive('worker @ web-01'))) throw new Error('Tab worker @ web-01 ist verbunden, aber nicht aktiv: der Menüweg lässt die Container-Ansicht aktiv');
    await waitFor('Tab worker @ web-01 mit Prompt', tabPrompt('worker @ web-01', 'root@worker:/#'));
    // Logs from the row menu: same refocus path, the new tab must be in front.
    await evaluate(`${tabNamed('web-01 · Container')}[0].click()`);
    await waitFor('Container-Ansicht wieder aktiv (Logs)', `!!document.querySelector('.kube-table')`);
    await rclick('.kube-table tbody tr:has-text("redis") >> nth=0');
    await menuItem('Logs als Tab öffnen');
    await waitFor('Tab Logs: redis @ web-01 verbunden', tabConnected('Logs: redis @ web-01'));
    if (!await evaluate(tabActive('Logs: redis @ web-01'))) throw new Error('Tab Logs: redis @ web-01 ist verbunden, aber nicht aktiv: der Menüweg lässt die Container-Ansicht aktiv');
  },
  // Tree controls (0.39.0, follow-up validation §8): button-free rows, double-click, context menu (mouse and menu key), tabbed tree-actions dialog, colour picker, persistence.
  // Product faults are not worked around: a failing step names step, expectation and observation.
  async 'tree-actions'() {
    const J = JSON.stringify;
    const DLG = 'dialog.tree-actions-dialog[open]';
    const DEFAULT_QUICK = ['SSH verbinden', 'SFTP öffnen', 'Bearbeiten…'];
    const SAMPLE_QUICK = ['SSH verbinden', 'Docker öffnen', 'Bearbeiten…'];
    const LONG_NAME = 'sehr-langer-hostname-fuer-die-breitenpruefung-01';
    const fail = (step, expected, seen) => { throw new Error(`${step}: erwartet ${expected}, beobachtet ${typeof seen === 'string' ? seen : J(seen)}`); };
    const same = (a, b) => J(a) === J(b);
    const dblclick = selector => call('dblclick', selector);
    // Tree helpers: a node's name button (connection title "name — address", folder title "name") and its row.
    const nameSel = name => `.tree-node-button[title=${J(name)}], .tree-node-button[title^=${J(`${name} —`)}]`;
    const nodeButton = name => `[...document.querySelectorAll('.vault-tree .tree-node-button')].find(b => b.title === ${J(name)} || b.title.startsWith(${J(`${name} —`)}))`;
    const rowOf = name => `${nodeButton(name)}?.closest('.vault-tree-row')`;
    // Buttons in a row besides toggle and name button (must be none) and the legacy actions container (must not exist).
    const rowExtras = name => evaluate(`(() => { const r = ${rowOf(name)}; return { buttons: r.querySelectorAll('button:not(.tree-toggle):not(.tree-node-button)').length, actions: r.querySelectorAll('.tree-row-actions').length }; })()`);
    const expectNoRowButtons = async (step, name) => {
      const extras = await rowExtras(name);
      if (extras.buttons !== 0 || extras.actions !== 0) fail(`${step}: Zeile ${name}`, 'keine Knöpfe außer Pfeil und Namensknopf, kein .tree-row-actions', extras);
    };
    const rowHeight = name => evaluate(`Math.round(${rowOf(name)}.getBoundingClientRect().height * 10) / 10`);
    const hover = async name => {
      const at = await evaluate(`(() => { const r = ${nodeButton(name)}.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      await call('move', undefined, `?x=${at.x}&y=${at.y}`);
    };
    const parkMouse = () => call('move', undefined, '?x=700&y=450');
    const hasNode = name => `!!${nodeButton(name)}`;
    // Tabs by name; a second check after a pause catches a tab that appears late.
    const TABS = `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].map(b => b.querySelector('.tab-name')?.textContent ?? '')`;
    const tabList = () => evaluate(TABS);
    const expectTabs = async (step, expected) => {
      try { await waitFor(step, `JSON.stringify(${TABS}) === ${J(J(expected))}`, { timeout: 15000 }); }
      catch { fail(step, J(expected), await tabList()); }
      await pause(1500);
      const after = await tabList();
      if (!same(after, expected)) fail(`${step} (nach 1,5 s)`, J(expected), after);
    };
    // Context menu helpers.
    const menuTitle = () => evaluate(`document.querySelector('.context-menu .context-menu-title span')?.textContent.trim() ?? null`);
    const menuLabels = () => evaluate(`[...document.querySelectorAll('.context-menu [role=menuitem]')].map(i => i.querySelector('span')?.textContent.trim() ?? i.textContent.trim())`);
    const barLabels = () => evaluate(`[...document.querySelectorAll('.context-menu .context-menu-bar [role=menuitem]')].map(i => i.querySelector('span')?.textContent.trim() ?? '')`);
    const openMenu = async name => {
      await rclick(nameSel(name));
      try { await waitFor(`Kontextmenü ${name}`, `document.querySelector('.context-menu .context-menu-title span')?.textContent.trim() === ${J(name)}`, { timeout: 5000 }); }
      catch { fail(`Kontextmenü von ${name}`, `Menütitel „${name}“`, await menuTitle()); }
    };
    const closeMenu = async () => {
      if (await evaluate(`!!document.querySelector('.context-menu')`)) { await key('Escape'); await waitFor('Menü schließen', `!document.querySelector('.context-menu')`, { timeout: 5000 }); }
    };
    const expectNoDuplicates = (step, labels) => {
      const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
      if (dup.length) fail(step, 'jedes Label nur einmal', `doppelt: ${J(dup)}`);
    };
    // Dialog helpers.
    const dialogList = () => evaluate(`[...document.querySelectorAll('${DLG} .tree-actions-list .tree-actions-label')].map(s => s.textContent.trim())`);
    const dialogSelected = index => evaluate(`(() => { const s = document.querySelectorAll('${DLG} select')[${index}]; return s.options[s.selectedIndex]?.text ?? null; })()`);
    const dialogButton = label => call('eval', `const b = [...document.querySelectorAll('${DLG} button')].find(b => b.textContent.trim() === ${J(label)} && !b.disabled);
      if (!b) throw new Error('Dialogknopf fehlt: ' + ${J(label)}); b.click();`);
    const dialogSelect = (index, text) => call('eval', `const el = document.querySelectorAll('${DLG} select')[${index}]; const o = [...el.options].find(o => o.text === ${J(text)});
      if (!o) throw new Error('Option fehlt: ' + ${J(text)} + ' in ' + [...el.options].map(x => x.text).join('|'));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true }));`);
    const dialogGone = () => waitFor('Dialog schließt', `!document.querySelector('dialog.tree-actions-dialog')`, { timeout: 8000 });
    const settingsGone = async () => {
      if (await evaluate(`!!document.querySelector('dialog.settings-dialog[open]')`)) { await key('Escape'); await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`, { timeout: 8000 }); }
    };
    const openDialogFromMenu = async name => {
      await openMenu(name);
      await menuItem('Einstellungen…');
      await waitFor('Dialog „Bedienung des Verbindungsbaums“', `document.querySelector('${DLG}')`, { timeout: 8000 });
    };
    const openDialogFromSettings = async () => {
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab('Verbindungen');
      await click('.settings-tree-actions');
      await waitFor('Dialog „Bedienung des Verbindungsbaums“', `document.querySelector('${DLG}')`, { timeout: 8000 });
    };
    // Closing returns to the settings dialog when the dialog was opened from there.
    const saveDialog = async () => { await dialogButton('Speichern'); await dialogGone(); await settingsGone(); };
    // Selects in the active tab: 0 = double-click, 1 = candidate for the bar.
    const addQuick = async label => { await dialogSelect(1, label); await dialogButton('Hinzufügen'); };
    const activeTab = () => evaluate(`document.querySelector('${DLG} [role=tab][aria-selected=true]')?.textContent.trim() ?? null`);
    const dialogTab = label => call('eval', `const t = [...document.querySelectorAll('${DLG} [role=tab]')].find(t => t.textContent.trim() === ${J(label)});
      if (!t) throw new Error('Tab fehlt: ' + ${J(label)}); t.click();`);
    // Another double-click option than the selected one (SFTP tab); returns its text.
    const dialogPickOtherDouble = () => call('eval', `const el = document.querySelectorAll('${DLG} select')[0]; const o = [...el.options].find(o => o.value !== el.value);
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); return o.text;`);
    // Synthetic HTML5 drag (the driver cannot drag): one event per call so React re-renders in between.
    const dragEvent = (type, index, where) => call('eval', `const li = document.querySelectorAll('${DLG} .tree-actions-list > li')[${index}];
      if (!li) throw new Error('Listeneintrag fehlt: ${index}');
      globalThis.__taDt ??= new DataTransfer();
      const r = li.getBoundingClientRect();
      li.dispatchEvent(new DragEvent(${J(type)}, { bubbles: true, cancelable: true, dataTransfer: globalThis.__taDt, clientX: Math.round(r.left + 10), clientY: Math.round(r.top + r.height * ${where === 'before' ? 0.25 : 0.75}) }));`);
    const dragTo = async (from, to, where) => {
      await dragEvent('dragstart', from, 'before'); await pause(150);
      await dragEvent('dragover', to, where); await pause(150);
      await dragEvent('drop', to, where); await pause(150);
      await dragEvent('dragend', to, where); await pause(150);
      await call('eval', `globalThis.__taDt = undefined; return true`);
    };
    // Back to the SSH and SFTP defaults (also used by the clean-up): dialog from settings, "Standard wiederherstellen" per tab, save.
    const resetSsh = async () => {
      await openDialogFromSettings();
      await dialogTab('SFTP');
      await dialogButton('Standard wiederherstellen');
      await dialogTab('SSH');
      await dialogButton('Standard wiederherstellen');
      await saveDialog();
    };
    const createFolder = async (parent, name) => {
      if (parent) {
        await openMenu(parent);
        await menuItem(`Neu in „${parent}“`);
        await waitFor('Neu-Menü', `document.querySelector('.context-menu-heading')`, { timeout: 5000 });
        await menuItem('Neuer Ordner');
      } else {
        await click('.new-node-button');
        await menuItem('Neuer Ordner');
      }
      await waitFor('Ordnerformular', `document.querySelector('.sidebar-create-form input')`, { timeout: 5000 });
      await fill('.sidebar-create-form input', name);
      await click('.sidebar-create-form button[type=submit]');
      await waitFor(`Ordner ${name} im Baum`, hasNode(name), { timeout: 8000 });
    };
    const deleteFolder = async name => {
      await openMenu(name);
      await menuItem('Löschen…');
      await waitFor(`Löschbestätigung für ${name}`, `(document.querySelector('dialog.compact-confirm[open]')?.textContent ?? '').includes(${J(`„${name}“`)})`, { timeout: 5000 });
      await click('dialog.compact-confirm[open] .primary-button, dialog.compact-confirm[open] .danger-button');
      await waitFor(`Ordner ${name} gelöscht`, `!${hasNode(name)}`, { timeout: 8000 });
    };
    const targetFolderText = () => evaluate(`(() => { const l = [...document.querySelectorAll('label')].find(x => x.textContent.trim().startsWith('Zielordner')); const s = l?.querySelector('select'); return s ? s.options[s.selectedIndex]?.text ?? '' : null; })()`);
    const opened = [];
    let sized = false;
    let sftpDouble = null; // double-click option picked in the SFTP tab (step 9), verified after unlock (step 12)
    try {
      // 1. Initial state: hosts collapsed, SSH and SFTP back to default through settings -> Verbindungen.
      await evaluate(`[...document.querySelectorAll('.vault-tree .tree-toggle[aria-expanded=true][aria-label^="Ansichten von"]')].forEach(b => b.click())`);
      await openDialogFromSettings();
      if (await activeTab() !== 'SSH') fail('Schritt 1: aktiver Tab', '„SSH“', await activeTab());
      await dialogButton('Standard wiederherstellen');
      await dialogTab('SFTP');
      await dialogButton('Standard wiederherstellen');
      await saveDialog();
      await closeTabs();
      const sidebarWidth = await evaluate(`document.querySelector('.sidebar-container').getBoundingClientRect().width`);
      if (sidebarWidth !== 240) fail('Schritt 1: Seitenleiste', 'Standardbreite 240 px', `${sidebarWidth} px`);

      // 2. Acceptance 1: default double-click connects (one terminal tab, no file tab).
      await dblclick(nameSel('web-01'));
      await expectTabs('Schritt 2: Doppelklick auf web-01 öffnet genau ein Terminal', ['web-01']);
      await closeTabs();

      // 3. Row: no buttons at all (idle, selected, hovered, SFTP row), stable height, long name at depth 2.
      await click(nameSel('web-01'));
      await parkMouse();
      const webHeight = await rowHeight('web-01');
      const opsBefore = await rowHeight('ops-01');
      await expectNoRowButtons('Schritt 3: ausgewählt, ohne Hover', 'web-01');
      await hover('web-01');
      await expectNoRowButtons('Schritt 3: ausgewählt, mit Hover', 'web-01');
      await hover('ops-01');
      const opsAfter = await rowHeight('ops-01');
      await expectNoRowButtons('Schritt 3: mit Hover', 'ops-01');
      if (await evaluate(hasNode('files-01'))) await expectNoRowButtons('Schritt 3: SFTP-Zeile', 'files-01');
      const webAfter = await rowHeight('web-01');
      if (webHeight !== webAfter) fail('Schritt 3: Zeilenhöhe web-01 bleibt', `${webHeight} px`, `${webAfter} px`);
      if (opsBefore !== opsAfter) fail('Schritt 3: Zeilenhöhe ops-01 vor/nach Hover', `${opsBefore} px`, `${opsAfter} px`);
      await pause(300);
      await shot('tree-row');
      // Long name at depth 2 (Staging > Tiefe): created through "Neu in …", which also covers the target folder (acceptance 8).
      if (!await evaluate(hasNode('Staging'))) { console.log('Hinweis: Ordner „Staging“ fehlte im Demo-Vault und wird angelegt.'); await createFolder(null, 'Staging'); }
      await createFolder('Staging', 'Tiefe');
      await openMenu('Tiefe');
      await menuItem('Neu in „Tiefe“');
      await waitFor('Neu-Menü für Tiefe', `document.querySelector('.context-menu-heading')`, { timeout: 5000 });
      await menuItem('SSH');
      await waitFor('Verbindungsformular', `document.querySelector('input[id$="-name"]')`, { timeout: 8000 });
      const targetText = await targetFolderText();
      if (!targetText?.includes('Tiefe')) fail('Schritt 3: Zielordner im Formular nach „Neu in „Tiefe““', 'Zielordner enthält „Tiefe“', targetText);
      await fill('input[id$="-name"]', LONG_NAME);
      await fill('input[id$="-host"]', '127.0.0.1');
      await fill('input[id$="-port"]', '2222');
      await fill('input[id$="-username"]', 'demo');
      await call('eval', `const select = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.text === 'Passwort'));
        const option = [...select.options].find(o => o.text === 'Passwort');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, option.value);
        select.dispatchEvent(new Event('change', { bubbles: true }));`);
      await fill('input[id$="-password"]', 'synthetic-demo');
      await click('button:has-text("Verbindung speichern")');
      await waitFor('Verbindung mit langem Namen im Baum', hasNode(LONG_NAME), { timeout: 10000 });
      await hover(LONG_NAME);
      await pause(300);
      const longRow = await evaluate(`(() => { const b = ${nodeButton(LONG_NAME)}; const row = b.closest('.vault-tree-row'); const text = b.querySelector('.tree-node-text > span');
        return { ellipsis: text.scrollWidth > text.clientWidth, title: b.title, depthPad: row.style.paddingLeft, overflowX: row.scrollWidth > row.clientWidth + 1 }; })()`);
      if (!longRow.ellipsis) fail('Schritt 3: langer Name', 'abgeschnitten mit Ellipsis', longRow);
      if (!longRow.title.startsWith(LONG_NAME)) fail('Schritt 3: langer Name', 'title enthält den vollständigen Namen', longRow.title);
      if (longRow.depthPad !== '28px') fail('Schritt 3: langer Name', 'Tiefe 2 (padding-left 28px)', longRow.depthPad);
      if (longRow.overflowX) fail('Schritt 3: langer Name', 'Zeile ohne horizontalen Überlauf', longRow);
      await shot('tree-row-long');
      await deleteFolder('Tiefe');

      // 4. A bar action in another row's menu acts on that row, not on the selection; the menu title names the clicked row.
      await click(nameSel('web-01'));
      await openMenu('ops-01');
      await menuItem('SSH verbinden');
      await expectTabs('Schritt 4: Rechtsklick → Leiste → „SSH verbinden“ von ops-01 öffnet nur ops-01', ['ops-01']);
      await closeMenu();
      await closeTabs();

      // 5. Chevron opens no tab; the bar action "SFTP öffnen" (menu closes on the first click) opens exactly one file tab.
      await click(nameSel('web-01'));
      await click('.tree-toggle[aria-label="Ansichten von web-01 anzeigen"]');
      opened.push('web-01');
      await pause(1200);
      await expectTabs('Schritt 5: Pfeil von web-01 öffnet keinen Tab', []);
      await click(nameSel('web-01'));
      await openMenu('web-01');
      await menuItem('SFTP öffnen');
      try { await waitFor('Dateien-Tab nach „SFTP öffnen“', `${TABS}.length >= 1`, { timeout: 15000 }); } catch { fail('Schritt 5: Leiste „SFTP öffnen“', 'ein Dateien-Tab', await tabList()); }
      await pause(2000);
      const afterFiles = await tabList();
      if (afterFiles.length !== 1 || !afterFiles[0].endsWith('Dateien')) fail('Schritt 5: Leiste „SFTP öffnen“', 'genau ein Dateien-Tab, kein Terminal', afterFiles);
      await closeMenu();
      await closeTabs();

      // 6. Host menu (acceptances 7, 8): detected services, unique labels, no creation entries, edge clamping.
      await waitFor('Docker unter web-01 erkannt', `(${hostItem('web-01')}?.innerText ?? '').includes('Docker')`, { timeout: 30000 });
      await openMenu('web-01');
      await pause(300);
      await shot('tree-menu-host');
      const hostTitleHint = await evaluate(`document.querySelector('.context-menu .context-menu-title small')?.textContent.trim() ?? null`);
      if (hostTitleHint !== 'SSH') fail('Schritt 6: Menütitel von web-01', 'Hinweis „SSH“', hostTitleHint);
      const bar = await barLabels();
      if (!same(bar, DEFAULT_QUICK)) fail('Schritt 6: Leiste', J(DEFAULT_QUICK), bar);
      const labels = await menuLabels();
      const hasCluster = await evaluate(hasNode('prod-k8s'));
      const expected = ['Docker öffnen', 'Laufzeiten anzeigen', 'Container-Ansicht öffnen', 'Als Kubernetes-Cluster einrichten…', 'Umbenennen', 'Deaktivieren', 'Einstellungen…', 'Löschen…', ...(hasCluster ? ['Cluster „prod-k8s“ öffnen'] : [])];
      for (const label of expected) if (!labels.includes(label)) fail('Schritt 6: Hostmenü', `Eintrag „${label}“`, labels);
      for (const label of ['Neue Verbindung…', 'Neue Verbindung', 'SSH', 'FTP', 'Neuer Ordner']) if (labels.includes(label)) fail('Schritt 6: Hostmenü', `kein Eintrag „${label}“`, labels);
      if (!await evaluate(`[...document.querySelectorAll('.context-menu-heading')].some(h => h.textContent.trim() === 'Erkannte Dienste')`)) fail('Schritt 6: Hostmenü', 'Überschrift „Erkannte Dienste“', 'fehlt');
      expectNoDuplicates('Schritt 6: Hostmenü', labels);
      await closeMenu();
      // Menu key on the focused name button opens the menu; Esc returns the focus to that name button.
      await pause(400);
      for (const chord of ['ContextMenu', 'Shift+F10']) {
        await evaluate(`${nodeButton('web-01')}.focus()`);
        await key(chord);
        // The keyup (and the native contextmenu of the menu key) must be through before checking; a replaced menu would show up here.
        await pause(300);
        const menuState = await evaluate(`({ menus: document.querySelectorAll('.context-menu').length, title: document.querySelector('.context-menu .context-menu-title span')?.textContent.trim() ?? null, bar: document.querySelectorAll('.context-menu-bar').length })`);
        if (menuState.menus !== 1 || menuState.title !== 'web-01' || menuState.bar < 1) fail(`Schritt 6: Menü nach Loslassen der Taste ${chord}`, 'Menü von web-01 mit Leiste', J(menuState));
        await key('Escape');
        await waitFor('Menü nach Esc geschlossen', `!document.querySelector('.context-menu')`, { timeout: 5000 });
        // The focus return runs in a frame after the menu unmounts, so wait instead of taking a snapshot.
        try { await waitFor(`Fokus nach Esc (${chord})`, `document.activeElement === ${nodeButton('web-01')}`, { timeout: 2000 }); }
        catch { fail(`Schritt 6: Fokus nach Esc (${chord})`, 'Namensknopf von web-01', await evaluate(`document.activeElement?.className + ' ' + (document.activeElement?.title ?? '')`)); }
      }
      // A host that was never checked (ops-01) and one that failed (legacy-app) offer no Docker entry.
      // A right-click within 500 ms of a menu key counts as that key's contextmenu (kube-menu-trigger DEDUPE_MS).
      await pause(600);
      await openMenu('ops-01');
      const opsMenu = await menuLabels();
      if (opsMenu.includes('Docker öffnen') || opsMenu.includes('Podman öffnen')) fail('Schritt 6: nicht geprüfter Host ops-01', 'kein „Docker öffnen“', opsMenu);
      await closeMenu();
      await click('.tree-toggle[aria-label="Ansichten von legacy-app anzeigen"]');
      opened.push('legacy-app');
      await waitFor('Fehlerzustand von legacy-app', `(${hostItem('legacy-app')}?.innerText ?? '').includes('Erneut versuchen')`, { timeout: 30000 });
      await openMenu('legacy-app');
      const legacyMenu = await menuLabels();
      if (legacyMenu.includes('Docker öffnen') || legacyMenu.includes('Podman öffnen')) fail('Schritt 6: Host im Fehlerzustand legacy-app', 'kein „Docker öffnen“', legacyMenu);
      await closeMenu();
      // Edge: zoom to 200 % (a 450 px high viewport; the driver pins the viewport, so a window resize changes nothing) so the menu of the lowest row must be clamped, and open it through the context menu.
      await call('main', `const c = electron.BrowserWindow.getAllWindows()[0].webContents; globalThis.__taZoom = c.getZoomFactor(); c.setZoomFactor(2); return true`);
      sized = true;
      await waitFor('Zoom 200 %', `innerHeight <= 500`, { timeout: 8000 });
      await evaluate(`document.querySelectorAll('.vault-tree-list > li > .vault-tree-row')[document.querySelectorAll('.vault-tree-list > li > .vault-tree-row').length - 1].scrollIntoView({ block: 'end' })`);
      const lowest = await evaluate(`(() => { const rows = [...document.querySelectorAll('.vault-tree-list > li > .vault-tree-row')]; return rows.at(-1).querySelector('.tree-node-button').title.split(' — ')[0]; })()`);
      await click(nameSel(lowest));
      await rclick(nameSel(lowest));
      await waitFor('Menü der untersten Zeile', `document.querySelector('.context-menu')`, { timeout: 5000 });
      await pause(300);
      const fit = await evaluate(`(() => { const r = document.querySelector('.context-menu').getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), width: innerWidth, height: innerHeight }; })()`);
      if (fit.top < 0 || fit.left < 0 || fit.right > fit.width || fit.bottom > fit.height) fail(`Schritt 6: Menü der untersten Zeile (${lowest}) im Fenster`, 'ganz innerhalb des Fensters', fit);
      await closeMenu();
      await call('main', `electron.BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(globalThis.__taZoom ?? 1); return true`);
      sized = false;
      await waitFor('Zoom zurück', `innerHeight >= 800`, { timeout: 8000 });
      await collapseHosts(opened.splice(0));

      // 7. A disabled connection stays greyed out, its bar action is blocked with a hint; F2 on a folder.
      await openMenu('web-01');
      await menuItem('Deaktivieren');
      await waitFor('web-01 deaktiviert', `${rowOf('web-01')}?.classList.contains('is-disabled')`, { timeout: 8000 });
      // The save after "Deaktivieren" keeps the tree busy (buttons natively disabled) for a moment.
      await waitFor('Baum wieder bedienbar', `!${rowOf('web-01')}.querySelector('.tree-node-button').disabled`, { timeout: 8000 });
      await openMenu('web-01');
      const blockedAttr = await evaluate(`[...document.querySelectorAll('.context-menu .context-menu-bar [role=menuitem]')].find(i => i.textContent.trim().startsWith('SSH verbinden'))?.getAttribute('aria-disabled')`);
      if (blockedAttr !== 'true') fail('Schritt 7: Leisteneintrag „SSH verbinden“ am deaktivierten Host', 'aria-disabled="true"', String(blockedAttr));
      // aria-disabled items stay clickable and report the reason.
      await menuItem('SSH verbinden');
      try { await waitFor('Deaktiviert-Hinweis', `(document.querySelector('.toast-stack')?.textContent ?? '').includes('Verbindung deaktiviert')`, { timeout: 5000 }); }
      catch { fail('Schritt 7: Klick auf gesperrten Leisteneintrag', 'Hinweis „Verbindung deaktiviert“', await evaluate(`document.querySelector('.toast-stack')?.textContent ?? ''`)); }
      await closeMenu();
      await expectTabs('Schritt 7: gesperrter Leisteneintrag öffnet keinen Tab', []);
      // The hint toast would show up in the later shots.
      await evaluate(`document.querySelectorAll('.toast-stack .toast button').forEach(b => b.click())`);
      await waitFor('Hinweis geschlossen', `!document.querySelector('.toast-stack .toast')`, { timeout: 8000 });
      await openMenu('web-01');
      await menuItem('Aktivieren');
      await waitFor('web-01 aktiviert', `!${rowOf('web-01')}?.classList.contains('is-disabled')`, { timeout: 8000 });
      await click(nameSel('Staging'));
      await key('F2');
      await waitFor('Umbenennen-Feld', `document.querySelector('.tree-rename input')`, { timeout: 5000 });
      await key('Escape');
      await waitFor('Umbenennen beendet', `!document.querySelector('.tree-rename input')`, { timeout: 5000 });

      // 8. Folder menu, "Neu in …", target of the "Neu" menu.
      await openMenu('Staging');
      await pause(300);
      await shot('tree-menu-folder');
      const folderLabels = await menuLabels();
      if (!folderLabels.includes('Neu in „Staging“…')) fail('Schritt 8: Ordnermenü', 'Eintrag „Neu in „Staging“…“', folderLabels);
      await menuItem('Neu in „Staging“');
      await waitFor('Neu-Menü für Staging', `document.querySelector('.context-menu-heading')`, { timeout: 5000 });
      const heading = await evaluate(`document.querySelector('.context-menu-heading')?.textContent.trim()`);
      if (heading !== 'Neue Verbindung in „Staging“') fail('Schritt 8: Neu-Menü', 'Überschrift „Neue Verbindung in „Staging““', heading);
      await menuItem('SSH');
      await waitFor('Formular für Staging', `document.querySelector('input[id$="-name"]')`, { timeout: 8000 });
      const stagingTarget = await targetFolderText();
      if (!stagingTarget?.includes('Staging')) fail('Schritt 8: Zielordner im Formular', 'Zielordner enthält „Staging“', stagingTarget);
      await click('button.secondary-button:has-text("Abbrechen")');
      await waitFor('Formular geschlossen', `!document.querySelector('input[id$="-name"]')`, { timeout: 5000 });
      await click(nameSel('web-01'));
      await click('.new-node-button');
      await waitFor('Neu-Menü', `document.querySelector('.context-menu')`, { timeout: 5000 });
      if (!await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(i => i.textContent.trim().startsWith('Neuer Ordner') && !i.disabled)`)) fail('Schritt 8: „Neuer Ordner“ bei ausgewählter Verbindung', 'aktiv', 'gesperrt oder fehlt');
      await menuItem('Neuer Ordner');
      await waitFor('Ordnerformular', `document.querySelector('.sidebar-create-form')`, { timeout: 5000 });
      const folderHint = await evaluate(`document.querySelector('.sidebar-create-form .muted')?.textContent.trim() ?? ''`);
      if (!/^In: \S/.test(folderHint)) fail('Schritt 8: Hinweis im Ordnerformular (web-01 ausgewählt)', '„In: <Vault oder Ordner von web-01>“', folderHint);
      await click('.sidebar-create-form .sidebar-form-actions button:has-text("Abbrechen")');
      await waitFor('Ordnerformular geschlossen', `!document.querySelector('.sidebar-create-form')`, { timeout: 5000 });

      // 9. Dialog (acceptance 3): cancel discards, reset only edits the draft, then the sample configuration.
      await openDialogFromMenu('web-01');
      if (await activeTab() !== 'SSH') fail('Schritt 9: aktiver Tab', '„SSH“', await activeTab());
      const tabNames = await evaluate(`[...document.querySelectorAll('${DLG} [role=tab]')].map(t => t.textContent.trim())`);
      if (!same(tabNames, ['SSH', 'SFTP', 'Remotedesktop', 'Lokale Terminals und KI-Agenten', 'Kubernetes-Cluster', 'Ordner'])) fail('Schritt 9: Tabs', '6 Tabs je Verbindungstyp', tabNames);
      const initial = await dialogList();
      if (!same(initial, DEFAULT_QUICK)) fail('Schritt 9: gespeicherter Stand', J(DEFAULT_QUICK), initial);
      await evaluate(`document.querySelector('${DLG} .tree-actions-list > li button[aria-label^="SSH verbinden entfernen"]').click()`);
      await pause(200);
      if (same(await dialogList(), initial)) fail('Schritt 9: Entfernen im Entwurf', 'Liste ändert sich', 'unverändert');
      await dialogButton('Abbrechen'); await dialogGone();
      await openDialogFromMenu('web-01');
      if (!same(await dialogList(), initial)) fail('Schritt 9: Abbrechen verwirft', J(initial), await dialogList());
      await evaluate(`document.querySelector('${DLG} .tree-actions-list > li button[aria-label^="Bearbeiten… entfernen"]').click()`);
      await dialogSelect(0, 'SFTP öffnen');
      await dialogButton('Standard wiederherstellen');
      await pause(200);
      if (!same(await dialogList(), DEFAULT_QUICK) || await dialogSelected(0) !== 'SSH verbinden') fail('Schritt 9: Standard wiederherstellen', 'Standard sichtbar', { list: await dialogList(), doubleClick: await dialogSelected(0) });
      await dialogButton('Abbrechen'); await dialogGone();
      await openDialogFromMenu('web-01');
      if (!same(await dialogList(), initial)) fail('Schritt 9: gespeicherter Stand nach Abbrechen', J(initial), await dialogList());
      // Sample data: double-click "SFTP öffnen", add Docker, remove SFTP, order by drag and drop and Alt+arrow.
      await dialogSelect(0, 'SFTP öffnen');
      await addQuick('Docker öffnen');
      await evaluate(`document.querySelector('${DLG} .tree-actions-list > li button[aria-label^="SFTP öffnen entfernen"]').click()`);
      await pause(200);
      if (!same(await dialogList(), ['SSH verbinden', 'Bearbeiten…', 'Docker öffnen'])) fail('Schritt 9: Hinzufügen/Entfernen', J(['SSH verbinden', 'Bearbeiten…', 'Docker öffnen']), await dialogList());
      await dragTo(2, 0, 'before');
      if (!same(await dialogList(), ['Docker öffnen', 'SSH verbinden', 'Bearbeiten…'])) fail('Schritt 9: Drag & Drop (Docker vor SSH verbinden)', J(['Docker öffnen', 'SSH verbinden', 'Bearbeiten…']), await dialogList());
      await evaluate(`document.querySelectorAll('${DLG} .tree-actions-list > li')[0].focus()`);
      await key('Alt+ArrowDown');
      await pause(300);
      if (!same(await dialogList(), SAMPLE_QUICK)) fail('Schritt 9: Alt+Pfeil nach unten', J(SAMPLE_QUICK), await dialogList());
      const preview = await evaluate(`(() => { const p = document.querySelector('${DLG} .tree-actions-preview'); return { hidden: p?.getAttribute('aria-hidden'), icons: p?.querySelectorAll('.tree-actions-preview-icon').length, bar: p?.querySelectorAll('.context-menu-bar-item').length }; })()`);
      if (preview.hidden !== 'true' || preview.icons !== 0 || preview.bar !== 3) fail('Schritt 9: Vorschau', 'aria-hidden, keine Zeilen-Icons, Leiste mit 3 Einträgen', preview);
      if (await dialogSelected(0) !== 'SFTP öffnen') fail('Schritt 9: Doppelklick-Auswahl', 'SFTP öffnen', await dialogSelected(0));
      // Tabs: arrow keys switch (focus is on the active tab after opening); a change in SFTP plus the one in SSH are saved at once.
      await evaluate(`document.querySelector('${DLG} [role=tab][aria-selected=true]').focus()`);
      await key('ArrowRight');
      try { await waitFor('Pfeil rechts aktiviert „SFTP“', `document.querySelector('${DLG} [role=tab][aria-selected=true]')?.textContent.trim() === 'SFTP'`, { timeout: 3000 }); }
      catch { fail('Schritt 9: Pfeil rechts auf dem Tab „SSH“', 'aktiver Tab „SFTP“', await activeTab()); }
      sftpDouble = await dialogPickOtherDouble();
      await key('ArrowLeft');
      try { await waitFor('Pfeil links aktiviert „SSH“', `document.querySelector('${DLG} [role=tab][aria-selected=true]')?.textContent.trim() === 'SSH'`, { timeout: 3000 }); }
      catch { fail('Schritt 9: Pfeil links auf dem Tab „SFTP“', 'aktiver Tab „SSH“', await activeTab()); }
      if (!same(await dialogList(), SAMPLE_QUICK) || await dialogSelected(0) !== 'SFTP öffnen') fail('Schritt 9: SSH-Entwurf nach Tabwechsel', 'unveränderter Entwurf', { list: await dialogList(), doubleClick: await dialogSelected(0) });
      await pause(300);
      await shot('tree-actions-dialog');
      await dialogButton('Speichern'); await dialogGone();

      // 10. The configured double-click opens the file view; the bar action and Enter still connect.
      await dblclick(nameSel('web-01'));
      await expectTabs('Schritt 10: Doppelklick öffnet genau eine Dateiansicht', ['web-01 · Dateien']);
      await click(nameSel('web-01'));
      await openMenu('web-01');
      const configuredBar = await barLabels();
      if (!configuredBar[0]?.startsWith('SSH verbinden') || !configuredBar[1]?.startsWith('Docker öffnen')) fail('Schritt 10: Leiste im Menü von web-01', '„SSH verbinden“, „Docker öffnen“', configuredBar);
      await menuItem('SSH verbinden');
      await waitFor('Terminal-Tab web-01', `${TABS}.length === 2 && ${TABS}.some(n => n === 'web-01')`, { timeout: 15000 });
      await click(nameSel('web-01'));
      await key('Enter');
      await waitFor('zweiter Terminal-Tab durch Enter', `${TABS}.filter(n => !n.endsWith('Dateien')).length === 2`, { timeout: 15000 });
      await pause(1500);
      const tabsNow = await tabList();
      if (tabsNow.length !== 3 || tabsNow.filter(n => n.endsWith('Dateien')).length !== 1) fail('Schritt 10: Tabs', '1 Dateiansicht + 2 Terminals', tabsNow);
      await pause(300);
      await shot('tree-row-configured');
      await closeTabs();

      // 11. Empty bar: menu without bar but with every function; the preview says so.
      await openDialogFromMenu('web-01');
      for (let guard = 0; await evaluate(`${count(`${DLG} .tree-actions-list > li`)} > 0`); guard++) {
        if (guard > 8) fail('Schritt 11: Leiste im Kontextmenü leeren', 'leere Liste', await dialogList());
        await evaluate(`document.querySelector('${DLG} .tree-actions-list > li button[aria-label$="entfernen"]').click()`);
        await pause(150);
      }
      if (!await evaluate(`(document.querySelector('${DLG} .tree-actions-preview')?.textContent ?? '').includes('Keine Leiste im Kontextmenü.')`)) fail('Schritt 11: Vorschau bei leerer Leiste', '„Keine Leiste im Kontextmenü.“', 'fehlt');
      await dialogButton('Speichern'); await dialogGone();
      await click(nameSel('web-01'));
      await openMenu('web-01');
      if (await evaluate(`!!document.querySelector('.context-menu .context-menu-bar')`)) fail('Schritt 11: Menü mit leerer Leiste', 'keine Leiste', 'Leiste vorhanden');
      const plain = await menuLabels();
      for (const label of ['SSH verbinden', 'SFTP öffnen', 'Bearbeiten…', 'Umbenennen', 'Deaktivieren']) if (!plain.includes(label)) fail('Schritt 11: Menü mit leerer Leiste', `Eintrag „${label}“`, plain);
      await closeMenu();
      await openDialogFromMenu('web-01');
      await dialogSelect(0, 'SFTP öffnen');
      for (const label of SAMPLE_QUICK) await addQuick(label);
      if (!same(await dialogList(), SAMPLE_QUICK)) fail('Schritt 11: Beispieldaten wiederherstellen', J(SAMPLE_QUICK), await dialogList());
      await dialogButton('Speichern'); await dialogGone();

      // 12. Persistence across lock and unlock.
      await click('.lock-button');
      await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.vault-tree')`, { timeout: 30000 });
      await openDialogFromMenu('web-01');
      if (!same(await dialogList(), SAMPLE_QUICK) || await dialogSelected(0) !== 'SFTP öffnen') fail('Schritt 12: Beispieldaten nach Sperren/Entsperren', `${J(SAMPLE_QUICK)} + Doppelklick „SFTP öffnen“`, { list: await dialogList(), doubleClick: await dialogSelected(0) });
      await dialogTab('SFTP');
      if (await dialogSelected(0) !== sftpDouble) fail('Schritt 12: Doppelklick im Tab SFTP nach Sperren/Entsperren', sftpDouble, await dialogSelected(0));
      await dialogButton('Abbrechen'); await dialogGone();
      await dblclick(nameSel('web-01'));
      await expectTabs('Schritt 12: Doppelklick öffnet nach dem Entsperren genau eine Dateiansicht', ['web-01 · Dateien']);
      await closeTabs();

      // 12b. Colour picker: the editor has no hex text field any more, the value is readable next to the picker. Look only, nothing is saved.
      await openMenu('web-01');
      await menuItem('Bearbeiten…');
      await waitFor('Verbindungseditor von web-01', `document.querySelector('section.node-editor [role=tablist]')`, { timeout: 8000 });
      await editorTab('Allgemein');
      await waitFor('Farbwähler sichtbar', `document.querySelector('input[type=color]')?.offsetParent`, { timeout: 8000 });
      const color = await evaluate(`(() => { const f = document.querySelector('input[type=color]').closest('.node-editor'); return {
        hexLabel: [...f.querySelectorAll('label')].some(l => /Farbe \\(optional/.test(l.textContent)),
        details: f.querySelectorAll('details').length,
        picker: f.querySelectorAll('input[type=color]').length, value: f.querySelector('.connection-color-value')?.textContent.trim() ?? null }; })()`);
      if (color.hexLabel || color.details !== 0 || color.picker !== 1 || color.value !== 'Standard') fail('Schritt 12b: Farbwähler im Editor von web-01', 'kein Textfeld „Farbe (optional, #RRGGBB)“, ein Farbwähler, Wert „Standard“, kein `details`', color);
      await pause(300);
      await shot('connection-color');
      await click('button.secondary-button:has-text("Abbrechen")');
      await waitFor('Editor geschlossen', `!document.querySelector('input[type=color]')`, { timeout: 5000 });

      // 13. Type-foreign actions are not offered.
      const foreign = ['SFTP öffnen', 'Docker öffnen', 'Container-Ansicht öffnen', 'Als Kubernetes-Cluster einrichten…'];
      for (const name of ['files-01', 'prod-k8s', 'lokal-k8s']) {
        if (!await evaluate(hasNode(name))) { console.log(`Hinweis: ${name} fehlt im Demo-Vault, Schritt 13 überspringt es.`); continue; }
        await openMenu(name);
        const all = await menuLabels();
        const bad = foreign.filter(l => all.includes(l));
        if (bad.length) fail(`Schritt 13: Menü von ${name}`, 'keine typfremden Einträge', `${J(bad)} in ${J(all)}`);
        if (name === 'prod-k8s' && !all.includes('Zugangs-Host per SSH öffnen')) fail('Schritt 13: Menü von prod-k8s', 'Eintrag „Zugangs-Host per SSH öffnen“', all);
        await closeMenu();
      }
    } finally {
      // 14. Clean-up: zoom, enabled host, no leftover folder, SSH defaults, hosts collapsed, tabs closed.
      const cleanup = async (what, action) => { try { await action(); } catch (error) { console.error(`Aufräumen (${what}): ${error.message}`); } };
      await cleanup('Menüs und Dialoge', async () => {
        for (let i = 0; i < 4 && await evaluate(`!!document.querySelector('.context-menu, dialog[open]')`); i++) { await key('Escape'); await pause(300); }
        if (await evaluate(`!!document.querySelector('.sidebar-create-form')`)) await click('.sidebar-create-form .sidebar-form-actions button:has-text("Abbrechen")');
      });
      if (sized) await cleanup('Zoom', () => call('main', `electron.BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(globalThis.__taZoom ?? 1); return true`));
      await cleanup('web-01 aktivieren', async () => {
        if (await evaluate(`${rowOf('web-01')}?.classList.contains('is-disabled')`)) { await openMenu('web-01'); await menuItem('Aktivieren'); }
      });
      await cleanup('Ordner Tiefe', async () => { if (await evaluate(hasNode('Tiefe'))) await deleteFolder('Tiefe'); });
      await cleanup('SSH-Standard', resetSsh);
      await cleanup('Hosts zuklappen', () => collapseHosts(opened));
      await cleanup('Tabs schließen', closeTabs);
    }
  },
  // Close a view together with its tabs (0.44): setting under Verbindungen, one prompt with the count, "Ansicht schließen" still moves tabs.
  // Idempotent: the setting is switched back on in the finally.
  async 'close-view'() {
    const CHECK = 'dialog.settings-dialog .settings-check input[type=checkbox]';
    const CONFIRM = 'dialog.compact-confirm[open]';
    const LABEL = 'Vor dem Schließen laufender Verbindungen nachfragen';
    const fail = (step, expected, seen) => { throw new Error(`${step}: erwartet ${expected}, beobachtet ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`); };
    const viewCount = () => evaluate(count('.view-tab'));
    const tabCount = () => evaluate(count('.terminal-tab:not([data-fixed])'));
    const openSettings = async tab => {
      await click('.settings-button');
      await waitFor('Einstellungsdialog', `document.querySelector('dialog.settings-dialog[open]')`);
      await settingsTab(tab);
    };
    const closeSettings = async () => {
      await key('Escape');
      await waitFor('Einstellungen schließen', `!document.querySelector('dialog.settings-dialog[open]')`);
    };
    const setCheck = async on => {
      await openSettings('Verbindungen');
      await waitFor('Haken', `!!document.querySelector(${JSON.stringify(CHECK)})`);
      if (await evaluate(`document.querySelector(${JSON.stringify(CHECK)}).checked`) !== on) {
        await click(CHECK);
        await waitFor('Haken gespeichert', `document.querySelector(${JSON.stringify(CHECK)}).checked === ${on}`);
        await pause(500);
      }
      await closeSettings();
    };
    // New view with a terminal, a file view and a second terminal of web-01, all connected.
    const openView = async connections => {
      await click('.view-add');
      await pause(300);
      await click(web01);
      await key('Enter');
      await waitFor('Terminal web-01 verbunden', `${web01Connected} >= 1`);
      if (connections >= 2) {
        await click('.pane-action[aria-label*="Dateien"]');
        await waitFor('Dateien-Tab verbunden', tabConnected('web-01 · Dateien'));
      }
      if (connections >= 3) {
        await click(web01);
        await key('Enter');
        await waitFor('zweites Terminal verbunden', `${web01Connected} >= 2`);
      }
    };
    const viewsInitial = await viewCount();
    try {
      // 1-4. The setting sits first under Verbindungen, not under Vault.
      await openSettings('Verbindungen');
      await waitFor('Text unter Verbindungen', `document.querySelector('dialog.settings-dialog').textContent.includes(${JSON.stringify(LABEL)})`);
      if (await evaluate(`document.querySelector(${JSON.stringify(CHECK)}).checked`) !== true) fail('Haken unter Verbindungen', 'gesetzt', 'nicht gesetzt');
      await settingsTab('Vault');
      if (await evaluate(`document.querySelector('dialog.settings-dialog').textContent.includes(${JSON.stringify(LABEL)})`)) fail('Vault-Tab', 'ohne den Text', 'Text vorhanden');
      await settingsTab('Verbindungen');
      await pause(300);
      await shot('settings-close-confirm');
      await closeSettings();
      // 5-7. Three running connections, one prompt with the count, confirm.
      await openView(3);
      const viewsBefore = await viewCount();
      // The view left of the active one must become active afterwards, not a third view.
      const neighbourId = await evaluate(`(() => { const tabs = [...document.querySelectorAll('.view-tab')]; const i = tabs.findIndex(el => el.classList.contains('is-active')); return i > 0 ? tabs[i - 1].dataset.viewId : null; })()`);
      if (!neighbourId) fail('Nachbaransicht', 'eine Ansicht links der aktiven', 'keine');
      await rclick('.view-tab.is-active');
      await menuItem('Ansicht mit Verbindungen schließen');
      await waitFor('Nachfrage', `document.querySelector('${CONFIRM}')`);
      const dialogs = await evaluate(count('dialog[open]'));
      if (dialogs !== 1) fail('Nachfragen', 'genau 1 offener Dialog', String(dialogs));
      const text = await evaluate(`document.querySelector('${CONFIRM}').textContent`);
      if (!text.includes('mit Verbindungen schließen?') || !text.includes('3 aktive Verbindungen werden beendet.')) fail('Nachfrage-Text', '„mit Verbindungen schließen?“ und „3 aktive Verbindungen werden beendet.“', text);
      await pause(300);
      await shot('close-view-confirm');
      await click(`${CONFIRM} .danger-button`);
      await waitFor('Nachfrage zu', `!document.querySelector('dialog[open]')`);
      await waitFor('Ansicht weg', `${count('.view-tab')} === ${viewsBefore - 1}`);
      await waitFor('linke Nachbarin aktiv', `document.querySelector('.view-tab.is-active')?.dataset.viewId === ${JSON.stringify(neighbourId)}`, { timeout: 3000 });
      await waitFor('Tabs weg', `${count('.terminal-tab:not([data-fixed])')} === 0`);
      // 8. Counter-check: "Ansicht schließen" moves the tab on, without a prompt.
      await openView(1);
      const tabsBefore = await tabCount();
      const viewsMid = await viewCount();
      await rclick('.view-tab.is-active');
      await menuItem('Ansicht schließen');
      await waitFor('Ansicht geschlossen', `${count('.view-tab')} === ${viewsMid - 1}`);
      if (await evaluate(`!!document.querySelector('dialog[open]')`)) fail('Ansicht schließen', 'kein Dialog', 'Dialog offen');
      if (await tabCount() !== tabsBefore) fail('Ansicht schließen', `${tabsBefore} Tabs bleiben`, String(await tabCount()));
      await closeTabs();
      // 9. Setting off: no prompt for either action.
      await setCheck(false);
      await openView(1);
      const viewsOff = await viewCount();
      await rclick('.view-tab.is-active');
      await menuItem('Ansicht mit Verbindungen schließen');
      await pause(800);
      if (await evaluate(`!!document.querySelector('dialog[open]')`)) fail('Einstellung aus', 'kein Dialog', 'Dialog offen');
      await waitFor('Ansicht weg (ohne Nachfrage)', `${count('.view-tab')} === ${viewsOff - 1}`);
      await click('.view-add');
      await pause(300);
      await click(web01);
      await key('Enter');
      await waitFor('Terminal verbunden', `${web01Connected} >= 1`);
      await click('.terminal-tab-close');
      await pause(800);
      if (await evaluate(`!!document.querySelector('dialog[open]')`)) fail('Tab schließen bei ausgeschalteter Einstellung', 'kein Dialog', 'Dialog offen');
      await waitFor('Tab weg', `${count('.terminal-tab:not([data-fixed])')} === 0`);
    } finally {
      const cleanup = async (what, action) => { try { await action(); } catch (error) { console.error(`Aufräumen (${what}): ${error.message}`); } };
      await cleanup('Dialoge', async () => {
        for (let i = 0; i < 3 && await evaluate(`!!document.querySelector('dialog[open], .context-menu')`); i++) { await key('Escape'); await pause(300); }
      });
      await cleanup('Tabs schließen', closeTabs);
      // The scene's last view stays behind empty; "Ansicht schließen" removes it (no tabs, so no prompt).
      await cleanup('Ansichten', async () => {
        for (let i = 0; i < 6 && await viewCount() > viewsInitial; i++) {
          await rclick('.view-tab.is-active');
          await menuItem('Ansicht schließen');
          await pause(500);
        }
      });
      await cleanup('Einstellung wieder an', () => setCheck(true));
    }
    const violation = (await call('console')).find(message => message.text.includes('Content Security Policy'));
    if (violation) throw new Error(`CSP-Meldung in der Konsole: ${violation.text}`);
  },
  // Workspace switcher (0.43): menu and keyboard, save/dirty/Ctrl+Shift+S, name collision, three-way protection dialog,
  // manage dialog, welcome list, lock/unlock. Idempotent: the demo profile keeps vault and localStorage between runs.
  async workspaces() {
    const J = JSON.stringify;
    const fail = (step, expected, seen) => { throw new Error(`${step}: erwartet ${expected}, beobachtet ${typeof seen === 'string' ? seen : J(seen)}`); };
    const dblclick = selector => call('dblclick', selector);
    const nameSel = name => `.tree-node-button[title=${J(name)}], .tree-node-button[title^=${J(`${name} —`)}]`;
    const OWN = ['ws-dev', 'ws-prod', 'ws-legacy'];
    const MENU = '.workspace-menu[open]';
    const DLG = 'dialog.workspace-manage-dialog[open]';
    const CONFIRM = 'dialog.compact-confirm[open]';
    const FORM = '.workspace-name-form';
    const WELCOME = 'section[aria-labelledby="welcome-workspaces"]';
    const TABS = `[...document.querySelectorAll('.terminal-tab:not([data-fixed])')].map(b => b.querySelector('.tab-name')?.textContent ?? '')`;
    const head = () => evaluate(`document.querySelector('.workspace-current-name')?.textContent.trim() ?? null`);
    const tabList = () => evaluate(TABS);
    const expectHead = async (step, expected) => {
      try { await waitFor(step, `document.querySelector('.workspace-current-name')?.textContent.trim() === ${J(expected)}`, { timeout: 15000 }); }
      catch { fail(step, `Kopf „${expected}“`, String(await head())); }
    };
    const expectTabs = async (step, expected) => {
      try { await waitFor(step, `JSON.stringify(${TABS}) === ${J(J(expected))}`, { timeout: 20000 }); }
      catch { fail(step, J(expected), await tabList()); }
    };
    const menuOpen = () => evaluate(`!!document.querySelector('${MENU}')`);
    const openMenu = async () => {
      if (!await menuOpen()) { await click('.workspace-save'); await waitFor('Workspace-Menü', `document.querySelector('${MENU}')`); }
      await pause(250);
    };
    const closeMenu = async () => {
      if (!await menuOpen()) return;
      await key('Escape');
      await waitFor('Workspace-Menü zu', `!document.querySelector('${MENU}')`);
    };
    // The two-button dialog (running sessions) is confirmed; the three-button one is only asked when the caller expects it.
    const confirmIfAsked = async () => {
      for (const end = Date.now() + 1500; Date.now() < end; await pause(150)) {
        if (await evaluate(`!!document.querySelector('${CONFIRM}')`)) {
          await click(`${CONFIRM} .danger-button, ${CONFIRM} .primary-button`);
          await waitFor('Rückfrage zu', `!document.querySelector('${CONFIRM}')`);
          return;
        }
      }
    };
    const entry = name => call('eval', `const item = [...document.querySelectorAll('.workspace-menu-entry')].find(e => e.querySelector('.workspace-menu-entry-name')?.textContent === ${J(name)});
      if (!item) throw new Error('Menüeintrag „Wechseln zu“ fehlt: ' + ${J(name)}); item.click();`);
    const saveNewForm = async name => {
      await openMenu();
      await menuItem('Als neuen Workspace speichern');
      await waitFor('Namensformular', `document.querySelector('${MENU} ${FORM} input')`);
      await fill(`${FORM} input`, name);
      await click(`${FORM} button[type=submit]`);
    };
    const openManage = async () => {
      await openMenu();
      await menuItem('Workspaces verwalten');
      await waitFor('Verwalten-Dialog', `document.querySelector('${DLG}')`);
      await pause(300);
    };
    const closeManage = async () => {
      await click(`${DLG} .workspace-manage-footer .primary-button`);
      await waitFor('Verwalten-Dialog zu', `!document.querySelector('${DLG}')`);
      // closeDialogs returns focus in requestAnimationFrame; rAF is throttled while the window is occluded.
      try { await waitFor('Fokus auf dem Umschalter', `document.activeElement?.matches('summary.workspace-save')`, { timeout: 3000 }); }
      catch { fail('Verwalten schließen', 'Fokus auf dem Umschalter', 'woanders'); }
    };
    const manageNames = () => evaluate(`[...document.querySelectorAll('${DLG} .workspace-manage-name')].map(e => e.textContent)`);
    const rowSummary = name => evaluate(`[...document.querySelectorAll('${DLG} .workspace-manage-list > li')].find(l => l.querySelector('.workspace-manage-name')?.textContent === ${J(name)})?.querySelector('small')?.textContent ?? null`);
    const rowButton = (name, label) => call('eval', `const li = [...document.querySelectorAll('${DLG} .workspace-manage-list > li')].find(l => l.querySelector('.workspace-manage-name')?.textContent === ${J(name)});
      const b = li && [...li.querySelectorAll('.workspace-manage-actions button')].find(b => b.textContent.trim().startsWith(${J(label)}));
      if (!b) throw new Error('Zeilenknopf fehlt: ' + ${J(name)} + ' / ' + ${J(label)}); b.click();`);
    const ROW = name => `[...document.querySelectorAll('${DLG} .workspace-manage-list > li')].find(l => l.querySelector('.workspace-manage-name')?.textContent === ${J(name)})`;
    const rowConnections = name => evaluate(`[...(${ROW(name)}?.querySelectorAll('ul.workspace-manage-connections li') ?? [])].map(l => ({ text: l.textContent, missing: l.classList.contains('is-missing') }))`);
    const rowColorValue = name => evaluate(`${ROW(name)}?.querySelector('.workspace-manage-color .connection-color-value')?.textContent ?? null`);
    const RGB_BLUE = 'rgb(96, 165, 250)';
    const dotColor = selector => evaluate(`(() => { const d = document.querySelector(${J(selector)}); return d ? getComputedStyle(d).backgroundColor : null; })()`);
    const deleteRow = async name => {
      await rowButton(name, 'Löschen');
      await waitFor(`Löschrückfrage ${name}`, `document.querySelector('${CONFIRM}')`);
      await click(`${CONFIRM} .danger-button, ${CONFIRM} .primary-button`);
      await waitFor(`${name} gelöscht`, `!document.querySelector('${CONFIRM}')`);
    };
    const manageItemEnabled = () => evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(i => i.textContent.trim().startsWith('Workspaces verwalten') && !i.disabled)`);
    const closeOneTab = async () => {
      await click('.terminal-tab-close');
      await confirmIfAsked();
    };
    const unlockUi = async () => {
      await fill('.lock-screen input[type=password]', 'synthetic-vault-demo');
      await click('.lock-screen .primary-button');
      await waitFor('Entsperren', `!document.querySelector('dialog.lock-screen[open]') && document.querySelector('.workspace-save')?.offsetParent`, { timeout: 30000 });
    };

    // Deletes every scene workspace (case-insensitive prefix), closes an active one, closes all tabs.
    const tidy = async () => {
      await closeTabs();
      await openMenu();
      if (await manageItemEnabled()) {
        await menuItem('Workspaces verwalten');
        await waitFor('Verwalten-Dialog', `document.querySelector('${DLG}')`);
        for (let guard = 0; guard < 20; guard++) {
          const own = (await manageNames()).filter(n => OWN.some(p => n.toLowerCase().startsWith(p)));
          if (!own.length) break;
          await deleteRow(own[0]);
          await pause(300);
        }
        await closeManage();
      } else await closeMenu();
      if (await head() !== 'Kein Workspace') {
        await openMenu();
        await menuItem('Workspace schließen');
        await confirmIfAsked();
        await expectHead('Aufräumen: Workspace schließen', 'Kein Workspace');
      }
      await closeTabs();
    };

    let seeded = false;
    let manyTotal = 0;
    try {
      // 1. Tidy up the leftovers of earlier runs.
      await tidy();

      // 2. Legacy duplicates (the UI no longer creates them): seeded through the vault IPC while locked, then unlocked through the UI.
      await click('.lock-button');
      await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
      try {
        manyTotal = await call('eval', `const r = await window.desktopApi.unlockVault({ filePath: ${J(VAULT_FILE)}, password: 'synthetic-vault-demo' });
          const web = r.vault.nodes.find(n => n.name === 'web-01');
          if (!web) throw new Error('web-01 fehlt im Demo-Vault');
          const make = name => ({ id: crypto.randomUUID(), name, layout: { type: 'pane', connectionIds: [web.id] } });
          const all = [];
          const collect = list => { for (const n of list) { if (n.type === 'connection') all.push(n.id); else if (n.children) collect(n.children); } };
          collect(r.vault.nodes);
          if (all.length < 7) throw new Error('weniger als 7 Verbindungen im Demo-Vault');
          const many = { id: crypto.randomUUID(), name: 'ws-legacy-viele', layout: { type: 'pane', connectionIds: all } };
          await window.desktopApi.saveCurrentVault({ vault: { ...r.vault, workspaces: [...r.vault.workspaces, make('ws-legacy'), make('WS-LEGACY'), many] }, baseRevision: r.revision });
          await window.desktopApi.lockVault();
          return all.length;`);
        seeded = true;
      } catch (error) {
        console.log(`Duplikat-Seed nicht möglich: ${error.message}`);
      }
      await unlockUi();
      await expectHead('Schritt 2: Kopf nach dem Entsperren', 'Kein Workspace');

      // 3. Start state: no workspace, no badge, no extra save button; keyboard in the menu.
      if (await evaluate(`!!document.querySelector('.workspace-dirty')`)) fail('Schritt 3: Markierung „geändert“', 'keine', 'sichtbar');
      if (await evaluate(`[...document.querySelectorAll('.app-header button')].some(b => b.textContent.trim() === 'Speichern')`)) fail('Schritt 3: Kopfzeile', 'kein eigener „Speichern“-Knopf', 'vorhanden');
      if (await evaluate(`!!document.querySelector('.workspace-switcher select')`)) fail('Schritt 3: Umschalter', 'kein <select>', 'vorhanden');
      if (await evaluate(`document.querySelector('.workspace-save')?.getAttribute('aria-haspopup')`) !== 'menu') fail('Schritt 3: Summary', 'aria-haspopup="menu"', 'fehlt');
      await evaluate(`(document.querySelector('.workspace-save').focus(), true)`);
      await key('Enter');
      await waitFor('Menü per Enter', `document.querySelector('${MENU}')`);
      await pause(300);
      const focusedItem = () => evaluate(`(() => { const a = document.activeElement; return a?.getAttribute('role') === 'menuitem' ? a.textContent.trim() : null; })()`);
      const first = await focusedItem();
      if (!first) fail('Schritt 3: Fokus beim Öffnen', 'erster aktiver Menüeintrag', String(first));
      if (await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(i => i.textContent.trim().startsWith('Speichern'))`)) fail('Schritt 3: Menü ohne aktiven Workspace', 'kein Eintrag „Speichern“', 'vorhanden');
      await key('End');
      const last = await focusedItem();
      if (await manageItemEnabled() && !last?.startsWith('Workspaces verwalten')) fail('Schritt 3: Ende', 'Fokus auf „Workspaces verwalten …“', String(last));
      await key('Home');
      if (await focusedItem() !== first) fail('Schritt 3: Pos1', `Fokus auf „${first}“`, String(await focusedItem()));
      await key('ArrowDown');
      const second = await focusedItem();
      if (!second || second === first) fail('Schritt 3: Pfeil ab', 'nächster Eintrag', String(second));
      await key('ArrowUp');
      if (await focusedItem() !== first) fail('Schritt 3: Pfeil auf', `zurück auf „${first}“`, String(await focusedItem()));
      await key('ArrowUp');
      if (await focusedItem() !== last) fail('Schritt 3: Pfeil auf am Anfang', `Umlauf auf „${last}“`, String(await focusedItem()));
      await key('Tab');
      await waitFor('Menü zu per Tab', `!document.querySelector('${MENU}')`);
      if (!await evaluate(`document.activeElement === document.querySelector('.workspace-save')`)) fail('Schritt 3: Tab im Menü', 'Fokus auf dem Umschalter', 'woanders');
      await key('Enter');
      await waitFor('Menü erneut per Enter', `document.querySelector('${MENU}')`);
      await key('Escape');
      await waitFor('Menü zu per Escape', `!document.querySelector('${MENU}')`);
      if (!await evaluate(`document.activeElement === document.querySelector('.workspace-save')`)) fail('Schritt 3: Escape', 'Fokus auf dem Umschalter', 'woanders');
      if (await evaluate(`!!document.querySelector('dialog[open]')`)) fail('Schritt 3: Escape im Menü', 'kein Dialog offen', 'Dialog offen');
      await openMenu();
      if (seeded) {
        const dup = await evaluate(`[...document.querySelectorAll('.workspace-menu-entry')].filter(e => /^ws-legacy$/i.test(e.querySelector('.workspace-menu-entry-name')?.textContent) && e.querySelector('.workspace-badge-duplicate')?.textContent === 'doppelt').length`);
        if (dup !== 2) fail('Schritt 2: Menü', 'ws-legacy und WS-LEGACY, beide „doppelt“', `${dup} Einträge mit Badge`);
      }
      const disabledSave = await evaluate(`[...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.trim().startsWith('Als neuen Workspace speichern'))?.disabled`);
      if (disabledSave !== true) fail('Schritt 3: „Als neuen Workspace speichern …“ ohne Tabs', 'gesperrt', String(disabledSave));
      await pause(400);
      await shot('workspace-none');
      await closeMenu();

      // 4. Create: web-01 and ops-01 connected, saved as ws-dev.
      await dblclick(nameSel('web-01'));
      await dblclick(nameSel('ops-01'));
      await expectTabs('Schritt 4: Tabs web-01, ops-01', ['web-01', 'ops-01']);
      await saveNewForm('ws-dev');
      await expectHead('Schritt 4: Kopf nach dem Anlegen', 'ws-dev');
      await waitFor('Hinweis „gespeichert“', `document.body.innerText.includes('Workspace „ws-dev“ gespeichert')`, { timeout: 8000 });
      if (await evaluate(`!!document.querySelector('.workspace-dirty')`)) fail('Schritt 4: Markierung nach dem Speichern', 'keine', 'sichtbar');

      // 5. Collision: WS-DEV offers to overwrite ws-dev; the name and the single entry stay.
      await saveNewForm('WS-DEV');
      await waitFor('Kollisionsmeldung', `document.querySelector('${FORM} .area-error')`);
      const collision = await evaluate(`document.querySelector('${FORM} .area-error').textContent`);
      if (!collision.includes('Es gibt schon einen Workspace „ws-dev“.')) fail('Schritt 5: Meldung', 'Es gibt schon einen Workspace „ws-dev“.', collision);
      const overwrite = await evaluate(`[...document.querySelectorAll('${FORM} .area-error button')].map(b => b.textContent.trim())`);
      if (J(overwrite) !== J(['„ws-dev“ überschreiben'])) fail('Schritt 5: Knopf', '„ws-dev“ überschreiben', overwrite);
      await pause(300);
      await shot('workspace-name-exists');
      await click(`${FORM} .area-error button`);
      await waitFor('Menü zu nach dem Überschreiben', `!document.querySelector('${MENU}')`);
      await openManage();
      const afterOverwrite = (await manageNames()).filter(n => n.toLowerCase() === 'ws-dev');
      if (J(afterOverwrite) !== J(['ws-dev'])) fail('Schritt 5: Einträge nach dem Überschreiben', 'genau ein „ws-dev“', afterOverwrite);
      await closeManage();
      await expectHead('Schritt 5: Kopf', 'ws-dev');

      // 6. Dirty and shortcut.
      await dblclick(nameSel('web-01'));
      await waitFor('Markierung „geändert“', `document.querySelector('.workspace-dirty')?.textContent.trim() === 'geändert'`, { timeout: 10000 });
      await key('Control+Shift+S');
      await waitFor('Markierung weg nach Strg+Umschalt+S', `!document.querySelector('.workspace-dirty')`, { timeout: 10000 });
      await expectHead('Schritt 6: Kopf', 'ws-dev');

      // 7. Switching with unsaved changes: three buttons; save and switch, cancel, switch without saving.
      await saveNewForm('ws-prod');
      await expectHead('Schritt 7: ws-prod angelegt', 'ws-prod');
      await closeOneTab();
      await waitFor('ws-prod geändert', `document.querySelector('.workspace-dirty')`, { timeout: 10000 });
      await openMenu();
      await entry('ws-dev');
      await waitFor('Schutzdialog', `document.querySelector('${CONFIRM}')`);
      const buttons = await evaluate(`[...document.querySelectorAll('${CONFIRM} .form-actions button')].map(b => b.textContent.trim())`);
      // The danger button is a BusyButton with a hidden busy label, so the text is matched by its start.
      if (buttons.length !== 3 || buttons[0] !== 'Abbrechen' || !buttons[1].startsWith('Ohne Speichern wechseln') || buttons[2] !== 'Speichern und wechseln') fail('Schritt 7: Knöpfe', 'Abbrechen, Ohne Speichern wechseln, Speichern und wechseln', buttons);
      const dialogFocus = await evaluate(`document.activeElement?.textContent.trim()`);
      if (dialogFocus !== 'Abbrechen') fail('Schritt 7: Fokus im Dialog', 'Abbrechen', String(dialogFocus));
      await pause(300);
      await shot('workspace-switch');
      await click(`${CONFIRM} .form-actions button:has-text("Speichern und wechseln")`);
      await expectHead('Schritt 7: Kopf nach „Speichern und wechseln“', 'ws-dev');
      await waitFor('ws-dev Tabs', `${TABS}.length === 3`, { timeout: 20000 });
      await openManage();
      const prodSummary = await rowSummary('ws-prod');
      if (!/\b2 Tabs\b/.test(prodSummary ?? '')) fail('Schritt 7: ws-prod gespeichert', 'Zusammenfassung mit 2 Tabs', String(prodSummary));
      await closeManage();
      // Cancel keeps everything as it is.
      await closeOneTab();
      await waitFor('ws-dev geändert', `document.querySelector('.workspace-dirty')`, { timeout: 10000 });
      await openMenu();
      await entry('ws-prod');
      await waitFor('Schutzdialog (Abbrechen)', `document.querySelector('${CONFIRM}')`);
      await click(`${CONFIRM} .form-actions button:has-text("Abbrechen")`);
      await waitFor('Dialog zu nach Abbrechen', `!document.querySelector('${CONFIRM}')`);
      await pause(300);
      const afterCancel = { head: await head(), dirty: await evaluate(`!!document.querySelector('.workspace-dirty')`), tabs: (await tabList()).length };
      if (afterCancel.head !== 'ws-dev' || !afterCancel.dirty || afterCancel.tabs !== 2) fail('Schritt 7: nach Abbrechen', 'ws-dev, geändert, 2 Tabs', afterCancel);
      // Switch without saving: ws-prod opens, ws-dev keeps its three tabs.
      await openMenu();
      await entry('ws-prod');
      await waitFor('Schutzdialog (ohne Speichern)', `document.querySelector('${CONFIRM}')`);
      await click(`${CONFIRM} .form-actions button:has-text("Ohne Speichern wechseln")`);
      await expectHead('Schritt 7: Kopf nach „Ohne Speichern wechseln“', 'ws-prod');
      await waitFor('ws-prod Tabs', `${TABS}.length === 2`, { timeout: 20000 });
      await openManage();
      const devSummary = await rowSummary('ws-dev');
      if (!/\b3 Tabs\b/.test(devSummary ?? '')) fail('Schritt 7: ws-dev unverändert', 'Zusammenfassung mit 3 Tabs', String(devSummary));
      await closeManage();
      await openMenu();
      await entry('ws-dev');
      await confirmIfAsked();
      await expectHead('Schritt 7: zurück zu ws-dev', 'ws-dev');
      await waitFor('ws-dev Tabs (zurück)', `${TABS}.length === 3`, { timeout: 20000 });
      const devTabNames = await tabList();

      // 8. Manage dialog.
      await openManage();
      if (!await evaluate(`document.activeElement?.closest('${DLG}') !== null`)) fail('Schritt 8: Fokus im Dialog', 'im Dialog', 'außerhalb');
      // Connection list in tab order, each once; then the colour (picker input + change, as the native picker fires them).
      // Tabs of the same connection carry a counter suffix "(n)"; the list shows the connection once.
      const devTabs = [...new Set(devTabNames.map(n => n.replace(/ \(\d+\)$/, '')))];
      const devConns = await rowConnections('ws-dev');
      if (JSON.stringify(devConns.map(c => c.text)) !== J(devTabs) || devConns.some(c => c.missing)) fail('Schritt 8: Verbindungsliste ws-dev', J(devTabs), devConns);
      await call('eval', `const li = ${ROW('ws-dev')};
        const input = li?.querySelector('.workspace-manage-color input[type=color]');
        if (!input) throw new Error('Farbwähler fehlt in der Zeile ws-dev');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#60a5fa');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));`);
      try { await waitFor('Farbe #60a5fa gespeichert', `${ROW('ws-dev')}?.querySelector('.connection-color-value')?.textContent === '#60a5fa' && ![...${ROW('ws-dev')}.querySelectorAll('button:not(.workspace-manage-color button)')].some(b => b.disabled)`, { timeout: 15000 }); }
      catch { fail('Schritt 8: Farbe setzen', '#60a5fa ohne gesperrte Knöpfe', String(await rowColorValue('ws-dev'))); }
      await rowButton('ws-dev', 'Duplizieren');
      await waitFor('ws-dev Kopie', `[...document.querySelectorAll('${DLG} .workspace-manage-name')].some(e => e.textContent === 'ws-dev Kopie')`);
      if (await head() !== 'ws-dev') fail('Schritt 8a: Kopie wird nicht aktiv', 'Kopf ws-dev', String(await head()));
      if (await rowColorValue('ws-dev Kopie') !== '#60a5fa') fail('Schritt 8a: Kopie übernimmt die Farbe', '#60a5fa', String(await rowColorValue('ws-dev Kopie')));
      await closeManage();
      // Dots: switcher (active ws-dev) and menu (copy coloured, ws-prod empty placeholder, names aligned).
      if (await dotColor('.workspace-save .workspace-dot') !== RGB_BLUE) fail('Punkt im Umschalter', RGB_BLUE, String(await dotColor('.workspace-save .workspace-dot')));
      await openMenu();
      const dots = await evaluate(`(() => {
        const info = name => {
          const span = [...document.querySelectorAll('.workspace-menu-entry-name')].find(e => e.textContent === name);
          const dot = span?.querySelector('.workspace-dot');
          const text = span && [...span.childNodes].find(n => n.nodeType === 3);
          const range = document.createRange();
          if (text) range.selectNodeContents(text);
          return span ? { dot: !!dot, empty: !!dot?.classList.contains('is-empty'), color: dot ? getComputedStyle(dot).backgroundColor : null, left: text ? range.getBoundingClientRect().left : null } : null;
        };
        return { copy: info('ws-dev Kopie'), prod: info('ws-prod') };
      })()`);
      if (!dots.copy?.dot || dots.copy.empty || dots.copy.color !== RGB_BLUE) fail('Schritt 8: Punkt „ws-dev Kopie“ im Menü', RGB_BLUE, dots.copy);
      if (!dots.prod?.dot || !dots.prod.empty) fail('Schritt 8: Platzhalter „ws-prod“ im Menü', '.workspace-dot.is-empty', dots.prod);
      if (Math.abs(dots.copy.left - dots.prod.left) > 1) fail('Schritt 8: Namen im Menü bündig', 'gleiche linke Kante (±1 px)', dots);
      const overflow = await evaluate(`(() => { const m = document.querySelector('.workspace-menu-content'); return m ? { scrollWidth: m.scrollWidth, clientWidth: m.clientWidth } : null; })()`);
      if (!overflow || overflow.scrollWidth > overflow.clientWidth) fail('Schritt 8: Menü ohne waagerechten Überlauf', 'scrollWidth <= clientWidth', overflow);
      await pause(300);
      await shot('workspace-color');
      await closeMenu();
      await openManage();
      await rowButton('ws-dev Kopie', 'Umbenennen');
      await waitFor('Umbenennen-Feld', `document.querySelector('${DLG} .workspace-manage-list input:not([type=color])')`);
      await fill(`${DLG} .workspace-manage-list input:not([type=color])`, 'WS-PROD');
      await key('Enter');
      await waitFor('Fehler beim Umbenennen', `document.querySelector('${DLG} .field-error')`);
      const renameError = await evaluate(`document.querySelector('${DLG} .field-error').textContent`);
      if (!renameError.includes('Es gibt schon einen Workspace „ws-prod“.')) fail('Schritt 8a: Fehlertext', 'Es gibt schon einen Workspace „ws-prod“.', renameError);
      if (await evaluate(`document.querySelector('${DLG} .workspace-manage-list input:not([type=color])')?.getAttribute('aria-invalid')`) !== 'true') fail('Schritt 8a: Feld', 'aria-invalid="true"', 'fehlt');
      await key('Escape');
      await pause(300);
      if (await evaluate(`!!document.querySelector('${DLG} .workspace-manage-list input:not([type=color])')`)) fail('Schritt 8a: Escape', 'Umbenennen beendet', 'Feld noch da');
      if (!await evaluate(`!!document.querySelector('${DLG}')`)) fail('Schritt 8a: Escape', 'Dialog bleibt offen', 'Dialog zu');
      const activeBadge = await evaluate(`[...document.querySelectorAll('${DLG} .workspace-manage-list > li')].find(l => l.querySelector('.workspace-manage-name')?.textContent === 'ws-dev')?.querySelector('.workspace-badge-active')?.textContent ?? null`);
      if (activeBadge !== 'aktiv') fail('Schritt 8: Badge am aktiven Workspace', 'aktiv', String(activeBadge));
      if (seeded) {
        const hint = await evaluate(`[...document.querySelectorAll('${DLG} .workspace-duplicate-hint')].map(p => p.textContent)`);
        if (!hint.some(text => /^2 Workspaces heißen „ws-legacy“/i.test(text))) fail('Schritt 8b: Duplikat-Hinweis', '2 Workspaces heißen „ws-legacy“', hint);
        // The demo vault may hold other duplicates (dev/DEV) from older runs, so only the seeded pair is counted.
        const badges = await evaluate(`[...document.querySelectorAll('${DLG} .workspace-manage-list > li')].filter(l => /^ws-legacy$/i.test(l.querySelector('.workspace-manage-name')?.textContent) && l.querySelector('.workspace-badge-duplicate')).length`);
        if (badges !== 2) fail('Schritt 8b: Badges „doppelt“', '2', badges);
      }
      if (seeded) {
        // 8d: long connection list, first six names, "+ N weitere", expand and collapse (the same button keeps focus).
        const MORE = `${DLG} .workspace-manage-list > li:has(.workspace-manage-name:text-is("ws-legacy-viele")) .workspace-manage-more`;
        const rowState = () => evaluate(`(() => { const li = ${ROW('ws-legacy-viele')}; const b = li?.querySelector('.workspace-manage-more'); return { items: li?.querySelectorAll('ul.workspace-manage-connections li').length ?? 0, text: b?.textContent.trim() ?? null, expanded: b?.getAttribute('aria-expanded') ?? null, focused: !!b && document.activeElement === b }; })()`);
        const reveal = () => call('eval', `${ROW('ws-legacy-viele')}?.querySelector('.workspace-manage-more')?.scrollIntoView({ block: 'center' });`);
        await reveal();
        await pause(300);
        const folded = await rowState();
        if (folded.items !== 6 || folded.text !== `+ ${manyTotal - 6} weitere` || folded.expanded !== 'false') fail('Schritt 8d: eingeklappt', `6 Namen, „+ ${manyTotal - 6} weitere“, aria-expanded=false`, folded);
        await click(MORE);
        await pause(300);
        await reveal();
        const unfolded = await rowState();
        if (unfolded.items !== manyTotal || unfolded.text !== 'Weniger anzeigen' || unfolded.expanded !== 'true' || !unfolded.focused) fail('Schritt 8d: aufgeklappt', `${manyTotal} Namen, „Weniger anzeigen“, aria-expanded=true, Fokus am Knopf`, unfolded);
        await pause(300);
        await shot('workspace-manage');
        await click(MORE);
        await pause(300);
        const again = await rowState();
        if (again.items !== 6) fail('Schritt 8d: wieder eingeklappt', '6 Namen', again);
      } else {
        console.log('Lange Verbindungsliste übersprungen (kein Seed)');
        await pause(300);
        await shot('workspace-manage');
      }
      await deleteRow('ws-dev Kopie');
      await waitFor('ws-dev Kopie weg', `![...document.querySelectorAll('${DLG} .workspace-manage-name')].some(e => e.textContent === 'ws-dev Kopie')`);
      await closeManage();

      // 9. Close the workspace; the welcome page lists it first under "Zuletzt benutzt"; a click opens it (no session before).
      await openMenu();
      await menuItem('Workspace schließen');
      await confirmIfAsked();
      await expectHead('Schritt 9: Kopf nach dem Schließen', 'Kein Workspace');
      await waitFor('Willkommens-Tab aktiv', `document.querySelector('.terminal-tab[data-fixed]')?.getAttribute('aria-selected') === 'true' && document.querySelector('${WELCOME}')`);
      if ((await tabList()).length !== 0) fail('Schritt 9: Tabs nach dem Schließen', 'keine', await tabList());
      const recentHead = await evaluate(`document.querySelector('${WELCOME} h3')?.textContent ?? null`);
      if (recentHead !== 'Zuletzt benutzt') fail('Schritt 9: Überschrift', 'Zuletzt benutzt', String(recentHead));
      const firstRecent = await evaluate(`document.querySelector('${WELCOME} .welcome-list button strong')?.textContent ?? null`);
      if (!firstRecent?.startsWith('ws-dev')) fail('Schritt 9: erster Eintrag „Zuletzt benutzt“', 'ws-dev', String(firstRecent));
      const welcomeDots = await evaluate(`[...document.querySelectorAll('${WELCOME} .welcome-list button strong')].map(s => { const d = s.querySelector('.workspace-dot'); return { name: s.textContent, dot: !!d, empty: !!d?.classList.contains('is-empty'), color: d ? getComputedStyle(d).backgroundColor : null }; })`);
      const devDot = welcomeDots.find(w => w.name.startsWith('ws-dev'));
      if (!devDot?.dot || devDot.empty || devDot.color !== RGB_BLUE) fail('Schritt 9: Punkt „ws-dev“ auf der Willkommensseite', RGB_BLUE, welcomeDots);
      if (!welcomeDots.some(w => w.dot && w.empty)) fail('Schritt 9: Eintrag ohne Farbe', '.workspace-dot.is-empty', welcomeDots);
      await pause(300);
      await shot('welcome-workspaces');
      await click(`${WELCOME} .welcome-list button:has-text("ws-dev")`);
      await expectHead('Schritt 9: Kopf nach dem Öffnen', 'ws-dev');
      await waitFor('ws-dev Tabs (Willkommensseite)', `${TABS}.length === 3`, { timeout: 20000 });

      // 10. Lock and unlock with an active workspace: the header keeps the name.
      await click('.lock-button');
      await waitFor('Sperrbildschirm', `document.querySelector('dialog.lock-screen[open]')`);
      await unlockUi();
      await expectHead('Schritt 10: Kopf nach dem Entsperren', 'ws-dev');
      if (await dotColor('.workspace-save .workspace-dot') !== RGB_BLUE) fail('Schritt 10: Punkt nach dem Entsperren', RGB_BLUE, String(await dotColor('.workspace-save .workspace-dot')));
      await pause(300);
      await shot('workspace-unlocked');

      // 10b. Reset the colour: "Standardfarbe" removes it and the dot.
      await openManage();
      await call('eval', `const b = [...(${ROW('ws-dev')}?.querySelectorAll('.workspace-manage-color button') ?? [])].find(b => b.textContent.trim() === 'Standardfarbe');
        if (!b || b.disabled) throw new Error('Knopf „Standardfarbe“ fehlt oder ist gesperrt'); b.click();`);
      // The reset button itself is disabled at the default colour, so only the row actions show that the commit finished.
      try { await waitFor('Farbe zurückgesetzt', `${ROW('ws-dev')}?.querySelector('.connection-color-value')?.textContent === 'Standard' && ![...${ROW('ws-dev')}.querySelectorAll('button:not(.workspace-manage-color button)')].some(b => b.disabled)`, { timeout: 15000 }); }
      catch { fail('Zurücksetzen', 'Wert „Standard“', String(await rowColorValue('ws-dev'))); }
      await pause(300);
      await closeManage();
      if (await evaluate(`!!document.querySelector('.workspace-save .workspace-dot')`)) fail('Zurücksetzen: Punkt im Umschalter', 'kein Punkt', 'noch da');
    } finally {
      // 11. Clean-up: scene workspaces (including the seeded duplicates) and tabs.
      const cleanup = async (what, action) => { try { await action(); } catch (error) { console.error(`Aufräumen (${what}): ${error.message}`); } };
      await cleanup('Menüs und Dialoge', async () => {
        if (await evaluate(`!!document.querySelector('dialog.lock-screen[open]')`)) await unlockUi();
        for (let i = 0; i < 4 && await evaluate(`!!document.querySelector('dialog[open], ${MENU}')`); i++) { await key('Escape'); await pause(300); }
      });
      await cleanup('Workspaces', tidy);
    }
    // 12. No CSP violation since the driver started.
    const violation = (await call('console')).find(message => message.text.includes('Content Security Policy'));
    if (violation) throw new Error(`CSP-Meldung in der Konsole: ${violation.text}`);
  },
};

const args = process.argv.slice(2);
const readme = args.includes('--readme');
const wanted = args.filter(arg => arg !== '--readme');
const unknown = wanted.filter(name => !Object.hasOwn(blocks, name));
if (unknown.length) { console.error(`Unbekannter Block: ${unknown.join(', ')}. Verfügbar: ${Object.keys(blocks).join(', ')}`); process.exit(2); }

let vaultOpen = false;
try { vaultOpen = await evaluate(`!!document.querySelector('.workspace-save')?.offsetParent`); } catch (error) { console.error(`Treiber nicht erreichbar: ${error.message}`); process.exit(2); }
if (!vaultOpen) { console.error('Vault nicht offen – zuerst demo-setup.mjs ausführen.'); process.exit(2); }

let failed = false;
for (const name of wanted.length ? wanted : Object.keys(blocks)) {
  try {
    await closeTabs();
    await blocks[name]();
  } catch (error) {
    failed = true;
    console.error(`✗ ${name}: ${error.message}`);
  }
}
for (const file of shots) console.log(file);
if (readme) for (const file of shots.filter(f => README_SHOTS.has(path.basename(f, '.png')))) {
  const target = path.join(REPO, 'docs', 'images', `screenshot-${path.basename(file)}`);
  fs.copyFileSync(file, target);
  console.log(`→ ${target}`);
}
process.exit(failed ? 1 : 0);
