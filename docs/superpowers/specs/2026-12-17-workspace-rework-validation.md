# Validierung: Workspaces übersichtlich machen (0.43.0)

Geprüft: `docs/superpowers/specs/2026-12-17-workspace-rework-design.md` (Spec) und `.superpowers/sdd/workspace-rework-research.md` (Recherche) gegen den Code auf `claude/feature/workspace-rework` (Stand `2f21293`, Version 0.42.0).
Ausgangslage: `npm run typecheck` ist grün, `npx vitest run` ebenfalls (270 Dateien, 4556 Tests bestanden, 346 übersprungen).

**Urteil: ready after corrections.** 4 Blocker, 21 Korrekturen, 9 Rulings. Dieser Anhang ist **bindend**. Er geht Spec und Recherche vor. Wo er schweigt, gilt die Spec, danach die Recherche.

---

## 1. Befunde im Code (Belege)

- **i18n ist typisiert.** `src/shared/i18n.d.ts` bindet `CustomTypeOptions.resources` an de-DE. Ein `t('ns:key')` auf einen fehlenden Key ist deshalb ein **Typfehler**.
- **Verwaiste Keys.** `i18n-catalog.test.ts:100-117` (d) verlangt jeden de-DE-Key als quotiertes Literal `'ns:key'` in einer Nicht-Test-Datei unter `src/`. Ein Key muss also in derselben Welle wie sein erster Verwender entstehen und in derselben Welle verschwinden wie sein letzter Verwender.
- **`vault:workspaces.*` wird nur in `WorkspaceControls.tsx` benutzt** (grep). `App.tsx` nutzt aus `app.json` `dialogs.replaceWorkspace`, `dialogs.closeWorkspace`, `dialogs.confirmReplace`, `dialogs.confirmDisconnect`, `dialogs.endConnections` und `notices.workspace*`.
- **Wiederhergestellte Tabs verbinden sofort.** `restoreLayout` legt Tabs mit `status: 'connecting'` an (`terminal-layout.test.ts:131`). Wer einen Workspace öffnet, startet also immer dessen Sitzungen.
- **`ConfirmDialog`** (`ConfirmDialog.tsx:44-46`) rendert die Knöpfe in der Reihenfolge Abbrechen, Bestätigen (`danger-button` oder bei `destructive={false}` `primary-button`) und optional Alternative (immer `primary-button`). `alternateLabel` wird heute nirgends benutzt.
- **Strg+Umschalt+S ist frei.** Belegt sind Strg+Umschalt+K/F/T/W/Tab und Strg+, (`useShortcut`-Aufrufe, `TerminalPanel.tsx:169-175`). Es gibt kein Electron-Menü und keinen `before-input-event`. `useCaptureShortcut` (`hooks/useShortcut.ts`) greift in der Capture-Phase auf `window`, das Terminal bekommt die Kombination also nicht.
- **`openWorkspace` prüft `busy` aus der Closure** (`App.tsx:677`). `persistVaultWith` setzt `busy` erst im `finally` zurück. Eine Fortsetzung direkt nach `await save…` sieht daher noch `busy === true` (Blocker B3).
- **`upsertWorkspace`** (`mutations.ts:9-13`) ersetzt am Platz oder hängt hinten an. `vault-merge.ts:331-350` ordnet Workspaces nach ID über `order()`. Anhängen, Ersetzen am Platz und Entfernen sind mit 0.42 verträglich. Ein Umsortieren des Arrays wäre es nicht (R1).
- **`redactVault`** (`connections.ts:55-58`) lässt `workspaces` beim Sperren stehen. Der aktive Workspace bleibt also auch gesperrt auflösbar.
- **run-app:** `demo-setup.mjs:160` und `screens.mjs:1574,2426` prüfen nur `.workspace-save` auf Sichtbarkeit (`offsetParent`). Sonst greift keine Szene auf Workspace-Selektoren zu. Das Demo-Profil behält Vault und localStorage über mehrere Läufe hinweg.
- **Druck-Feedback:** `styles.css:156-158` nimmt `.workspace-definition-actions button` und `.workspace-current-actions button` aus. `design-system.md:332` führt dieselbe Liste.
- **Warnfarben** gibt es schon als Tokens: `--color-warn`, `--color-warn-border`, `--color-warn-bg` (`tokens.css:43-45`, hell `:161-163`).
- **Tests** heißen `*.test.ts` (`vitest.config.ts` schließt `.test.tsx` nicht ein) und folgen dem Muster `// @vitest-environment node` + `createElement` + `renderToStaticMarkup` (`DeleteNodeDialog.test.ts`).
- **TypeScript** läuft ohne `noUnusedLocals`. Funktionen in `App.tsx`, die vorübergehend niemand aufruft, sind also kein Fehler.

---

## 2. Blocker (mit verbindlicher Korrektur)

### B1: Der Wellenplan der Recherche bleibt nicht nach jeder Welle grün
- **Problem:**
  - W1-B legt alle neuen Keys in Welle 1 an, ihre Verwender kommen aber erst in Welle 2. Damit wird Test (d) nach Welle 1 rot.
  - W2-A ändert die Props von `WorkspaceControls`, die Aufrufstelle in `App.tsx` gehört aber in derselben Welle W2-B. Ebenso bekommt `WelcomePage` in W2-C neue Props.
  - Das alte Löschen von Keys liegt in einer anderen Task als das Anlegen. Damit hat dieselbe Locale-Datei zwei Besitzer.
- **Fix:** der neue Wellenplan in Abschnitt 9:
  - Jede Locale-Datei gehört genau **einer** Task, und das ist die Task ihres ersten und ihres letzten Verwenders.
  - Innerhalb einer Welle hängt keine Task von der anderen ab.
  - Wer die Props einer Komponente ändert, passt im selben Schritt die Aufrufstelle an.

### B2: Typisierte Keys
- **Problem:** Wer einen Key entfernt, solange alter Code ihn noch nutzt, bricht `npm run typecheck`. Wer neuen Code vor dem Key schreibt, ebenso.
- **Fix:** Bei jeder Task wandern Key und Verwender gemeinsam (Abschnitt 8 nennt den Besitzer je Key). Neue Komponenten nutzen nur Keys, die in ihrer eigenen Task oder in einer früheren Welle angelegt wurden.

### B3: „Speichern und wechseln“ wechselt still nicht
- **Problem:** Nach `await saveWorkspace(…)` läuft `openWorkspace(id, true)` noch mit `busy === true` aus der Closure und kehrt in `if (!vault || busy) return;` sofort zurück. Gespeichert ist dann, aber gewechselt nicht, und es gibt keine Meldung.
- **Fix (Vertrag 3.4):** Prüfung und Ausführung werden getrennt.
  - `requestOpenWorkspace(id)` prüft und öffnet bei Bedarf den Dialog.
  - `applyOpenWorkspace(workspace, nodes)` prüft weder `busy` noch den Vault aus der Closure, wohl aber `lockedRef.current`.
  - Für das Schließen gilt dasselbe mit `requestCloseWorkspace()` und `applyCloseWorkspace()`.
  - Die Fortsetzung nach dem Speichern ruft nur noch `apply…` mit dem Ziel-Workspace auf, der **vor** dem Speichern aufgelöst wurde.

### B4: Legacy-Duplikate lassen sich in der App nicht mehr erzeugen
- **Problem:** Nach dem Umbau verhindern Anlegen und Umbenennen `dev`/`DEV`. Abnahme 4 („Duplikate aus älteren Vaults sind markiert“) ist im run-app-Block dann nicht prüfbar.
- **Fix:** Die Szene legt die Duplikate selbst an. Das Verfahren steht in Abschnitt 10, Schritt 2, samt dokumentiertem Ausweg. Zusätzlich decken Unit-Tests die Markierung in Menü, Verwaltungsdialog und Willkommensseite ab.

---

## 3. Verbindlicher Vertrag

### 3.1 Zustand des aktiven Workspace

- **Zustand in `App.tsx`:** `activeWorkspaceId: string | null`, wie heute. Es gibt kein zweites Flag.
- **Abgeleitet je Render:**

```ts
const activeWorkspace = vault.workspaces.find(item => item.id === activeWorkspaceId);   // undefined = "Kein Workspace"
const currentViews = toWorkspaceViews(terminalLayout.viewsState, tabsWithKubeViews());
const canSaveWorkspace = savableTabCount(currentViews) > 0;
const workspaceDirty = isWorkspaceDirty(activeWorkspace, currentViews);   // Vertrag 3.3
const hasTabs = terminals.tabs.some(tab => !isWelcomeTab(tab));
```

Zustände, wie sie der Umschalter zeigt:

| Zustand | Bedingung | Knopftext | Badge | `title` des Knopfs |
|---|---|---|---|---|
| Kein Workspace | `activeWorkspace === undefined` | `vault:workspaces.none` (Klasse `is-none`, Farbe `--color-text-muted`) | – | `vault:workspaces.titleNone` |
| Aktiv, wie gespeichert | aktiv, `!workspaceDirty` | Name | – | `vault:workspaces.titleClean` mit `{name, summary: workspaceSummary(activeWorkspace)}` |
| Aktiv, geändert | aktiv, `workspaceDirty` | Name | `vault:workspaces.dirtyBadge` | `vault:workspaces.titleDirty` mit `{name, shortcut: t('common:shortcuts.saveWorkspace')}` |

Übergänge (verbindlich):

| # | Ereignis | Vorbedingung | Wirkung auf `activeWorkspaceId` | Weitere Wirkung |
|---|---|---|---|---|
| Ü1 | Vault öffnen oder anlegen (`openFresh`, Anlegen, `switchVault` → öffnen) | – | `null` (`resetForm`) | Willkommens-Tab wie heute. Kein Workspace öffnet sich von selbst, auch nicht der zuletzt benutzte. |
| Ü2 | „Speichern“ (Menü, Strg+Umschalt+S, „Speichern und …“) | aktiv **und** im Vault vorhanden, `canSaveWorkspace`, nicht `busy`, nicht gesperrt | unverändert | Persistiert Layout, Ansichten und Fenster. `remember(id)`. `notify.ok` wie heute. Fehlt der aktive im Vault: kein Neuanlegen, `setActiveWorkspaceId(null)`, Rückgabe `false`. |
| Ü3 | „Als neuen Workspace speichern …“ | `canSaveWorkspace`, Name gültig und frei | neue ID | Hinten anhängen (`upsertWorkspace`). `remember(id)`. `notify.ok`. |
| Ü4 | Überschreiben aus dem Namensformular | genau ein Namenstreffer | ID des Treffers | Am Platz ersetzen. **Name, Position und `comment` des Treffers bleiben.** Layout, Ansichten und Fenster kommen vom aktuellen Stand. `remember(id)`. |
| Ü5 | Workspace öffnen (Menü, Willkommensseite, Verwalten) | nicht `busy`, nicht gesperrt | Ziel-ID, erst nach `apply` | Schutz nach 3.4. `apply`: Nebenfenster schließen und wiederherstellen, Tabs ersetzen, Editor zu, Hinweis auf übersprungene Tabs. `remember(id)`. |
| Ü6 | „Workspace schließen“ | aktiv **oder** `hasTabs` | `null`, erst nach `apply` | Schutz nach 3.4. `apply`: `terminals.reset()`, `terminalLayout.reset()`, danach `terminals.open(welcomeConnection())` (wie `openFresh`), Nebenfenster schließen. |
| Ü7 | Umbenennen (Verwalten) | Name gültig, frei (außer sich selbst) | unverändert | Der Kopf zeigt sofort den neuen Namen. Kein Dirty. Die Recent-Liste bleibt (ID gleich). |
| Ü8 | Duplizieren (Verwalten) | – | unverändert | Neue ID, hinten angehängt, ohne `windows`. Die Kopie wird **nicht** aktiv. |
| Ü9 | Löschen (Verwalten, nach Rückfrage) | – | `null`, wenn die gelöschte ID aktiv war | Tabs bleiben offen. `forget(id)`. Kein Hinweis (eigene Aktion). |
| Ü10 | Sperren (manuell oder Auto-Lock) | – | unverändert | `afterLock` setzt zusätzlich `pendingSshAction` auf `null`, wenn es vom Typ `openWorkspace` oder `closeWorkspace` ist. Der Verwaltungsdialog schließt (wie heute über `setAppDialog(null)`). Die Recent-Liste bleibt unverändert. |
| Ü11 | Entsperren, gleicher Vault | – | `null`, wenn der aktive nicht mehr im Vault ist (`App.tsx:748`) | In diesem Fall `notify.info(t('app:notices.workspaceGone', { name }), { body: t('app:notices.workspaceGoneBody') })`. `name` stammt aus dem Vault **vor** dem Entsperren (`vault.workspaces`, redigiert, aber mit Workspaces). |
| Ü12 | Entsperren, anderer Vault | – | `null` (`openFresh`) | Wie Ü1. |
| Ü13 | Sync-Übernahme (`adoptVault`) | – | `null`, wenn der aktive verschwunden ist (`App.tsx:776`) | Gleicher Hinweis wie Ü11, Name aus `vault` vor `setVault`. Wurde der aktive umbenannt, zeigt der Kopf den neuen Namen. Hat er sich inhaltlich geändert, wird `workspaceDirty` neu berechnet, ohne Hinweis. |
| Ü14 | Alle Tabs geschlossen, Workspace aktiv | – | unverändert | `canSaveWorkspace === false`, damit `workspaceDirty === false`, und „Speichern“ ist gesperrt. Der gespeicherte Stand bleibt unberührt, es geht nichts verloren. |
| Ü15 | App-Neustart | – | `null` | Nie automatisch öffnen (Sicherheit: Sitzungen und 2FA nur per Klick). |

### 3.2 Namensregeln: `src/shared/vault/workspace-names.ts` (neu, rein, ohne `t()`)

```ts
import type { Workspace } from './types';
import { compareText, foldCase } from '../format';

export const WORKSPACE_NAME_MAX = 60;
/** NFC, every whitespace run to one space, trimmed. */
export function normalizeWorkspaceName(raw: string): string;
/** foldCase(normalizeWorkspaceName(name)); equal keys = same name. */
export function workspaceNameKey(name: string): string;
/** All workspaces whose key equals the key of `name`, except `exceptId`; in array order. */
export function findWorkspacesByName(workspaces: readonly Workspace[], name: string, exceptId?: string): Workspace[];
export type WorkspaceNameCheck =
  | { ok: true; name: string }                                   // normalized
  | { ok: false; error: 'required' | 'tooLong' }
  | { ok: false; error: 'exists'; matches: Workspace[] };        // length >= 1
export function checkWorkspaceName(workspaces: readonly Workspace[], raw: string, exceptId?: string): WorkspaceNameCheck;
/** IDs of every workspace that shares its key with at least one other. */
export function duplicateWorkspaceIds(workspaces: readonly Workspace[]): Set<string>;
/** Groups of size >= 2, members sorted like sortWorkspaces, groups ordered by their first member. */
export function duplicateWorkspaceGroups(workspaces: readonly Workspace[]): Workspace[][];
/** New array; compareText on name, ties keep array order (stable). Never writes back. */
export function sortWorkspaces(workspaces: readonly Workspace[]): Workspace[];
/** First free name label(base, 1), label(base, 2), …; result <= WORKSPACE_NAME_MAX code points. */
export function uniqueCopyName(workspaces: readonly Workspace[], sourceName: string, label: (name: string, index: number) => string): string;
```

Regeln:
- Die Länge zählt in Codepoints (`[...name].length`). Der Wert `60` ist genau zulässig, `61` ergibt `tooLong`. Leer nach dem Normalisieren ergibt `required`. Die Reihenfolge der Prüfung: `required`, dann `tooLong`, dann `exists`.
- `checkWorkspaceName` vergleicht über `workspaceNameKey`. `exceptId` erlaubt es, den eigenen Namen nur in der Schreibweise zu ändern (`dev` → `Dev`).
- **Umbenennen ohne Änderung:** Ist `normalizeWorkspaceName(eingabe) === workspace.name`, ist das kein Fehler und ruft kein `onRename` auf. Der Editiermodus endet einfach. Das gilt auch für einen Legacy-Namen, der mit einem anderen kollidiert.
- **„Speichern“ prüft den Namen nie.** Legacy-Namen (länger als 60 Zeichen, doppelt, mit Mehrfach-Leerzeichen) bleiben beim Aktualisieren unverändert.
- `uniqueCopyName`:
  - Der Index beginnt bei 1. Ein Kandidat ist frei, wenn `findWorkspacesByName(workspaces, kandidat).length === 0`.
  - Ist `[...label(base, i)].length > 60`, wird `base` von hinten auf Codepoints gekürzt und mit `trimEnd` bereinigt, bis es passt.
  - Spätestens bei `i = workspaces.length + 1` ist ein Name frei.
- Das Vault-Schema bleibt unverändert (`name: z.string().min(1)`), ebenso `validateReferences`.

### 3.3 Dirty-Vergleich und Speicherbarkeit: `src/renderer/src/workspace-state.ts` (neu, rein)

```ts
import type { Workspace, WorkspaceLayout, WorkspaceView } from '../../shared/vault/types';
export interface SavedWorkspaceViews { layout: WorkspaceLayout; views?: WorkspaceView[] }
/** Sum of connectionIds over all panes of `views ?? [layout]` (saved form: welcome, local container and kube popout tabs are already gone). */
export function savableTabCount(saved: SavedWorkspaceViews): number;
/** Deep equality of [layout, views ?? null]; object key order and properties whose value is undefined do not matter; array order does. */
export function sameWorkspaceViews(a: SavedWorkspaceViews, b: SavedWorkspaceViews): boolean;
/** stored !== undefined && savableTabCount(current) > 0 && !sameWorkspaceViews(stored, current). */
export function isWorkspaceDirty(stored: Workspace | undefined, current: SavedWorkspaceViews): boolean;

export type WorkspaceSaveResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'invalid'; error: 'required' | 'tooLong' }
  | { ok: false; reason: 'exists'; matches: Workspace[] }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'failed' };     // the App already showed the error notice

export const RECENT_WORKSPACES_MAX = 3;
/** 'shellherd.recentWorkspaces.' + vaultId, or null when vaultId is not /^[A-Za-z0-9_-]{1,64}$/. */
export function recentWorkspacesKey(vaultId: string): string | null;
export type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>;
/** IDs, newest first; [] on null storage, bad key, bad JSON, non-array; drops entries that are not safe IDs; at most RECENT_WORKSPACES_MAX. */
export function readRecentWorkspaces(storage: RecentStorage | null, vaultId: string): string[];
/** Moves workspaceId to the front (dedupe), cuts to RECENT_WORKSPACES_MAX, writes, returns the list; ignores unsafe IDs; never throws. */
export function rememberRecentWorkspace(storage: RecentStorage | null, vaultId: string, workspaceId: string): string[];
/** Removes workspaceId, writes, returns the list; never throws. */
export function forgetRecentWorkspace(storage: RecentStorage | null, vaultId: string, workspaceId: string): string[];
/** Workspaces for the IDs that still exist, in ID order. */
export function recentWorkspaces(workspaces: readonly Workspace[], ids: readonly string[]): Workspace[];
```

- **Nebenfenster zählen in Stufe 1 nicht zum Dirty-Vergleich** (Recherche 3.6). Deshalb ist „Speichern“ **auch ohne Dirty** aktiv (Korrektur K2).
- `kubeView` stammt wie heute aus dem Ref `kubeViews`. Dass sich eine Änderung der Cluster-Ansicht erst beim nächsten Render im Badge zeigt, ist bekannt und wird hingenommen.

Hook `src/renderer/src/hooks/useRecentWorkspaces.ts` (neu):

```ts
export function useRecentWorkspaces(vaultId: string | undefined): { ids: readonly string[]; remember: (id: string) => void; forget: (id: string) => void };
```

- Bei jedem Wechsel von `vaultId` liest der Hook neu, ohne `vaultId` gibt er `[]` zurück.
- `storage` ist `localStorage` in `try/catch`. Ist es nicht verfügbar, gilt `null`.
- Der Hook hält die IDs als State, damit die Willkommensseite neu rendert.

**Datenschutz (bindend):**
- In `localStorage` stehen nur der Schlüssel `shellherd.recentWorkspaces.<vaultId>` und ein JSON-Array von Workspace-IDs. Es gibt keine Namen, Pfade, Layouts oder Verbindungs-IDs.
- Nur IDs, die `/^[A-Za-z0-9_-]{1,64}$/` erfüllen, werden gespeichert und gelesen. Damit landet auch ein von einem anderen Gerät per Sync gesetzter Freitext nie im Klartext-Profil.
- Fehlende IDs werden still ignoriert.

### 3.4 Schutz bei Wechsel und Schließen (App)

```ts
type PendingAction =
  | { type: 'closeTab'; tabId: string }
  | { type: 'openWorkspace'; workspaceId: string; dirty: boolean }
  | { type: 'closeWorkspace'; dirty: boolean }
  | null;
```

**`requestOpenWorkspace(id)`:**
1. Abbruch bei `!vault || busy || lockedRef.current`, ebenso wenn `id` nicht im Vault ist.
2. Dann gilt `dirty = isWorkspaceDirty(activeWorkspace, aktuelleViews)` und `sessions = terminals.hasRunning && vault.settings.confirmBeforeClosingSession`.
3. Ist `dirty`, kommt der Dialog mit drei Knöpfen, unabhängig von der Einstellung. Sonst kommt bei `sessions` der Dialog mit zwei Knöpfen. Sonst folgt direkt `applyOpenWorkspace`.
4. Dieselbe ID wie die aktive ist erlaubt (Willkommensseite, Verwalten). Sie läuft durch denselben Ablauf, „Ohne Speichern wechseln“ lädt dann den gespeicherten Stand neu.
5. Die Aufrufer wickeln wie heute in `navigateEditor(…)` ein. Der Editor-Dialog darf vorausgehen. Er ist kein Workspace-Dialog.

**`requestCloseWorkspace()`:** Abbruch bei `busy || lockedRef.current || !(activeWorkspace || hasTabs)`. Danach gilt dieselbe Dreiteilung. Ohne aktiven Workspace gibt es kein Dirty, also höchstens den Sitzungsdialog (K8).

Dialogtexte (es gibt nie zwei Workspace-Dialoge nacheinander):

| Fall | `title` | `description` | `confirmLabel` (`destructive`, Danger) | `alternateLabel` (Primär) |
|---|---|---|---|---|
| Öffnen, dirty | `app:dialogs.switchWorkspace.title` `{name: ziel.name}` | `app:dialogs.switchWorkspace.unsaved` `{name: aktiv.name}`, bei `sessions` + `' '` + `app:dialogs.endConnections` `{count}` | `app:dialogs.switchWorkspace.switchWithoutSaving` | `app:dialogs.switchWorkspace.saveAndSwitch` |
| Öffnen, nicht dirty, `sessions` | `app:dialogs.switchWorkspace.title` `{name: ziel.name}` | `app:dialogs.switchWorkspace.tabsReplaced` + `' '` + `app:dialogs.endConnections` `{count}` | `app:dialogs.confirmReplace` | – |
| Schließen, dirty | `app:dialogs.closeWorkspace` | `app:dialogs.switchWorkspace.unsaved` `{name: aktiv.name}`, bei `sessions` + `' '` + `endConnections` | `app:dialogs.switchWorkspace.closeWithoutSaving` | `app:dialogs.switchWorkspace.saveAndClose` |
| Schließen, nicht dirty, `sessions` | `app:dialogs.closeWorkspace` | `app:dialogs.endConnections` `{count}` | `app:dialogs.confirmDisconnect` | – |
| Tab schließen | unverändert | unverändert | unverändert | – |

- **Abbrechen** setzt `pendingSshAction` auf `null`. Der Fokus liegt beim Öffnen auf Abbrechen (Verhalten von `ConfirmDialog`).
- **Bestätigen (ohne Speichern):** `setPendingSshAction(null)`, dann `applyOpenWorkspace(ziel, vault.nodes)` bzw. `applyCloseWorkspace()`.
- **Alternative (speichern und …):**
  1. Zuerst `const target = vault.workspaces.find(...)` (vor dem Speichern), dann `setPendingSshAction(null)`.
  2. Danach `if (!await saveActiveWorkspace()) return;`. Scheitert das Speichern, wird nicht gewechselt. Die Fehlermeldung kommt aus `persistVault`.
  3. Zum Schluss `applyOpenWorkspace(target, nodesVorDemSpeichern)` bzw. `applyCloseWorkspace()`.
- **`apply…`** prüft nur `lockedRef.current`, also nicht `busy` und nicht den Vault aus der Closure (B3). Fehler beim Wiederherstellen laufen wie heute über `notify.error(workspaceNotOpened)`.
- **Der alte Key `app:dialogs.replaceWorkspace` entfällt.**

### 3.5 Speichern (App)

```ts
async function saveActiveWorkspace(): Promise<boolean>;                                   // Ü2
async function saveNewWorkspace(name: string, overwriteId?: string): Promise<WorkspaceSaveResult>;   // Ü3/Ü4
```

**`saveNewWorkspace`:**
1. Abbruch bei `!vault || busy || lockedRef.current`, Ergebnis `failed`. Bei `!canSaveWorkspace` ist das Ergebnis `empty`.
2. **Mit `overwriteId`:** Das Ziel muss existieren, sonst `failed`. Name und Position des Ziels bleiben (Ü4). Der getippte Name wird nicht übernommen.
3. **Ohne `overwriteId`:** `checkWorkspaceName(vault.workspaces, name)` liefert die Fehler `invalid` bzw. `exists` (die App prüft maßgeblich, weil ein Sync den Vault in der Zwischenzeit ändern kann).

**Gemeinsamer Bau** (wie das heutige `saveWorkspace`, `App.tsx:648-660`):
- `windows` werden per `workspaceWindows()` erhoben.
- Es gilt `{ ...rest(ohne windows/views), id, name, ...toWorkspaceViews(…), ...(windows.length ? { windows } : {}) }`, danach `upsertWorkspace`, `persistVault(…, t('app:notices.workspaceNotSaved'))`, `setActiveWorkspaceId`, `remember(id)` und `notify.ok(t('app:notices.workspaceSaved', { name }), { body: workspaceSummary(workspace) })`.

**Strg+Umschalt+S** (`useCtrlShiftShortcut('KeyS', handler, false)` in `App`, oberste Ebene vor jedem bedingten Return):
- **Ignorieren**, wenn `screenRef.current !== 'vault'`, `!vault`, `lockedRef.current`, `busy`, ein Modal offen ist (`document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')`) oder der Fokus in `input, textarea, select, [contenteditable]` steht. Ausgenommen davon ist `textarea.xterm-helper-textarea` (Regel wie `shortcutBlocked`, `SplitTerminalArea.tsx:225-230`).
- **Aktiv und `canSaveWorkspace`:** `void saveActiveWorkspace()`.
- **Kein aktiver Workspace und `canSaveWorkspace`:** `setWorkspaceNameRequest(n => n + 1)`, damit öffnet der Umschalter das Namensformular.
- **Sonst:** nichts.
- Nur das Hauptfenster kennt das Kürzel. Das Kürzel öffnet nie eine Sitzung.

### 3.6 Umschalter: `WorkspaceControls.tsx` (Neufassung)

```ts
export interface WorkspaceControlsProps {
  workspaces: Workspace[];
  activeId: string | null;
  dirty: boolean;
  hasTabs: boolean;
  canSave: boolean;
  busy: boolean;
  /** Each increment opens the menu with the "save as new" form (Ctrl+Shift+S without an active workspace); 0 = never. */
  nameRequest: number;
  onSave: () => Promise<boolean>;
  onSaveNew: (name: string, overwriteId?: string) => Promise<WorkspaceSaveResult>;
  onOpen: (id: string) => void;
  onClose: () => void;
  onManage: () => void;
}
```

**Struktur (DOM-Vertrag, run-app und Tests verlassen sich darauf):**

```
div.workspace-switcher                                  (kein aria-label, keine Rolle)
  details.workspace-menu
    summary.workspace-save[aria-haspopup="menu"][title=…]   ← DER Knopf; die Klasse .workspace-save bleibt (run-app)
      svg(aria-hidden) span.workspace-current-name(.is-none) [span.workspace-dirty] svg(aria-hidden)
    div.workspace-menu-content                          (Keyframe-Träger, Motion-Gate unverändert)
      ── Listenmodus ──
      div.workspace-menu-list[role="menu"][aria-label=t('vault:workspaces.menu')]
        div.workspace-menu-head[role="presentation"]  strong + small
        button[role="menuitem"]  Speichern + small(Kürzel | Grund)        (nur mit aktivem Workspace)
        button[role="menuitem"]  Als neuen Workspace speichern … + small(Grund)
        button[role="menuitem"]  Workspace schließen
        div[role="separator"].workspace-menu-separator
        div[role="group"][aria-labelledby=<id>]                            (nur wenn andere Workspaces existieren)
          div#<id>.workspace-menu-heading[role="presentation"]  Wechseln zu
          button[role="menuitem"].workspace-menu-entry  span.workspace-menu-entry-name + [span.workspace-badge-duplicate] + small(Zusammenfassung)
        p.workspace-menu-hint[role="presentation"]  Leerhinweis              (nur bei workspaces.length === 0)
        div[role="separator"]
        button[role="menuitem"]  Workspaces verwalten …
      ── Formularmodus ──
      form.workspace-name-form  label(saveNewLabel) > input[aria-invalid][aria-describedby]
        div.area-error[role="alert"][id]  Text + [button.secondary-button „… überschreiben“]
        div.workspace-menu-actions  Abbrechen + BusyButton(Speichern)
```

- Es gibt **kein `<select>`** mehr und keinen getrennten BusyButton in der Kopfzeile.
- Der Summary trägt **kein** `aria-label`. Der sichtbare Inhalt (Name bzw. „Kein Workspace“ und gegebenenfalls „geändert“) ist der zugängliche Name.

**Kopf:**
- Mit aktivem Workspace: `strong` = `vault:workspaces.headActive` `{name}`. `small` = `workspaceSummary(active)`, bei `dirty` zusätzlich `' · ' + t('vault:workspaces.dirtyBadge')`.
- Ohne aktiven Workspace: `strong` = `vault:workspaces.none`, `small` = `vault:workspaces.headNoneHint`.

**Einträge und Sperren** (`disabled`-Attribut, wie `ContextMenu`):

| Eintrag | sichtbar | aktiv, wenn | `small` |
|---|---|---|---|
| Speichern (`common:actions.save`) | nur mit aktivem Workspace | `!busy && canSave` | aktiv: `common:shortcuts.saveWorkspace`, gesperrt: `vault:workspaces.noTabs` |
| Als neuen Workspace speichern … (`vault:workspaces.saveNew`) | immer | `!busy && canSave` | gesperrt: `vault:workspaces.noTabs` |
| Workspace schließen (`vault:workspaces.closeWorkspace`) | immer | `!busy && (activeId !== null && aktiv vorhanden \|\| hasTabs)` | – |
| Wechseln zu: je Workspace | alle **außer dem aktiven**, `sortWorkspaces` | `!busy` | `workspaceSummary(ws)` |
| Workspaces verwalten … (`vault:workspaces.manage`) | immer | `!busy && workspaces.length > 0` | – |

- Das Badge „doppelt“ (`vault:workspaces.duplicateBadge`) erscheint, wenn `duplicateWorkspaceIds(workspaces).has(ws.id)` gilt. Duplikate zählen über **alle** Workspaces, den aktiven eingeschlossen.
- Der Leerhinweis lautet `vault:workspaces.emptyList` und erscheint nur bei 0 Workspaces. Gibt es nur den aktiven, entfallen Gruppe und Hinweis.

**Tastatur und Fokus:**
- **Öffnen:** Klick, Enter oder Leertaste auf dem Summary (nativ). Im `toggle`-Ereignis mit `open === true` bekommt im Listenmodus der erste aktive `[role=menuitem]` den Fokus. Ist keiner aktiv, behält der Summary den Fokus.
- **Pfeil ab und Pfeil auf** wandern mit Umlauf über `[role=menuitem]:not(:disabled)`. **Pos1 und Ende** springen zum ersten bzw. letzten Eintrag. Alle diese Tasten rufen `preventDefault` auf.
- **Escape** (Liste oder Formular): `preventDefault`, `stopPropagation`, das Menü schließt und der Summary bekommt den Fokus. **Tab und Umschalt+Tab** im Listenmodus wirken genauso. Im Formular bleibt Tab normal.
- **Klick außerhalb** schließt wie heute, außer bei `busy`.
- Ein Klick auf einen Eintrag schließt das Menü **vor** der Aktion. Ausnahme ist „Als neuen Workspace speichern …“: Es schaltet in den Formularmodus, Fokus und Auswahl liegen dann im Eingabefeld.
- **`nameRequest`:** Ändert sich der Wert auf `> 0` und gilt `canSave && !busy`, öffnet sich das Menü im Formularmodus.

**Namensformular:**
- **Vorschlag:** Mit aktivem Workspace gilt `uniqueCopyName(workspaces, active.name, (name, i) => i === 1 ? t('vault:workspaces.copyName', { name }) : t('vault:workspaces.copyNameNumbered', { name, index: i }))`, sonst `''`.
- **Absenden:**
  1. Zuerst `checkWorkspaceName(workspaces, eingabe)`.
  2. `required` und `tooLong` erscheinen als `area-error` (`vault:workspaces.nameRequired` bzw. `vault:workspaces.tooLong` `{max: 60}`), danach bekommt das Feld den Fokus.
  3. `exists` mit **genau einem** Treffer: `vault:workspaces.exists` `{name: treffer.name}` plus Knopf `vault:workspaces.overwrite` `{name: treffer.name}`. Ein Klick darauf ruft `onSaveNew(eingabe, treffer.id)` auf.
  4. `exists` mit **mehreren** Treffern: nur `vault:workspaces.ambiguous` `{name: eingabe normalisiert}`, ohne Knopf.
  5. Ist alles gültig, folgt `onSaveNew(name)`.
- **Ergebnis von `onSaveNew`:**
  - `ok`: Das Menü schließt, der Summary bekommt den Fokus.
  - `invalid` und `exists`: Anzeige wie oben.
  - `empty`: `vault:workspaces.noTabs`.
  - `failed`: `vault:workspaces.saveFailed`.
- Jede Eingabe leert den Fehler.
- **Speichern im Menü:** `await onSave()`. Bei `true` schließt das Menü, bei `false` bleibt es offen mit `vault:workspaces.saveFailed` im `area-error` des Listenmodus.

### 3.7 Verwaltungsdialog: `WorkspaceManageDialog.tsx` (neu)

```ts
export interface WorkspaceManageDialogProps {
  workspaces: Workspace[];
  activeId: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onRename: (id: string, name: string) => Promise<boolean>;      // name already checked + normalized
  onDuplicate: (id: string, name: string) => Promise<boolean>;   // name from uniqueCopyName
  onDelete: (id: string) => Promise<boolean>;
  onClose: () => void;
}
```

**Grundgerüst:**
- `<dialog className="confirm-dialog workspace-manage-dialog" aria-labelledby=…>` mit `showModal()` im Effekt und `useNativeSurfaceBlock(true)` (Muster `KnownHostsDialog`).
- `onCancel` (Escape): `preventDefault`. Schließen nur, wenn `!busy` und kein Umbenennen und keine Löschrückfrage offen ist.
- Titel `h2`: `vault:workspaces.manageTitle`.

**Duplikat-Hinweis:**
- Je Gruppe aus `duplicateWorkspaceGroups` ein `<p className="workspace-duplicate-hint">` mit `vault:workspaces.duplicateHint` `{total: gruppe.length, name: gruppe[0].name}`.
- Die Farben kommen ausschließlich aus `--color-warn`, `--color-warn-bg` und `--color-warn-border`. `.area-error` (Gefahr) gilt hier nicht.

**Liste:**
- `<ul className="workspace-manage-list" aria-label=t('vault:workspaces.savedLabel')>` in der Reihenfolge `sortWorkspaces`.
- **Eine Zeile** enthält:
  - den Namen oder, im Umbenennen-Modus, ein `input` mit `aria-label=t('vault:workspaces.renameLabel')`,
  - ein `small` mit `workspaceSummary`,
  - die Badges `vault:workspaces.activeBadge` (wenn `id === activeId`) und `vault:workspaces.duplicateBadge`,
  - die Knöpfe Öffnen (`common:actions.open`), Umbenennen (`common:actions.rename`), Duplizieren (`vault:workspaces.duplicate`) und Löschen (`vault:workspaces.deleteEllipsis`).
- Bei `busy` sind alle Knöpfe gesperrt.
- Ist die Liste leer, steht dort `vault:workspaces.manageEmpty`.

**Aktionen:**
- **Öffnen:** `onClose()`, dann `onOpen(id)`.
- **Umbenennen:**
  - Enter bestätigt, Escape bricht ab (`stopPropagation`, der Dialog bleibt offen).
  - Geprüft wird mit `checkWorkspaceName(workspaces, eingabe, id)`, mit der Ausnahme „unverändert“ aus 3.2.
  - Fehler zeigt `p.field-error[role=alert]` mit `aria-invalid` und `aria-describedby` am Feld. Die Texte: `nameRequired`, `tooLong` `{max: 60}` und `exists` `{name: matches[0].name}`. Beim Umbenennen gibt es nie ein Angebot zum Überschreiben.
  - Liefert `onRename` `false`, erscheint `vault:workspaces.saveFailed`.
- **Duplizieren:** `onDuplicate(id, uniqueCopyName(workspaces, ws.name, label))` mit demselben `label` wie in 3.6.
- **Löschen:** `ConfirmDialog` mit `vault:workspaces.confirmTitle` und `vault:workspaces.confirmDescription` `{name}`. Nach der Bestätigung folgt `onDelete(id)`. Scheitert es, erscheint `vault:workspaces.deleteFailed`.
- **Fuß:** `button.primary-button` mit `common:actions.close`, der `onClose` aufruft.

Einbindung in der App (Welle 3):
- `AppDialog` bekommt den Fall `| { kind: 'workspaces' }`.
- Vor dem Öffnen setzt die App `settingsReturnFocus.current = document.activeElement`. `onClose` ruft `closeDialogs`.
- `onOpen` ruft `navigateEditor(() => requestOpenWorkspace(id))`.
- `onRename` prüft maßgeblich mit `checkWorkspaceName(vault.workspaces, name, id)`. Bei einem Treffer kommt `false` ohne Persistieren, sonst `upsertWorkspace` mit dem neuen Namen.
- `onDuplicate` hängt `{ ...quelle ohne windows, id: crypto.randomUUID(), name }` per `upsertWorkspace` an und persistiert mit dem Fehlertitel `workspaceNotSaved`.
- `onDelete` arbeitet wie heute, dazu kommt `forget(id)`.

### 3.8 Willkommensseite: `WelcomePage.tsx`

Neue, **optionale** Props, damit die Aufrufstelle zwischen den Wellen kompiliert:

```ts
activeWorkspaceId?: string | null;
recentWorkspaceIds?: readonly string[];
onManageWorkspaces?: () => void;
```

**Aufbau des Blocks „Workspaces“** (`h2#welcome-workspaces`, `app:welcome.workspaces`). Er wird **immer** angezeigt, auch bei 0 Workspaces:
1. Bei 0 Workspaces steht dort nur `<p className="welcome-empty">` mit `app:welcome.workspacesEmpty`.
2. Ist `recent = recentWorkspaces(workspaces, recentWorkspaceIds)` nicht leer, kommt zuerst `h3` mit `app:welcome.recent`, dann `ul.welcome-list` mit diesen Einträgen in MRU-Reihenfolge. Danach folgen, falls noch welche übrig sind, `h3` mit `app:welcome.allWorkspaces` und `ul.welcome-list` mit den übrigen in der Reihenfolge `sortWorkspaces`. Ohne `recent` gibt es nur die sortierte Liste **ohne** `h3`.
3. **Zeile:** wie heute `button` > `strong` (Name) + `small` (`workspaceSummary`). Im `strong` stehen gegebenenfalls `span.workspace-badge-active` (`vault:workspaces.activeBadge`) und `span.workspace-badge-duplicate` (`vault:workspaces.duplicateBadge`). Ein Klick ruft `onOpenWorkspace(id)` auf.
4. Bei `onManageWorkspaces && workspaces.length > 0` steht am Blockende `button.link-button` mit `vault:workspaces.manage`.

Den Knopf „Fortsetzen“ gibt es **nicht** (Ruling RV6). Der Tipp `app:welcome.tips.views` bekommt einen neuen Wert (Abschnitt 8).

---

## 4. Korrekturen an Spec und Recherche

- **K1 (Abnahme 5):** Die Formulierung „ohne automatisches Verbinden“ wird präzisiert. Nichts öffnet sich ohne Klick, weder beim Start noch beim Entsperren noch bei einem Vault-Wechsel. Ein Klick in „Zuletzt benutzt“ öffnet den Workspace genauso wie jedes andere Öffnen, die Sitzungen seiner Tabs starten also. Prüfung: Nach dem Öffnen des Vaults ist kein Workspace aktiv, und es läuft keine Sitzung.
- **K2:** „Speichern“ ist mit aktivem Workspace und `canSave` **immer** aktiv, nicht nur bei „geändert“. Grund: Änderungen an Nebenfenstern erkennt der Dirty-Vergleich nicht (Recherche 3.6) und sie müssen trotzdem speicherbar bleiben. Die Recherche-Tabelle („nur aktiv und geändert“) ist damit überholt.
- **K3:** „Leer“ heißt `savableTabCount(currentViews) === 0`, nicht „keine Tabs“. Willkommens-Tab, lokale Container-Tabs und Pod-Popouts werden nicht gespeichert (`savedLayout`, `terminal-layout.ts:159-161`) und zählen nicht. Die Regel gilt für „Speichern“ **und** für „Als neuen Workspace speichern …“. Liegen alle Tabs in Nebenfenstern, ist Speichern gesperrt (bekannter Rest).
- **K4:** Dirty verlangt `savableTabCount > 0` (Ü14). Damit ist ein leer geräumter aktiver Workspace nicht „geändert“, und der Dialog mit drei Knöpfen kann nie ein Speichern anbieten, das gesperrt wäre.
- **K5:** Der Dirty-Vergleich ist strukturell (`sameWorkspaceViews`) statt `JSON.stringify`, damit Key-Reihenfolge (Zod-Ausgabe gegenüber Live-Objekt, etwa bei `kubeView`) und `undefined`-Felder kein falsches „geändert“ erzeugen.
- **K6:** „Wechseln zu“ listet nur die **anderen** Workspaces (Spec UI 1). Den Haken aus der Recherche gibt es nicht. Den aktiven erreicht man über die Willkommensseite oder „Verwalten“.
- **K7:** Beim Überschreiben bleiben Name, Position und `comment` des Ziels (Ü4). Kein „DEV“ ersetzt „dev“ im Namen.
- **K8:** Mehrere Namenstreffer (Legacy `dev`/`DEV`) bieten kein Überschreiben an, nur den Hinweis `ambiguous`.
- **K9:** „Workspace schließen“ ohne aktiven Workspace zeigt höchstens den Sitzungsdialog, denn es gibt nichts, wohin gespeichert werden könnte.
- **K10:** Die Knöpfe des Dialogs mit drei Wegen bildet die bestehende `ConfirmDialog`-API ab: Bestätigen (Danger) heißt „Ohne Speichern …“, Alternative (Primär) heißt „Speichern und …“. Damit gibt es genau einen Primärknopf. `ConfirmDialog.tsx` bleibt unverändert.
- **K11:** Die Recherche nennt `pendingSshAction` mit `switchWorkspace`. Verbindlich ist stattdessen `openWorkspace`/`closeWorkspace` mit `dirty` (3.4).
- **K12:** `afterLock` verwirft offene Workspace-Dialoge (Ü10), und `apply…`/`request…` prüfen `lockedRef.current`. Gesperrt wird nie eine Sitzung gestartet oder ein Layout ersetzt.
- **K13:** Fehlt der aktive Workspace beim Speichern (dazwischen per Sync gelöscht), wird **nicht** neu angelegt (Ü2). Heute entstünde still ein neuer Eintrag.
- **K14:** Der Hinweis `workspaceGone` erscheint auch beim Entsperren (Ü11), nicht nur beim Sync.
- **K15:** „Zuletzt benutzt“ ist eine MRU-Liste mit bis zu 3 IDs unter `shellherd.recentWorkspaces.<vaultId>`. Der Recherche-Key `shellherd.lastWorkspace.<vaultId>` mit nur einer ID entfällt. Die Spec spricht von „den letzten Workspaces“.
- **K16:** Der Duplikat-Hinweis nutzt die Warn-Tokens. `.area-error` ist die Gefahrfläche und wäre falsch.
- **K17:** Der Umschalter bleibt `<details>`/`<summary>`. So bleibt der Motion-Gate-Eintrag (`design-system.md:290`, B1 dort) gültig, und `.workspace-save` sitzt am `summary`. `role="menu"` sitzt am inneren `div.workspace-menu-list`, nicht am `details`.
- **K18:** Die Klassen `.workspace-definition-actions` und `.workspace-current-actions` entfallen. Ihre Selektoren kommen aus der Druckregel in `styles.css` heraus. Die Menüeinträge sind `role=menuitem` und damit schon ausgenommen. `design-system.md:332` wird nachgezogen.
- **K19:** Die Spec sagt „Strg+Umschalt+S … ohne aktiven Workspace fragt es nach einem Namen“. Umgesetzt wird das über `nameRequest` (3.5/3.6). Ist `canSave` falsch, passiert nichts.
- **K20:** Die Texte der Recherche mit „Layout“ (`saveLayout`, `saveLayoutNamed`, `dirty` „Layout geändert“) entfallen. Die Einheit heißt durchgehend „Workspace“.
- **K21:** Die run-app-Abnahme 8 der Recherche („Sperren/Entsperren: Kopf unverändert“) bleibt Pflicht. Hinzu kommt ein Screenshot und die Prüfung, dass nach dem Entsperren `workspace-current-name` den Namen zeigt.

---

## 5. Rulings (für das Ledger)

- **RV1:** Locale-Dateien gehören genau einer Task, nämlich der ihres ersten und letzten Verwenders. Deshalb läuft die Umsetzung in 4 Wellen, und nur Welle 1 ist parallel. Grund: grün nach jeder Welle bei typisierten Keys und Orphan-Test. Kosten: weniger Parallelität.
- **RV2:** In Welle 2 passt T3 nur die JSX-Aufrufstelle von `WorkspaceControls` in `App.tsx` mit Übergangs-Adaptern an (Abschnitt 9). Die eigentliche Logik folgt in Welle 3. Grund: Props-Wechsel und Aufrufstelle in einer Task. Kosten: Zwischenstand mit `onManage` ohne Wirkung, der nie ausgeliefert wird.
- **RV3:** „Speichern“ wirkt auch ohne Dirty (K2). Grund: Fensteränderungen werden nicht erkannt. Kosten: Ein Klick auf „Speichern“ ohne Änderung schreibt den Vault erneut, was harmlos ist.
- **RV4:** Gleiche-ID-Öffnen lädt den gespeicherten Stand neu (3.4, Schritt 4). Grund: Ein leer geräumter Workspace muss sich wiederherstellen lassen. Kosten: Der Titel „Zu „dev“ wechseln?“ klingt bei gleicher ID etwas schief.
- **RV5:** Duplizieren macht die Kopie nicht aktiv. Grund: Verwalten verändert die Arbeitsfläche nicht. Kosten: ein zusätzlicher Klick auf „Öffnen“.
- **RV6:** Den Knopf „Fortsetzen“ gibt es nicht. Der Abschnitt „Zuletzt benutzt“ steht vorn. Grund: Ein Primärknopf in einer Zeile, die selbst ein Knopf ist, ergibt verschachtelte Bedienelemente, und die Willkommensseite hätte einen zweiten Primärfokus. Kosten: Der zuletzt benutzte ist nur durch seine Position hervorgehoben.
- **RV7:** Das Kürzel Strg+Umschalt+S wird im Hauptfenster immer abgefangen (`useCaptureShortcut` ruft `preventDefault` auf), auch auf den Start-Screens. Grund: Muster aller App-Kürzel. Kosten: Eine Shell bekommt Strg+Umschalt+S nie.
- **RV8:** Die Recent-Liste speichert nur IDs nach dem Muster `/^[A-Za-z0-9_-]{1,64}$/`. Grund: kein Klartext im unverschlüsselten Profil, auch nicht über Sync-Freitext-IDs. Kosten: Workspaces mit exotischen IDs erscheinen nie unter „Zuletzt benutzt“.
- **RV9:** Die Szene legt die Legacy-Duplikate über `desktopApi` an (Abschnitt 10, Schritt 2). Ohne diesen Weg bleibt die Prüfung bei den Unit-Tests. Grund: Die UI kann keine Duplikate mehr erzeugen. Kosten: Die Szene hängt von der Vault-IPC ab.

---

## 6. Kompatibilität (R1 bestätigt)

- **Keine Änderung** in `src/shared/vault/types.ts`, `schema.ts`, `mutations.ts`, `src/main/**` (insbesondere `vault-merge.ts`, `local-parts.ts`, `window-ipc.ts`), `preload` und `ConfirmDialog.tsx`.
- Das Array `workspaces` wird nur durch `upsertWorkspace` (Ersetzen am Platz oder Anhängen) und `removeWorkspace` verändert, nie sortiert. Die Sortierung ist reine Anzeige (`sortWorkspaces` liefert eine Kopie).
- Neue Workspace-Objekte haben nur `id`, `name`, `comment?`, `layout`, `views?` und `windows?`. Eine Kopie hat nie `windows`.
- Clients bis 0.42 parsen und synchronisieren unverändert. `validatePortableVault` bleibt unberührt.

---

## 7. Sicherheit

- Exec nur per Klick: Kein Pfad öffnet einen Workspace (und damit Sitzungen) ohne Klick (Ü1, Ü12, Ü15). Das Kürzel speichert nur.
- Gesperrt: Es wird nichts persistiert (`persistVault` hat `null`), nichts geöffnet und kein Layout ersetzt (K12).
- localStorage enthält nur IDs (RV8). Namen erscheinen nur im DOM und in Hinweisen, React escapt sie.
- Keine neuen IPC-Kanäle, keine Main-Änderung. Die kubeconfig ist nicht betroffen.

---

## 8. i18n-Keys (bindend; Besitzer = einzige Task, die die Datei anfasst)

de-DE und en-US kommen immer gemeinsam. Für en-US gilt: Auslassungspunkte ohne Leerzeichen davor, Anführungszeichen “ ”. `{{total}}` und `{{max}}` sind Zahl-Keys (`i18n.ts` `COUNT_KEYS`), Pluralformen gibt es keine.

### 8.1 `vault.json` (beide): Besitzer T3 (Welle 2)

Neu unter `workspaces`:

| Key | de-DE | en-US |
|---|---|---|
| `none` | Kein Workspace | No workspace |
| `titleNone` | Workspace öffnen oder die aktuelle Anordnung als Workspace speichern | Open a workspace or save the current arrangement as a workspace |
| `titleClean` | Workspace „{{name}}“ – {{summary}} | Workspace “{{name}}” – {{summary}} |
| `titleDirty` | Änderungen an „{{name}}“ sind nicht gespeichert ({{shortcut}}) | Changes to “{{name}}” are not saved ({{shortcut}}) |
| `headActive` | Workspace „{{name}}“ | Workspace “{{name}}” |
| `headNoneHint` | Öffne einen Workspace oder speichere die aktuelle Anordnung als neuen Workspace. | Open a workspace or save the current arrangement as a new workspace. |
| `saveNew` | Als neuen Workspace speichern … | Save as new workspace… |
| `saveNewLabel` | Name des neuen Workspace | Name of the new workspace |
| `switchTo` | Wechseln zu | Switch to |
| `emptyList` | Noch kein Workspace. Öffne Verbindungen und speichere die Anordnung mit „Als neuen Workspace speichern …“. | No workspace yet. Open connections and save the arrangement with “Save as new workspace…”. |
| `manage` | Workspaces verwalten … | Manage workspaces… |
| `noTabs` | Öffne zuerst Verbindungen. | Open connections first. |
| `exists` | Es gibt schon einen Workspace „{{name}}“. | A workspace named “{{name}}” already exists. |
| `overwrite` | „{{name}}“ überschreiben | Overwrite “{{name}}” |
| `ambiguous` | Mehrere Workspaces heißen „{{name}}“. Räume sie zuerst unter „Workspaces verwalten …“ auf. | Several workspaces are named “{{name}}”. Clean them up under “Manage workspaces…” first. |
| `tooLong` | Höchstens {{max}} Zeichen. | At most {{max}} characters. |
| `duplicateBadge` | doppelt | duplicate |
| `activeBadge` | aktiv | active |
| `manageTitle` | Workspaces verwalten | Manage workspaces |
| `manageEmpty` | Noch kein Workspace gespeichert. | No workspace saved yet. |
| `duplicateHint` | {{total}} Workspaces heißen „{{name}}“ (Groß- und Kleinschreibung zählt nicht). Benenne sie um oder lösche einen. | {{total}} workspaces are named “{{name}}” (case does not matter). Rename them or delete one. |
| `duplicate` | Duplizieren | Duplicate |
| `deleteEllipsis` | Löschen … | Delete… |
| `copyNameNumbered` | {{name}} Kopie {{index}} | {{name}} copy {{index}} |

Geänderte Werte:

| Key | de-DE | en-US |
|---|---|---|
| `confirmTitle` | Workspace löschen? | Delete workspace? |
| `confirmDescription` | „{{name}}“ wird entfernt. Offene Tabs und laufende Sitzungen bleiben. | “{{name}}” will be removed. Open tabs and running sessions stay. |

- **Unverändert behalten** (weiter verwendet): `menu`, `fallbackName`, `copyName`, `dirtyBadge`, `renameLabel`, `savedLabel`, `closeWorkspace`, `nameRequired`, `saveFailed`, `deleteFailed`.
  - `menu` dient als `aria-label` des `role=menu`.
  - `savedLabel` dient als `aria-label` der Verwaltungsliste.
  - `fallbackName` gilt in der Löschrückfrage, wenn der Name fehlt.
- **Entfernen:** `aria`, `unsaved`, `dirty`, `nameLabel`, `saveAsLabel`, `selectAria`, `choose`, `contains`, `open`, `deleteWorkspace`, `emptyHint`, `saveLayout`, `saveLayoutNamed`, `saveAs`.

### 8.2 `common.json` (beide): Besitzer T3 (Welle 2)

| Key | de-DE | en-US |
|---|---|---|
| `shortcuts.saveWorkspace` | Strg+Umschalt+S | Ctrl+Shift+S |

### 8.3 `app.json` (beide): Besitzer T4 (Welle 3)

Neu:

| Key | de-DE | en-US |
|---|---|---|
| `welcome.recent` | Zuletzt benutzt | Recently used |
| `welcome.allWorkspaces` | Alle Workspaces | All workspaces |
| `welcome.workspacesEmpty` | Noch kein Workspace. Öffne Verbindungen, ordne sie an und speichere sie oben über „Kein Workspace“. | No workspace yet. Open connections, arrange them and save them at the top via “No workspace”. |
| `dialogs.switchWorkspace.title` | Zu „{{name}}“ wechseln? | Switch to “{{name}}”? |
| `dialogs.switchWorkspace.unsaved` | Änderungen an „{{name}}“ sind nicht gespeichert. | Changes to “{{name}}” are not saved. |
| `dialogs.switchWorkspace.tabsReplaced` | Die offenen Tabs werden ersetzt. | The open tabs will be replaced. |
| `dialogs.switchWorkspace.saveAndSwitch` | Speichern und wechseln | Save and switch |
| `dialogs.switchWorkspace.switchWithoutSaving` | Ohne Speichern wechseln | Switch without saving |
| `dialogs.switchWorkspace.saveAndClose` | Speichern und schließen | Save and close |
| `dialogs.switchWorkspace.closeWithoutSaving` | Ohne Speichern schließen | Close without saving |
| `notices.workspaceGone` | Workspace „{{name}}“ wurde auf einem anderen Gerät gelöscht | Workspace “{{name}}” was deleted on another device |
| `notices.workspaceGoneBody` | Deine Anordnung bleibt offen. | Your arrangement stays open. |

Geänderter Wert:

| Key | de-DE | en-US |
|---|---|---|
| `welcome.tips.views` | Ansichten (Reiter oben) bündeln Bereiche; ein Workspace speichert alle Ansichten, Tabs und Fenster unter einem Namen. | Views (tabs at the top) group panes; a workspace saves all views, tabs and windows under one name. |

- **Entfernen:** `dialogs.replaceWorkspace`.
- **Unverändert weiter verwendet:** `dialogs.closeWorkspace`, `dialogs.confirmReplace`, `dialogs.confirmDisconnect`, `dialogs.endConnections_*`, `notices.workspaceSaved`, `notices.workspaceNotSaved`, `notices.workspaceNotDeleted`, `notices.workspaceNotOpened`, `welcome.workspaces`.

Die Willkommensseite (Welle 3) nutzt zusätzlich `vault:workspaces.duplicateBadge`, `vault:workspaces.activeBadge` und `vault:workspaces.manage`. Diese Keys stammen aus Welle 2, ihr Besitzer bleibt T3.

---

## 9. Wellen und Tasks (exklusive Dateien)

Nach jeder Welle: `npm run typecheck` und `npx vitest run` grün, `design-tokens.test.ts` und `i18n-catalog.test.ts` eingeschlossen. Höchstens 3 Tasks parallel. Jede Locale-Datei gehört genau einer Task. Innerhalb einer Welle importiert keine Task etwas aus einer anderen Task derselben Welle.

| Welle | Task | Dateien (exklusiv) | Inhalt und Pflicht-Tests |
|---|---|---|---|
| 1 | **T1 Namensregeln** | `src/shared/vault/workspace-names.ts` (neu), `src/shared/vault/workspace-names.test.ts` (neu) | Vertrag 3.2. Tests: Normalisieren (`'  a \t b '` → `'a b'`, `'é'` → `'é'`). Fold (`dev`/`DEV`/`' Dev '` treffen sich). `exceptId`. `checkWorkspaceName`: `''`/`'  '` → `required`, 60 Codepoints ok, 61 → `tooLong`, 60 Emoji (Surrogatpaare) ok, `exists` mit allen Treffern. `duplicateWorkspaceIds`/`Groups` (dev, DEV, prod → eine Gruppe mit 2). `sortWorkspaces` (`ws2` vor `ws10`, `b` vor `C`, `dev`/`DEV` behalten die Array-Reihenfolge, die Eingabe bleibt unverändert). `uniqueCopyName` (`dev Kopie`; bei vorhandenem `DEV KOPIE` → `dev Kopie 2`; Basis mit 70 Zeichen → Ergebnis ≤ 60). Kein `t()`, kein Import aus `renderer`. |
| 1 | **T2 Zustand und Recent** | `src/renderer/src/workspace-state.ts` (neu), `src/renderer/src/workspace-state.test.ts` (neu), `src/renderer/src/hooks/useRecentWorkspaces.ts` (neu) | Vertrag 3.3. Tests: `savableTabCount` (Split, mehrere Views, leer = 0). `sameWorkspaceViews` (andere Key-Reihenfolge = gleich, `{a: undefined}` = `{}`, andere `ratio` = ungleich, `views` fehlt vs. vorhanden = ungleich). `isWorkspaceDirty` (`undefined` → false, 0 Tabs → false, gleich → false, geändert → true). Recent: Key-Format, unsichere `vaultId` → `null`/`[]`, MRU + Dedupe + max. 3, defektes JSON und Nicht-Array → `[]`, unsichere Einträge fallen weg, `setItem` wirft → kein Throw, `null`-Storage → `[]`. `recentWorkspaces` filtert gelöschte heraus und behält die Reihenfolge. Kein Import aus T1. |
| 2 | **T3 Umschalter und Verwalten** | `src/renderer/src/components/WorkspaceControls.tsx` (Neufassung), `src/renderer/src/components/WorkspaceControls.test.ts` (neu), `src/renderer/src/components/WorkspaceManageDialog.tsx` (neu), `src/renderer/src/components/WorkspaceManageDialog.test.ts` (neu), `src/renderer/src/components/navigation-ui.css` (nur Workspace-Block und neuer Verwalten-Block), `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json`, `src/shared/locales/de-DE/common.json`, `src/shared/locales/en-US/common.json`, `src/renderer/src/App.tsx` (**nur** das JSX `<WorkspaceControls …/>` und Übergangs-Adapter, siehe unten) | Vertrag 3.6, 3.7, Keys 8.1 und 8.2. Die CSS-Werte kommen nur aus Tokens. Badges: `.workspace-dirty` und `.workspace-badge-active` (`--color-accent`), `.workspace-badge-duplicate` (`--color-warn`). Die Keyframes `workspace-menu-in`/`-fade` und ihre Regeln bleiben wörtlich. Tests (statisches Markup): (a) Kein Workspace → `Kein Workspace`, `class="workspace-save"` am `summary`, `aria-haspopup="menu"`, kein „Speichern“-Menüeintrag, kein `<select`. (b) Aktiv, sauber → Name, kein `geändert`. (c) `dirty` → `geändert`, aber ohne `activeId` kein `geändert`. (d) `canSave=false` → „Als neuen Workspace speichern …“ `disabled` mit „Öffne zuerst Verbindungen.“. (e) Liste ohne den aktiven, sortiert (`ws2` vor `ws10`). (f) `dev`+`DEV` → Badge `doppelt`. (g) 0 Workspaces → Leerhinweis. (h) `role="menu"`, alle Befehle `role="menuitem"`. Verwalten: sortierte Zeilen, Badge `aktiv`, Hinweis „2 Workspaces heißen „dev““, leerer Zustand. |
| 3 | **T4 App-Logik und Willkommensseite** | `src/renderer/src/App.tsx`, `src/renderer/src/components/WelcomePage.tsx`, `src/renderer/src/components/WelcomePage.test.ts` (neu), `src/renderer/src/styles.css`, `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` | Vertrag 3.1, 3.4, 3.5, 3.7 (Einbindung), 3.8, Keys 8.3. In `App.tsx`: Übergänge Ü1–Ü15, `PendingAction`, Dialog nach Tabelle 3.4, `saveActiveWorkspace`/`saveNewWorkspace`, `rename`/`duplicate`/`delete`, `requestOpen`/`applyOpen`, `requestClose`/`applyClose`, `AppDialog` `workspaces`, `useRecentWorkspaces(vault?.id)`, Kürzel, `workspaceGone` in `adoptVault` und `unlockFromLock`, `afterLock` verwirft Workspace-Dialoge. Die Adapter aus T3 werden ersetzt. In `styles.css`: `.welcome-empty` und die `h3` im Block (nur Tokens), die beiden Selektoren aus K18 aus der Druckregel entfernen. Tests (WelcomePage, statisches Markup): Block mit 0 Workspaces zeigt den Leerhinweis. Recent zuerst in MRU-Reihenfolge, danach „Alle Workspaces“ sortiert und ohne die Recent-Einträge. Ohne Recent keine `h3`. Badges `doppelt`/`aktiv`. Der Link „Workspaces verwalten …“ erscheint nur mit Callback und mindestens einem Workspace. Der neue Tipptext. |
| 4 | **T5 Doku, Version, run-app** | `docs/handbuch.md`, `docs/manual.md`, `docs/design-system.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` (beide über `npm run version:minor` → 0.43.0), `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | Abschnitt 10 (Szene) und Abschnitt 11 (Doku). Den Lauf grün im Report belegen und die Screenshots ansehen. |

**Übergangs-Adapter in T3** (Welle 2, werden in T4 ersetzt). Sie sind genau so umzusetzen, damit Typecheck und App nach Welle 2 laufen:

```tsx
<WorkspaceControls workspaces={vault.workspaces} activeId={activeWorkspaceId} dirty={workspaceDirty} busy={busy}
  hasTabs={terminals.tabs.some(tab => !isWelcomeTab(tab))} canSave={terminals.tabs.some(tab => !isWelcomeTab(tab))} nameRequest={0}
  onSave={async () => Boolean(activeWorkspace && await saveWorkspace(activeWorkspace.name, activeWorkspace.id))}
  onSaveNew={async (name, overwriteId) => { const id = await saveWorkspace(name, overwriteId); return id ? { ok: true, id } : { ok: false, reason: 'failed' }; }}
  onOpen={id => navigateEditor(() => openWorkspace(id))} onClose={() => navigateEditor(() => closeWorkspace())} onManage={() => {}} />
```

Dazu gehört genau ein `import type { WorkspaceSaveResult }`, falls für die Literale nötig. Sonst ändert sich nichts an `App.tsx`. `renameWorkspace` und `deleteWorkspace` bleiben bis T4 unbenutzt stehen.

---

## 10. run-app: Block `workspaces` (T5, bindend)

Der neue Block `workspaces` in `screens.mjs` ist idempotent, denn das Demo-Profil behält Vault und localStorage. Deutsche Selektoren und Texte wie in den übrigen Blöcken. `.workspace-save` ist der Umschalter (`summary`).

1. **Vorher aufräumen:** Über „Workspaces verwalten …“ jeden Workspace löschen, dessen Name (ohne Groß- und Kleinschreibung) mit `ws-dev`, `ws-prod` oder `ws-legacy` beginnt. Ist der aktive Workspace dabei, danach „Workspace schließen“. Alle Tabs schließen.
2. **Legacy-Duplikate anlegen (B4, RV9):**
   - Über die Kopfzeile sperren („Vault sperren“).
   - Im Renderer per `evaluate`: `r = await window.desktopApi.unlockVault({ filePath: <PROFILE>/demo.term, password: PASSWORD })`. Dann `await window.desktopApi.saveCurrentVault({ vault: { ...r.vault, workspaces: [...r.vault.workspaces, A, B] }, baseRevision: r.revision })` mit `A = { id: crypto.randomUUID(), name: 'ws-legacy', layout: { type: 'pane', connectionIds: [<ID von web-01>] } }` und `B` gleich, aber `name: 'WS-LEGACY'`. Danach `await window.desktopApi.lockVault()`.
   - Anschließend über den Sperrbildschirm mit dem Passwort entsperren.
   - Erwartet: Das Menü zeigt `ws-legacy` und `WS-LEGACY`, beide mit `doppelt`.
   - Wirft einer der Aufrufe, loggt der Block `Duplikat-Seed nicht möglich: <Meldung>`, entsperrt über die UI und überspringt Schritt 8b. Der Block bleibt dann grün, der Report nennt den Ausweg ausdrücklich als Minor.
3. **Start:** Ohne aktiven Workspace zeigt `.workspace-current-name` „Kein Workspace“, `.workspace-dirty` fehlt, und es gibt keinen weiteren „Speichern“-Knopf in `.app-header`. Screenshot `workspace-none.png` mit offenem Menü.
4. **Anlegen:** `web-01` und `web-02` verbinden, Menü → „Als neuen Workspace speichern …“ → `ws-dev` → Speichern. Erwartet: Der Kopf zeigt `ws-dev`, Hinweis „Workspace „ws-dev“ gespeichert“.
5. **Kollision:** Erneut „Als neuen Workspace speichern …“ mit `WS-DEV`. Erwartet: „Es gibt schon einen Workspace „ws-dev“.“ und der Knopf „„ws-dev“ überschreiben“ (Screenshot `workspace-name-exists.png`). Überschreiben → im Menü weiter genau ein Eintrag `ws-dev` (über „Verwalten“ gezählt), und der Name bleibt `ws-dev`.
6. **Dirty und Kürzel:** `web-03` öffnen → `.workspace-dirty` „geändert“. `key('Control+Shift+S')` → Badge weg, Hinweis „gespeichert“.
7. **Wechsel mit drei Knöpfen:**
   - `ws-prod` aus dem aktuellen Stand anlegen und einen Tab schließen (→ geändert). Menü → „Wechseln zu“ → `ws-dev`.
   - Erwartet: ein Dialog mit „Abbrechen“, „Ohne Speichern wechseln“ und „Speichern und wechseln“ (Screenshot `workspace-switch.png`).
   - „Speichern und wechseln“ → Der Kopf zeigt `ws-dev`, und `ws-prod` hat über „Verwalten“ eine Zusammenfassung mit einem Tab weniger.
   - Danach einmal „Abbrechen“ und einmal „Ohne Speichern wechseln“ prüfen.
8. **Verwalten:**
   - (a) Duplizieren von `ws-dev` → `ws-dev Kopie`. Umbenennen von `ws-dev Kopie` auf `WS-PROD` → Fehler „Es gibt schon einen Workspace „ws-prod“.“, danach Abbrechen.
   - (b) Duplikat-Hinweis „2 Workspaces heißen „ws-legacy““ und zwei Badges `doppelt`, Screenshot `workspace-manage.png`.
   - (c) Löschen von `ws-dev Kopie` mit Rückfrage.
9. **Schließen:** „Workspace schließen“ (nicht geändert) → Kopf „Kein Workspace“, Willkommens-Tab aktiv. Der Block „Workspaces“ zeigt „Zuletzt benutzt“ mit `ws-dev` an erster Stelle (Screenshot `welcome-workspaces.png`). Ein Klick auf `ws-dev` öffnet den Workspace, und es läuft vorher keine Sitzung (K1).
10. **Sperren und Entsperren:** Mit `ws-dev` aktiv sperren und entsperren → `.workspace-current-name` zeigt `ws-dev`.
11. **Aufräumen im `finally`:** Wie Schritt 1, zusätzlich `ws-legacy`/`WS-LEGACY` löschen und alle Tabs schließen.
12. **CSP:** Am Ende ergibt `GET /console` 0 Meldungen mit `Content Security Policy`. Andernfalls schlägt der Block fehl (wie `sync-beta-scene.mjs:273-276`).

Der Block kommt mit Kurzbeschreibung und Screenshot-Liste in die Blockliste von `SKILL.md`. Die bestehenden Blöcke laufen unverändert. Ihre Sichtbarkeitsprüfung `.workspace-save` gilt weiter, weil der `summary` sichtbar ist. Pflichtlauf für T5: `workspaces`, `terminal`, `settings` und `sftp`, jeweils grün.

---

## 11. Doku und Version (T5)

- **`docs/handbuch.md`:**
  - Ab „`Speichern` in der Kopfzeile …“ (Zeile 297 bis 307) neu fassen: Modell (ein aktiver oder „Kein Workspace“), Umschalter und Menü, „Speichern“ mit Strg+Umschalt+S, „Als neuen Workspace speichern …“, eindeutige Namen ohne Groß- und Kleinschreibung samt Überschreiben, Markierung „doppelt“ und Aufräumen in „Workspaces verwalten …“ (Umbenennen, Duplizieren ohne Fenster, Löschen), der Dialog mit drei Knöpfen beim Wechseln und Schließen, Willkommens-Tab nach dem Schließen, „Zuletzt benutzt“ (lokal je Gerät, bis zu 3, kein automatisches Öffnen) und Nebenfenster, die nicht als „geändert“ zählen.
  - Der Satz zur Auswahl im Menü (Zeile 303) entfällt.
  - Zeile 63/64 („Gespeicherte Workspaces …“) bleibt sinngemäß.
  - In der Tastenkürzel-Tabelle (Zeile 112 bis 122) kommt die Zeile `Strg+Umschalt+S` | `Aktiven Workspace speichern (ohne aktiven: als neuen speichern)` dazu.
- **`docs/manual.md`:** dieselben Stellen auf Englisch (ab Zeile 285, Tabelle ab Zeile 114) mit `Ctrl+Shift+S`.
- **`docs/design-system.md`:**
  - Zeile 290: Motion-Gate unverändert im Inhalt, nur der Zusatz „`role="menu"` sitzt im Inhalt, der Umschalter bleibt `<details>`“.
  - Zeile 332: die beiden Selektoren aus K18 aus der Liste nehmen.
  - Neu: Badge „doppelt“ und Duplikat-Hinweis nutzen die Warn-Tokens.
- **`README.md:37`:** „**Split views and workspaces** – drag tabs into up to four panes, rename tabs and views, save the layout as a named workspace, switch between workspaces and manage them in one place.“
- **`CHANGELOG.md` und `CHANGELOG.en.md`:**
  - Abschnitt `## [0.43.0] – 2026-12-17` mit derselben Anzahl Punkte in beiden Dateien (`version.test.ts`, Parität).
  - Mindestens: Neu: Workspace-Umschalter mit Zustand. Neu: Schutzdialog beim Wechseln und Schließen. Neu: „Workspaces verwalten“ mit Duplizieren und Duplikat-Markierung. Neu: „Zuletzt benutzt“ auf der Willkommensseite. Neu: Strg+Umschalt+S. Hinweis: keine Sync-Änderung, 0.42 bleibt kompatibel.
- **Version:** `npm run version:minor` (package.json und package-lock.json → 0.43.0) im selben Task wie die CHANGELOG-Einträge.
