# Validierung: Verbindungseditor in Tabs, Löschen ohne Aufklappen (0.40.0)

Geprüft: `docs/superpowers/specs/2026-12-15-connection-editor-tabs-design.md` (Spec) und `.superpowers/sdd/connection-editor-tabs-research.md` (Recherche) gegen Branch `claude/feature/connection-editor-tabs` @ `209d3cf`.
Ausgangslage: `npm run typecheck` grün, `npx vitest run` grün (258 Dateien, 4304 Tests).

**Urteil: ready after corrections** – 6 Blocker, 9 Korrekturen, 7 Entscheidungen. Alle sind unten mit Fix festgelegt.

**Bindung:** Dieser Anhang geht Spec und Recherche vor. Wo er schweigt, gilt die Spec, danach die Recherche.

---

## 1. Blocker (mit Fix)

| # | Befund (Beleg) | Folge ohne Fix | Fix (bindend) |
|---|---|---|---|
| B1 | Widerspruch zum Sprunghost. Die Spec (Umfang 1, „Sitzung“) legt „Jump-Host“ in den Tab Sitzung. Die Recherche (2.1, 5.1, 5.2) und der Text `connection:form.jump.hint` („Host und Port **oben** gelten vom Sprunghost aus.“) setzen ihn in den Tab Verbindung. | Parallele Umsetzer (T3 Code, T5 run-app/Doku) wählen verschiedene Tabs; `demo-setup`/`jump-form` scheitern. | **Sprunghost liegt im Tab „Verbindung“**, unter der Anmeldung (E1). |
| B2 | Die Tab-Knöpfe stehen im `<form>` (`ConnectionForm.tsx:152`). Ohne `type` ist ein `<button>` ein Submit-Knopf. | Jeder Klick auf einen Tab speichert bzw. validiert das Formular. | Jeder Tab ist `<button type="button" role="tab">`. Der SSR-Test prüft `type="button"` an jedem `role="tab"`. |
| B3 | `t()` ist auf die Katalog-Keys typisiert (`src/shared/i18n.d.ts`, `CustomTypeOptions`). Die Recherche legt die Tab-Beschriftungen nicht fest; liegt die Key-Map in `editor-tabs.ts` (Welle 1), fehlen die Keys bis Welle 2. | `npm run typecheck` ist nach Welle 1 rot. | Die Map `TAB_LABEL_KEYS` steht in `ConnectionForm.tsx` (T3, gleiche Task wie die Keys). `editor-tabs.ts` enthält keine i18n-Keys und importiert `i18n` nicht. |
| B4 | `npm run version:minor` ändert `package.json` **und** `package-lock.json`. `version.test.ts` verlangt zusätzlich `CHANGELOG.en.md` mit gleicher Version, gleichem Datum und gleicher Punktzahl wie `CHANGELOG.md`. Recherche T5 nennt nur `CHANGELOG.md` und `package.json`. | `version.test.ts` rot bzw. Lockfile nicht committet. | T5 besitzt `package.json`, `package-lock.json`, `CHANGELOG.md`, `CHANGELOG.en.md` (Texte §6.3). |
| B5 | Die run-app-Liste der Recherche ist unvollständig bzw. falsch. (a) `kube-links` (`screens.mjs:753-781`) füllt `-argoUrl`/`-harborUrl`, die künftig im verborgenen Tab „Cluster“ liegen; Playwright-`fill` scheitert an verborgenen Feldern. (b) `kube-direct` (`:513-518`) fotografiert den gemerkten Tab statt „Verbindung“. (c) In `sync-keep-sessions-scene.mjs` folgt auf `Kommentar` (Tab Allgemein) `openEditor(B,'web-03')` + `fill(-password)`; das Gedächtnis öffnet dann „Allgemein“, das Feld ist verborgen. (d) Der Ordner-Editor hat kein `input[id$="-name"]` (`FolderEditor.tsx:46`, nur `ref`). Die Recherche will in `screens.mjs:185` genau darauf warten. (e) `editorTab('Allgemein')` vor `targetFolderText` (`:1907`) verbirgt Host/Port, die gleich danach gefüllt werden, und setzt das Gedächtnis. | run-app-Szenen rot. | Die vollständige Liste steht in §6.2 und ist bindend. |
| B6 | Fokusziele fehlen. `ConnectionFieldError('icon')` (`connection-form.ts:246`) hat kein Element `${prefix}-icon` und keine Meldung: Feldfehler werden nur am Feld gezeigt, `icon` hat keine Anzeige. `ConnectionFieldError('accessHosts')` (`:213`) hat kein Element `${prefix}-accessHosts`. | Nach dem Sprung in „Allgemein“ steht beim Symbolfehler nichts da. Fokus geht beim Zugangsfehler ins Leere. | Ziele nach §3.4: `icon` bekommt die id am ersten Symbolknopf und eine eigene Meldung, `accessHosts` fokussiert `${prefix}-add-host`. |

## 2. Korrekturen und Entscheidungen

### Korrekturen

- **K1 Löschknopf:** Er steht als **erstes Kind** in `.editor-action-bar`. Er erscheint nur bei `connection && !isNew && onDelete` (`!isNew` zusätzlich, defensiv). Im Ordner-Editor steht er immer.
- **K2 Feldlose Clusterfehler:** Fehler aus `validateCluster` (`ConnectionForm.tsx:111-112`) schalten auf den Tab `connection` und fokussieren nichts. Erreichbar sind nur Zugangshost-Fehler: Name und Pfad prüft `connectionFromFields` vorher.
- **K3 Verbindungstest:** `runTest` springt bei `ConnectionFieldError` genauso wie `submit` (Tab + Fokus).
- **K4 Leere Liste:** Kein Tab-Aufklapper, kein `detailsRef`, kein `requestAnimationFrame` mehr. Tab und Fokus laufen nur über State und Effekt (§3.4).
- **K5 Wellen:** Die Recherche hat 2 Wellen mit 4 Tasks. Neu sind 2 Wellen mit 5 Tasks. `ClusterOptionsForm` wird als eigene Task T2 in Welle 1 vorgezogen, damit T3 kleiner wird (§7).
- **K6 Doku:** Zusätzliche Stellen, die die Recherche nicht nennt: `handbuch.md:332, 627-631, 735`, `manual.md:318, 577-581, 684` und `SKILL.md:231, 254` (§6.4).
- **K7 Kommentar-Feld:** Das Feld bekommt `id={`${prefix}-comment`}`, damit jedes Textfeld in „Allgemein“ eine stabile id hat.
- **K8 Prüfung in 12b:** `hexInDetails` in `screens.mjs:2183` wird ersetzt durch `details: f.querySelectorAll('details').length`, Erwartung `0`.
- **K9 Neue Abnahme-Szene `editor-tabs`:** Sie prüft zusätzlich Gedächtnis, Rückfall und Löschdialog (§6.2, neuer Block).

### Entscheidungen

- **E1 (B1) Sprunghost im Tab „Verbindung“:** Host, Anmeldung und Sprunghost bestimmen gemeinsam, wie man das Ziel erreicht. Eine neue Verbindung über eine Bastion braucht so keinen Tabwechsel, und der Hinweistext („oben“) bleibt richtig. Kosten: Der Tab „Verbindung“ wird bei SSH etwas länger.
- **E2 Löschknopf-Text „Löschen…“ / „Delete…“:** So steht es in der Spec, gleich wie im Baum-Kontextmenü (`vault:tree.deleteItem`). Die Ellipse kündigt den Dialog an. Die Keys bleiben, nur die Werte ändern sich: `connection:form.delete` und `vault:folderEditor.deleteFolder`. Kosten: Der Knopf nennt das Objekt nicht; der Dialog nennt es (`deleteTitle`/`confirmTitle`).
- **E3 Tab-Gedächtnis:** Ein modulweiter Wert in `editor-tabs.ts`. Er wird geschrieben (1) bei Klick oder Taste des Nutzers und (2) beim Öffnen eines **neuen** Eintrags (Wert `connection`). Er wird **nicht** geschrieben beim Fehlersprung und nicht beim Rückfall eines bestehenden Eintrags. Grund für (2): Nach dem Speichern eines neuen Eintrags baut `App.tsx:1124` den Editor per `key` neu auf (aus `new-…` wird die id). Ohne (2) spränge der Editor auf einen alten gemerkten Tab, etwa „Weiterleitungen“ von einer früheren Verbindung. Kosten: Nach dem Anlegen öffnet der nächste bestehende Editor auf „Verbindung“, falls im neuen Formular kein Tab gewählt wurde.
- **E4 Fokus bei Weiterleitungen:** Bei Fehlern in Weiterleitungen bekommt das Port-Feld der **ersten** Weiterleitung den Fokus, wie heute (`ConnectionForm.tsx:122`). Die Meldung nennt die Nummer.
- **E5 Neuaufbau nach Sync:** Sync baut einen sauberen Editor neu auf (`App.tsx:776`). Er öffnet dann den gemerkten Tab, nicht unbedingt den gerade sichtbaren. Das wird akzeptiert; es betrifft nur den Fall Rückfall oder Fehlersprung ohne ungespeicherte Änderung.
- **E6 Ordner ohne Tabs:** Wie in Spec R1: keine Tab-Leiste und keine Panels.
- **E7 Kein Tab-Klick beim Lesen des Zielordners:** `targetFolderText()` in `screens.mjs:1860` liest per `eval`, das wirkt auch bei verborgenen Elementen. Dort wird kein Tab gewechselt (B5e).

## 3. Bindender Vertrag

### 3.1 `src/renderer/src/editor-tabs.ts` (neu, T1)

```ts
import type { ConnectionProtocol } from '../../shared/vault/types';
import type { ConnectionFields } from './connection-form';

export const EDITOR_TABS = ['connection', 'session', 'forwards', 'cluster', 'general'] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

/** Tabs the connection editor shows for this protocol, in EDITOR_TABS order. */
export function editorTabs(protocol: ConnectionProtocol): readonly EditorTab[];
//   ssh        → ['connection','session','forwards','general']
//   sftp       → ['connection','session','general']
//   kubernetes → ['connection','cluster','general']
//   rdp, powershell, cmd, bash, zsh, fish, aicli → ['connection','general']

/** Tab of every form field; null = above the tabs (name) or not editable (disabled). */
export const FIELD_TABS: { readonly [K in keyof ConnectionFields]: EditorTab | null };

export function tabOfField(field: keyof ConnectionFields): EditorTab | null; // = FIELD_TABS[field]

/** Tab to show for an error: the field's tab when the protocol offers it, else `current` (also for field undefined/name). */
export function errorTab(protocol: ConnectionProtocol, current: EditorTab, field: keyof ConnectionFields | undefined): EditorTab;

/** Element id to focus for a field error (see 3.4). */
export function focusTargetId(prefix: string, field: keyof ConnectionFields, forwards: readonly { id: string }[]): string;

/** Sets the remembered tab (module state, not saved). */
export function rememberEditorTab(tab: EditorTab): void;

/** creating: 'connection' and the memory is set to 'connection'. Else the remembered tab when editorTabs(protocol) has it, otherwise 'connection' (memory unchanged). */
export function initialEditorTab(protocol: ConnectionProtocol, creating: boolean): EditorTab;
```

Der Startwert des Gedächtnisses ist `'connection'`. Es gibt keinen Reset-Export; Tests setzen den Wert mit `rememberEditorTab`.

`FIELD_TABS` (alle 38 Keys von `ConnectionFields`, exakt):

| Tab | Felder |
|---|---|
| `null` | `name`, `disabled` |
| `connection` | `host`, `port`, `username`, `method`, `password`, `keyPath`, `passphrase`, `domain`, `clipboard`, `workingDirectory`, `tool`, `command`, `jumpHost`, `accessHosts`, `kubeconfigSource`, `kubeconfigPath`, `kubeconfigText`, `execConsent`, `context` |
| `session` | `containerSudo`, `loginSudo`, `loginCommands`, `idleMinutes`, `keepaliveSeconds`, `keepaliveCount`, `connectSeconds` |
| `forwards` | `forwards` |
| `cluster` | `namespace`, `production`, `readOnly`, `argoUrl`, `harborUrl` |
| `general` | `comment`, `tags`, `color`, `icon` |

Der Zielordner (`parentId`) ist kein Feld und liegt in „Allgemein“.

### 3.2 Feldzuordnung je Protokoll und Tab (Reihenfolge exakt)

Über den Tabs stehen immer: `h2` (unverändert) und das Feld **Name** (`textField(…name)`, id `${p}-name`). Darunter folgen die Tab-Leiste, dann die Panels in der Reihenfolge von `EDITOR_TABS`. Danach kommen außerhalb der Panels der feldlose Fehler (`error && !error.field`), dann `.connection-test`, dann `.editor-action-bar`. `p` = `useId()`-Präfix.

| Protokoll | Verbindung | Sitzung | Weiterleitungen | Cluster | Allgemein |
|---|---|---|---|---|---|
| ssh | Host+Port (`.editor-host-row`); Benutzer+Methode (`.editor-auth-row`); Passwort (`sshPassword`) **oder** Schlüsselpfad+Passphrase; Sprunghost-Select (`${p}-jumpHost`) + `jump.hint` + Fehler | Container-Befehle mit sudo; Nach dem Anmelden root werden; Startbefehle (`${p}-loginCommands`) + Hinweis + Fehler; Zeile Leerlauf+Verbindungs-Timeout; Zeile Keepalive+Fehlversuche; `timeouts.hint` | `ForwardsEditor` + Listenfehler (`${p}-forwards-error`) | – | s. u. |
| sftp | Host+Port; `sftp.hint`; Benutzer+Methode; Passwort (`sftpPassword`) oder Schlüssel+Passphrase; Sprunghost + Hinweis + Fehler | die zwei Timeout-Zeilen + `timeouts.hint` | – | – | s. u. |
| rdp | Host+Port; Benutzer+Domäne; `rdp.hint`; RDP-Passwort; Zwischenablage | – | – | – | s. u. |
| powershell, cmd, bash, zsh, fish | Startordner (`${p}-workingDirectory`) + `shell.hint` | – | – | – | s. u. |
| aicli | Werkzeug-Select; Befehl (`custom`) oder Preset-Hinweis; Projektordner + `aicli.folderHint` | – | – | – | s. u. |
| kubernetes | `<ClusterForm>`: Zugangsmodus, Zugangshosts bzw. Kubeconfig-Quelle, Context + „Contexts lesen“ + Login-Programm-Zustimmung | – | – | `<ClusterOptionsForm>`: Namespace, Produktion + Hinweis, Nur lesen + Hinweis, Weboberflächen (Argo CD, Harbor) | s. u. |

**Allgemein (alle Protokolle, in dieser Reihenfolge):**
1. Fieldset `Symbol und Farbe` (unverändert) mit Farbfehler und neu dem Symbolfehler.
2. Zielordner-Select (Option `connection:form.details.vaultRoot`).
3. Kommentar-Textarea (neu `id={`${p}-comment`}`).
4. Tags (`textField`).

Die Reihenfolge in den Tabs „Verbindung“ und „Sitzung“ entspricht der heutigen Reihenfolge in `ConnectionForm.tsx:171-256`. Nur die Blöcke wechseln den Ort. Neue Felder, Hinweise oder Texte kommen nicht hinzu, ausgenommen die Symbolfehler-Meldung.

### 3.3 IDs, ARIA, Tastatur, Markup

- Tab-Leiste: `<div role="tablist" className="editor-tabs" aria-label={t('connection:form.tabs.label')} ref={tabsRef} onKeyDown={onTabKeyDown}>`.
- Tab: `<button type="button" role="tab" className="editor-tab" id={`${p}-tab-${id}`} aria-selected={id === tab} aria-controls={`${p}-panel-${id}`} tabIndex={id === tab ? 0 : -1} onClick={() => selectTab(id)}>{t(TAB_LABEL_KEYS[id])}</button>`. Der Tab wird nicht über `busy` gesperrt.
- Panel: Es wird nur für Tabs aus `editorTabs(protocol)` gerendert, **alle** gleichzeitig: `<div role="tabpanel" className="editor-tab-panel" id={`${p}-panel-${id}`} aria-labelledby={`${p}-tab-${id}`} hidden={id !== tab}>`. Die globale Regel `[hidden] { display: none !important; }` (`styles.css:8`) blendet aus. Panel-CSS setzt `display: flex`, das wird dadurch überstimmt.
- `onTabKeyDown`: wie `TreeActionsDialog.tsx:102-109`. Ziel ist nur `role="tab"`. `nextTabIndex(event.key, offered.indexOf(tab), offered.length)`, dann `preventDefault`, `selectTab(offered[next])` und Fokus auf `tabsRef.current.querySelectorAll('[role="tab"]')[next]`.
- `selectTab(next)` = `setTab(next); rememberEditorTab(next);` (nur für Nutzeraktionen).
- `TAB_LABEL_KEYS` in `ConnectionForm.tsx`: `{ connection: 'connection:form.tabs.connection', session: 'connection:form.tabs.session', forwards: 'connection:form.tabs.forwards', cluster: 'connection:form.tabs.cluster', general: 'connection:form.tabs.general' } as const satisfies Record<EditorTab, string>`.
- Kein Autofokus beim Öffnen. Enter im Formular speichert aus jedem Tab.
- Löschknopf: `<button className="danger-button" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('connection:form.delete')}</button>`. Er ist das erste Kind von `.editor-action-bar`, nur bei `connection && !isNew && onDelete`. Das alte `<details className="editor-details editor-management">` (`:276-279`) und `<details className="editor-details">` (`:227-258`) entfallen ersatzlos.

### 3.4 Fehler → Tab → Fokus

State in `ConnectionForm`:

```ts
const creating = !connection || isNew;
const offered = editorTabs(protocol);
const [tab, setTab] = useState<EditorTab>(() => initialEditorTab(protocol, creating));
const [focusTarget, setFocusTarget] = useState<string | null>(null);
useEffect(() => {
  if (!focusTarget) return;
  document.getElementById(focusTarget)?.focus();
  setFocusTarget(null);
}, [focusTarget]);
function showFieldError(field: keyof ConnectionFields): void {
  setTab(current => errorTab(protocol, current, field));   // no rememberEditorTab
  setFocusTarget(focusTargetId(prefix, field, fields.forwards));
}
```

- `submit` im catch: `setError(...)` wie heute, dann `if (field) showFieldError(field)`.
- Zugangshost-Problem (`clusterProblem`): `setError({ message }); setTab('connection'); return;` – ohne Fokus.
- `runTest` im catch: `setError(...)` wie heute, dann `if (field) showFieldError(field)`.
- `saveFailed` (allgemeiner Fehler) und `pickKeyFailed`: kein Tabwechsel.

`focusTargetId(p, field, forwards)`:
- `forwards` → `${p}-forward-${forwards[0].id}-listenPort`, bei leerer Liste `${p}-forwards-error`.
- `accessHosts` → `${p}-add-host`.
- alle anderen → `${p}-${field}`.

Alle `ConnectionFieldError`-Felder, die vorkommen können:

| Feld | Wirft (Datei:Zeile) | Protokolle | Tab | Fokus-Element (muss existieren) |
|---|---|---|---|---|
| `name` | connection-form.ts:168 | alle | – (bleibt) | `${p}-name` |
| `host` | :133 | ssh, sftp, rdp | connection | `${p}-host` |
| `port` | :134, :136 | ssh, sftp, rdp | connection | `${p}-port` |
| `keyPath` | :180 | ssh, sftp | connection | `${p}-keyPath` |
| `domain` | :200 | rdp | connection | `${p}-domain` |
| `command` | :206, :207 | aicli | connection | `${p}-command` |
| `jumpHost` | :295-300 (`validateJumpHost`, nur `submit`) | ssh, sftp | connection | `${p}-jumpHost` |
| `accessHosts` | :213 | kubernetes | connection | `${p}-add-host` (bei `disabled` wirkungslos, die Meldung steht im Fieldset) |
| `kubeconfigPath` | :218, :221, :222 | kubernetes | connection | `${p}-kubeconfigPath` |
| `kubeconfigText` | :225, :226 | kubernetes | connection | `${p}-kubeconfigText` (nur gerendert, wenn leer oder „Ersetzen“) |
| `idleMinutes`, `keepaliveSeconds`, `keepaliveCount`, `connectSeconds` | :188 | ssh, sftp | session | `${p}-<feld>` |
| `loginCommands` | :146, :147, :150 | ssh | session | `${p}-loginCommands` |
| `forwards` | :164 | ssh | forwards | erste `…-listenPort` |
| `namespace` | :230 | kubernetes | cluster | `${p}-namespace` |
| `argoUrl`, `harborUrl` | :236 | kubernetes | cluster | `${p}-argoUrl` / `${p}-harborUrl` |
| `color` | :245 | alle | general | `${p}-color` |
| `icon` | :246 | alle | general | `${p}-icon` (**neu**: id am ersten Knopf von `CONNECTION_ICONS`) |

Feldlose Clusterfehler (`validateCluster`, cluster-form.ts:56-69):

| Meldung | Tab | Fokus |
|---|---|---|
| `noAccess` (:58) | connection | – (fängt vorher `accessHosts` ab) |
| `accessGone`, `accessNotSsh`, `accessDisabled` (:62-64) | connection | – |
| `nameMissing` (:66) | (unerreichbar, `name` greift vorher) | – |
| Kubeconfig-Pfad (:67) | (unerreichbar, `kubeconfigPath` greift vorher) | – |

**Neu: Anzeige des Symbolfehlers** im Fieldset `connection-appearance`, direkt nach dem Farbfehler: `{error?.field === 'icon' && <p className="field-error" id={`${p}-icon-error`} role="alert">{error.message}</p>}`.

### 3.5 `ClusterOptionsForm.tsx` (neu, T2) und `ClusterForm.tsx` (T3)

```ts
interface ClusterOptionsFormProps {
  idPrefix: string;
  fields: ConnectionFields;
  busy: boolean;
  error: { field?: keyof ConnectionFields; message: string } | null;
  onChange: (patch: Partial<ConnectionFields>) => void;
}
export function ClusterOptionsForm(props: ClusterOptionsFormProps): JSX.Element // Fragment, stateless
```

- Reihenfolge: Namespace (Markup wie `ClusterForm.tsx:200-207`), Produktion + `productionHint`, Nur lesen + `readOnlyHint`, Fieldset Weboberflächen (wie `:209-220`).
- `LINK_FIELDS` und der Helfer `fieldError` ziehen mit um.
- Nur bestehende Keys (`connection:cluster.*`).
- T3 entfernt in `ClusterForm.tsx` die Zeilen `:200-227` und `LINK_FIELDS`. Der Kommentar wird zu `/** Access, kubeconfig source and context; namespace, protection switches and links are in ClusterOptionsForm. */`. Der Probe-State bleibt unverändert.

### 3.6 CSS (`editor-ui.css`, T1)

Neu, nur Tokens:
```css
.compact-editor .editor-tabs { display: flex; flex-wrap: wrap; gap: var(--space-4); margin: 0; }
.compact-editor .editor-tab { min-height: var(--control-sm); height: var(--control-sm); padding: 0 var(--space-10); border-radius: var(--radius-sm); color: var(--color-text-muted); font-size: var(--fs-md); }
.compact-editor .editor-tab[aria-selected='true'] { background: var(--color-bg-hover); border-color: var(--color-border-strong); color: var(--color-accent); }
.compact-editor .editor-tab-panel { display: flex; flex-direction: column; gap: var(--space-12); min-width: 0; }
.compact-editor .editor-action-bar .danger-button { margin-right: auto; }
```
Zu löschen: `editor-ui.css:22-26` (`.editor-details`, `summary` ×3, `.editor-details-content`) und `:34-36` (`.editor-management*`). Keine Transition und keine Bewegung.

### 3.7 `FolderEditor.tsx` (T4)

- `<details …editor-management>` (`:61-65`) entfällt.
- Danger-Knopf `t('vault:folderEditor.deleteFolder')` als erstes Kind von `.editor-action-bar`, immer sichtbar, `type="button"`, `disabled={busy}`.
- Keine Tab-Leiste. `DeleteNodeDialog`-Aufruf und Props bleiben unverändert.

## 4. i18n (je Locale-Datei genau eine Task; de-DE und en-US derselben Namespace-Datei immer in derselben Task)

| Datei(en) | Task | Neu | Geändert | Entfernt |
|---|---|---|---|---|
| `connection.json` de/en | T3 | `form.tabs.label` „Abschnitte der Verbindung“ / "Connection sections"; `form.tabs.connection` „Verbindung“ / "Connection"; `form.tabs.session` „Sitzung“ / "Session"; `form.tabs.forwards` „Weiterleitungen“ / "Forwards"; `form.tabs.cluster` „Cluster“ / "Cluster"; `form.tabs.general` „Allgemein“ / "General" | `form.delete`: „Löschen…“ / "Delete…" | `form.details.summary`, `form.manage` (bleibt: `form.details.vaultRoot`) |
| `app.json` de/en | T3 | – | `settings.timeouts.hint`: Schluss „… Einzelne Verbindungen können im Tab „Sitzung“ abweichen.“ / "… Single connections can differ in the “Session” tab." (Rest wörtlich unverändert) | – |
| `vault.json` de/en | T4 | – | `folderEditor.deleteFolder`: „Löschen…“ / "Delete…" | `folderEditor.manage`, `folderEditor.manageHint` |

Für „…“ immer das Zeichen U+2026, nie „...“, im Englischen ohne Leerzeichen davor (Katalogtest f).

## 5. Tests (bindend)

**T1 `editor-tabs.test.ts`:**
- `editorTabs` für alle 10 Protokolle (exakte Arrays).
- `FIELD_TABS` hat genau die Keys aus §3.1. Zur Laufzeit: Vergleich mit `Object.keys(fieldsFromConnection('ssh'))` (import aus `./connection-form`).
- Für jedes Paar (Protokoll, Feld) aus der Tabelle in §3.4 gilt `editorTabs(p).includes(tabOfField(f))`, außer `name`.
- `errorTab`: `('rdp','connection','loginCommands')` → `'connection'`; `('ssh','general','port')` → `'connection'`; `('ssh','session', undefined)` → `'session'`.
- `focusTargetId`: `forwards` mit `[{id:'a'}]` → `p-forward-a-listenPort`, mit leerer Liste → `p-forwards-error`; `accessHosts` → `p-add-host`; `keepaliveSeconds` → `p-keepaliveSeconds`.
- Gedächtnis:
  - `remember('forwards')`, dann `initial('ssh',false)` → forwards;
  - `initial('sftp',false)` → connection, und danach ist `initial('ssh',false)` weiter forwards (Rückfall schreibt nicht);
  - `initial('ssh',true)` → connection, und danach ist `initial('ssh',false)` → connection (neuer Eintrag schreibt).

**T2 `ClusterOptionsForm.test.ts`** (SSR, `// @vitest-environment node`, wie `ConnectionForm.test.ts`):
- Reihenfolge im Markup: `-namespace` < Checkbox „Produktion“ (`connection:cluster.production`) < „Nur lesen“ < `-argoUrl` < `-harborUrl`.
- Mit `error={field:'namespace'}`: `aria-invalid="true"` und `id="…-namespace-error"`.
- Kein `-context` und kein `kubeconfig` im Markup.

**T3 `ConnectionForm.test.ts`** (bestehende 3 Tests bleiben; `beforeEach(() => rememberEditorTab('connection'))`):
- Anzahl `role="tab"`: ssh 4, sftp 3, kubernetes 3, rdp/powershell/aicli je 2. Beschriftungen in Reihenfolge, z. B. ssh „Verbindung, Sitzung, Weiterleitungen, Allgemein“.
- Jeder Tab hat `type="button"`. Nur der erste hat `aria-selected="true"` und `tabindex="0"`, die anderen `tabindex="-1"`. Tablist mit `aria-label="Abschnitte der Verbindung"`.
- Panels: Anzahl gleich der Tabs. Nur das erste ohne `hidden`, die übrigen mit `hidden=""`. `aria-labelledby`/`aria-controls` passen paarweise.
- Kein `<details` im Markup. Das Name-Feld (`-name"`) steht vor `role="tablist"`.
- Panelinhalt: Markup an `role="tabpanel"` aufteilen; Segment i ist Panel i. ssh:
  - Panel 1 enthält `-host"`, `-username"`, `-jumpHost"`;
  - Panel 2 enthält `-loginCommands"`, `-keepaliveSeconds"`;
  - Panel 3 enthält „Weiterleitung hinzufügen“;
  - Panel 4 enthält `type="color"`, „Zielordner“, `-comment"`, `-tags"`.

  kubernetes:
  - Panel 1 enthält `-context"`;
  - Panel 2 enthält `-namespace"`, `-argoUrl"`.
- `id="…-icon"` steht genau einmal im Markup.
- Löschknopf:
  - mit `connection` + `onDelete`: „Löschen…“ steht im Markup vor „Abbrechen“ und hat `class="danger-button"`;
  - ohne `onDelete` und mit `isNew: true` fehlt er.

**T4 `FolderEditor.test.ts`** (neu, SSR):
- Kein `<details`, kein `role="tablist"`.
- „Löschen…“ (`danger-button`) steht vor „Abbrechen“ (mit `onCancel`).
- Kein „Unterordner“ im Markup.

## 6. Doku, Version, run-app (T5)

### 6.1 Version

`npm run version:minor` (→ 0.40.0, ändert `package.json` und `package-lock.json`) zusammen mit beiden CHANGELOGs in **einem** Commit dieser Task.

### 6.2 run-app (bindend, ersetzt Recherche 5.1)

Helfer (in `screens.mjs` neben `settingsTab`, in `demo-setup.mjs` neben `formField`, in `sync-keep-sessions-scene.mjs` neben `openEditor` mit `side`-Parameter):
```js
// The connection editor has tabs and remembers the last one: steps pick their tab explicitly.
async function editorTab(label) {
  await click(`section.node-editor [role="tab"]:text-is(${JSON.stringify(label)})`);
  await waitFor(`Editor-Tab ${label}`, `[...document.querySelectorAll('section.node-editor [role="tab"]')].some(t => t.textContent.trim() === ${JSON.stringify(label)} && t.getAttribute('aria-selected') === 'true')`);
}
```
In `demo-setup.mjs` gibt `waitFor` einen booleschen Wert zurück. Bei `false` → `throw new Error('Editor-Tab nicht aktiv: ' + label)`.

| Datei:Zeile | Änderung |
|---|---|
| demo-setup.mjs:70-71 | `details`-Eval löschen. `formField('Sprunghost', …)` bleibt (Tab Verbindung). Vor dem ersten `click('button:has-text("Weiterleitung hinzufügen")')` steht `await editorTab('Weiterleitungen')`. |
| demo-setup.mjs:87-90 | Im `extra` von ops-01 zuerst `await editorTab('Sitzung')`, dann Klick auf die Checkbox und `fill` der Startbefehle. |
| demo-setup.mjs:93-125 | unverändert (neue Einträge starten auf „Verbindung“, Name steht über den Tabs) |
| screens.mjs:185-187 | `waitFor(…, "document.querySelector('section.node-editor .editor-action-bar .danger-button')")`, dann `click('section.node-editor .editor-action-bar .danger-button')`. Die Summary-Klicks entfallen. |
| screens.mjs:513-518 (kube-direct) | Nach `waitFor('Formular direkt', …)` folgt `await editorTab('Verbindung')`, vor dem Shot. |
| screens.mjs:753-759 (kube-links restore) | Nach dem `if`-Block (Formular sicher offen) folgt `await editorTab('Cluster')`, vor den `fill`. |
| screens.mjs:771 (kube-links) | Nach `waitFor('Formular', …)` folgt `await editorTab('Cluster')`, vor dem Lesen und Füllen. |
| screens.mjs:1077-1088 (jump-form) | Kommentar anpassen. `waitFor('Formular', "document.querySelector('section.node-editor [role=tablist]')")`, dann `editorTab('Verbindung')`. Die `details`-Zeilen entfallen. `scrollIntoView` auf Sprunghost bleibt, dann Shot `jump-form`. Danach `editorTab('Weiterleitungen')`, `pause(300)`, Shot `forwards-form`. |
| screens.mjs:1860/1907/2057 | **keine** Änderung (E7) |
| screens.mjs:2178-2185 (12b) | Nach `waitFor('Verbindungseditor …')` folgt `editorTab('Allgemein')`. `hexInDetails` wird ersetzt durch `details: f.querySelectorAll('details').length`, Bedingung `color.details !== 0`, Erwartungstext „…, kein `details`“. |
| sync-keep-sessions-scene.mjs:198-203 | `openEditor` ruft nach dem `waitFor` `await editorTab(side, 'Verbindung')` auf. |
| sync-keep-sessions-scene.mjs:290 | Vor `labelled(B, 'Kommentar', …)` steht `await editorTab(B, 'Allgemein')`. |
| sync-keep-sessions-scene.mjs:298-300 | Warten auf `has('section.node-editor .editor-action-bar .danger-button')`, dann Klick darauf. Die Summary-Klicks entfallen. |

**Neuer Block `'editor-tabs'`** (in `blocks` direkt nach `'jump-form'`; Shots `editor-tabs.png`, `editor-tabs-error.png`; speichert nichts):
1. `rclick` web-01 → `menuItem('Bearbeiten')` → warten auf `section.node-editor [role=tablist]` → `editorTab('Verbindung')`.
   - Prüfen: Tab-Texte genau `['Verbindung','Sitzung','Weiterleitungen','Allgemein']`, 0 × `section.node-editor details`.
   - Prüfen: Das erste Element-Kind von `section.node-editor .editor-action-bar` ist `button.danger-button` mit Text „Löschen…“ und `offsetParent` ≠ null.
   - Shot `editor-tabs`.
2. Tastatur: Fokus per `eval` auf den aktiven Tab. `ArrowRight` → „Sitzung“ aktiv und `document.activeElement` ist dieser Tab. `ArrowLeft` → „Verbindung“, `End` → „Allgemein“, `Home` → „Verbindung“.
3. `editorTab('Sitzung')`, `fill('input[id$="-keepaliveSeconds"]','abc')`, `editorTab('Verbindung')`. Per `eval` prüfen, dass der Wert noch `abc` ist. `click('button[type=submit]:has-text("Verbindung speichern")')`.
   - Warten: „Sitzung“ ist `aria-selected`, `document.activeElement.id` endet auf `-keepaliveSeconds`, `[id$="-keepaliveSeconds-error"]` ist vorhanden. `pause(300)`, Shot `editor-tabs-error`.
4. `fill('input[id$="-keepaliveSeconds"]','')`. Warten, bis `button[type=submit].busy-button` `disabled` ist (nicht dirty).
5. Klick auf `.editor-action-bar .danger-button`. Warten auf `dialog.compact-confirm[open]` mit „web-01“. Klick `dialog.compact-confirm[open] .secondary-button`. Warten, bis der Dialog zu ist und web-01 noch im Baum steht.
6. Gedächtnis:
   - `editorTab('Weiterleitungen')`, dann Abbrechen;
   - app-intern bearbeiten → „Weiterleitungen“ aktiv;
   - files-01 bearbeiten → Tabs `['Verbindung','Sitzung','Allgemein']`, „Verbindung“ aktiv;
   - jeweils mit Abbrechen schließen.
7. Wenn prod-k8s im Baum steht (sonst `console.log` und überspringen):
   - bearbeiten → Tabs `['Verbindung','Cluster','Allgemein']`, „Verbindung“ aktiv (Rückfall), `input[id$="-context"]` hat `offsetParent`;
   - `editorTab('Cluster')` → `input[id$="-namespace"]` und `input[id$="-argoUrl"]` haben `offsetParent`;
   - Abbrechen.
8. Wenn der Ordner Staging steht (sonst überspringen): `rclick` → `menuItem('Bearbeiten')` → warten auf `.editor-action-bar .danger-button`.
   - Prüfen: kein `section.node-editor [role=tablist]`, keine `details`, Löschknopf ist das erste Kind und heißt „Löschen…“.
   - Klick `button.secondary-button:has-text("Abbrechen")`.
9. Am Ende `editorTab` nicht zurücksetzen. Folgende Blöcke wählen ihren Tab selbst.

Danach Pflicht-CSP-Prüfung nach SKILL.md:39 (0 Meldungen).

### 6.3 CHANGELOG (Punkte wörtlich, Datum 2026-12-15)

`CHANGELOG.md`:
```
## [0.40.0] – 2026-12-15

- Neu: Der Editor für Verbindungen und Cluster ist in Tabs gegliedert: Verbindung, Sitzung, Weiterleitungen, Cluster und Allgemein, je Typ nur die passenden. Der Name steht über den Tabs, Pfeiltasten, Pos1 und Ende wechseln den Tab, und ein Fehler beim Speichern oder Testen springt zum Feld im passenden Tab.
- Neu: „Löschen…“ steht im Verbindungs- und im Ordner-Editor direkt links in der Leiste. Die Aufklapper „Weitere Angaben“, „Verbindung verwalten“ und „Ordner verwalten“ sind entfallen.
```
`CHANGELOG.en.md`:
```
## [0.40.0] – 2026-12-15

- New: The editor for connections and clusters is organized in tabs: Connection, Session, Forwards, Cluster and General, each type showing only the ones it needs. The name stays above the tabs, the arrow keys, Home and End switch tabs, and an error on save or test jumps to the field in its tab.
- New: “Delete…” sits directly at the left of the bar in the connection and folder editor. The collapsible sections “More options”, “Manage connection” and “Manage folder” are gone.
```

### 6.4 Handbuch, Manual, SKILL.md

- `handbuch.md:46-48`: Der Satz „Kommentar, Tags und Zielordner stehen unter `Weitere Angaben`“ wird zu: „Der Name steht oben, darunter gliedern Tabs den Editor: `Verbindung` (Host, Anmeldung, Sprunghost; bei Clustern Zugang und Context), bei SSH und SFTP `Sitzung` (sudo, Startbefehle, Zeitlimits), bei SSH `Weiterleitungen`, bei Clustern `Cluster` (Namespace, Produktion, Nur lesen, Weboberflächen) und zuletzt `Allgemein` (Symbol und Farbe, Zielordner, Kommentar, Tags). Pfeiltasten, Pos1 und Ende wechseln den Tab; ein Fehler beim Speichern oder Testen springt in den passenden Tab.“ Danach „Schlüsseldateien lassen sich auswählen.“
- `handbuch.md:54` anhängen: „Im Editor steht `Löschen…` links in der Leiste.“
- `:181` „Im Tab `Sitzung` einer SSH- oder SFTP-Verbindung …“
- `:332` „… im Formular (Tab `Sitzung`) festlegen …“
- `:377` „… im Tab `Verbindung` bei `Sprunghost` …“
- `:413` „Im Tab `Weiterleitungen` einer SSH-Verbindung …“
- `:627` „Im Einrichtungsformular (Tab `Cluster`) ist …“
- `:631` „Im Tab `Cluster` lassen sich unter „Weboberflächen (optional)“ …“
- `:735` „(`Bearbeiten` → Tab `Cluster` → „Weboberflächen (optional)“)“
- `manual.md`: dieselben Stellen sinngemäß englisch, mit Tab-Namen `Connection`/`Session`/`Forwards`/`Cluster`/`General` und Knopf “Delete…”. Stellen: `:47-49`, `:55`, `:179`, `:318`, `:361`, `:395`, `:577`, `:581`, `:684`.
- `SKILL.md`:
  - `:25` Blockliste um `editor-tabs` ergänzen;
  - `:25/:35` Shots `editor-tabs.png`, `editor-tabs-error.png`, `forwards-form.png` (jump-form erzeugt jetzt zwei);
  - `:181` „Formular, Tab „Verbindung“ mit Sprunghost (`jump-form.png`), Tab „Weiterleitungen“ (`forwards-form.png`)“;
  - `:231` „(Rechtsklick → „Bearbeiten“ → „Löschen…“ in der Leiste)“;
  - `:254` Hinweis „Adressen im Tab „Cluster““;
  - neuer Absatz zum Block `editor-tabs` (Schritte §6.2 kurz).
- Abschlussprüfung T5: `grep -rn -e "Weitere Angaben" -e "More options" -e "editor-management" -e "editor-details" -e "Ordner löschen" docs/handbuch.md docs/manual.md README.md .claude/skills/run-app/` ergibt 0 Treffer. Für `src/` gilt das erst nach Welle 2 (Prüfer). Alte CHANGELOG-Einträge (0.2x/0.3x) bleiben unverändert. README braucht keine Änderung (heute keine Treffer).

## 7. Wellen und Tasks (exklusive Dateien)

| Task | Welle | Dateien (exklusiv) | Inhalt |
|---|---|---|---|
| **T1** Tab-Modell + CSS | 1 | `src/renderer/src/editor-tabs.ts` (neu), `src/renderer/src/editor-tabs.test.ts` (neu), `src/renderer/src/components/editor-ui.css`, `docs/design-system.md` | §3.1, §3.6, Tests §5 T1. Design-Doku: `:264` „Einstellungs-Tab und Editor-Tab“, `:305` „Einstellungs-Tabs, Tabs im Dialog „Bedienung des Verbindungsbaums“ und Tabs im Verbindungseditor: Wechsel“ |
| **T2** ClusterOptionsForm | 1 | `src/renderer/src/components/ClusterOptionsForm.tsx` (neu), `src/renderer/src/components/ClusterOptionsForm.test.ts` (neu) | §3.5 (ohne ClusterForm-Änderung), Tests §5 T2 |
| **T5** Doku + Version + run-app | 1 | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json`, `.claude/skills/run-app/SKILL.md`, `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/demo-setup.mjs`, `.claude/skills/run-app/sync-keep-sessions-scene.mjs` | §6 komplett. run-app läuft erst nach Welle 2 (Prüfer). Selektoren sind hier festgelegt. |
| **T3** ConnectionForm | 2 (nach T1, T2) | `src/renderer/src/components/ConnectionForm.tsx`, `src/renderer/src/components/ClusterForm.tsx`, `src/renderer/src/components/ConnectionForm.test.ts`, `src/shared/locales/de-DE/connection.json`, `src/shared/locales/en-US/connection.json`, `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` | §3.2-3.5, §4 (connection, app), Tests §5 T3 |
| **T4** FolderEditor | 2 (nach T1) | `src/renderer/src/components/FolderEditor.tsx`, `src/renderer/src/components/FolderEditor.test.ts` (neu), `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` | §3.7, §4 (vault), Tests §5 T4 |

Nicht anfassen: `App.tsx`, `connection-form.ts`, `cluster-form.ts`, `ForwardsEditor.tsx`, `DeleteNodeDialog.tsx`, `tab-keys.ts`, `styles.css`, `tokens.css`, Main und Schema.

**Grün nach jeder Welle** (`npm run typecheck`, `npx vitest run`):
- Welle 1: `editor-tabs.ts` hat keine Keys. `ClusterOptionsForm` nutzt nur bestehende Keys und ist noch nirgends eingebunden. `ClusterForm` rendert unverändert, die Keys bleiben benutzt. `version.test` ist grün durch Version und beide CHANGELOGs zusammen. Die CSS-Löschung lässt `<details>` bis Welle 2 nur unformatiert; kein Test prüft das, der Zwischenstand wird nicht ausgeliefert.
- Welle 2: Keys und ihre Nutzer liegen jeweils in derselben Task. T3 entfernt `form.details.summary`/`form.manage` zusammen mit dem Markup, T4 `folderEditor.manage*` zusammen mit dem Markup.

**Nach Welle 2 (Prüfer):**
- `npm run typecheck`, `npx vitest run`.
- run-app: `demo-setup.mjs` (neuer Vault), dann `screens.mjs` mit den Blöcken `editor-tabs jump-form kube-direct kube-links tree-actions import`.
- Danach `/console` ohne CSP. Unter Linux zusätzlich `sync-keep-sessions-scene.mjs`.
- Danach Shots sichten: `editor-tabs`, `editor-tabs-error`, `jump-form`, `forwards-form`, `connection-color`, `cluster-links-form`, `kube-direct-form`.

## 8. Sicherheit (unverändert, geprüft)

- Keine Main-, IPC-, Schema- oder Bestätigungspfad-Änderung.
- Passwort- und Passphrase-Felder bleiben `type=password` mit `visibleSecret`. Sie stehen wie bisher im DOM des Editors, jetzt im verborgenen Panel statt im zugeklappten `<details>`.
- Kubeconfig-Text und Login-Programm-Zustimmung (`execConsent`) bleiben in `ClusterForm`. Die Zustimmung braucht weiter einen Klick, ein Tabwechsel setzt nichts.
- `afterLock`/Editor-Schließen und Dirty-Schutz bleiben unverändert (`App.tsx` wird nicht angefasst).
- Löschen geht weiter nur über `DeleteNodeDialog`.
