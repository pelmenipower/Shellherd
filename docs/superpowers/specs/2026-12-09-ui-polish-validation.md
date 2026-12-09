# Validierung: UI-Feinschliff (SFTP-Startordner, KI-Agent, Einstellungs-Tabs, Ansichtsfarben)

Datum: 2026-12-09 · Prüfer (Opus) · Gegenstand: `2026-12-09-ui-polish-design.md` (Spec), `docs/superpowers/plans/2026-12-09-ui-polish.md` (Plan), Konzept `.superpowers/sdd/ui-polish-research.md`.

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo er etwas ersetzt, gilt nur sein Text. Was er nicht berührt, gilt aus der Spec weiter. Die Rulings R1–R9 der Spec sind Nutzerentscheidungen und bleiben. **R4 (Rot und Gelb wählbar) wird nicht zurückgenommen**; dieser Anhang schärft nur die Umsetzung (eigene Tokenfamilie, feste Rolle, belegte Kontraste, nur Attribut-CSS).

**Urteil: ready after corrections.** 5 Blocker, 20 Korrekturen, 7 Prüfer-Rulings. Mit diesem Anhang müssen die Umsetzer nicht raten.

Geprüft gegen den Code am Stand `d3d4845` (Baseline: `npm run typecheck` grün, `npx vitest run` 3772 bestanden / 373 übersprungen): `src/main/ssh/session.ts` (Session `:81-123`, `owned` `:241`, `toolbar` `:679`, `remotePath` `:701`, `stopToolbars` `:711`, `finish` `:722`), `remote-path.ts`, `toolbar-checks.ts`, `toolbar-integration.test.ts`, `ssh/ipc.ts`, `ssh/validation.ts`, `shared/ipc.ts:41,230`, `preload/index.ts:27`, `main/index.ts:443,450` (Lock ruft `stopToolbars`), `window-ipc.ts:82-85,225-230` (+Test `:40-52`), `shared/windows.ts`, `vault/types.ts:292-300`, `vault/schema.ts:63,243-260`, `vault/terminal-settings.ts`, `vault/connections.ts`, `sync-prototype/vault-merge.ts:151-155`, `terminal-tabs.ts`, `hooks/useTerminalTabs.ts`, `hooks/useTerminalLayout.ts`, `session-registry.ts`, `App.tsx:785-808,994-1004`, `SecondaryWindow.tsx:104-131`, `SplitTerminalArea.tsx:35,219,406-432,478-499`, `TerminalTabs.tsx`, `TerminalPanel.tsx:185-189`, `FilesPanel.tsx`, `FilePane.tsx:239-254`, `ContainerChildren.tsx`, `LocalContainers.tsx`, `VaultTree.tsx:150-178,218-219`, `SettingsDialog.tsx`, `settings-sections.ts` (+Test), `settings-ui.css`, `navigation-ui.css`, `terminal-ui.css`, `styles.css:9-14,150-160`, `tokens.css`, `design-tokens.test.ts`, `i18n-catalog.test.ts` (Tests a–g), `shared/i18n.d.ts` (typisierte Keys), `version.test.ts`, `scripts/check-version.mjs`, `vitest.config.ts`, `.claude/skills/run-app/{sshd.mjs,fixtures.mjs,fakes.test.mjs,screens.mjs,demo-setup.mjs,sync-scene.mjs,remote-scene.mjs,SKILL.md}`, `docs/handbuch.md:470`, `README.md:26,37`.

---

## 1. Blocker (mit Fix, alle bindend)

### B1 `--color-bg-elevated` gibt es nicht
Spec 3.3 verlangt ≥ 3:1 gegen `--color-bg-panel` und `--color-bg-elevated`. `tokens.css` kennt kein `--color-bg-elevated`. Die Kanten liegen tatsächlich auf diesen Flächen: Sidebar `--color-bg-panel` (`styles.css:67`), Baumzeile beim Hover `--color-bg-raised` (`navigation-ui.css:5`), Tab inaktiv `--color-bg-panel`, Tab aktiv `--color-bg-stage`, Tab beim Hover `--color-bg-hover` (`terminal-ui.css:8-10`).
**Fix:** Pflicht-Kontrast ≥ 3:1 gegen **panel, raised, hover und stage** jedes Themes. Die Werte in Abschnitt 4 erfüllen das (zusätzlich gegen app und selected gerechnet).

### B2 `.strict()` auf `viewColors` bricht die Vault-Regel „ältere Version öffnet neueren Vault“
`schema.ts:63` hält fest: „not .strict(): an older version must still open a vault a newer one extended“. Vault-Einstellungen werden synchronisiert (`vault-merge.ts:151-155` lässt alles außer der Sitzungsrichtlinie durch). Ein späteres `ViewKind` würde mit `.strict()` den ganzen Vault in älteren Versionen unlesbar machen.
**Fix:** Schema laut Abschnitt 2.3: `z.object` mit den fünf Arten ausgeschrieben, **ohne** `.strict()` (unbekannte Arten werden verworfen), Werte `z.enum(VIEW_COLORS)` (ungültige Farbe → Vault ungültig, wie `cursorStyle`). Test: unbekannte Art wird entfernt, `'pink'` wird abgelehnt.

### B3 Fehlende Aufrufstelle `LocalContainers.tsx`, und Welle 1 wäre rot
`ContainerChildren` wird auch in `LocalContainers.tsx:19` gerendert („Dieser Computer“, Docker/Podman-Zeilen = `containers`). Der Plan nennt die Datei nicht. Macht T3 die neuen Props Pflicht, scheitert der Typecheck nach Welle 1, weil `App.tsx` (T5, Welle 2) sie noch nicht übergibt.
**Fix:** T3 besitzt zusätzlich `LocalContainers.tsx`. `viewColors` ist in `ContainerChildren`, `VaultTree` und `LocalContainers` **optional**. Ohne Wert wird **keine** Kante gezeigt (kein Rückfall auf Vorgaben, damit eine vergessene Übergabe in run-app sichtbar ist). T5 übergibt den Wert an allen drei Stellen (Abschnitt 2.6).

### B4 Der SSH-Testserver kann den procfs-Befehl nicht bedienen, und `/tmp` gibt es im SFTP-Baum nicht
`sshd.mjs` ist ein ssh2-Server in Node. Exec-Befehle werden nur per Muster beantwortet (`execReply`, `sshd.mjs:93-121`), sonst Exit 127. Es gibt kein `/proc` (Windows), und die Echo-Shell merkt sich `cd` nicht (`:185-186`). Der SFTP-Baum (`fixtures.mjs` `seedSftp`) enthält nur `home/demo/…`, `etc/nginx/…` und `var/log/nginx/…`. `load('/tmp')` scheitert also, und die Szene `files-cwd` aus der Spec fiele still auf Home zurück und schlüge fehl.
**Fix:** Abschnitt 2.8. Der Fake merkt sich das `cd`-Ziel **pro SSH-Verbindung**, erkennt den festen Befehl über `isShellCwdCommand` und antwortet `"<cwd>\n"` mit Exit 0. `fakes.test.mjs` bindet den Fake an das echte `SHELL_CWD_SCRIPT`. Die Szene nutzt `cd /etc/nginx`.

### B5 „Aktiver Tab“ ist nicht der Tab des Pane-Knopfs: SFTP kann im Ordner eines **anderen** Terminals öffnen
`terminals.activeTabId` ist global. Ein `pointerdown` im Pane-Kopf ruft nur `onFocus(pane)` auf, nicht `onSelect` (`SplitTerminalArea.tsx:408-410`). Per Tastatur ausgelöst passiert nicht einmal das. Bei zwei Bereichen mit zwei Terminals derselben Verbindung (z. B. `web-01` links in `/etc`, rechts in `/var/log`) nimmt der Knopf rechts das cwd des linken Terminals. Die Regel aus Spec 3.2 ist so falsch und nicht nur unscharf.
**Fix:** Die Quelle wird explizit übergeben (Abschnitt 2.5). Der Pane-Knopf gibt `region.pane.activeTabId` mit. Baum-Eintrag und Kontextmenü nehmen den aktiven Tab des **fokussierten Bereichs**. `cwdSourceFor` bekommt diese Tab-ID statt `activeTabId`.

---

## 2. Vertrag (ersetzt Spec 3.1–3.4, wo abweichend)

### 2.1 `src/main/ssh/shell-cwd.ts` (T1, neu)

```ts
import type { Client } from 'ssh2';

/** Fixed side-channel command; a plain string, one line, no JS interpolation. Run WITHOUT a pty. */
export const SHELL_CWD_SCRIPT: string;
/** Bytes of stdout accepted before the lookup is abandoned. */
export const SHELL_CWD_OUTPUT_LIMIT = 4096;
/** One absolute path followed by exactly one '\n', else null. */
export function parseShellCwd(text: string): string | null;
/** Never rejects. null on: !allowed() (before or at the end), exec error, channel error, timeout, cancel, exit ≠ 0, output limit, invalid UTF-8, parse failure. */
export function shellCwd(client: Pick<Client, 'exec'>, allowed: () => boolean,
  register: (cancel: () => void) => () => void, timeoutMs = 3000): Promise<string | null>;
```

**Skript (wörtlich, eine Zeile, Single-Quotes im JS-Quelltext; `\\0`/`\\n` im JS ergeben `\0`/`\n` im Shell-Text):**

```sh
sh -c 'c=$SSH_CONNECTION; [ -n "$c" ] || exit 3; for p in /proc/[0-9]*; do pid=${p#/proc/}; [ "$pid" = "$$" ] && continue; tr "\0" "\n" < "$p/environ" 2>/dev/null | grep -qxF "SSH_CONNECTION=$c" || continue; set -- $(sed "s/^.*) //" "$p/stat" 2>/dev/null); [ "$5" != 0 ] && [ "$4" = "$pid" ] || continue; d=$(readlink "/proc/$6/cwd" 2>/dev/null) || d=$(readlink "$p/cwd" 2>/dev/null) || continue; printf "%s\n" "$d"; exit 0; done; exit 4'
```

- Eine Zeile statt der mehrzeiligen Konzeptfassung. So läuft der Befehl auch, wenn die Login-Shell csh/tcsh ist, denn dort scheitern Zeilenumbrüche in Single-Quotes. fish und bash/zsh verhalten sich gleich.
- **Kein Template-Literal und kein `String.raw`.** `${p#/proc/}` würde sonst als JS-Interpolation gelesen. Im Skript kommen nur druckbare ASCII-Zeichen (0x20–0x7E) vor, also keine NUL und kein Zeilenumbruch.
- `client.exec(SHELL_CWD_SCRIPT, callback)` mit genau zwei Argumenten, **ohne Options-Objekt** (kein `pty`, kein `env`). Mit Pty hätte die Wrapper-Shell des Exec-Kanals ein TTY, wäre Session-Leader mit derselben `SSH_CONNECTION` und würde sich selbst als Ergebnis liefern.
- stdout wird als Buffer gesammelt, bis `SHELL_CWD_OUTPUT_LIMIT` erreicht ist. Wird es überschritten, wird das Ergebnis `null` und der Kanal geschlossen. stderr wird gelesen und verworfen (`channel.stderr.on('data', () => {})`), damit das Fenster nicht vollläuft. `exit` merkt sich den Code. Bei `close` liefert Exit 0 `parseShellCwd(new TextDecoder('utf-8', { fatal: true }).decode(buffer))`, ein Decode-Fehler ergibt `null`.
- Timeout und Abbruch laufen wie in `toolbar-checks.ts:49`: `try { channel?.signal('TERM'); channel?.close(); } catch {}`. Kommt der Kanal erst nach dem Ende, wird er sofort geschlossen (Muster `remote-path.ts:32`).
- `parseShellCwd`: `/^\/[^\n]*\n$/` muss passen. Für die Zeile ohne das abschließende `\n` gilt: Länge ≤ 4096, kein Zeichen aus `[\x00-\x1f\x7f-\x9f]` (C0 **und** C1), endet nicht auf `' (deleted)'`. Sonst `null`.

### 2.2 `SshSessionManager` (T1)

```ts
// Session (session.ts:81): new field
/** Running cwd lookup of this terminal; at most one. */
cwdCancel?: () => void;

async cwd(ownerId: number, id: string): Promise<string | null>;
```

- `this.owned(ownerId, id)`: Fremder Besitzer oder unbekannte Session werfen `AppError('ssh.notAvailable')` (so wirft `owned` heute, nicht `notConnected`).
- Danach `if (session.phase !== 'connected' || !session.client || session.pty || session.target || session.kube || !this.dependencies.toolbarAllowed?.()) throw new AppError('ssh.notConnected')`. Das Gate ist dasselbe wie bei `remotePath` (`:703`), einschließlich der Vault-Sperre über `toolbarAllowed`.
- Läuft schon eine Abfrage (`session.cwdCancel` gesetzt), ist das Ergebnis `null`.
- `shellCwd(session.client, () => this.active(session) && session.phase === 'connected' && (this.dependencies.toolbarAllowed?.() ?? false), cancel => { session.cwdCancel = cancel; return () => { if (session.cwdCancel === cancel) session.cwdCancel = undefined; }; })`.
- Abbruch: in `finish` (neben `pathRequests`, `:727`) **und** in `stopToolbars` (`:711`, Lock-Pfad `index.ts:443,450`) jeweils `session.cwdCancel?.()`.

### 2.3 IPC und Preload (T1)

- `src/shared/ipc.ts`: `sshCwd: 'ssh:cwd'` nach `sshToolbar` (`:42`). In `DesktopApi` nach `sshToolbar` (`:231`): `sshCwd: (request: { sessionId: string }) => Promise<string | null>;`
- `src/main/ssh/ipc.ts`: `ipcMain.handle(IPC_CHANNELS.sshCwd, (event, request: unknown) => manager.cwd(requireSshSender(event), parseRequest(SessionSchema, request).sessionId));`
- `src/preload/index.ts` nach `:28`: `sshCwd: request => ipcRenderer.invoke('ssh:cwd', request),`
- Main sendet keinen Text und keinen Toast. Fehler kommen nur als `AppError`-Code und werden im Renderer verschluckt.

### 2.4 Shared: Ansichtsarten und Farben (T2)

```ts
// src/shared/view-kind.ts
import type { TabConnection } from './windows';
export type ViewKind = 'terminal' | 'files' | 'containers' | 'kubernetes' | 'rdp';
export const VIEW_KINDS: readonly ViewKind[] = ['terminal', 'files', 'containers', 'kubernetes', 'rdp'];
/** welcome → null; view 'files' or protocol 'sftp' → files; view 'containers' or target → containers;
 *  kube or protocol 'kubernetes' → kubernetes; protocol 'rdp' → rdp; else terminal (SSH, local shells, aicli). */
export function viewKindOf(connection: Pick<TabConnection, 'protocol' | 'view' | 'target' | 'kube'>): ViewKind | null;

// src/shared/vault/view-colors.ts
import type { ViewKind } from '../view-kind';
import type { VaultSettings } from './types';
export type ViewColor = 'none' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet';
export const VIEW_COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'] as const satisfies readonly ViewColor[];
export const DEFAULT_VIEW_COLORS: Readonly<Record<ViewKind, ViewColor>> = { terminal: 'none', files: 'red', containers: 'blue', kubernetes: 'yellow', rdp: 'none' };
/** Per kind: the vault's value if it is in VIEW_COLORS, else the default. Always a new object with all five kinds. */
export function effectiveViewColors(settings?: Pick<VaultSettings, 'viewColors'>): Record<ViewKind, ViewColor>;

// src/shared/vault/types.ts (VaultSettings, after `terminal?`)
/** Absent in older vaults: DEFAULT_VIEW_COLORS apply. */
viewColors?: Partial<Record<ViewKind, ViewColor>>;

// src/shared/vault/schema.ts (VaultSettingsSchema, after terminal)
const ViewColorSchema = z.enum(VIEW_COLORS);
viewColors: z.object({ terminal: ViewColorSchema.optional(), files: ViewColorSchema.optional(), containers: ViewColorSchema.optional(),
  kubernetes: ViewColorSchema.optional(), rdp: ViewColorSchema.optional() }).optional(), // not .strict(): see line 63

// src/shared/windows.ts (ConnectionCatalog)
viewColors?: Record<ViewKind, ViewColor>;
```

- **Korrektur gegenüber Spec 3.3:** `protocol === 'sftp'` ohne `view` ist eine SFTP-Verbindung aus dem Baum. Sie wird von `FilesPanel` gerendert (`SplitTerminalArea.tsx:490`) und ist daher `files`, nicht `terminal`. Die Container-Ansicht von „Dieser Computer“ (`protocol: 'cmd'`, `view: 'containers'`) ist `containers`, deshalb wird `view` vor `protocol` geprüft.
- Alle Typ-Importe zwischen `windows.ts`, `view-kind.ts`, `types.ts` und `view-colors.ts` sind `import type` (Zyklen nur auf Typebene).

### 2.5 Renderer: cwd-Quelle (T5)

```ts
// src/renderer/src/terminal-tabs.ts
export interface TerminalTab { /* … */ /** Session of the terminal a file tab was opened from; used once at the first connect. Never saved, never transferred. */ cwdFrom?: string }
| { type: 'open'; id: string; connection: TerminalConnection; cwdFrom?: string }
// reducer 'open': appends `...(action.cwdFrom ? { cwdFrom: action.cwdFrom } : {})` to the tab, never to connection; 'adopt'/'restore' unchanged.

// src/renderer/src/hooks/useTerminalTabs.ts
open: (connection: TerminalConnection, extra?: { cwdFrom?: string }) => void

// src/renderer/src/files-start.ts (new, pure)
/** Session of `sourceTabId` when that tab is a connected plain SSH terminal of `connectionId` with a live terminal session; else undefined. */
export function cwdSourceFor(tabs: readonly TerminalTab[], sourceTabId: string | null | undefined, connectionId: string,
  liveSessionOf: (tabId: string) => string | undefined): string | undefined;
```

Bedingungen für `cwdSourceFor`: Der Tab existiert und hat `status === 'connected'`. Außerdem `connection.id === connectionId`, `connection.id !== LOCAL_CONTAINER_HOST`, `connection.protocol === 'ssh'`, `connection.view` fehlt, kein `target`, kein `kube`, und `liveSessionOf(tabId)` liefert eine ID. In App und Zweitfenster ist `liveSessionOf = id => { const s = liveSessions.get(id); return s?.kind === 'terminal' ? s.sessionId : undefined; }`.

Aufrufer:
- `SplitTerminalArea.tsx:35` Prop-Typ: `onConnect: (connectionId: string, paneId: string, asFiles?: boolean, sourceTabId?: string | null) => void`. Der Pane-Knopf (`:430`) übergibt `region.pane.activeTabId` als vierten Wert. Andere Aufrufer (`:423`, `:495`) bleiben ohne.
- `App.tsx` `connectNode(id, paneId?, asFiles = false, sourceTabId?)` mit `asFiles` ruft `terminals.open(connection, { cwdFrom: cwdSourceFor(terminals.tabs, sourceTabId, id, liveSessionOf) })`.
- `App.tsx` `openFiles(id, reuse)` nimmt im Zweig `open` als Quelle den aktiven Tab des fokussierten Bereichs: `panes(terminalLayout.layout).find(pane => pane.id === terminalLayout.focused)?.activeTabId ?? null` (`panes` aus `./terminal-layout`). Fokussiert `reuse` einen offenen Dateien-Tab, gibt es keine Abfrage.
- `SecondaryWindow.tsx` `connect(id, paneId, asFiles, sourceTabId)` funktioniert genauso. Es gibt dort keinen Baum.

### 2.6 Renderer: Ansichtsfarben verdrahten (T3 Baum, T5 Rest)

- `App.tsx`: `const viewColors = useMemo(() => effectiveViewColors(vault?.settings), [vault?.settings]);` geht an `SplitTerminalArea`, `VaultTree` und `LocalContainers` (`:994`, `:997`, `:1002`).
- `SecondaryWindow.tsx`: `viewColors={catalog?.viewColors ?? DEFAULT_VIEW_COLORS}` an `SplitTerminalArea`.
- `SplitTerminalArea` reicht `viewColors?: Record<ViewKind, ViewColor>` an `TerminalTabs` durch.
- `TerminalTabs`: Für jeden Tab (auch in der Rename-Variante `:59`) gilt `const color = viewColors && viewKindOf(tab.connection) ? viewColors[viewKindOf(tab.connection)!] : 'none'` und am `div.terminal-tab-item` `data-view-color={color === 'none' ? undefined : color}`. Der Welcome-Tab bekommt nie ein Attribut.
- `ContainerChildren`: Prop `viewColors?`. Die SFTP-Zeile (`:61`) bekommt `viewColors.files`, die Laufzeit-Zeilen (`:90`) `viewColors.containers`, jeweils als `data-view-color` am `div.vault-tree-row.container-row`, `none` ergibt kein Attribut. Gast-Zeilen (`:123`) und Top-Level-Knoten bekommen keins (R4/R9).
- `VaultTree` und `LocalContainers` reichen `viewColors` an `ContainerChildren` durch.

### 2.7 `FilesPanel` (T5)

Prop `cwdFrom?: string`. `SplitTerminalArea.tsx:490` übergibt `cwdFrom={tab.cwdFrom}`. Ablauf in `connected()` (ersetzt `FilesPanel.tsx:155-162`):

1. `const source = cwdFromRef.current; cwdFromRef.current = undefined;` mit `const cwdFromRef = useRef(cwdFrom)`. Der Wert wird **einmal** pro Mount verbraucht und steht **nicht** in den Effekt-Abhängigkeiten. „Neu verbinden“ und adoptierte Tabs fragen also nie erneut.
2. `const known = paths.current.remote;` (Transfer-Snapshot oder der zuletzt geladene Ordner), `const request = requests.current.remote;`. Die Remote-Liste geht sofort auf `loading: true`.
3. `Promise.allSettled([sftpHome({ sessionId }), source && !known ? sshCwd({ sessionId: source }) : Promise.resolve(null)])`.
4. Bei `disposed` passiert nichts. Scheitert `sftpHome`, gibt es den Fehler wie heute, das cwd wird ignoriert. Sonst `setHomes`.
5. Hat der Nutzer inzwischen navigiert (`requests.current.remote !== request`), passiert nichts weiter.
6. Gibt es `known`, dann `load('remote', known)` wie heute. Liefert `sshCwd` einen String `cwd !== home`, dann `const result = await load('remote', cwd, true)` (quiet), und wenn `typeof result === 'object'` (Fehler) und nicht `disposed`, still `load('remote', home)`. Sonst `load('remote', home)`.
7. Für cwd-Fehler gibt es keinen Toast und keinen Fehlertext.

### 2.8 Testserver (T6)

- `sshd.mjs` exportiert `isShellCwdCommand = command => command.startsWith("sh -c 'c=$SSH_CONNECTION;") && command.includes('/proc/[0-9]*') && command.endsWith("exit 4'")` und `resolveCd(cwd, arg)`. `''`/`'~'` ergeben `HOME`, `'~/x'` ergibt `posix.join(HOME, 'x')`, absolute Pfade gehen durch `posix.normalize`, alles andere durch `posix.join(cwd, arg)`. Das sind reine Zeichenketten ohne Dateisystemzugriff.
- In `startSshd` bekommt jede Verbindung (`client => { … }`) ein `const shell = { cwd: HOME }`. `serveShell(stream, { prompt, banner, onCd })`: Bei einer Zeile `/^cd(\s|$)/` wird `onCd?.(argument)` aufgerufen, sonst ändert sich nichts. Nur die Login-Shell (`:313`) bekommt `onCd`, Container- und Root-Shells nicht.
- Im Exec-Handler kommt vor `execReply`: `if (isShellCwdCommand(command)) { stream.write(`${shell.cwd}\n`); stream.exit(0); stream.end(); return; }`.
- `fakes.test.mjs` importiert `SHELL_CWD_SCRIPT` und `shellCwd` aus `../../../src/main/ssh/shell-cwd`, prüft `isShellCwdCommand(SHELL_CWD_SCRIPT) === true` und dann integriert: Shell öffnen, `cd /etc/nginx\r` senden, `shellCwd(client, () => true, () => () => {})` liefert `'/etc/nginx'`. Eine zweite Verbindung ohne `cd` liefert `'/home/demo'`.
- Beim Kopfkommentar von `sshd.mjs` (`:5-11`) kommt eine Zeile zum cwd-Befehl dazu. `SKILL.md` bekommt den Hinweis „Testserver nach Änderungen neu starten“ (steht schon `:213`).

---

## 3. Korrekturen (bindend)

- **K1 Gate-Fehlercodes im Test.** `session.test.ts` erwartet für einen fremden Besitzer `ssh.notAvailable`. Für eine nicht verbundene Session, `target`, `kube`, eine lokale Shell (`pty`) und einen gesperrten Vault (`toolbarAllowed` → false) erwartet er `ssh.notConnected`. Eine zweite gleichzeitige Abfrage liefert `null`. Ein Lock (`stopToolbars`) während der Abfrage liefert `null`. Der Testmanager **muss** `toolbarAllowed: () => true` bekommen, sonst wirft jedes `cwd`.
- **K2 Integrationstest Main.** Neu ist `src/main/ssh/shell-cwd-integration.test.ts` (T1) nach dem Muster `toolbar-integration.test.ts`: ssh2-Server, Terminal verbinden, `manager.cwd(1, id)`. Der Server sieht genau einen Exec mit `info.command === SHELL_CWD_SCRIPT` und **ohne** vorheriges `pty`-Request auf diesem Kanal. Die Terminal-Eingabe bleibt leer, und die Terminal-Ausgabe enthält weder den Pfad noch das Skript.
- **K3 Unit-Test `shell-cwd.test.ts`.** Der Parser muss diese Fälle abdecken: Pfad, leer, ohne `\n`, zwei Zeilen, `\r`, C1 `\x85`, 4097 Zeichen, ` (deleted)`, relativ. Mit einem Fake-Client werden Timeout (Fake-Timer, `close` aufgerufen), Exit 3/4, `allowed()` false vorher und nachher, Abbruch über `register`, Ausgabe über 4 KiB, ungültiges UTF-8 und ein `exec`, das wirft, getestet. Zum Skript gibt es diese Tests: `SHELL_CWD_SCRIPT === <wörtliche Zeile aus 2.1>` (goldener String), `/^[\x20-\x7e]+$/`, genau zwei `'`, `exec` wird mit genau zwei Argumenten aufgerufen.
- **K4 Bekannte Grenzen.** Sie gelten als akzeptiert und kommen nicht ins UI:
  - Mit tmux/screen kann das Ergebnis der cwd einer Pane-Shell sein, die aus diesem Tab gestartet wurde.
  - Nach `sudo -i` ist der Ordner der Root-Shell nicht lesbar. Geliefert wird dann der cwd der Login-Shell, nicht Home.
  - Auf Nicht-Linux-Systemen, ohne `/proc`, mit Dropbear ohne `SSH_CONNECTION` oder mit `ForceCommand` gibt es Home.
- **K5 `terminal-tabs.test.ts`.** `open` mit `cwdFrom` setzt `tab.cwdFrom`, und `tab.connection` hat keinen Schlüssel `cwdFrom`. `adopt`/`restore` übernehmen ihn nicht. Dazu kommt `files-start.test.ts` mit allen Bedingungen aus 2.5: Container-Shell (`target`), Pod-Shell, Dateien-Tab, andere Verbindung, `connecting`, ohne Live-Session, `LOCAL_CONTAINER_HOST` und eine Quelle aus einem anderen Bereich, die explizit übergeben wird.
- **K6 Wellen-Gate Typecheck.** `i18n.d.ts` typisiert die Keys. T4 benutzt Keys, die T3 in derselben Welle anlegt, und `effectiveViewColors`/`VIEW_KINDS`/`VIEW_COLORS` aus T2. Einzelne Umsetzer dürfen deshalb innerhalb der Welle rot sein. **Nach jeder Welle** müssen `npm run typecheck` und `npx vitest run` grün sein. Die Props aus B3 sind deshalb optional.
- **K7 `settings-sections`.** Die neue Reihenfolge ist `SETTINGS_SECTIONS = ['general', 'vault', 'connections', 'terminal', 'views', 'assistant']`. Der bestehende Test `settings-sections.test.ts:21` wird von T4 angepasst. Neu:
  ```ts
  export function rememberSettingsSection(section: SettingsSection): void;
  /** manageAi → 'assistant', manageHostKeys → 'connections' (only with a vault); else the remembered section if offered; else 'general'. */
  export function initialSettingsSection(vault: Vault | null, initialFocus?: 'close' | 'manageAi' | 'manageHostKeys'): SettingsSection;
  /** New object; stores all five kinds (based on effectiveViewColors), only `kind` changes. */
  export function withViewColors(settings: VaultSettings, kind: ViewKind, color: ViewColor): VaultSettings;
  ```
  Der Modulzustand wird im Test per `afterEach(() => rememberSettingsSection('general'))` zurückgesetzt.
- **K8 SettingsDialog.**
  - `const [selected, setSelected] = useState(() => initialSettingsSection(vault, initialFocus))`, dann `const sections = settingsSections(vault); const active = sections.includes(selected) ? selected : 'general'`. Wird der Vault während des offenen Dialogs `null`, fällt die Anzeige ohne Effekt auf Allgemein zurück.
  - Bei jedem Wechsel `setSelected(x); rememberSettingsSection(x)`.
  - Mit Vault: `<div role="tablist" className="settings-tabs" aria-label={t('app:settings.tabsLabel')}>` und Buttons `className="settings-tab" role="tab" id={`${id}-tab-${s}`} aria-selected aria-controls={`${id}-panel`} tabIndex={s === active ? 0 : -1}`. Dazu genau ein `<section className="settings-section" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`}>`.
  - **Ohne Vault** gibt es keine Tab-Leiste und eine `<section className="settings-section">` ohne `role` und ohne `aria-labelledby`.
  - Die `h3` entfallen, `sectionTitle` bekommt `views: t('app:settings.sections.views')`.
  - Tastatur wie `TerminalTabs.tsx:38-50` (←/→ zyklisch, Home/End, Auswahl folgt Fokus, `.focus()` auf den Ziel-Button).
  - Der Startfokus bleibt unverändert (`:125-130`). Die Refs funktionieren, weil der Ziel-Tab schon im ersten Render gewählt ist.
- **K9 Tab „Ansichten“.**
  - Aufbau: `<div className="settings-views">`, pro `VIEW_KINDS`-Eintrag `<span id={`${id}-view-${kind}`}>{kindLabel}</span><div role="group" className="view-swatches" aria-labelledby={`${id}-view-${kind}`}>`, darin sieben `<button type="button" className="view-swatch">`.
  - Attribute je Swatch: `data-view-color={c === 'none' ? undefined : c}`, `data-none={c === 'none' || undefined}`, `aria-pressed={current === c}`, `aria-label={t('app:settings.views.swatchAria', { kind: kindLabel, color: colorLabel })}`, `title={colorLabel}`.
  - **Kein `disabled={busy}`**, sondern `aria-disabled={busy || undefined}` und ein Klick-Abbruch bei `busy`, sonst verliert die Tastatur während des Speicherns den Fokus.
  - Speichern über `onSaveSettings(withViewColors(vault.settings, kind, c))`, nur wenn sich der Wert ändert. Darunter `<p className="settings-hint">{t('app:settings.views.hint')}</p>`.
  - Labels kommen über Maps mit vollen Literalen (siehe K12).
- **K10 CSS.** Alle Werte aus Tokens, keine Bewegung.
  - `navigation-ui.css` (T3):
    - `.vault-tree-row.container-row { min-height: var(--control-sm); }`
    - `.container-row .tree-node-button { padding: var(--space-2) 0; font-size: var(--fs-sm); }`
    - je Farbe `.vault-tree-row.container-row[data-view-color='red'] { box-shadow: inset 3px 0 0 var(--color-view-red); }`, für alle sechs Farben ausgeschrieben.
    - Der Selektor muss `.vault-tree-row.container-row` lauten. `.container-row` allein hat dieselbe Spezifität wie `.vault-tree-row` (`:4`).
  - `terminal-ui.css` (T5): je Farbe `.pane-header .terminal-tab-item[data-view-color='red'] { box-shadow: inset 3px 0 0 var(--color-view-red); }`. Die aktive Unterkante ist `border-bottom-color` (`:9`) und kollidiert nicht.
  - `settings-ui.css` (T4):
    - Zeilen 4–5 (`+`-Trennlinie, `h3`) werden ersetzt durch `.settings-tabs { display: flex; flex-wrap: wrap; gap: var(--space-4); margin: 0 0 var(--space-16); }`.
    - `.settings-tab { min-height: var(--control-sm); height: var(--control-sm); padding: 0 var(--space-10); border-radius: var(--radius-sm); color: var(--color-text-muted); font-size: var(--fs-md); }`
    - `.settings-tab[aria-selected='true'] { background: var(--color-bg-hover); border-color: var(--color-border-strong); color: var(--color-accent); }`
    - `.settings-views { display: grid; grid-template-columns: max-content 1fr; align-items: center; gap: var(--space-8) var(--space-12); color: var(--color-text); font-size: var(--fs-md); }`
    - `.view-swatches { display: flex; flex-wrap: wrap; gap: var(--space-6); }`
    - `.settings-dialog .view-swatch { width: var(--control-xs); height: var(--control-xs); min-height: var(--control-xs); padding: var(--space-4); border: 1px solid var(--color-border-control); border-radius: var(--radius-sm); background-color: transparent; background-clip: content-box; }`
    - `.settings-dialog .view-swatch[aria-pressed='true'] { border-color: var(--color-accent); box-shadow: inset 0 0 0 1px var(--color-accent); }`
    - je Farbe `.settings-dialog .view-swatch[data-view-color='red'] { background-color: var(--color-view-red); }`. Die Spezifität (0,3,0) schlägt den Hover-Basisstil `button:hover:not(:disabled)` mit (0,2,1).
    - `.settings-dialog .view-swatch[data-none] { background-image: linear-gradient(to top right, transparent calc(50% - 1px), var(--color-text-muted) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)); }`
    - Swatches behalten das normale Druck-Feedback. `[role='tab']` ist ohnehin ausgenommen (`styles.css:156`).
- **K11 Tokens und Doku (T2).** Werte und Kontraste stehen in Abschnitt 4. In `tokens.css` kommt die Familie nach `--color-source-4`, mit Kommentar „View colours: only the 3px edge of a tree sub-entry and a tab, and the swatch in Einstellungen → Ansichten; never text, a state or another surface.“ Dazu je ein Wert im hellen Block (R19). `design-tokens.test.ts:64-67` `COLORS` bekommt `'view-red', 'view-orange', 'view-yellow', 'view-green', 'view-blue', 'view-violet'`, `INLINE_VARS` bleibt leer. In `design-system.md`:
  - Regel 3 bekommt den zweiten Ausnahmesatz „… und die Ansichtsfarben `--color-view-*`: nur 3-px-Kante an Baum-Untereintrag und Tab sowie das Farbfeld in Einstellungen → Ansichten; nie Text, Zustand oder andere Fläche. Rot und Gelb sind dort Kategorie, kein Zustand (Nutzerentscheidung), und haben eigene Werte.“
  - Die Farbtabelle dunkel und hell bekommt die Werte und Kontraste aus Abschnitt 4.
  - „Zustände“ bekommt die Zeile „Einstellungs-Tab: `--color-bg-hover` + `--color-border-strong` + Akzenttext (wie Dock-Tab)“.
  - Das Motion-Gate bekommt die Zeilen „Einstellungs-Tabs: Wechsel | gelegentlich, Tastatur | nicht | Tastatur bewegt nicht | – | –“ und „Ansichtskanten (Baum, Tab) | ständig | nicht | Kategorie, kein Ereignis | – | –“.
- **K12 Texte, exakte Keys (T3 legt an, T4 benutzt).** en-US schreibt im Projekt „color“. Der Konzept-Key `app:settings.views.heading` wird **nicht** angelegt, er wäre verwaist (Test d), weil der Tab das Panel beschriftet.

  | Key | de-DE | en-US |
  |---|---|---|
  | `app:settings.tabsLabel` | Einstellungsbereiche | Settings sections |
  | `app:settings.sections.views` | Ansichten | Views |
  | `app:settings.views.hint` | Farbige Kante an Tab und Baumeintrag je Ansichtsart. Gilt für diesen Vault. | Colored edge on the tab and tree entry per view type. Applies to this vault. |
  | `app:settings.views.kind.terminal` | Terminal | Terminal |
  | `app:settings.views.kind.files` | SFTP | SFTP |
  | `app:settings.views.kind.containers` | Container | Containers |
  | `app:settings.views.kind.kubernetes` | Kubernetes | Kubernetes |
  | `app:settings.views.kind.rdp` | Remotedesktop | Remote desktop |
  | `app:settings.views.color.none` | Keine | None |
  | `app:settings.views.color.red` | Rot | Red |
  | `app:settings.views.color.orange` | Orange | Orange |
  | `app:settings.views.color.yellow` | Gelb | Yellow |
  | `app:settings.views.color.green` | Grün | Green |
  | `app:settings.views.color.blue` | Blau | Blue |
  | `app:settings.views.color.violet` | Violett | Violet |
  | `app:settings.views.swatchAria` | {{kind}}: {{color}} | {{kind}}: {{color}} |
  | `vault:protocols.aicli.label` | KI-Agent | AI agent |
  | `vault:protocols.aicli.short` | KI-Agent | AI agent |
  | `connection:form.newTitle.aicli` | Neuer KI-Agent | New AI agent |
  | `connection:form.connect.aicli` | Agent starten | Start agent |
  | `vault:tree.filesEntry` | SFTP | SFTP |
  | `vault:tree.filesMenuLabel` | Aktionen für SFTP | Actions for SFTP |
  | `vault:tree.filesOpenNew` | SFTP öffnen | Open SFTP |
  | `vault:tree.openFiles` | SFTP öffnen | Open SFTP |
  | `vault:tree.runtimesShow` | Ansichten von {{name}} anzeigen | Show views of {{name}} |
  | `vault:tree.runtimesCollapse` | Ansichten von {{name}} zuklappen | Collapse views of {{name}} |
  | `containers:tree.viewName` | {{runtime}} | {{runtime}} |
  | `containers:tree.openView` | {{runtime}} öffnen | Open {{runtime}} |
  | `containers:tree.actionsForView` | Aktionen für {{runtime}} | Actions for {{runtime}} |

  - Gelöscht wird **nur** `containers:tree.noRuntime` in `de-DE/containers.json` und `en-US/containers.json`. `errors/containers.json` `noRuntime` bleibt, `discovery.ts:111` benutzt es.
  - „von {{name}}“ bleibt in `runtimesShow`/`runtimesCollapse`, weil `screens.mjs` (`files-entry`) `aria-label*="von web-01"` sucht.
  - `filesEntryTitle` und `terminal:area.openFilesTitle` bleiben.
  - Die Maps stehen in `SettingsDialog.tsx` als `as const satisfies Record<ViewKind, string>` bzw. `Record<ViewColor, string>` mit vollen Literalen.
- **K13 Reihenfolge der Neu-Menüs.** `NEW_CONNECTION_KINDS` lautet ssh, rdp, powershell, cmd, bash, zsh, fish, sftp, kubernetes, **aicli**, ftp (geplant). Der KI-Agent ist der letzte wählbare Eintrag, die geplante FTP-Zeile bleibt darunter.
- **K14 Leer-Hinweis (4a).** In `ContainerChildren.tsx:87-88` wird die Bedingung zu `ready && !runtimes.length && !groups.length && ready.result.runtimes.includes('proxmox')` und zeigt `noGuests`. Ohne Proxmox wird nichts gerendert.
- **K15 Version und Changelog (T6).**
  - `npm run version:minor` setzt `package.json` und `package-lock.json` auf 0.36.0.
  - Abschnitt `## [0.36.0] – 2026-12-09` in **`CHANGELOG.md` und `CHANGELOG.en.md`** mit gleicher Anzahl Einträge (`version.test.ts:22-25`, `check-version.mjs`).
  - **Keine Backticks** in Changelog-Einträgen (`version.test.ts:54-58`).
- **K16 run-app-Szenen (T6).** Neu ist der Helfer `settingsTab(label)` in `screens.mjs`: Klick auf `dialog.settings-dialog [role="tab"]:has-text("<label>")` und Warten auf `aria-selected="true"`. Jede Szene, die etwas außerhalb von Allgemein braucht, ruft ihn **direkt nach** `waitFor('Einstellungsdialog')` auf, weil der Tab zwischen Szenen gemerkt wird. Betroffen sind:
  - `settings`: Shot `settings` zuerst nach `settingsTab('Allgemein')`, danach `settingsTab('KI-Assistent')` vor „Anbieter verwalten“.
  - `masking` `:878`: KI-Assistent.
  - `settings-terminal` `:1176-1178`: `settingsTab('Terminal')`, der `h3`-Lookup entfällt.
  - `theme-light` `:1420`: Allgemein.
  - `host-keys` `:1458`: Verbindungen. Die Rückkehrprüfung `:1494` bleibt.
  - `hello` `:1518`: Vault vor dem `waitFor`. `:1524` Vault, `:1527` der `h3`-Lookup entfällt.
  - `demo-setup.mjs:134` KI-Assistent, `sync-scene.mjs:94` Allgemein, `remote-scene.mjs:109,363` Allgemein, jeweils als lokaler Zweizeiler.
  - In `files-entry` und `expandHost` werden `'Dateiansicht (SFTP)'` (`:214`, `:1611`) zu `'SFTP'` und `menuItem('Dateiansicht öffnen')` (`:1604`) zu `'SFTP öffnen'`.
  - Neue Szene `files-cwd`: Terminal `web-01` öffnen und auf Verbunden warten, `cd /etc/nginx` + Enter, Pane-Knopf `button[aria-label="Dateien dieser SSH-Verbindung in Bereich 1 öffnen"]`, warten bis `.file-pane-remote nav[aria-label="Pfad"]` `nginx` enthält und nicht `demo`. Dann bei aktivem Dateien-Tab im Kontextmenü von `web-01` „SFTP öffnen“ wählen; der zweite Tab zeigt `demo`. Am Ende werden alle Tabs geschlossen.
  - Neue Szene `views`: `settingsTab('Ansichten')`, Shot `settings-views`, danach Shot `files-entry` mit sichtbarer Kante. Geprüft wird `[data-view-color="red"]` an `.container-row` und am Dateien-Tab.
  - `SKILL.md`: Die Szenenliste bekommt `files-cwd` und `views` und den Hinweis „Der Einstellungsdialog hat Tabs; jede Szene wählt ihren Tab selbst“. `:213` „Dateiansicht (SFTP)“ wird zu „SFTP“.
- **K17 Doku (T6).**
  - `docs/handbuch.md:470` neu formulieren mit Eintrag `SFTP`, Menüpunkt `SFTP öffnen` und einem Satz zum Start im Terminal-Ordner („Öffnest du SFTP, während ein verbundenes SSH-Terminal derselben Verbindung aktiv ist, startet die Dateiansicht in dessen aktuellem Ordner (nur Linux-Server), sonst im Home-Ordner.“). Laufzeit-Einträge heißen `Docker`/`Podman` (`:459-472`).
  - Im Abschnitt Einstellungen stehen die sechs Tabs, und „Ansichten“ wird beschrieben.
  - `docs/manual.md` wird entsprechend angepasst.
  - `README.md:26,37`: „File view (SFTP)“ wird zu „SFTP“.
- **K18 Katalog (T1).** `catalog()` (`window-ipc.ts:84`) bekommt `viewColors: effectiveViewColors(vault.settings)`. `window-ipc.test.ts` deckt Vorgabe und eigenen Wert ab. `broadcastCatalog` gibt es schon, eine Änderung in den Einstellungen erreicht das Zweitfenster also.
- **K19 Tests zu Ansichten (T2).**
  - `view-kind.test.ts`: alle Zweige, dazu SFTP-Verbindung (`protocol 'sftp'` ohne `view`), lokale Container-Ansicht (`cmd` + `containers`), Container-Shell auf „Dieser Computer“, Pod-Shell, Cluster-Tab, `aicli`, Welcome.
  - `view-colors.test.ts`: Vorgaben, Teilobjekt, ungültiger Wert ergibt die Vorgabe, Ergebnis ist ein neues Objekt.
  - `schema.test.ts`: alle sieben Farben, `'pink'` abgelehnt, unbekannte Art verworfen, fehlender Block gültig.
- **K20 `connection-labels.test.ts:17`** wird zu `'AI agent'` (T3).

---

## 4. Tokenwerte `--color-view-*` (bindend, WCAG-Kontrast gerechnet)

Die Werte sind eigene Werte, kein Alias. Sie unterscheiden sich bewusst von `--color-danger-strong` `#fb7185`, `--color-warn` `#facc15` und dem Akzent `#e8935a`.

| Token | dunkel | panel `#151d2a` | raised `#1c2635` | hover `#253043` | stage `#0b1018` | hell | panel `#f8f6f3` | raised `#ebe7e1` | hover `#e4dfd8` | stage `#ffffff` |
|---|---|---|---|---|---|---|---|---|---|---|
| `--color-view-red` | `#f05252` | 4,86 | 4,38 | 3,81 | 5,48 | `#c1272d` | 5,41 | 4,74 | 4,41 | 5,84 |
| `--color-view-orange` | `#f97316` | 6,04 | 5,44 | 4,73 | 6,80 | `#b85000` | 4,65 | 4,07 | 3,79 | 5,02 |
| `--color-view-yellow` | `#e9c46a` | 10,13 | 9,12 | 7,94 | 11,41 | `#8a6a00` | 4,70 | 4,12 | 3,83 | 5,07 |
| `--color-view-green` | `#5fcf8a` | 8,69 | 7,82 | 6,81 | 9,79 | `#1a7a3e` | 5,00 | 4,37 | 4,07 | 5,39 |
| `--color-view-blue` | `#60a5fa` | 6,66 | 5,99 | 5,22 | 7,50 | `#1d63c4` | 5,36 | 4,69 | 4,36 | 5,78 |
| `--color-view-violet` | `#b39afc` | 7,21 | 6,49 | 5,65 | 8,12 | `#6e43c2` | 6,00 | 5,25 | 4,88 | 6,47 |

Der kleinste Wert ist 3,79 (hell, Orange auf hover), also ≥ 3:1 überall. Auch gegen `app` und `selected` liegen alle Werte bei ≥ 3,90. Hinweis für die Doku: Hell Orange `#b85000` und der helle Akzent `#94461a` sind verwandt. Die Kante sitzt links, die Akzentkante des aktiven Tabs unten, beide bleiben unterscheidbar.

---

## 5. Sicherheit des cwd-Exec (Ergebnis der Prüfung)

- **Fester Befehl, keine Interpolation.** Der Befehl ist eine Konstante. Weder Pfad noch Session-ID oder Nutzerwerte gelangen in den Befehl. `SessionSchema` (UUID, strict) prüft die IPC-Eingabe, `requireSshSender` und `owned` prüfen Absender und Besitzer.
- **Kein Eingriff ins Terminal.** Der eigene Exec-Kanal läuft auf dem vorhandenen `ssh2.Client` des Tabs, wie bei Toolbar und `remotePath`. Nichts wird in den Terminal-Stream geschrieben, nichts gelesen. K2 prüft das im Test.
- **Nur lesend auf dem Server.** Gelesen werden `/proc/*/environ` (nur eigene Prozesse lesbar), `/proc/*/stat` und `readlink cwd`. Aus `environ` verlässt nichts den Host (`grep -q`). Ausgegeben wird ein einziger Pfad. Es gibt kein `sudo` und keinen Schreibzugriff.
- **Kein Exec ohne Klick.** Ausgelöst wird nur beim expliziten Öffnen von SFTP aus einem verbundenen Terminal (Knopf, Baum, Kontextmenü), einmal pro Tab-Mount. Beim Wiederherstellen eines Workspaces, bei „Neu verbinden“, bei Fenstertransfer und beim Fokussieren eines offenen Tabs gibt es keinen Exec.
- **Ergebnis ist nicht vertrauenswürdig und wird so behandelt.** Der Server kann beliebige Bytes liefern. Darauf antworten Längen- und Byte-Limit, strenges UTF-8, ein absoluter Pfad, Ausschluss von C0/C1 und genau eine Zeile. Der Pfad dient nur als SFTP-Pfad (`sftpList` prüft im Main erneut) und als React-Text. Ein bösartiger Server erreicht damit nicht mehr als mit seinem eigenen SFTP-Baum.
- **Gates.** Vault gesperrt, Session beendet, lokale Shell, Container- oder Pod-Tab ergeben einen Code bzw. `null`. Lock und Session-Ende brechen eine laufende Abfrage ab (2.2).
- **Keine Secrets, kubeconfig unberührt.** Main sendet nur `string | null` oder einen `AppError`-Code. kubeconfig und Kube-Pfade sind nicht betroffen (`session.kube` ist ausgeschlossen).

---

## 6. Wellen, Tasks, Dateibesitz (ersetzt Plan und Spec-Tasks)

Jede Datei hat genau einen Besitzer. Nach **jeder** Welle müssen `npm run typecheck` und `npx vitest run` grün sein, innerhalb einer Welle gilt K6.

| Welle | Task | Dateien (exklusiv) | Inhalt |
|---|---|---|---|
| 1 | **T1 Main cwd + Katalog** | `src/main/ssh/shell-cwd.ts` (+`shell-cwd.test.ts`), `src/main/ssh/shell-cwd-integration.test.ts` (neu), `src/main/ssh/session.ts`, `src/main/ssh/session.test.ts`, `src/main/ssh/ipc.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/window-ipc.ts`, `src/main/window-ipc.test.ts` | 2.1–2.3, K1–K4, K18 |
| 1 | **T2 Shared + Tokens** | `src/shared/view-kind.ts` (+Test), `src/shared/vault/view-colors.ts` (+Test), `src/shared/vault/types.ts`, `src/shared/vault/schema.ts`, `src/shared/vault/schema.test.ts`, `src/shared/windows.ts`, `src/renderer/src/tokens.css`, `src/renderer/src/design-tokens.test.ts`, `docs/design-system.md` | 2.4, B1, B2, K11, K19, Abschnitt 4 |
| 1 | **T3 Locales + Baum** | alle `src/shared/locales/{de-DE,en-US}/*.json` (einziger Besitzer der Kataloge), `src/shared/vault/connections.ts`, `src/renderer/src/connection-labels.test.ts`, `src/renderer/src/components/ContainerChildren.tsx`, `VaultTree.tsx`, `LocalContainers.tsx`, `src/renderer/src/components/navigation-ui.css` | K12, K13, K14, K20, B3, 2.6 (Baum), K10 (Baum) |
| 1 | **T4 Einstellungs-Tabs** | `src/renderer/src/components/SettingsDialog.tsx`, `src/renderer/src/settings-sections.ts`, `src/renderer/src/settings-sections.test.ts`, `src/renderer/src/settings-ui.css` | K7–K9, K10 (Settings) |
| 2 | **T5 Renderer-Verdrahtung** | `src/renderer/src/terminal-tabs.ts`, `terminal-tabs.test.ts`, `hooks/useTerminalTabs.ts`, `files-start.ts` (+Test), `App.tsx`, `SecondaryWindow.tsx`, `components/SplitTerminalArea.tsx`, `components/TerminalTabs.tsx`, `terminal-ui.css`, `components/FilesPanel.tsx` | 2.5–2.7, B5, K5, K10 (Tabs) |
| 3 | **T6 run-app + Doku + Version** | `.claude/skills/run-app/{sshd.mjs,fakes.test.mjs,screens.mjs,demo-setup.mjs,sync-scene.mjs,remote-scene.mjs,SKILL.md}`, `docs/handbuch.md`, `docs/manual.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | 2.8, B4, K15–K17 |

- `SplitTerminalArea.tsx` gehört allein T5 (Prop `onConnect` mit `sourceTabId`, `viewColors`, `cwdFrom` an `FilesPanel`).
- Die Locale-Kataloge gehören allein T3. T4 und T5 legen keine Keys an. T5 braucht keine neuen Keys.
- `fakes.test.mjs` läuft in `npx vitest run` mit (`vitest.config.ts:6`). Er steht deshalb in T6 und erst in Welle 3, nach T1 (`shell-cwd.ts` existiert).
- Danach folgt die App-Abnahme per run-app mit den Szenen `settings`, `masking`, `settings-terminal`, `theme-light`, `host-keys`, `hello`, `files-entry`, `files-cwd` und `views`. Nach der Änderung an `sshd.mjs` muss der Testserver neu gestartet werden.

---

## 7. Prüfer-Rulings (zusätzlich zu R1–R9)

- **V1 Farbwerte** laut Abschnitt 4. Eigene Werte, Abstand zu Ampel und Akzent, ≥ 3,79:1 überall. — Kosten, falls falsch: nur Tokenwerte ändern sich.
- **V2 Schema nicht strict**, Werte als Enum. Folgt der Vault-Regel `schema.ts:63`.
- **V3 Quelle explizit**: Pane-Knopf → eigener Tab; Baum/Menü → aktiver Tab des fokussierten Bereichs. Behebt B5.
- **V4 Ein-Zeilen-Skript ohne Pty**, goldener Test. Portabel für csh/tcsh, kein Selbsttreffer.
- **V5 en-US „color“**, Keys `app:settings.views.color.*`, kein `views.heading`.
- **V6 Fake erkennt den festen Befehl** und führt pro Verbindung ein `cd`-Gedächtnis. Die Szene nutzt `/etc/nginx` statt `/tmp`.
- **V7 Swatches ohne `disabled`**: `aria-disabled` und Klick-Abbruch, damit der Fokus erhalten bleibt. Die Spec behält `aria-pressed` und Tab/Leertaste (Präzedenz `ConnectionForm`).
