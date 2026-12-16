# Validierung: Nachtrag 1 zu „Verbindungsbaum und Kontextmenü“ (0.39.0)

Stand 2026-12-15 · Branch `claude/feature/tree-context-menu` (HEAD `02847a2`) · Prüfer: Opus (Stufe 2)
Geprüft: `2026-12-15-tree-context-menu-followup.md` gegen den Code, gegen die Basis-Spec und gegen den bindenden Anhang `…-validation.md`. Ausgangslage: `npm run typecheck` grün, `npx vitest run` grün (256 Dateien, 4293 Tests).

**Dieser Anhang ist bindend und geht dem Nachtrag, der Basis-Spec und dem alten Anhang vor.** Wo er schweigt, gilt der Nachtrag.

**Urteil: ready after corrections.** 9 Blocker (alle mit Fix), 6 Korrekturen (4 Important, 2 Minor), 11 Rulings, 2 Wellen mit 5 Tasks.

---

## 1. Blocker (mit Fix)

**B1 – `visibleQuickActions` bleibt.** Der Nachtrag lässt die Funktion „falls sonst unbenutzt“ entfallen. Sie wird aber weiter gebraucht: `src/renderer/src/vault-tree-menu.ts:46` baut damit die Leiste im Kontextmenü.
*Fix:* Die Funktion bleibt. Nur der Parameter `limit` entfällt, weil ihn nur die Zeile genutzt hat (`VaultTree.tsx:207`). Neue Signatur siehe §2.2. Die Tests `tree-actions.test.ts:151-168` werden angepasst und nicht gelöscht.

**B2 – `TreeMoreIcon` hat zwei Nutzer.** `TreeActionIcon.tsx:31` wird in `VaultTree.tsx:20/278` und in `TreeActionsDialog.tsx:10/164` (Vorschauzeile) benutzt. Würde eine Task der Welle 1 den Export entfernen, solange die andere ihn noch importiert, bräche der Typecheck.
*Fix:* In Welle 1 entfernt T1 den Import und die Nutzung in `VaultTree.tsx`, T2 entfernt sie in `TreeActionsDialog.tsx`. Der Export selbst wird erst in Welle 2 von T4 gelöscht. `TreeActionIcon` bleibt erhalten (Menüleiste `vault-tree-menu.ts:70`, Dialogliste und Vorschau).

**B3 – Die Fokusrückgabe bleibt vollständig. Das Restbefund-Argument zu M7 ist veraltet.** Der Nachtrag will „Fokus-Rückgabe-Logik, die nur dem „…“-Knopf diente“ entfernen und nennt M7 als offenen Restbefund. Laut Code und Review ist das falsch:
- `menuTrigger`/`closeMenu` (`VaultTree.tsx:83-93`) und der Parameter `trigger` von `openMenu` (`:212-216`) bedienen auch die Menütaste und Umschalt+F10 am Namensknopf (`:244-249`, Auslöser `event.currentTarget`). Esc im per Tastatur geöffneten Menü bringt den Fokus heute schon auf den Namensknopf zurück.
- M7 steht im Review auf ADDRESSED (`2026-12-15-tree-context-menu-review.md:158`).
- `treeReturnNodeId` in `App.tsx:176/301-307/1103` und `data-node-id` am Namensknopf (`VaultTree.tsx:237`) geben den Fokus nach dem Dialog zurück.

*Fix:* `menuTrigger`, `closeMenu`, der Parameter `trigger` von `openMenu`, `data-node-id` und `App.tsx` bleiben unverändert. Wegfallen nur der `onKeyDown`-Handler an `.tree-row-actions` (`:262-269`, Menütaste auf Zeilenknöpfen, das war M1) und der Auslöser am „…“-Knopf (`:278`). Der Import `isMenuKey` in `VaultTree.tsx:15` entfällt. `isKeyboardContextMenu` und `markKeyMenu` bleiben.

**B4 – `ignoreRepeatClick` „bleibt für den Doppelklick-Pfad“ trifft nicht zu.** Der Doppelklick (`VaultTree.tsx:239`) hat `ignoreRepeatClick` nie benutzt. Die Funktion schützte nur die Zeilenknöpfe (`:274`, `:278`, Ruling R-TC-6). Die Leiste im Menü prüft `detail > 1` selbst in `ContextMenu`. Ohne Zeilenknöpfe gibt es keinen Nutzer im Produktivcode mehr (grep: nur `VaultTree.tsx` und `tree-action-run.test.ts`).
*Fix:* T1 entfernt `ignoreRepeatClick` aus `tree-action-run.ts:54-58` samt dem `describe('ignoreRepeatClick')` in `tree-action-run.test.ts:116-125` und dem Import in `:6`. Der Doppelklick-Pfad bleibt Zeichen für Zeichen unverändert.

**B5 – Der i18n-Test verlangt, dass Nutzung und Key in derselben Task verschwinden.** `i18n-catalog.test.ts:100-118` (d) meldet jeden Key ohne Literal im Code, (a) verlangt gleiche Keys in de-DE und en-US. Der Nachtrag sagt nur „verwaiste Keys raus“, ohne festzulegen, wer welche Locale-Datei ändert.
*Fix:* Jede Locale-Datei gehört genau einer Task, je Namespace (§4): `vault.json` gehört T1, `app.json` gehört T2, `connection.json` gehört T3. Jede Task entfernt bzw. legt ihre Keys in beiden Sprachen in demselben Commit an, in dem sich die Nutzung ändert.

**B6 – Die Motion-Gate-Zeile in `docs/design-system.md:311` nicht löschen, sondern kürzen.** Sie deckt auch „Baum auf/zu“ ab, und das bleibt.
*Fix:* Die Zeile wird zu `| Baum auf/zu | zig/Tag, Tastatur | nicht | Listennavigation | – | – |`. Dazu Zeile 312 „Schnellzugriff-Leiste im Kontextmenü“ → „Leiste im Kontextmenü (`.context-menu-bar`)“. Zeile 305 „Einstellungs-Tabs: Wechsel“ → „Einstellungs-Tabs und Tabs im Dialog „Bedienung des Verbindungsbaums“: Wechsel“.

**B7 – Die Fehlermeldung zur Farbe passt nicht mehr.** `connection:validation.colorInvalid` lautet „Gib die Farbe als #RRGGBB an.“ Ohne Textfeld kann man nichts mehr eingeben. Der Fehler entsteht nur noch, wenn ein gespeicherter Wert ungültig ist: Das Schema erlaubt jeden String (`src/shared/vault/schema.ts:49`), etwa aus alten Vaults oder per Sync. Der Test `connection-form.test.ts:244` prüft den alten Text wörtlich.
*Fix:* Neuer Text in §4.3, T3 passt `connection-form.test.ts:244` an. `connection-form.ts:245` (Prüfung und Key) bleibt.

**B8 – Doku-Stellen fehlen in Ä5.** `docs/handbuch.md:47-48` bzw. `docs/manual.md:48-49` sagen „Kommentar, Tags, Farbe und Zielordner stehen unter `Weitere Angaben`“. Ab jetzt ist das falsch.
*Fix:* T5 streicht dort „Farbe“ und ergänzt bei `Symbol und Farbe` (`handbuch.md:49-52`, `manual.md:50-53`): Farbwähler, Wert daneben lesbar, `Standardfarbe` setzt zurück. Vollständige Stellenliste in §5 T5.

**B9 – Die run-app-Szene hängt an Selektoren, die sich ändern.** `screens.mjs` liest `dialogSelected(0)` als Gruppen-Select („SSH-Verbindungen“, `:1854`, `:2046`) und `dialogSelected(1)` als Doppelklick (`:2059`, `:2077`). Nach dem Umbau ist der Doppelklick das erste `<select>`, und eine Gruppe gibt es nicht mehr als Select. Dazu kommen alle `.tree-row-actions`-Selektoren (`:1743-1745`, `:1876-1880`, `:1910-1915`, `:1923`, `:1998-2004`, `:2075-2076`, `:2095`).
*Fix:* T5 baut die Szene nach §5 T5 um. T2 behält den Klassennamen `settings-tree-actions` am Einstiegsknopf, denn `screens.mjs:1800` klickt darauf.

---

## 2. Vertrag (wörtlich, bindend)

### 2.1 `src/renderer/src/components/VaultTree.tsx` (T1)

- In der Zeile (`.vault-tree-row`) stehen genau: Auf-/Zuklapper oder `.tree-toggle-spacer`, dann `.tree-node-button` (Symbol, Name, Badge, Pfad) bzw. beim Umbenennen `.tree-rename`. Das ganze Element `<span className="tree-row-actions">` (`:262-279`) entfällt.
- Ersatzlos entfallen: `quickActionsOf` (`:205-211`) und die Imports `isMenuKey`, `treeActionLabel`, `treeActionState`, `treeBlockedText`, `visibleQuickActions`, `ignoreRepeatClick`, `TreeActionIcon`, `TreeMoreIcon`.
- Unverändert bleiben:
  - `runAction`, `ctxFor`, `menuFor`, `openMenu(x, y, node, trigger?)`, `menuTrigger`, `closeMenu`, `data-node-id`, `title` am Namensknopf
  - `onDoubleClick` (`:239`) und der komplette `onKeyDown` des Namensknopfs (`:240-258`)
  - `onContextMenu` der Zeile (`:223`), Drag & Drop
- Kommentare werden angepasst: `:57` → `/** Vault settings; treeActions decides the context menu bar and double-click. Omitted = defaults. */`, `:190` → `/** The only execution path of double-click and the menu: state is checked now, not at render. */`.

### 2.2 `src/renderer/src/tree-actions.ts` (T1)

```ts
/** Effective quick ids of the node's group without 'hidden' ones, in order (context menu bar). */
export function visibleQuickActions(node: VaultNode, settings: VaultSettings | undefined, ctx: TreeActionContext): TreeActionId[]
```
Der Rumpf filtert wie bisher, nur ohne `slice`. Alle anderen Exporte bleiben unverändert, die IDs sind Vertrag.

### 2.3 `src/renderer/src/tree-action-run.ts` (T1)

`ignoreRepeatClick` entfällt (B4). Der Kommentar an `runTreeAction` (`:27`) lautet: `/** The only execution path of double-click and the menu: state is checked now, not at render. */`. Sonst gibt es keine Änderung.

### 2.4 `src/renderer/src/components/navigation-ui.css` (T1)

- `:19` wird zu `.tree-toggle { display: grid; place-items: center; width: 26px; min-width: 26px; min-height: var(--control-sm); padding: 0; background: transparent; border: 0; }` (der Selektor `.tree-row-actions button` fällt raus, die Werte bleiben).
- `:22` `.tree-node-button`: `padding: var(--space-4) 0` wird zu `padding: var(--space-4) var(--space-4) var(--space-4) 0`, damit die Ellipsis nicht an der Kante klebt. Der Override `.container-row .tree-node-button` (`:11`) bleibt.
- `:28-31` (alle Regeln mit `.tree-row-actions` samt Kommentar) entfallen.

### 2.5 `src/renderer/src/tab-keys.ts` (T2, neu, rein)

```ts
/** Keys a tab list handles: arrows wrap around, Home/End jump to the ends. */
export const TAB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'] as const;

/** Index of the tab to activate for `key` in a list of `count` tabs (current = focused tab); null = key not handled or count < 1. */
export function nextTabIndex(key: string, current: number, count: number): number | null
```
Verhalten wie heute in `SettingsDialog.tsx:168-169`:
- `Home` → 0, `End` → `count-1`
- `ArrowRight` → `(current+1) % count`, `ArrowLeft` → `(current-1+count) % count`
- alles andere → `null`

Test `src/renderer/src/tab-keys.test.ts` (T2) prüft: Umlauf an beiden Enden, Home/End, fremde Taste (`'ArrowUp'`, `'Tab'`) → `null`, `count` 0 → `null`.

### 2.6 `src/renderer/src/components/SettingsDialog.tsx` (T2)

- `onTabKeyDown` (`:162-172`) nutzt `nextTabIndex`. Die Wächter (`role="tab"` am Ziel, `preventDefault` nur bei behandelter Taste), `select(...)` und `focus()` bleiben. Das Verhalten ändert sich nicht.
- `:282` Knopftext über `app:settings.treeActions.manage` (neuer Wert §4.2). Klasse `settings-tree-actions`, `ref`, `aria-describedby` und Hinweis `:283` bleiben, der Hinweis bekommt den neuen Wert von `app:settings.treeActions.hint`.

### 2.7 `src/renderer/src/components/TreeActionsDialog.tsx` (T2)

Props unverändert. `initialGroup` ist der anfangs aktive Tab, die Reihenfolge der Tabs ist immer `TREE_ACTION_GROUPS`. Aufbau in dieser Reihenfolge:

```tsx
<dialog … className="confirm-dialog tree-actions-dialog" data-instant="" aria-labelledby={`${id}-title`} onCancel={…unverändert}>
  <h2 id={`${id}-title`}>{t('app:treeActionsDialog.title')}</h2>
  <div role="tablist" className="settings-tabs" aria-label={t('app:treeActionsDialog.tabsLabel')} ref={tabsRef} onKeyDown={onTabKeyDown}>
    {TREE_ACTION_GROUPS.map(g => <button key={g} type="button" className="settings-tab" role="tab" id={`${id}-tab-${g}`}
      aria-selected={g === group} aria-controls={`${id}-panel`} tabIndex={g === group ? 0 : -1}
      onClick={() => selectGroup(g)}>{groupLabel(g)}</button>)}
  </div>
  <section role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${group}`} className="tree-actions-panel">
    <p className="settings-hint" id={`${id}-scope`}>{t('app:treeActionsDialog.scopeHint')}</p>
    <div className="settings-field">  {/* Doppelklick, erstes Feld */}
      <label htmlFor={`${id}-dblclick`}>{t('app:treeActionsDialog.doubleClick')}</label>
      <select id={`${id}-dblclick`} aria-describedby={`${id}-scope`} …unverändert />
    </div>
    <h3 className="tree-actions-heading" id={`${id}-quick`}>{t('app:treeActionsDialog.quick')}</h3>
    {quickEmpty-Hinweis} <ol …Liste unverändert…/> <div className="tree-actions-add">…</div>
    <p className="settings-hint">{t('app:treeActionsDialog.quickHint')}</p>
    <p className="settings-hint">{t('app:treeActionsDialog.keyboardHint')}</p>
    <section className="tree-actions-preview" aria-hidden="true">
      <span className="tree-actions-preview-title">{t('app:treeActionsDialog.preview')}</span>
      {value.quick.length > 0
        ? <span className="context-menu-bar">{…Einträge wie bisher (:168)…}</span>
        : <span className="tree-actions-preview-empty">{t('app:treeActionsDialog.previewEmpty')}</span>}
    </section>
  </section>
  {failed && <p className="field-error" role="alert">…</p>}
  <div className="form-actions">…unverändert (Standard wiederherstellen nur aktiver Tab, Abbrechen, Speichern)…</div>
</dialog>
```

- `selectGroup(g)`: `setGroup(g); setCandidate('');`.
- `onTabKeyDown`: gleiche Wächter wie in `SettingsDialog`. Mit `nextTabIndex(event.key, TREE_ACTION_GROUPS.indexOf(group), TREE_ACTION_GROUPS.length)`, bei Treffer `preventDefault`, `selectGroup(TREE_ACTION_GROUPS[next])` und Fokus auf den Knopf `next` aus `tabsRef`.
- Die Tabs sind bei `busy` **nicht** gesperrt (wie in `SettingsDialog`). Die Felder im Panel bleiben bei `busy` gesperrt wie bisher.
- Fokus beim Öffnen: Nach `showModal()` im selben Effekt `tabsRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()` (K1).
- Entfallen:
  - `<select>` „Gilt für“ (`:101-107`)
  - die Vorschauzeile (`:160-166`)
  - der Import `TreeMoreIcon`
  - `previewName` (`:95`)
- Kommentare: Props `initialGroup` → `/** Tab that is active when the dialog opens. */`, Komponente → `/** Double-click and context menu bar per connection type, one tab per type, edited as one draft and saved at once. */`.
- Entwurf über alle Tabs, `settingsFromDraft(settings, draft, initial)` und `resetGroup(draft, group)` bleiben unverändert. `tree-actions-draft.ts` wird nicht angefasst.

### 2.8 `src/renderer/src/settings-ui.css` (T2)

- Entfallen: `.tree-actions-preview-row`, `.tree-actions-preview-name`, `.tree-actions-preview-icons`, `.tree-actions-preview-icon` (`:75-78`).
- Neu: `.tree-actions-preview-empty { color: var(--color-text-muted); font-size: var(--fs-sm); }`.
- Die Tabs nutzen `.settings-tabs`/`.settings-tab` (`:4-6`) unverändert, ohne neue Regeln. `.tree-actions-panel` braucht keine Regel, darf aber nur Tokens enthalten. Keine Bewegung.

### 2.9 `src/renderer/src/components/ConnectionForm.tsx` und `editor-ui.css` (T3)

- `:233` `{textField(t('connection:form.fields.color'), 'color')}` entfällt.
- `:120`: `'color'` fliegt aus der Liste, die die Details öffnet. Die Fokuszeile `:122` bleibt, der Fehler fokussiert damit `${prefix}-color`, also den Farbwähler.
- Der Farbwähler (`:163-164`) bekommt `id={`${prefix}-color`}`, `aria-invalid={error?.field === 'color' || undefined}` und `aria-describedby={error?.field === 'color' ? `${prefix}-color-value ${prefix}-color-error` : `${prefix}-color-value`}`. `aria-label`, `title`, `value`-Logik und `onChange` bleiben.
- Direkt nach dem Farbwähler und vor „Standardfarbe“ steht `<span className="connection-color-value" id={`${prefix}-color-value`}>{fields.color || t('connection:form.appearance.colorDefaultValue')}</span>`. Das ist der Rohwert, auch wenn er ungültig ist, damit man ihn sieht.
- Nach `</div>` von `.connection-appearance-controls`, noch in der `fieldset`: `{error?.field === 'color' && <p className="field-error" id={`${prefix}-color-error`} role="alert">{error.message}</p>}`.
- „Standardfarbe“ (`:165`) bleibt unverändert.
- `editor-ui.css` bekommt `.connection-color-value { font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--color-text-muted); }`. Nur Tokens.
- `connection-form.ts`, Schema und gespeicherte Farben bleiben unverändert.

---

## 3. Symbole: was entfällt, was bleibt (per grep geprüft)

| Symbol | Fundstellen heute | Entscheidung | Task |
|---|---|---|---|
| `visibleQuickActions` | `VaultTree.tsx:16,207`, `vault-tree-menu.ts:9,46`, `tree-actions.test.ts:6,151-168` | **bleibt**, Parameter `limit` entfällt (B1) | T1 |
| `TreeMoreIcon` | `TreeActionIcon.tsx:31`, `VaultTree.tsx:20,278`, `TreeActionsDialog.tsx:10,164` | entfällt: Nutzungen in Welle 1 (T1/T2), Export in Welle 2 (B2) | T1, T2, T4 |
| `TreeActionIcon` | `vault-tree-menu.ts:5,70`, `TreeActionsDialog.tsx:134,168`, `VaultTree.tsx:274` | bleibt, nur der Import in `VaultTree` entfällt | T1 |
| `ignoreRepeatClick` | `tree-action-run.ts:55`, `VaultTree.tsx:17,274,278`, `tree-action-run.test.ts:6,116-125` | entfällt samt Test (B4) | T1 |
| `isMenuKey` | `VaultTree.tsx:15,264` und weitere Nutzer (`ContainerDock`, `DetailDock`, `kube-menu-trigger`) | Import in `VaultTree` entfällt, Funktion bleibt | T1 |
| `menuTrigger`, `closeMenu`, `openMenu(…, trigger)` | `VaultTree.tsx:83-93,212-216,248` | **bleiben** (B3) | – |
| `treeReturnNodeId`, `data-node-id` | `App.tsx:176,301-307,1103`, `VaultTree.tsx:237` | **bleiben** (B3), `App.tsx` wird nicht angefasst | – |
| `treeActionLabel`, `treeActionState`, `treeBlockedText` | `VaultTree.tsx:16` + `vault-tree-menu.ts`, `tree-action-run.ts`, Dialog | bleiben, nur Imports in `VaultTree` entfallen | T1 |
| `.tree-row-actions` (CSS) | `navigation-ui.css:19,28,30,31`, `screens.mjs`, `design-system.md:311`, `VaultTree.test.ts:15` | entfällt überall | T1, T5 |
| `.tree-actions-preview-row/-name/-icons/-icon` | `TreeActionsDialog.tsx:160-166`, `settings-ui.css:75-78`, `screens.mjs:2075` | entfällt | T2, T5 |
| `same` (privat, `tree-actions-draft.ts:13`) | – | bleibt privat, es gibt keine Tab-Markierung (R7) | – |

---

## 4. i18n-Keys (vollständig, je Datei genau eine Task)

Die Werte stehen wörtlich da. de-DE und en-US werden immer gemeinsam geändert. Weitere neue Keys gibt es nicht.

### 4.1 `src/shared/locales/{de-DE,en-US}/vault.json` – nur T1

| Key | Aktion |
|---|---|
| `vault:tree.moreActions` | entfernen (nur „…“-Knopf, `VaultTree.tsx:277`) |
| `vault:tree.actionFor` | entfernen (nur Zeilenknöpfe, `VaultTree.tsx:273`) |

Sonst gibt es keine Änderung, auch `vault:treeActions.*` und `vault:tree.blocked.*` bleiben, sie werden von Menü und Ausführung genutzt.

### 4.2 `src/shared/locales/{de-DE,en-US}/app.json` – nur T2

| Key | Aktion | de-DE | en-US |
|---|---|---|---|
| `app:treeActionsDialog.appliesTo` | entfernen | – | – |
| `app:treeActionsDialog.sampleName` | entfernen | – | – |
| `app:treeActionsDialog.sampleFolder` | entfernen | – | – |
| `app:treeActionsDialog.tabsLabel` | neu | Verbindungstypen | Connection types |
| `app:treeActionsDialog.previewEmpty` | neu | Keine Leiste im Kontextmenü. | No bar in the context menu. |
| `app:treeActionsDialog.quick` | Wert ändern | Leiste im Kontextmenü | Context menu bar |
| `app:treeActionsDialog.quickHint` | Wert ändern | Steht oben im Kontextmenü, sofern für den Eintrag verfügbar. Alle übrigen Aktionen folgen darunter. | Shown at the top of the context menu when available for the entry. All other actions follow below. |
| `app:treeActionsDialog.quickEmpty` | Wert ändern | Die Leiste ist leer. Alle Aktionen bleiben über das Kontextmenü erreichbar. | The bar is empty. All actions stay available in the context menu. |
| `app:treeActionsDialog.group.ssh` | Wert ändern | SSH | SSH |
| `app:treeActionsDialog.group.sftp` | Wert ändern | SFTP | SFTP |
| `app:treeActionsDialog.group.rdp` | Wert ändern | Remotedesktop | Remote desktop |
| `app:treeActionsDialog.group.local` | unverändert | Lokale Terminals und KI-Agenten | Local terminals and AI agents |
| `app:treeActionsDialog.group.kubernetes` | unverändert | Kubernetes-Cluster | Kubernetes clusters |
| `app:treeActionsDialog.group.folder` | unverändert | Ordner | Folders |
| `app:settings.treeActions.manage` | Wert ändern | Doppelklick und Kontextmenü… | Double-click and context menu… |
| `app:settings.treeActions.hint` | Wert ändern | Legt je Verbindungstyp fest, was ein Doppelklick im Verbindungsbaum tut und welche Aktionen oben im Kontextmenü stehen. | Sets per connection type what a double-click in the connection tree does and which actions appear at the top of the context menu. |

Unverändert bleiben `title`, `scopeHint`, `doubleClick`, `keyboardHint`, `addLabel`, `add`, `moveUp`, `moveDown`, `moveUpNamed`, `moveDownNamed`, `removeNamed`, `preview`, `reset` und `saveFailed`. Der `scopeHint` („…dieses Typs…“) bezieht sich jetzt auf den aktiven Tab.

### 4.3 `src/shared/locales/{de-DE,en-US}/connection.json` – nur T3

| Key | Aktion | de-DE | en-US |
|---|---|---|---|
| `connection:form.fields.color` | entfernen | – | – |
| `connection:form.appearance.colorDefaultValue` | neu | Standard | Default |
| `connection:validation.colorInvalid` | Wert ändern | Die gespeicherte Farbe ist ungültig. Wähle eine Farbe oder „Standardfarbe“. | The saved color is invalid. Choose a color or “Default color”. |

Prüfregel (f): Das en-US-Literal enthält kein `„` und kein Leerzeichen vor `…`. Im de-DE-Literal öffnet `„` und schließt `“`, es steht kein `“` direkt nach einem Leerzeichen.

---

## 5. Wellen und Tasks (exklusiver Dateibesitz)

Keine Datei steht in zwei Tasks derselben Welle. Nach jeder Task und nach jeder Welle müssen `npm run typecheck` und `npx vitest run` grün sein. Nach Welle 1 ist das gewährleistet, denn der Export `TreeMoreIcon` bleibt dann noch ungenutzt stehen, und das ist für `tsc` erlaubt (kein `noUnusedLocals`, `tsconfig.web.json`).

### Welle 1 (parallel)

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| **T1 Baumzeile** | `src/renderer/src/components/VaultTree.tsx`, `src/renderer/src/components/VaultTree.test.ts`, `src/renderer/src/components/navigation-ui.css`, `src/renderer/src/tree-actions.ts`, `src/renderer/src/tree-actions.test.ts`, `src/renderer/src/tree-action-run.ts`, `src/renderer/src/tree-action-run.test.ts`, `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` | §2.1-2.4, §4.1, B1, B3, B4 |
| **T2 Dialog mit Tabs + Einstieg** | `src/renderer/src/tab-keys.ts` (neu), `src/renderer/src/tab-keys.test.ts` (neu), `src/renderer/src/components/TreeActionsDialog.tsx`, `src/renderer/src/components/TreeActionsDialog.test.ts`, `src/renderer/src/components/SettingsDialog.tsx`, `src/renderer/src/settings-ui.css`, `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` | §2.5-2.8, §4.2 |
| **T3 Farbe per Farbwähler** | `src/renderer/src/components/ConnectionForm.tsx`, `src/renderer/src/components/editor-ui.css`, `src/renderer/src/connection-form.test.ts`, `src/renderer/src/components/ConnectionForm.test.ts` (neu, siehe unten), `src/shared/locales/de-DE/connection.json`, `src/shared/locales/en-US/connection.json` | §2.9, §4.3, B7 |

**Pflichttests T1** (`VaultTree.test.ts` neu geschrieben, `renderToStaticMarkup` wie bisher):
1. Eine SSH-Zeile, auch mit `selectedNodeId` auf ihr und mit `settings.treeActions.ssh.quick = ['connect','docker','edit']`, enthält kein `tree-row-actions`, kein `aria-haspopup`, kein „Weitere Aktionen“, und pro Zeile gibt es genau einen `<button` mit `tree-node-button` und keinen weiteren außer dem `.tree-toggle`.
2. Eine Ordnerzeile hat genau zwei Knöpfe: `tree-toggle` und `tree-node-button`.
3. Eine deaktivierte Verbindung behält den Namensknopf mit `title`, der „deaktiviert“ enthält.
4. Der Namensknopf trägt `data-node-id`.
5. Der vorhandene Test „keeps the old Enter tooltip text out of the row“ bleibt.

`tree-actions.test.ts`: Die `visibleQuickActions`-Fälle laufen ohne `limit` (`:155` entfällt, `:159` erwartet `['connect','edit']`).

**Pflichttests T2:**
- `tab-keys.test.ts` (§2.5).
- `TreeActionsDialog.test.ts`:
  1. `role="tablist"` mit genau 6 `role="tab"` in der Reihenfolge SSH, SFTP, Remotedesktop, Lokale Terminals und KI-Agenten, Kubernetes-Cluster, Ordner
  2. nur der Tab von `initialGroup` hat `aria-selected="true"` und `tabindex="0"` (für `'ssh'` und `'folder'`)
  3. `role="tabpanel"` mit `aria-labelledby` = id des aktiven Tabs
  4. kein „Gilt für“
  5. im Panel steht das Doppelklick-`<select>` vor „Leiste im Kontextmenü“
  6. die Vorschau enthält kein `tree-actions-preview-row`, kein `data-action="more"`, die Leiste mit allen drei Labels und kein `<button`
  7. mit `quick: []` zeigt die Vorschau „Keine Leiste im Kontextmenü.“
- Die übrigen Tests (Liste, Drag, Form-Aktionen, busy) bleiben sinngemäß. „locks the inputs while busy“ prüft weiter ein gesperrtes `<select>`, die Tabs sind nicht gesperrt.

**Pflichttests T3:**
- `connection-form.test.ts:244` erwartet den neuen Text.
- `ConnectionForm.test.ts` (neu, `// @vitest-environment node`, `renderToStaticMarkup`, Protokoll `ssh`, ohne `connection`):
  - kein Label „Farbe (optional, #RRGGBB)“
  - `input type="color"` mit `id` auf `-color`
  - der Text „Standard“ in `.connection-color-value`
  - mit einer Verbindung `color: '#fbbf24'` steht `#fbbf24` darin
- Lässt sich `ConnectionForm` ohne Mocks nicht serverseitig rendern, entfällt die neue Datei. T3 nennt den Grund im Commit, und die Prüfung geht an die run-app-Szene (T5, Schritt „Farbwähler“).

### Welle 2 (parallel, nach Welle 1)

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| **T4 Aufräumen** | `src/renderer/src/components/TreeActionIcon.tsx` | `TreeMoreIcon` samt Kommentar (`:30-35`) löschen. Danach liefert der grep nach `TreeMoreIcon\|tree-row-actions\|ignoreRepeatClick\|moreActions\|actionFor` in `src/` 0 Treffer. |
| **T5 Doku + run-app** | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md`, `docs/design-system.md`, `.claude/skills/run-app/screens.mjs` | siehe unten |

**T5 im Einzelnen:**
- **Handbuch/Manual:**
  - `handbuch.md:47-53` / `manual.md:48-54`: „Farbe“ aus `Weitere Angaben` streichen. Bei `Symbol und Farbe` gehören dazu: Farbwähler, Wert daneben lesbar, `Standardfarbe`. Das „Bearbeiten-Symbol der Zeile“ wird zu: Rechtsklick → „Bearbeiten…“ (oder Doppelklick, wenn so eingestellt).
  - `handbuch.md:464-481` / `manual.md:443-460`:
    - Absatz `:464`/`:443` ersetzen: Die Zeile zeigt keine Knöpfe, alles geht über Rechtsklick, Menütaste oder Umschalt+F10. Das Menü gilt für die angeklickte Zeile, lange Namen werden gekürzt, der Tooltip zeigt den vollen Namen.
    - „Schnellzugriffe“ wird in der UI-Sprache zu „Leiste im Kontextmenü“.
    - Dialogabsatz: Einstieg „Doppelklick und Kontextmenü…“, Tabs je Typ mit Pfeil links/rechts, Pos1 und Ende. Doppelklick als erstes Feld, die Vorschau zeigt nur die Menüleiste. Speichern übernimmt alle Tabs, Standard wiederherstellen nur den aktiven Tab.
  - `handbuch.md:42`/`manual.md:43` bleibt.
- **CHANGELOG.md / CHANGELOG.en.md**, Abschnitt `[0.39.0]` (`:9-11`): Die drei Einträge werden ersetzt, es gibt keine neue Version.
  - Zeile 1 wird zu: Baumzeilen ohne Knöpfe, alles über das Kontextmenü.
  - Zeile 2 bleibt, aber mit „Leiste“ statt „Schnellzugriff-Leiste“.
  - Zeile 3 wird zu: Einstellungen → Verbindungen → „Doppelklick und Kontextmenü…“ bzw. Rechtsklick → „Einstellungen…“, Tabs je Verbindungstyp, Doppelklick und Leiste.
  - Zeile 4 ist neu: Im Verbindungseditor wählt man die Farbe nur noch per Farbwähler, der Wert steht daneben.
- **README.md:33** wird zu: grouped right-click menu with a configurable bar and double-click per connection type, settings in tabs. Kein „…“-Knopf, keine Zeilenknöpfe.
- **design-system.md**: B6 (`:305`, `:311`, `:312`).
- **screens.mjs, Block `tree-actions`** (`:1728-…`):
  - Kopfkommentar anpassen.
  - Helfer `actionSel`/`moreSel`/`rowLabels` (`:1743-1745`) entfernen bzw. ersetzen.
  - Schritt 3 neu: Für web-01 ohne Hover, mit Hover (Maus über der Zeile) und ausgewählt sowie für files-01 gilt jeweils, dass `rowOf(name).querySelectorAll('button:not(.tree-toggle):not(.tree-node-button)').length === 0` und kein `.tree-row-actions` existiert. Die Zeilenhöhen-Prüfungen bleiben. Der Prüfpunkt langer Name bei 240 px, Tiefe 2 bleibt, wobei `actionsInside` entfällt und nur Ellipsis, `title`, `28px` und `overflowX` geprüft werden.
  - Schritt 4: `SSH verbinden` von ops-01 läuft über Rechtsklick an der Zeile → Leiste → „SSH verbinden“ und öffnet nur ops-01.
  - Schritt 5: Der Doppelklick-Teil bleibt. Der Teil „Pfeil öffnet keinen Tab“ bleibt.
  - Schritt 6: Das Menü wird zusätzlich einmal per Menütaste am fokussierten Namensknopf geöffnet. Nach Esc liegt der Fokus wieder auf diesem Namensknopf.
  - Schritt 7: Am deaktivierten Host wird über Rechtsklick → Leiste → „SSH verbinden“ geprüft, dass `aria-disabled="true"` gesetzt ist, ein Hinweis erscheint und kein Tab aufgeht.
  - Schritt 9:
    - Es gibt kein `dialogSelected(0)` als Gruppe mehr. Geprüft wird der aktive Tab „SSH“ (`[role=tab][aria-selected=true]`), der Doppelklick ist `dialogSelected(0)`.
    - Pfeil rechts auf dem aktiven Tab aktiviert „SFTP“, Pfeil links geht zurück.
    - Eine Änderung in SFTP (Doppelklick) plus eine in SSH, dann einmal Speichern. Nach erneutem Öffnen sind beide übernommen.
    - Die Vorschau prüft `aria-hidden`, keine `.tree-actions-preview-icon`, eine Leiste mit 3 Einträgen.
  - Schritt 10: Die Prüfung „Zeile von web-01 zeigt SSH verbinden, Docker öffnen“ (`:2095`) läuft jetzt über die Leiste im Rechtsklickmenü.
  - Neuer Schritt „Farbwähler“: Den Editor von web-01 öffnen (Rechtsklick → „Bearbeiten…“). Dort gibt es kein Feld mit dem Label „Farbe (optional, #RRGGBB)“ und kein solches in `Weitere Angaben`, `input[type=color]` ist vorhanden, `.connection-color-value` zeigt „Standard“. Danach mit Abbrechen schließen, nichts speichern.
  - Screenshots `tree-row`, `tree-actions-dialog`, `tree-menu-host` neu. `tree-row-long`, `tree-row-configured` und `tree-menu-folder` bleiben.
  - Abschluss: Die Szene läuft grün, mit 0 CSP-Meldungen.

---

## 6. Korrekturen

### Important
- **K1 – Fokus beim Öffnen des Dialogs.** Bisher bekam das erste `<select>` den Fokus. Mit Tabs wählt `showModal()` die erste fokussierbare Stelle in DOM-Reihenfolge, je nach Engine auch einen Tab mit `tabIndex=-1`. Bei `initialGroup='folder'` stünde der Fokus dann auf „SSH“. *Fix:* Den aktiven Tab ausdrücklich fokussieren (§2.7).
- **K2 – Die Tastatur-Logik nicht kopieren.** Beide Dialoge nutzen `nextTabIndex` (§2.5). `SettingsDialog` verhält sich danach genauso wie vorher (`:162-172`).
- **K3 – Der Tab-Wechsel setzt den Hinzufügen-Kandidaten zurück** (`setCandidate('')`), wie bisher beim Gruppenwechsel (`TreeActionsDialog.tsx:104`).
- **K4 – Die Farbe ist ohne Öffnen der Details erreichbar.** Ein Fehler an `color` öffnet die Details nicht mehr (`ConnectionForm.tsx:120`), sondern fokussiert den Farbwähler über die vorhandene Zeile `:122`. Der Farbwähler braucht dafür die `id` aus §2.9.

### Minor
- **K5 – Rechter Innenabstand der Namenszeile.** Durch die entfallenen `.tree-row-actions` ging auch deren `padding-right` verloren. Ersatz am Namensknopf (§2.4).
- **K6 – Kommentare an Code, der „quick actions in the row“ nennt** (`VaultTree.tsx:57,190`, `tree-action-run.ts:27`, `tree-actions.ts:141`, `TreeActionsDialog.tsx:15,36`) werden angepasst (§2.1-2.3, §2.7).

---

## 7. Rulings

- **R1** Der Vertrag von `visibleQuickActions` bleibt, nur ohne `limit` (B1).
- **R2** Die Fokusrückgabe (Menü und Dialog) bleibt unverändert, M7 ist erledigt (B3).
- **R3** `ignoreRepeatClick` entfällt samt Test (B4).
- **R4** Jede Locale-Datei gehört einer Task: vault → T1, app → T2, connection → T3 (B5).
- **R5** Die Tab-Texte sind die kurzen Typnamen aus dem Nachtrag. Die Keys `app:treeActionsDialog.group.*` bleiben, nur die Werte von ssh, sftp und rdp werden kürzer. Weitere Nutzer gibt es nicht (grep: nur `TreeActionsDialog.tsx:24-29`).
- **R6** Der Dialogtitel bleibt „Bedienung des Verbindungsbaums“. Nur der Einstiegsknopf heißt „Doppelklick und Kontextmenü…“.
- **R7** Die optionale Markierung geänderter Tabs wird nicht umgesetzt. Es gibt keine neuen Keys und keinen neuen Export aus `tree-actions-draft.ts`.
- **R8** Die Tabs bleiben bei `busy` bedienbar, nur die Felder sind gesperrt.
- **R9** Bei leerer Leiste zeigt die Vorschau „Keine Leiste im Kontextmenü.“ statt nichts.
- **R10** Der lesbare Farbwert ist der Rohwert aus `fields.color` oder „Standard“, auch bei ungültigem gespeichertem Wert. Der Farbwähler zeigt in diesem Fall weiter den Ersatzwert (`ConnectionForm.tsx:163`, unverändert).
- **R11** Der Verbindungseditor bekommt keine Tabs (Nachtrag R4). Das wird dem Nutzer als Option genannt.

---

## 8. Abnahme (nach Welle 2)

Die Punkte 1-6 aus dem Nachtrag gelten. Dazu kommt:
- Der grep aus T4 liefert 0 Treffer in `src/`. Der grep nach `Schnellzugriff` liefert 0 Treffer in `src/shared/locales/` und in `docs/handbuch.md` §„Verbindungsbaum bedienen“ (außer historischen CHANGELOG-Abschnitten vor 0.39.0).
- Die Menütaste am Namensknopf, dann Esc, setzt den Fokus wieder auf den Namensknopf (run-app Schritt 6).
- `npm run typecheck` und `npx vitest run` sind grün, der run-app-Block `tree-actions` ist grün mit 0 CSP-Meldungen.
