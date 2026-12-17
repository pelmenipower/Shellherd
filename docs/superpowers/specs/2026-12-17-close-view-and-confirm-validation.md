# Validierung: Ansicht samt Verbindungen schließen, Nachfrage abschaltbar (0.44.0)

Spec: `docs/superpowers/specs/2026-12-17-close-view-and-confirm-design.md`
Branch: `claude/feature/close-view-and-confirm` (HEAD `aa4404f`)
Geprüft am 2026-12-17 gegen den Code. Basislinie: `npm run typecheck` grün, `npx vitest run` grün (278 Dateien bestanden, 19 übersprungen, 4666 Tests).

**Urteil: ready after corrections.** 5 Blocker, 6 Korrekturen, 8 Entscheidungen.

**Dieser Anhang ist bindend.** Er geht Spec und Plan vor. Was hier steht, wird genau so umgesetzt, auch die Texte.

---

## 1. Befund zum Ist-Zustand (bestätigt)

| Spec-Aussage | Code | Status |
|---|---|---|
| Einstellung `confirmBeforeClosingSession`, Standard an | `shared/vault/types.ts:308`, `schema.ts:268`, Default `App.tsx:141` | stimmt |
| Steht unter Einstellungen → Vault | `SettingsDialog.tsx:217-222` (Abschnitt `vault`) | stimmt |
| Gilt für Tab schließen | `App.tsx:662-667` | stimmt |
| Gilt für Workspace-Wechsel und -Schließen | `App.tsx:752`, `App.tsx:782` | stimmt |
| Gilt für Nebenfenster | `SecondaryWindow.tsx:123`, `main/index.ts:234-250` | stimmt, siehe K1: gilt **auch** fürs Schließen des Hauptfensters (`main/index.ts:208-231`) |
| „Ansicht schließen“ verschiebt Tabs | `terminal-views.ts:58-71`, Menü `SplitTerminalArea.tsx:531`, × `SplitTerminalArea.tsx:398-401` | stimmt |
| Workspace „geändert“ | `App.tsx:1128` (`isWorkspaceDirty(activeWorkspace, liveViews())` bei jedem Render) | stimmt, braucht keinen Code (K6) |

---

## 2. Bindender Vertrag

### 2.1 `src/renderer/src/terminal-views.ts`: neue reine Funktion

```ts
/** Tab IDs of a view in pane order (all kinds, welcome tab included); [] for an unknown view. */
export function viewTabIds(state: ViewsState, viewId: string): string[];
```

- Umsetzung: `const view = state.views.find(item => item.id === viewId); return view ? panes(view.layout).flatMap(pane => pane.tabIds) : [];`
- `closeView`, `removeView`, `ViewControls` und `useViewControls.ts` bleiben **unverändert**.
- Das Entfernen der Ansicht übernimmt die vorhandene reine Funktion `removeView(state, id)` (`terminal-views.ts:167-174`). Bei mehreren Ansichten wird die Ansicht entfernt, aktiv wird die linke Nachbarin (`index - 1`, sonst die erste). Ist es die einzige Ansicht, bleibt sie mit leerem Layout und **ihrem Namen** stehen. Der Hook stellt sie schon bereit: `useTerminalLayout.ts:39` gibt `removeView` zurück.
- Tests in `terminal-views.test.ts`:
  - (a) `viewTabIds` liefert die IDs aller Bereiche einer geteilten Ansicht in Bereichsreihenfolge.
  - (b) Bei unbekannter ID kommt `[]`.
  - (c) Die IDs anderer Ansichten sind nicht enthalten.

### 2.2 `src/renderer/src/App.tsx`: neue `PendingAction` `closeView`

Typ von `pendingSshAction` (`App.tsx:276-278`) wird erweitert:

```ts
const [pendingSshAction, setPendingSshAction] = useState<
  { type: 'closeTab'; tabId: string }
  | { type: 'closeView'; viewId: string }
  | { type: 'openWorkspace'; workspaceId: string; dirty: boolean }
  | { type: 'closeWorkspace'; dirty: boolean }
  | null
>(null);
```

Import (`App.tsx:73`) erweitern: `import { activeTabOf, activeView, fromWorkspaceViews, removeView, toWorkspaceViews, viewTabIds, workspaceSummary } from './terminal-views';`. Keiner der Namen ist in `App.tsx` sonst vergeben (geprüft).

Neue Funktionen direkt unter `requestCloseTab` (`App.tsx:662`):

```ts
/** Running tabs (connecting or connected) of a view of the main window. */
function runningInView(viewId: string): number {
  return viewTabIds(terminalLayout.viewsState, viewId)
    .flatMap(id => terminals.tabs.find(tab => tab.id === id) ?? []).filter(isRunning).length;
}

/** "Ansicht mit Verbindungen schließen": one question for the whole view, only with the setting on and a running tab. */
function requestCloseView(viewId: string): void {
  if (!vault || busy || lockedRef.current) return;
  if (!terminalLayout.viewsState.views.some(view => view.id === viewId)) return;
  if (runningInView(viewId) > 0 && vault.settings.confirmBeforeClosingSession) setPendingSshAction({ type: 'closeView', viewId });
  else applyCloseView(viewId);
}

/** Closes every tab of the view (sessions end on unmount) and removes the view; the sole view stays, empty. */
function applyCloseView(viewId: string): void {
  if (lockedRef.current) return;
  const state = terminalLayout.viewsState;
  if (!state.views.some(view => view.id === viewId)) return;
  const ids = viewTabIds(state, viewId);            // resolved now, not when the question was asked
  const wasActive = activeView(state).id === viewId;
  const next = removeView(state, viewId);
  terminalLayout.removeView(viewId);
  for (const id of ids) terminals.close(id);
  if (wasActive) terminals.select(activeTabOf(activeView(next)));   // B3: never let the reducer pick a tab of a third view
}
```

Regeln:
- **Ermittlung der Tabs:** ausschließlich `viewTabIds(terminalLayout.viewsState, viewId)`. Das sind alle Tabs in allen Bereichen der Ansicht.
- **Schließen:** jeder Tab über `terminals.close(id)`, also derselbe Weg wie beim einzelnen Tab (`App.tsx:666`). Die Sitzung endet beim Unmount des Panels. Das gilt einheitlich für SSH-, lokale, RDP-, Datei- (SFTP), Container-, Cluster- (K8s) und Pod-Popout-Tabs. Es gibt keinen Sonderweg je Art und kein IPC.
- **Willkommens-Tab:** Er wird mitgeschlossen, aber nicht als laufend gezählt (Status `closed`). Danach wird **kein** neuer Willkommens-Tab geöffnet. Die leere einzige Ansicht zeigt den vorhandenen Leerzustand (`terminal:area.emptyHint`).
- **Zählung:** `runningInView` zählt nur Tabs mit `isRunning` (`terminal-tabs.ts:123`: `connecting` oder `connected`). Getrennte und fehlerhafte Tabs schließen ohne Nachfrage und ohne Zählung.
- **Nachfrage:** genau eine, nur wenn `confirmBeforeClosingSession === true` **und** `runningInView(viewId) >= 1`. Sonst wird sofort geschlossen. Ein geänderter Workspace löst **keine** Nachfrage aus. Er zeigt danach wie gewohnt „geändert“ (K6).
- **Kein Speichern, kein Vault-Schreiben, kein Eingriff in Nebenfenster.** `closeSecondaryWindows` wird nicht aufgerufen.

Dialog: ein **eigener** `ConfirmDialog` direkt vor dem bestehenden (`App.tsx:1169`). Der bestehende wird auf `pendingSshAction && pendingSshAction.type !== 'closeView' && <ConfirmDialog …` eingeschränkt und bleibt sonst Zeichen für Zeichen gleich (B1).

```tsx
{pendingSshAction?.type === 'closeView' && <ConfirmDialog
  title={t('app:dialogs.closeView.title', { name: terminalLayout.viewsState.views.find(view => view.id === pendingSshAction.viewId)?.name ?? '' })}
  description={t('app:dialogs.endConnections', { count: runningInView(pendingSshAction.viewId) })}
  confirmLabel={t('app:dialogs.closeView.confirm')}
  busy={busy} onCancel={() => setPendingSshAction(null)}
  onConfirm={() => { const { viewId } = pendingSshAction; setPendingSshAction(null); applyCloseView(viewId); }} />}
```

- `destructive` bleibt Standard (`true`, roter Knopf). Es gibt kein `alternateLabel` und kein `onAlternate`.
- Die Beschreibung nutzt den **vorhandenen** Plural-Key `app:dialogs.endConnections` (K4).

Übergabe an die Fläche (`App.tsx:1226-1231`): neue Prop `onCloseViewWithTabs={requestCloseView}` am `SplitTerminalArea` des Hauptfensters.

### 2.3 `src/renderer/src/components/SplitTerminalArea.tsx`: Menüeintrag

Neue optionale Prop in `Props` (nach `viewControls`):

```ts
/** "Close view with connections"; omitted windows (secondary) do not offer it. */
onCloseViewWithTabs?: (viewId: string) => void;
```

Destrukturieren in der Signatur (`SplitTerminalArea.tsx:86-87`). Das Ansichtsmenü (`SplitTerminalArea.tsx:526-532`) bekommt **nach** dem Eintrag „Ansicht schließen“ (ohne weiteren Trenner) einen weiteren Eintrag:

```ts
...(onCloseViewWithTabs ? [{ kind: 'item' as const, label: t('terminal:viewMenu.closeWithTabs'), hint: t('terminal:viewMenu.closeWithTabsHint'),
  disabled: view.tabCount === 0, onSelect: () => onCloseViewWithTabs(view.id) }] : []),
```

Deaktiviert-Regeln:

| Eintrag | sichtbar | deaktiviert |
|---|---|---|
| „Ansicht schließen“ | immer (unverändert) | `viewControls.views.length < 2` (unverändert) |
| „Ansicht mit Verbindungen schließen“ | nur wenn `onCloseViewWithTabs` gesetzt ist (Hauptfenster) | `view.tabCount === 0` (`tabCount` zählt auch den Willkommens-Tab) |
| beide | Menü öffnet sich bei `busy` gar nicht (`SplitTerminalArea.tsx:394`, unverändert) | – |

- Der Eintrag ist auch bei nur **einer** Ansicht aktiv, sobald sie Tabs hat. Die Ansicht bleibt dann leer stehen.
- Das × an der Ansicht (`SplitTerminalArea.tsx:398-401`) und `closeTitle` bleiben unverändert: Die Tabs wandern weiter.
- Kein Tastenkürzel. Kein CSS. Keine Änderung an `ContextMenu`.

### 2.4 `src/renderer/src/SecondaryWindow.tsx`, `hooks/useViewControls.ts`, `hooks/useTerminalLayout.ts`

**Keine Änderung** (R3). Das Nebenfenster übergibt `onCloseViewWithTabs` nicht, also fehlt der Eintrag dort.

### 2.5 Umzug der Einstellung (`src/renderer/src/components/SettingsDialog.tsx`)

- Den Block `SettingsDialog.tsx:218-222` (`<label className="settings-check">…confirmBeforeClosingSession…</label>` und `<p className="settings-hint" id={`${id}-confirm-hint`}>`) aus dem Abschnitt `vault` **entfernen**.
- Ihn unverändert (dieselben Keys, dieselbe `id`, dasselbe `withConfirmBeforeClosing`) als **erstes** Element in den Abschnitt `connections` setzen, direkt nach `{section === 'connections' && vault && <>` (`SettingsDialog.tsx:262`) und vor `<div className="settings-numbers">`.
- Keine Überschrift „Sitzungsverhalten“ (E5). Datenmodell, Feld, Schema, `settings-sections.ts` und Main bleiben unverändert. Gespeichert wird weiter im Vault.
- Texte siehe 3. Es bleiben dieselben Keys `app:settings.confirmClose.label` und `.hint`, nur die Werte ändern sich.

---

## 3. i18n-Keys (wörtlich)

Alle in einer Task (T5), je Datei genau diese Änderungen. Es gibt keine dynamischen Keys.

### `src/shared/locales/de-DE/app.json`

| Key | Art | Wert |
|---|---|---|
| `settings.confirmClose.label` | ändern | `Vor dem Schließen laufender Verbindungen nachfragen` |
| `settings.confirmClose.hint` | ändern | `Gilt für das Schließen von Tabs, Ansichten und Fenstern sowie für Workspace-Wechsel. Wird mit diesem Vault gespeichert.` |
| `dialogs.closeView.title` | neu (Objekt `closeView` unter `dialogs`, nach `closeTab`) | `Ansicht „{{name}}“ mit Verbindungen schließen?` |
| `dialogs.closeView.confirm` | neu | `Verbindungen beenden` |

### `src/shared/locales/en-US/app.json`

| Key | Art | Wert |
|---|---|---|
| `settings.confirmClose.label` | ändern | `Ask before closing running connections` |
| `settings.confirmClose.hint` | ändern | `Applies to closing tabs, views and windows and to switching workspaces. Saved with this vault.` |
| `dialogs.closeView.title` | neu | `Close view “{{name}}” with its connections?` |
| `dialogs.closeView.confirm` | neu | `End connections` |

### `src/shared/locales/de-DE/terminal.json` (Objekt `viewMenu`)

| Key | Art | Wert |
|---|---|---|
| `viewMenu.closeWithTabs` | neu | `Ansicht mit Verbindungen schließen` |
| `viewMenu.closeWithTabsHint` | neu | `Beendet die Sitzungen` |

### `src/shared/locales/en-US/terminal.json`

| Key | Art | Wert |
|---|---|---|
| `viewMenu.closeWithTabs` | neu | `Close view with connections` |
| `viewMenu.closeWithTabsHint` | neu | `Ends the sessions` |

Unverändert und weiter genutzt: `app:dialogs.endConnections_one/_other` (de: „{{count}} aktive Verbindungen werden beendet. Laufende Programme …“), `terminal:views.close`, `terminal:views.closeTitle`, `terminal:viewMenu.closeHint`.

---

## 4. Blocker (mit Korrektur)

**B1: Union-Erweiterung bricht den bestehenden Dialog (Typecheck rot).**
- Ursache: `App.tsx:1172-1179` unterscheidet nur `closeTab` von den Workspace-Typen. Ein neuer Typ `closeView` landet in den Zweigen mit `pendingSshAction.dirty` (`:1173`, `:1175-1178`) und in `saveThen(pendingSshAction)` (`:1179`). `saveThen` akzeptiert nur `openWorkspace|closeWorkspace` (`:804`). Das gibt TS-Fehler, und im `onConfirm`-Else (`:1184`) würde `terminals.close(action.tabId)` greifen.
- Korrektur: Es gibt einen eigenen Dialog für `closeView`. Der bestehende bekommt die Bedingung `pendingSshAction.type !== 'closeView'` (2.2). Dadurch bleibt die Verengung für alle bestehenden Ausdrücke korrekt.

**B2: Typisierte Keys und der Test auf verwaiste Keys erzwingen dieselbe Welle.**
- Ursache:
  - `src/shared/i18n.d.ts` typisiert `t()` gegen de-DE. Code mit neuen Keys ohne Katalog lässt den Typecheck scheitern.
  - `i18n-catalog.test.ts:100-118` (d) lässt Keys ohne Verwendung scheitern.
  - (a) verlangt Parität de/en.
- Korrektur:
  - Alle vier Locale-Dateien (T5) liegen in **derselben Welle** wie ihre Nutzer, `App.tsx` (T3) und `SplitTerminalArea.tsx` (T4).
  - Innerhalb der Welle sind Typecheck und Tests einzelner Tasks nicht maßgeblich. Geprüft wird nach der Welle gemeinsam.

**B3: Nach dem Schließen springt die Auswahl in eine dritte Ansicht.**
- Ursache: Der Reducer-Fall `close` (`terminal-tabs.ts`, `case 'close'`) wählt als neuen aktiven Tab den Nachbarn in der **globalen** Tab-Liste. Dieser kann in einer beliebigen anderen Ansicht liegen. `useTerminalLayout.ts:14-19` mit `syncViews(…, follow)` wechselt dann zu dieser Ansicht statt zu der, die `removeView` aktiv gemacht hat.
- Korrektur: War die geschlossene Ansicht aktiv, folgt nach den `close`-Aufrufen `terminals.select(activeTabOf(activeView(removeView(state, viewId))))` (2.2). `select(null)` ist erlaubt (leere Ansicht).

**B4: Versionstest verlangt Paritäts-Changelog in einem Schritt.**
- Ursache: `src/shared/version.test.ts:10-25` prüft, dass `package.json` 0.44.0 auch in `CHANGELOG.md` **und** `CHANGELOG.en.md` oben steht, mit gleicher Punktzahl.
- Korrektur: `npm run version:minor` (ändert `package.json` und `package-lock.json`) und beide Changelogs liegen in **einer** Task (T6). Beide 0.44.0-Abschnitte haben gleich viele Punkte.

**B5: Ohne Opt-in erschiene der Eintrag auch im Nebenfenster (Verstoß gegen R3).**
- Ursache: `SecondaryWindow.tsx:138` rendert dieselbe `SplitTerminalArea` mit `viewControls`.
- Korrektur: Der Eintrag hängt an der optionalen Prop `onCloseViewWithTabs`, die nur `App.tsx` übergibt (2.3). `ViewControls` und `useViewControls` bleiben unverändert.

---

## 5. Korrekturen an der Spec

- **K1:** Die Einstellung gilt außerdem fürs Schließen des **Hauptfensters** (`main/index.ts:208-231`) und fürs **Schließen** eines Workspace (`App.tsx:782`). Der Hinweistext nennt deshalb „Tabs, Ansichten und Fenster sowie Workspace-Wechsel“ (3), nicht nur „Nebenfenster“.
- **K2:** „Datenmodell und Feld bleiben unverändert“ gilt auch für Keys. Die Keys `app:settings.confirmClose.*` bleiben, nur Werte ändern sich. Es entstehen keine neuen Settings-Keys.
- **K3:** „Ist es die einzige Ansicht, bleibt sie leer bestehen“ heißt: Name bleibt, aktiv bleibt sie, und es öffnet sich **kein** Willkommens-Tab.
- **K4:** Der Dialogtext ist der vorhandene Plural-Key `app:dialogs.endConnections`. Er beginnt mit „3 aktive Verbindungen werden beendet.“ und hat danach den bestehenden Zusatzsatz. Abnahme 2 prüft auf **Enthalten** von „3 aktive Verbindungen werden beendet.“.
- **K5:** Doku:
  - Die Einstellung steht heute unter `### Vault` (`docs/handbuch.md:159`, `docs/manual.md:157`). Sie zieht nach `### Verbindungen` / `### Connections`.
  - Die Ansichtsleiste ist im Handbuch bisher nicht beschrieben. Ein Absatz kommt in „Split-Ansichten und Workspaces“ / „Split views and workspaces“ nach dem Absatz zum Drei-Punkte-Menü (`handbuch.md:~289-295`, `manual.md` entsprechend).
- **K6:** „Workspace bekommt die Markierung geändert“ braucht keinen Code. `workspaceDirty` wird bei jedem Render aus `liveViews()` berechnet (`App.tsx:1128`). Es gibt kein zusätzliches Dirty-Flag.

---

## 6. Entscheidungen (Rulings)

- **E1:** Der Eintrag steht direkt **unter** „Ansicht schließen“, ohne Trenner. Er ist deaktiviert bei `view.tabCount === 0` und auch bei nur einer Ansicht aktiv.
- **E2:** Gezählt werden nur laufende Tabs (`isRunning`). Der Willkommens-Tab und getrennte oder fehlerhafte Tabs werden ohne Zählung und ohne Nachfrage mitgeschlossen.
- **E3:**
  - Die Tab-IDs werden beim **Bestätigen** ermittelt, nicht beim Fragen.
  - Ist die Ansicht dann weg, passiert nichts.
  - Die Zahl im Dialog wird bei jedem Render neu berechnet.
- **E4:** Der Bestätigungsknopf heißt „Verbindungen beenden“ / „End connections“ und ist rot (`destructive` Standard). Es gibt keinen dritten Knopf, auch nicht bei geändertem Workspace.
- **E5:** Unter Einstellungen → Verbindungen gibt es keine neue Überschrift „Sitzungsverhalten“. Der Haken steht als erstes Element, mit dem bisherigen Markup.
- **E6:** Nur das Hauptfenster (R3). Es gibt kein Tastenkürzel, und das ×-Symbol der Ansicht bleibt „Tabs wandern weiter“.
- **E7:** Es gibt keine Änderung an Main, Preload, IPC oder Vault-Schema. Die Sicherheitsfläche bleibt unverändert: kein neuer Exec-Pfad, keine Secrets, die kubeconfig wird nicht berührt.
- **E8:** Der neue run-app-Block heißt `close-view` (siehe T6).

---

## 7. Wellen und Tasks (exklusive Dateien, höchstens 3 parallel)

| Welle | Task | Dateien (exklusiv) | Inhalt | Nach der Welle |
|---|---|---|---|---|
| 1 | **T1** | `src/renderer/src/terminal-views.ts`, `src/renderer/src/terminal-views.test.ts` | `viewTabIds` (2.1) und Tests (a) bis (c) | typecheck + vitest grün |
| 1 | **T2** | `src/renderer/src/components/SettingsDialog.tsx` | Haken von `vault` nach `connections` (2.5). Nutzt nur bestehende Keys. | (gemeinsam mit T1) |
| 2 | **T3** | `src/renderer/src/App.tsx` | Union, `runningInView`, `requestCloseView`, `applyCloseView`, eigener Dialog, Einschränkung des bestehenden Dialogs, Prop `onCloseViewWithTabs` (2.2, B1, B3) | typecheck + vitest grün (erst mit T4 und T5) |
| 2 | **T4** | `src/renderer/src/components/SplitTerminalArea.tsx` | Prop und Menüeintrag (2.3, B5) | (gemeinsam) |
| 2 | **T5** | `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json`, `src/shared/locales/de-DE/terminal.json`, `src/shared/locales/en-US/terminal.json` | Keys aus 3, wörtlich. Jede Locale-Datei gehört nur dieser Task (B2). | (gemeinsam) |
| 3 | **T6** | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json`, `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | Doku, Version 0.44.0 (`npm run version:minor`), run-app-Block (B4) | typecheck + vitest + run-app grün, 0 CSP |

Abhängigkeiten:
- T3 braucht `viewTabIds` aus T1, also Welle 1 vor Welle 2.
- T3, T4 und T5 gehören zusammen (B2).
- Kein Task fasst `SecondaryWindow.tsx`, `useViewControls.ts`, `useTerminalLayout.ts`, `settings-sections.ts`, Main oder CSS an.

### T6 im Detail

**Doku DE (`docs/handbuch.md`):**
- Den Absatz unter `### Vault` (`:159`) entfernen.
- Unter `### Verbindungen` als ersten Absatz einfügen: „`Vor dem Schließen laufender Verbindungen nachfragen` (Standard: an) fragt nach, bevor das Schließen eines Tabs, einer Ansicht oder eines Fensters oder ein Workspace-Wechsel laufende Verbindungen beendet. Pro Aktion kommt höchstens eine Nachfrage. Die Einstellung gehört zum Vault und wird verschlüsselt mit ihm gespeichert; sie erscheint erst nach dem Entsperren.“
- Nach dem Drei-Punkte-Absatz in „Split-Ansichten und Workspaces“ einfügen: „Rechtsklick auf eine Ansicht in der Ansichtsleiste bietet `In neues Fenster verschieben`, `Umbenennen`, `Ansicht schließen` (ihre Tabs wandern in die Nachbaransicht) und `Ansicht mit Verbindungen schließen`. Letzteres schließt alle Tabs der Ansicht und beendet ihre Sitzungen; ist es die einzige Ansicht, bleibt sie leer stehen. Ist `Vor dem Schließen laufender Verbindungen nachfragen` an und läuft mindestens eine Verbindung, fragt Shellherd einmal für die ganze Ansicht und nennt die Zahl. Im Nebenfenster gibt es den Eintrag nicht.“

**Doku EN (`docs/manual.md`):** dieselben Stellen, sinngleich, mit den en-US-Texten:
- `Ask before closing running connections`
- `Move to new window`
- `Rename`
- `Close view`
- `Close view with connections`
- detached window

**`CHANGELOG.md`**, neuer Abschnitt `## [0.44.0] – 2026-12-17` mit genau drei Punkten:
1. „Neu: Rechtsklick auf eine Ansicht → „Ansicht mit Verbindungen schließen“ schließt alle Tabs der Ansicht und beendet ihre Sitzungen. Es kommt höchstens eine Nachfrage für die ganze Ansicht, sie nennt die Zahl der laufenden Verbindungen. „Ansicht schließen“ verschiebt die Tabs weiter in die Nachbaransicht.“
2. „Geändert: „Vor dem Schließen laufender Verbindungen nachfragen“ steht jetzt unter Einstellungen → Verbindungen statt unter Vault. Ist die Einstellung aus, schließen Tabs, Ansichten, Fenster und Workspace-Wechsel ohne Nachfrage.“
3. „Hinweis: Die Einstellung hieß bisher „Vor dem Trennen laufender Sitzungen nachfragen“; ihr Wert bleibt erhalten.“

**`CHANGELOG.en.md`:** `## [0.44.0] – 2026-12-17` mit drei sinngleichen Punkten (B4).

**Version:** `npm run version:minor` erzeugt `0.43.0 → 0.44.0` in `package.json` und `package-lock.json`.

**run-app (`screens.mjs`), neuer Block `async 'close-view'()`:**
- Er ist idempotent und schaltet die Einstellung im `finally` wieder **an**.
- Ablauf:
  1. Öffne `.settings-button`, dann `settingsTab('Verbindungen')`.
  2. Prüfe, dass der Text „Vor dem Schließen laufender Verbindungen nachfragen“ im Dialog steht und der Haken gesetzt ist.
  3. Öffne `settingsTab('Vault')` und prüfe, dass der Text dort **nicht** steht.
  4. Mache den Shot `settings-close-confirm` im Tab Verbindungen. Schließe den Dialog mit Escape.
  5. Lege mit `.view-add` eine neue Ansicht an. Öffne darin drei laufende Verbindungen zum Demo-Server: Terminal web-01, die Dateiansicht über die `.pane-action` „Dateien“ und eine zweite Terminal-Verbindung. Warte, bis alle drei verbunden sind (`tabConnected`/`connectedTab`-Muster der Datei). Merke die Zahl der `.view-tab`.
  6. Rufe `rclick('.view-tab.is-active')` und dann `menuItem('Ansicht mit Verbindungen schließen')` auf. Warte auf `dialog.compact-confirm[open]`. Prüfe, dass der Titel „mit Verbindungen schließen?“ und der Text „3 aktive Verbindungen werden beendet.“ enthält. Mache den Shot `close-view-confirm`.
  7. Klicke `dialog.compact-confirm[open] .danger-button`. Prüfe, dass die Zahl der `.view-tab` um 1 sinkt, kein Dialog offen ist und keiner der drei Tabs mehr existiert.
  8. Gegenprobe „Ansicht schließen“: Neue Ansicht mit einer Verbindung, dann `menuItem('Ansicht schließen')`. Der Tab existiert danach weiter (in der Nachbaransicht), es kommt kein Dialog.
  9. Schalte den Haken unter Verbindungen aus. Lege eine neue Ansicht mit einer laufenden Verbindung an, dann „Ansicht mit Verbindungen schließen“: Es öffnet sich **kein** Dialog, die Ansicht ist weg. Danach öffne einen Tab, `.terminal-tab-close`: kein Dialog.
  10. Im `finally` den Haken wieder an und `closeTabs()`.
  11. Am Ende `GET /console` ohne „Content Security Policy“.
- `SKILL.md`:
  - `close-view` in die Blockliste des `screens.mjs`-Aufrufs aufnehmen, mit „close-view erzeugt settings-close-confirm.png und close-view-confirm.png“.
  - Beide Dateien in die Liste der Shots aufnehmen.
  - Einen Absatz **Block `close-view` (0.44)** analog zu `workspaces` ergänzen.
- Bestehende Blöcke brauchen keine Anpassung. Kein Block nutzt bisher den Haken oder den Text „Vor dem Trennen“ (geprüft per Grep). `settings` und `hello` wählen den Tab `Vault` nur für Sync bzw. Hello, und `closeTabs()` bestätigt `dialog.compact-confirm` wie bisher. `menuItem` vergleicht mit `startsWith`. „Ansicht schließen“ trifft deshalb nicht „Ansicht mit Verbindungen schließen“.

---

## 8. Abnahme (präzisiert)

1. Einstellungen → Verbindungen zeigt „Vor dem Schließen laufender Verbindungen nachfragen“ als erstes Element. Unter Vault fehlt der Text. Ist er aus, schließt ein Tab ohne Nachfrage.
2. Eine Ansicht mit drei laufenden Verbindungen, dann „Ansicht mit Verbindungen schließen“: genau ein Dialog, er enthält „3 aktive Verbindungen werden beendet.“. Nach „Verbindungen beenden“ sind die Ansicht und alle drei Tabs weg, ihre Sitzungen beendet, und aktiv ist die linke Nachbaransicht. Ist die Einstellung aus, kommt kein Dialog.
3. „Ansicht schließen“ und das × verschieben die Tabs weiter in die Nachbaransicht.
4. Im Nebenfenster fehlt der neue Eintrag.
5. `npm run typecheck` und `npx vitest run` sind nach jeder Welle grün. run-app `close-view` (und die Pflichtblöcke `terminal`, `sftp`, `settings`) sind grün, mit 0 CSP-Meldungen. Die Version ist 0.44.0.
