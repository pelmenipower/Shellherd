# Validierung: Nachtrag 1 zu „Workspaces übersichtlich machen“ (0.43.0)

Geprüft: `docs/superpowers/specs/2026-12-17-workspace-rework-followup.md` (Nachtrag) gegen den Code auf `claude/feature/workspace-rework` (HEAD `e29a2f0`, Version 0.43.0, PR #80 offen). Basis: `…-design.md`, `…-validation.md` (bindend), `…-review.md`. Projektregeln `CLAUDE.md`, `docs/design-system.md`.
Ausgangslage: `npm run typecheck` grün. `npx vitest run` grün (275 Dateien, 4623 Tests bestanden, 346 übersprungen).

**Urteil: ready after corrections.** 5 Blocker, 15 Korrekturen, 10 Rulings. Dieser Anhang ist **bindend**. Er geht dem Nachtrag und, wo er ihnen widerspricht, auch der Basis-Validierung vor (insbesondere ersetzt er dort Abschnitt 6 „Kompatibilität (R1 bestätigt)“ für das Feld `color`). Wo er schweigt, gilt der Nachtrag, danach die Basis-Validierung.

Die Version bleibt 0.43.0. Kein `npm run version:*`.

---

## 1. Befunde im Code (Belege)

- **Der Merge mischt Workspaces NICHT feldweise.** `vault-merge.ts:331-337` behandelt jeden Workspace als ein Ganzes: `pick(b, l, r, { scope: 'workspace', id })`. Ein bestehender Test hält das ausdrücklich fest: `vault-merge.test.ts:126-129` „handles workspace units atomically instead of splicing incompatible layouts“ (links `name='Left'`, rechts `name='Right'` → Konflikt `{ scope: 'workspace', id }`). Feldweise gemischt werden nur Knoten-Metadaten (`metadata = name, comment, tags, color, icon`, `:91`, `:318-321`). Die Annahme des Nachtrags („Der Merge mischt das Feld feldweise“) stimmt also nicht (Blocker B1).
- **Wirkung eines Workspace-Konflikts:** `vault-sync.ts:425` erlaubt „Lokal behalten“ nur für `scope === 'node' && field === 'configuration-or-move'`. Ein Konflikt `scope: 'workspace'` endet mit Status `conflict` und ist in der App nicht auflösbar. Ohne feldweises Mischen erzeugt „Farbe auf Gerät A setzen“ + „Workspace auf Gerät B speichern“ genau diesen Konflikt.
- **Wirkung auf Clients ≤ 0.42 (tatsächlich, wie 0.42/R3 korrigiert):**
  1. 0.42 kennt `Workspace.color` nicht. `WorkspaceSchema` (`schema.ts:233-244`) ist ein normales `z.object` und entfernt unbekannte Schlüssel. In `checkedVault` (`vault-merge.ts:137-144`) ist dann `raw ≠ normalized` → `'Unsupported or normalized sync fields'`. Beim Lesen über `validatePortableVault` wird daraus ein übersprungenes, nicht lesbares Objekt, kein Abbruch.
  2. Jede spätere Version stammt von einem Stand mit Farbe ab. Das 0.42-Gerät übernimmt deshalb nichts mehr, lädt aber seine eigenen Änderungen weiter hoch. Nach der nächsten Verdichtung durch ein neueres Gerät bricht es mit dem Fehler zur verschlüsselten Historie ab. Auf dem Server geht nichts verloren.
  3. Öffnet 0.42 die Vault-Datei lokal, geht `color` beim nächsten Speichern still verloren (Zod entfernt das Feld).
  4. Mit feldweisem Mischen (B1) übernehmen neue Geräte die vom 0.42-Gerät hochgeladenen Layout-Änderungen **ohne** Konflikt und behalten die Farbe (Basis ohne Farbe, 0.42-Seite ändert nur den Kern, neue Seite nur `color`).
- **Workspace-Objekte werden überall per Spread weitergereicht:** `storeWorkspace` (`App.tsx:674-684`, `...rest` aus `base`), `duplicateWorkspace` (`App.tsx:719-725`, `...rest` ohne `windows`), `removeNodeFromVault` (`mutations.ts:300-317`), `mergeLocalParts` (`local-parts.ts:82-86`), `splitDocument`/`materializeVault` (nur `windows`). `color` bleibt damit beim Speichern, Überschreiben, Duplizieren, Löschen einer Verbindung und beim Sync erhalten, **ohne** Codeänderung. Ein neuer Workspace (`storeWorkspace(undefined, …)`) hat keine Farbe.
- **Dirty-Vergleich** (`workspace-state.ts`, `sameWorkspaceViews`) vergleicht nur `layout`/`views`. Eine Farbänderung macht den aktiven Workspace nicht „geändert“. Das ist richtig so.
- **Inline-Farbe ist verboten:** `design-system.md:359` „Inline-`style` gibt es nur für berechnete Geometrie …, nie für Farbe.“ Ausnahmen stehen abschließend in `:365-369` (`ConnectionIcon.tsx`, `FolderIcon.tsx`, `AppearanceFields.tsx` …). `:363`: „Punkte sind Kreise aus `currentColor` oder einer Zustandsfarbe.“ Ein Workspace-Punkt in Nutzerfarbe braucht also einen eigenen Ausnahme-Eintrag (B2).
- **Ordnerfarbe als Vorbild:** `FolderNodeSchema.color` ist `z.string().optional()` ohne Regex (`schema.ts:193`). Der Renderer wendet nur `isHexColor` an (`appearance.ts:10`, `FolderIcon.tsx:33`, Ruling R10 von 0.42). Es gibt keinen Kontrastausgleich, die Farbe wird unverändert angewendet.
- **`AppearanceFields`** (`AppearanceFields.tsx`) ist ein `fieldset` mit Legende „Symbol und Farbe“ und Symbolknöpfen. Für Workspaces passt nur der Farbteil (Farbwähler, Wert, „Standardfarbe“). `onChange` am `input[type=color]` feuert in React bei **jedem** `input`-Ereignis. In Formularen mit „Speichern“ ist das egal, im Verwaltungsdialog mit Sofortaktionen nicht (B4).
- **Menüeintrag „Wechseln zu“** ist eine Flex-Zeile mit `justify-content: space-between` (`navigation-ui.css:44`, die Grid-Regel ist seit `b9ab138` entfernt, Kommentar `:54`). Ein zusätzliches Kind „Punkt“ würde als vierte Spalte verteilt (K3).
- **Verwaltungszeile:** `.workspace-manage-list li` (`navigation-ui.css:78`) ist ein Nachfahren-Selektor. Eine verschachtelte Liste `ul > li` mit Verbindungsnamen würde Rahmen, Grid und Padding erben. Der Test `WorkspaceManageDialog.test.ts` „disables all row buttons while busy“ schneidet bis zum ersten `</li>` und würde dann vor den Knöpfen enden, also leer und grundlos grün sein. Die run-app-Helfer (`screens.mjs:2481-2484`, `:2702`) nutzen `.workspace-manage-list li` (B3).
- **Gespeicherte Tabs:** `savedLayout` (`terminal-layout.ts:157-170`) speichert keinen Willkommens-Tab (`WELCOME_HOST = 'welcome'`), keine lokalen Container-Tabs (`LOCAL_CONTAINER_HOST = 'local-containers'`, `src/shared/containers.ts:7`) und keine Pod-Popouts. Container-Tabs eines SSH-Hosts tragen die Host-ID in `connectionIds` (Index in `containerTabs`), sie erscheinen also als Host-Verbindung.
- **„Gelöschte Verbindung“ ist im echten Vault praktisch unerreichbar:** Löschen einer Verbindung entfernt sie aus allen Workspace-Layouts, auch aus Fenstern (`mutations.ts:300-317`). Speichern weist Vaults mit unbekannten Verbindungs-IDs ab (`crypto.ts:329-335`, `core.vaultUnknownConnection`), Sync ebenso (`vault-merge.ts:109`). Der Fall ist also nur defensiv (Daten aus fremden Quellen), weder per Oberfläche noch per `saveCurrentVault`-Seed herstellbar (K6).
- **Demo-Vault** (`demo-setup.mjs:182-191`) hat mindestens 7 Verbindungen: `web-01`, `files-01`, `db-main`, `legacy-app`, `ops-01`, `mfa-01`, `app-intern` (dazu je nach Lauf `prod-k8s`, `lokal-k8s`).
- **CHANGELOG 0.43.0** sagt heute „Hinweis zum Sync: Keine Änderung am Vault-Format; Geräte mit Shellherd 0.42 bleiben kompatibel.“ (`CHANGELOG.md:14`, `CHANGELOG.en.md:14`). Mit Ä1 ist das falsch.
- **i18n:** `{{count}}` ohne `_one`/`_other` ist erlaubt und üblich (`app.json:203` `showAll`). Test (g) verbietet deutsche Literale im Code. Die Texte „Standard“ und „Standardfarbe“ kommen in `AppearanceFields` aus `connection:form.appearance.colorDefaultValue`/`defaultColor` und gelten neutral weiter.

---

## 2. Blocker (mit verbindlicher Korrektur)

### B1: Der Merge ist bei Workspaces atomar, nicht feldweise
- **Problem:** Der Nachtrag setzt feldweises Mischen voraus. Tatsächlich erzeugt jede gleichzeitige Änderung desselben Workspace auf zwei Geräten einen nicht auflösbaren Konflikt `scope: 'workspace'`. Mit Farbe wird das häufiger (Farbe hier, Speichern dort). Außerdem würden neue Geräte die Uploads eines 0.42-Geräts für eingefärbte Workspaces nicht konfliktfrei übernehmen.
- **Fix:** `color` wird in `mergePortableVaults` feldweise gemischt, alles andere am Workspace bleibt atomar (Vertrag 3.2). Der bestehende Test `:126-129` bleibt unverändert grün. Neue Tests belegen das Mischen.

### B2: Die Farbe darf nach Designsystem nicht inline gesetzt werden
- **Problem:** `design-system.md:359` verbietet Farbe in Inline-`style`. Ein farbiger Punkt geht ohne Ausnahme nicht.
- **Fix:** Genau **eine** Komponente `WorkspaceDot.tsx` setzt die Nutzerfarbe (nur gültiges `#RRGGBB`) als `style={{ color }}`. Der Punkt selbst ist `background: currentColor` (erfüllt `:363`). Die Ausnahme kommt in die Liste `design-system.md:365-369` (Text in 3.8). Keine andere Datei setzt die Workspace-Farbe inline.

### B3: Verschachtelte Liste bricht CSS, Test und run-app-Selektoren
- **Problem:** siehe Befund „Verwaltungszeile“.
- **Fix:**
  - `navigation-ui.css:78`: Selektor `.workspace-manage-list li` → `.workspace-manage-list > li` (Deklarationen unverändert).
  - `WorkspaceManageDialog.test.ts`, Test „disables all row buttons while busy“: Zeile wird `markup.slice(markup.indexOf('<li'), markup.indexOf('</div></li>'))`. Zusätzlich gilt `expect(row.match(/<button\b[^>]*>/g)?.length).toBeGreaterThanOrEqual(5)` (4 Aktionen + „Standardfarbe“). Die Prüfung `disabled=""` gilt für alle Knöpfe der Zeile außer `class="link-button workspace-manage-more"` (der kommt im Test-Fixture nicht vor, siehe K9).
  - `screens.mjs`: Jede Abfrage `${DLG} .workspace-manage-list li` wird zu `${DLG} .workspace-manage-list > li`.

### B4: Der Farbwähler würde bei jedem Zwischenwert speichern
- **Problem:** Der Verwaltungsdialog speichert sofort (kein „Speichern“-Knopf). React-`onChange` feuert je `input`-Ereignis. Jedes würde `persistVault` auslösen (Verschlüsseln, Schreiben, `busy` sperrt das Feld mitten in der Wahl).
- **Fix:** Der wiederverwendbare Farbteil `ColorField` (Vertrag 3.4) bekommt neben `onColor` (jede Eingabe, Entwurf) ein optionales `onCommit`, das am **nativen** `change`-Ereignis hängt (Farbwähler geschlossen mit neuem Wert) und beim Klick auf „Standardfarbe“. Der Dialog hält einen Entwurf je Zeile und speichert nur in `onCommit`.

### B5: Grün nach jeder Welle bei neuen Pflicht-Props
- **Problem:** `WorkspaceManageDialog` bekommt die Pflicht-Props `nodes` und `onSetColor`. Liegt die Aufrufstelle in `App.tsx` in einer anderen Task, bricht der Typecheck.
- **Fix:** Wellenplan in Abschnitt 6. `WorkspaceManageDialog.tsx`, sein Test, `App.tsx` und `vault.json` (beide) gehören derselben Task (T3). Die Keys entstehen in derselben Task wie ihr einziger Verwender.

---

## 3. Verbindlicher Vertrag

### 3.1 Datenmodell (T1)

`src/shared/vault/types.ts`, `interface Workspace`, direkt nach `comment?`:

```ts
  /** User colour of the workspace, #RRGGBB; absent = no colour. Decoration only, never a state. */
  color?: string;
```

`src/shared/vault/schema.ts`, `WorkspaceSchema`, direkt nach `comment`:

```ts
  color: z.string().optional(),   // like folders (0.42 R10): the renderer applies only isHexColor
```

- **Kein Regex im Schema** (Ruling RF3). Ein ungültiger Wert lässt den Vault lesbar, der Renderer zeigt dann keinen Punkt.
- Gespeichert wird `color` nur, wenn gesetzt. Zurücksetzen entfernt den Schlüssel, es gibt nie `color: ''` oder `color: undefined` im persistierten Objekt.
- Das Vault-Format bleibt Version 2.

### 3.2 Merge (T1): `src/main/sync-prototype/vault-merge.ts`

Die Schleife `:333-337` wird ersetzt durch (Semantik verbindlich, Formatierung frei):

```ts
const workspaceMetadata = ['color'] as const;   // module scope, next to `metadata`
const workspaceCore = (value: Json): Json => Object.fromEntries(Object.entries(object(value)).filter(([key]) => !(workspaceMetadata as readonly string[]).includes(key))) as ObjectValue;
…
for (const id of new Set(workspaces.flatMap(w => [...w.keys()]))) {
  const [b, l, r] = workspaces.map(w => w.get(id));
  if (!b && l && r) { conflicts.push({ scope: 'workspace', id, field: 'id-collision' }); continue; }
  if (!b || !l || !r) { const value = pick(b, l, r, { scope: 'workspace', id }); if (value !== undefined) ws.set(id, value); continue; }   // add/delete: unchanged
  const selected = pick(workspaceCore(b), workspaceCore(l), workspaceCore(r), { scope: 'workspace', id });   // layout/views/name/comment stay atomic
  if (selected === undefined) continue;
  const record = object(selected);
  for (const key of workspaceMetadata) {
    const value = pick(object(b)[key], object(l)[key], object(r)[key], { scope: 'workspace', id, field: key });
    if (value !== undefined) record[key] = value;
  }
  ws.set(id, record);
}
```

- Nur `color` wird feldweise gemischt. `name` und `comment` bleiben Teil des atomaren Kerns (Ruling RF1). Der Konflikt im Kern behält die Form `{ scope: 'workspace', id }` ohne `field`, der bestehende Test bleibt gültig.
- Hinzufügen/Löschen bleibt wie heute (Löschen hier, Farbe dort → Konflikt `{ scope: 'workspace', id }`).
- `VaultMergeConflict` bleibt unverändert (`field?: string` deckt `'color'` ab). `vault-sync.ts` bleibt unverändert: ein Farbkonflikt ist wie jeder Workspace-Konflikt nicht per „Lokal behalten“ lösbar.

**Pflicht-Tests (`vault-merge.test.ts`, neue `it`-Fälle, Helfer `fixture`/`merge`/`portable` wiederverwenden):**
1. Links `workspaces[0].color = '#60a5fa'`, rechts `workspaces[0].name = 'Renamed'` → `conflicts` `[]`, `materializeVault(result.portable!).vault!.workspaces[0]` hat `color '#60a5fa'` und `name 'Renamed'`.
2. Links `color '#60a5fa'`, rechts Layout geändert (z. B. `activeConnectionId` oder `connectionIds` umsortiert, gültig) → `conflicts` `[]`, beides im Ergebnis.
3. Beide setzen verschiedene Farben → `conflicts` enthält `{ scope: 'workspace', id, field: 'color' }`, `portable` `null`.
4. Basis mit Farbe, links entfernt (`delete`), rechts unverändert → Ergebnis ohne Schlüssel `color` (`not.toHaveProperty('color')`).
5. Links gelöscht (`workspaces = []`), rechts Farbe gesetzt → `conflicts` enthält `{ scope: 'workspace', id }`.
6. Rundreise: `materializeVault(portable(v), splitVaultForSync(v).local).vault` ist `toEqual(v)` mit `v.workspaces[0].color = '#60a5fa'`.
7. Ursache R1a: Ein Workspace mit unbekanntem Feld (`(v.workspaces[0] as Record<string, unknown>).badge = 'x'`, so sieht 0.42 `color`) lässt `portable(v)` und `validatePortableVault(...)` mit `/Unsupported/` scheitern.
8. Der bestehende Test `:126-129` bleibt **unverändert**.

**Pflicht-Tests (`schema.test.ts`):** `WorkspaceSchema` behält `color: '#60a5fa'`. Ohne `color` hat das Ergebnis keinen Schlüssel `color`. `VaultSchema.parse` eines Vaults mit eingefärbtem Workspace ist `toEqual` der Eingabe. `color: 'red'` parst (Renderer filtert, RF3).

### 3.3 Reiner Helfer: `src/shared/vault/workspace-connections.ts` (T2, neu, ohne `t()`, ohne Renderer-Import)

```ts
import type { VaultNode, Workspace } from './types';

/** How many names a manage row shows before "+ N more". */
export const WORKSPACE_CONNECTIONS_SHOWN = 6;

export interface WorkspaceConnection {
  id: string;
  /** null = no connection with this ID in the vault (deleted). */
  name: string | null;
}

/**
 * Connections of a saved workspace in tab order, each ID once:
 * views (or the single layout), then every window (its views or its layout);
 * inside a layout split.first before split.second, inside a pane connectionIds in order.
 * IDs that are no vault connection become name null, except the local special tabs
 * 'welcome' and LOCAL_CONTAINER_HOST, which are skipped.
 */
export function workspaceConnections(workspace: Pick<Workspace, 'layout' | 'views' | 'windows'>, nodes: readonly VaultNode[]): WorkspaceConnection[];
```

Regeln:
- Quelle der Layouts: `[...(workspace.views?.map(v => v.layout) ?? [workspace.layout]), ...(workspace.windows ?? []).flatMap(w => w.views?.map(v => v.layout) ?? [w.layout])]`. Fenster zählen mit (Ruling RF2, wie `workspaceSummary`).
- Auflösung über alle Knoten rekursiv (Ordner durchsuchen). Nur `type === 'connection'` zählt. Eine ID, die auf einen Ordner zeigt, gilt als fehlend.
- Eine ID, die eine Verbindung im Vault ist, wird **immer** angezeigt, auch wenn sie `'welcome'` heißt. Übersprungen werden `'welcome'` und `LOCAL_CONTAINER_HOST` (Import aus `../containers`) nur, wenn sie keine Verbindung sind. Das Literal `'welcome'` steht als lokale Konstante mit Kommentar „mirrors WELCOME_HOST in renderer/terminal-tabs.ts“.
- Deduplizierung nach ID (erstes Vorkommen zählt), auch für fehlende IDs. Zwei verschiedene fehlende IDs ergeben zwei Einträge.
- `name` ist der Knotenname unverändert (auch `''`).

**Pflicht-Tests (`workspace-connections.test.ts`, neu):**
1. Split mit `first` [a, b] und `second` [c] → a, b, c.
2. Zwei Views [a, b] / [b, c] → a, b, c (Dedupe, Reihenfolge des ersten Vorkommens). Mit `views` wird `layout` nicht zusätzlich gelesen.
3. Fenster: Hauptansicht [a], Fenster 1 mit `views` [[d]], Fenster 2 ohne `views` mit `layout` [e] → a, d, e.
4. Verbindung in verschachteltem Ordner wird aufgelöst.
5. Fehlende ID `gone` → `{ id: 'gone', name: null }`. Ordner-ID → `name: null`.
6. `'welcome'` und `'local-containers'` ohne gleichnamige Verbindung → übersprungen. Eine echte Verbindung mit `id: 'welcome'` → angezeigt.
7. Container-Tab eines Hosts (gleiche Host-ID zweimal in `connectionIds`) → Host einmal.
8. Leerer Pane → `[]`.
9. `WORKSPACE_CONNECTIONS_SHOWN === 6`.

### 3.4 Wiederverwendbarer Farbteil: `src/renderer/src/components/ColorField.tsx` (T2, neu)

```ts
import type { ReactNode } from 'react';

/** Start value of input[type=color] without a colour: the picker needs hex; equals --color-text-muted (dark). */
export const APPEARANCE_PICKER_FALLBACK = '#aeb3bc';

export interface ColorFieldProps {
  /** Ids: `${idPrefix}-color` (picker), `${idPrefix}-color-value` (value); `${idPrefix}-color-error` is only referenced when invalid. */
  idPrefix: string;
  /** '' = default colour. */
  color: string;
  busy: boolean;
  /** aria-label of the picker. */
  label: string;
  /** title of the picker. */
  title: string;
  /** The caller shows a colour error under `${idPrefix}-color-error`. */
  invalid?: boolean;
  /** Every pick (input event) and the reset button. */
  onColor: (color: string) => void;
  /** Picker closed with a new value (native change event) and the reset button; omit in forms with their own save. */
  onCommit?: (color: string) => void;
}

/** Picker, readable value and "Standardfarbe" as a fragment; the caller supplies the surrounding row. */
export function ColorField(props: ColorFieldProps): ReactNode;
```

- Rendert ein **Fragment** aus genau den drei Elementen, die heute in `AppearanceFields.tsx` stehen, Attribut für Attribut gleich: `input[type=color]` (Reihenfolge `type`, `id`, `aria-invalid`, `aria-describedby`, `aria-label`, `title`, `value`, `disabled`), `span.connection-color-value#…-color-value` (Wert oder `t('connection:form.appearance.colorDefaultValue')`) und `button.secondary-button` (`t('connection:form.appearance.defaultColor')`, `disabled={busy || !color}`).
- `aria-invalid={invalid || undefined}`, `aria-describedby` = `${idPrefix}-color-value` bzw. bei `invalid` `${idPrefix}-color-value ${idPrefix}-color-error`. `value` = `isHexColor(color) ? color : APPEARANCE_PICKER_FALLBACK` (Import `isHexColor` aus `shared/vault/appearance`).
- `onChange={event => onColor(event.target.value)}`.
- **Commit:** `ref` am Input; in `useEffect([])` ein nativer Listener `input.addEventListener('change', …)`, der `onCommitRef.current?.(input.value)` aufruft, mit `removeEventListener` im Cleanup. `onCommitRef` wird in einem `useEffect` ohne Abhängigkeitsliste auf das aktuelle `onCommit` gesetzt.
- Reset-Knopf: `onClick={() => { onColor(''); onCommit?.(''); }}`.
- **`AppearanceFields.tsx`** ersetzt seine drei Elemente durch `<ColorField idPrefix={idPrefix} color={color} busy={busy} label={labels.color} title={labels.colorTitle} invalid={error?.field === 'color'} onColor={onColor} />` und behält `export { APPEARANCE_PICKER_FALLBACK } from './ColorField';`. Das statische Markup von `AppearanceFields` bleibt **byte-gleich**. `AppearanceFields.test.ts`, `ConnectionForm.test.ts` und `FolderEditor.test.ts` bleiben **unverändert** grün.

**Pflicht-Tests (`ColorField.test.ts`, neu, `// @vitest-environment node`, `renderToStaticMarkup`):** ohne Farbe `value="#aeb3bc"`, Wert `>Standard</span>`, Reset `disabled`. Mit `#60a5fa` `value="#60a5fa"`, Wert `#60a5fa`, Reset aktiv. `color: 'red'` → `value="#aeb3bc"`, Wert `red`. `invalid` → `aria-invalid="true"` und `p-color-value p-color-error`. `busy` → Input und Reset `disabled`. `aria-label` und `title` aus den Props.

### 3.5 Farbpunkt: `src/renderer/src/components/WorkspaceDot.tsx` (T2, neu)

```tsx
import { isHexColor } from '../../../shared/vault/appearance';
import './navigation-ui.css';

/** Decorative workspace colour (design-system exception). Without a valid colour: an invisible placeholder keeps names aligned, or nothing when `reserve` is false. */
export function WorkspaceDot({ color, reserve = true }: { color?: string; reserve?: boolean }) {
  if (!isHexColor(color)) return reserve ? <span className="workspace-dot is-empty" aria-hidden="true" /> : null;
  return <span className="workspace-dot" aria-hidden="true" style={{ color }} />;
}
```

Markup (bindend, Tests prüfen es): `<span class="workspace-dot" aria-hidden="true" style="color:#60a5fa"></span>` bzw. `<span class="workspace-dot is-empty" aria-hidden="true"></span>`.

**Pflicht-Tests (`WorkspaceDot.test.ts`, neu):** gültige Farbe → `style="color:#60a5fa"`, kein `is-empty`. `undefined`, `''`, `'red'`, `'#60a5f'` → `is-empty` ohne `style`. `reserve={false}` ohne Farbe → `''`. Immer `aria-hidden="true"`.

**CSS (T2, `navigation-ui.css`, direkt vor `/* Manage dialog */`, nur Tokens):**

```css
/* Workspace colour: decoration in the user's colour (WorkspaceDot sets `color`); no colour keeps the space. */
.workspace-dot { display: inline-block; flex: 0 0 var(--size-dot); width: var(--size-dot); height: var(--size-dot); border-radius: 50%; background: currentColor; vertical-align: middle; }
.workspace-dot.is-empty { visibility: hidden; }
.workspace-menu-entry-name > .workspace-dot { margin-right: var(--space-6); }
```

**CSS (T2, `styles.css`, direkt nach `.welcome-list strong span { … }`, `:114`):**

```css
/* The colour dot sits before the name; the badge margin above does not apply to it. */
.welcome-list strong .workspace-dot { margin-left: 0; margin-right: var(--space-6); }
```

(Spezifität (0,2,1) schlägt `.welcome-list strong span` (0,1,2).)

### 3.6 Anzeige der Farbe (T4)

| Ort | Datei | Markup (bindend) |
|---|---|---|
| Umschalter (Titelleiste) | `WorkspaceControls.tsx:160-161` | Zwischen dem ersten `svg` und `span.workspace-current-name`: `{active && <WorkspaceDot color={active.color} reserve={false} />}`. Kein Platzhalter, „Kein Workspace“ bleibt unverändert. |
| Menü „Wechseln zu“ | `WorkspaceControls.tsx:189` | `<span className="workspace-menu-entry-name"><WorkspaceDot color={workspace.color} />{workspace.name}</span>`. Der Punkt steht **im** Namens-Span, nie als eigenes Flex-Kind (K3). |
| Willkommensseite | `WelcomePage.tsx:39` | `<strong><WorkspaceDot color={workspace.color} />{workspace.name}{badges…}</strong>` für „Zuletzt benutzt“ und „Alle Workspaces“. |
| Verwaltungsdialog | – | Kein Punkt. Die Farbzeile zeigt die Farbe (Ruling RF6). |

- Der Punkt ist `aria-hidden`. Zugängliche Namen, `title` und alle Texte bleiben unverändert.
- Kein Kontrastausgleich, kein Rand um den Punkt (wie Ordnerfarben, Ruling RF7).

**Pflicht-Tests:**
- `WorkspaceControls.test.ts`: Aktiver Workspace mit `color '#60a5fa'` → das `summary` enthält `style="color:#60a5fa"`. Aktiver ohne Farbe → das `summary` enthält kein `workspace-dot`. Liste mit `a` (`#60a5fa`) und `b` (ohne Farbe), aktiv keiner → genau ein `class="workspace-dot"` mit Style und genau ein `workspace-dot is-empty`, beide innerhalb von `workspace-menu-entry-name`. Bestehende Tests (a)–(h) bleiben unverändert grün.
- `WelcomePage.test.ts`: eingefärbter Workspace → `<strong><span class="workspace-dot" aria-hidden="true" style="color:#60a5fa"></span>`. Ohne Farbe → `<strong><span class="workspace-dot is-empty"`.

### 3.7 Verwaltungsdialog: Farbe und Verbindungen (T3)

**Props (Ergänzung zu Basis-Vertrag 3.7):**

```ts
  /** Vault nodes, to resolve connection names. */
  nodes: readonly VaultNode[];
  /** '' removes the colour; otherwise #rrggbb. */
  onSetColor: (id: string, color: string) => Promise<boolean>;
```

**Zeile (`li` der `ul.workspace-manage-list`), Reihenfolge der Kinder bindend:**

```
li
  div.workspace-manage-main
    span.workspace-manage-name | input (Umbenennen)  [+ p.field-error]
    small                                   ← workspaceSummary (unverändert, bleibt das ERSTE small der Zeile)
    ul.workspace-manage-connections#<id>-conn-<index>[aria-label=t('vault:workspaces.connectionsLabel', {name})]   (nur bei ≥ 1 Eintrag)
      li                      ← Name
      li.is-missing           ← t('vault:workspaces.deletedConnection')
    button.link-button.workspace-manage-more[type=button][aria-expanded][aria-controls=<id>-conn-<index>]   (nur bei > 6 Einträgen)
  div.workspace-manage-badges                (unverändert)
  div.workspace-manage-color
    ColorField idPrefix=`${id}-c${index}` label=t('vault:workspaces.colorLabel', {name}) title=t('vault:workspaces.colorTitle')
  div.workspace-manage-actions               (unverändert; enthält NIE Farbelemente)
```

- `index` ist die Position in `sorted`. `id` ist das bestehende `useId()`. Workspace-IDs kommen nie in DOM-IDs (Sync-Freitext).
- **Verbindungen:**
  - `const entries = workspaceConnections(workspace, nodes)`.
  - Eingeklappt (Start): `entries.slice(0, WORKSPACE_CONNECTIONS_SHOWN)`. Aufgeklappt: alle.
  - Der Knopf erscheint nur bei `entries.length > WORKSPACE_CONNECTIONS_SHOWN`. Text eingeklappt: `t('vault:workspaces.moreConnections', { count: entries.length - WORKSPACE_CONNECTIONS_SHOWN })`, aufgeklappt `t('vault:workspaces.showFewer')`. `aria-expanded` folgt dem Zustand, der Fokus bleibt auf dem Knopf.
  - Zustand: `const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())` (Workspace-IDs), umschalten je Zeile.
  - Der Knopf ist **nie** `disabled`, auch nicht bei `busy` (reine Anzeige, K9).
  - Namen sind reiner Text ohne Klick, ohne `title`, ohne Tooltip mit Hostdaten.
  - Bei 0 Einträgen gibt es weder `ul` noch Knopf (K15).
- **Farbe:**
  - Entwurf je Zeile: `const [drafts, setDrafts] = useState<Record<string, string>>({})`. Angezeigt wird `drafts[workspace.id] ?? workspace.color ?? ''`.
  - `onColor={value => setDrafts(d => ({ ...d, [workspace.id]: value }))}`.
  - `onCommit={value => { void commitColor(workspace, value); }}` mit
    ```ts
    const commitColor = async (workspace: Workspace, value: string) => {
      const clear = () => setDrafts(({ [workspace.id]: _drop, ...rest }) => rest);
      if (locked || value.toLowerCase() === (workspace.color ?? '').toLowerCase()) { clear(); return; }
      setPending(true); setRowError('');
      try { if (!await onSetColor(workspace.id, value)) setRowError(t('vault:workspaces.saveFailed')); }
      catch { setRowError(t('vault:workspaces.saveFailed')); }
      finally { setPending(false); clear(); }
    };
    ```
  - `busy={locked}`. Bei `busy` sind Farbwähler und „Standardfarbe“ gesperrt (bestehender Busy-Test, B3).
- `onCancel`, Umbenennen, Duplizieren, Löschen und Fuß bleiben wie im Basis-Vertrag.

**CSS (T3, `navigation-ui.css`, Block „Manage dialog“, nur Tokens):**
- `:78` Selektor auf `.workspace-manage-list > li` (B3).
- Neu:
```css
/* Connections of a saved workspace: plain text, no actions (no connecting from here). */
.workspace-manage-connections { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-10); margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); color: var(--color-text); }
.workspace-manage-connections li { min-width: 0; overflow-wrap: anywhere; }
.workspace-manage-connections .is-missing { color: var(--color-text-muted); font-style: italic; }
.workspace-manage-more { justify-self: start; font-size: var(--fs-sm); }
/* Colour row: picker, readable value, reset; separate from the action buttons. */
.workspace-manage-color { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: var(--space-8); align-items: center; }
.workspace-manage-color input[type='color'] { width: var(--control-lg); height: var(--control-sm); padding: var(--space-2); border-radius: var(--radius-md); cursor: pointer; }
```
- `.connection-color-value` (Schrift, Farbe) kommt global aus `editor-ui.css` und wird nicht dupliziert.

**App (`App.tsx`, T3):**

```ts
/** Sets ('#rrggbb') or removes ('') the colour; decoration only, the workspace never becomes dirty. */
async function setWorkspaceColor(id: string, color: string): Promise<boolean> {
  if (!vault || busy || lockedRef.current) return false;
  const existing = vault.workspaces.find(item => item.id === id);
  if (!existing || (color !== '' && !isHexColor(color))) return false;
  const next = color.toLowerCase();
  if ((existing.color ?? '').toLowerCase() === next) return true;
  const { color: _old, ...rest } = existing;
  return persistVault({ ...vault, workspaces: upsertWorkspace(vault.workspaces, next ? { ...rest, color: next } : rest) }, t('app:notices.workspaceNotSaved'));
}
```

- Aufrufstelle `App.tsx:1255-1256`: zusätzlich `nodes={vault.nodes} onSetColor={setWorkspaceColor}`. Import `isHexColor` aus `../../shared/vault/appearance`.
- `storeWorkspace`, `duplicateWorkspace`, `renameWorkspace` bleiben **unverändert** (sie übernehmen `color` über den Spread, Befund 1). Kein `notify` bei Farbänderung (eigene Aktion, wie Umbenennen).

**Pflicht-Tests (`WorkspaceManageDialog.test.ts`):** `base` bekommt `nodes: []` und `onSetColor: async () => true`.
1. Zeile mit `nodes` (a, b) und Layout [a, b] → `<ul class="workspace-manage-connections"` mit `<li>a</li><li>b</li>` und `aria-label="Verbindungen in „…“"`.
2. Layout mit 8 IDs, alle vorhanden → genau 6 `li` in der Verbindungsliste und Knopf `+ 2 weitere` mit `aria-expanded="false"`. Bei genau 6 IDs kein Knopf, bei 7 `+ 1 weitere`.
3. Fehlende ID → `<li class="is-missing">gelöschte Verbindung</li>`.
4. Farbzeile: `class="workspace-manage-color"` mit `<input type="color"`, `aria-label="Farbe von „dev“"`, `title="Workspace-Farbe wählen"`. Mit `color '#60a5fa'` → `value="#60a5fa"`, ohne → `value="#aeb3bc"` und `>Standard</span>`.
5. Zwei Zeilen → zwei verschiedene `id="…-color"`, keine enthält die Workspace-ID.
6. `.workspace-manage-actions` enthält kein `type="color"` (Slice bis `</div></li>`).
7. Busy-Test nach B3 angepasst.

### 3.8 Doku (T5, wörtlich)

**`CHANGELOG.md`, Abschnitt `## [0.43.0] – 2026-12-17`:** Den letzten Punkt („Hinweis zum Sync: Keine Änderung am Vault-Format; …“) **ersetzen** durch diese drei Punkte in dieser Reihenfolge:

```
- Neu: Workspaces haben eine eigene Farbe. Unter „Workspaces verwalten …“ wählst du sie je Workspace mit dem Farbwähler oder setzt sie mit „Standardfarbe“ zurück. Ein farbiger Punkt steht dann vor dem Namen im Umschalter, unter „Wechseln zu“ und auf der Willkommensseite. Duplizieren übernimmt die Farbe.
- Neu: Jede Zeile unter „Workspaces verwalten …“ zeigt die Verbindungen des Workspace in der Reihenfolge seiner Tabs, gelöschte als „gelöschte Verbindung“. Ab sieben Namen kürzt „+ N weitere“ die Liste; ein Klick klappt sie auf.
- Hinweis zum Sync: Sobald ein Workspace eine eigene Farbe hat, übernehmen Geräte mit Shellherd 0.42 oder älter keine neuen Stände mehr. Sie melden übersprungene, nicht lesbare Objekte und später einen Fehler zur verschlüsselten Historie. Bring alle Geräte auf 0.43.
```

**`CHANGELOG.en.md`, gleicher Abschnitt, gleiche Ersetzung:**

```
- New: Workspaces have their own color. Under “Manage workspaces…” you pick it per workspace with the color picker or reset it with “Default color”. A colored dot then appears before the name in the switcher, under “Switch to” and on the welcome page. Duplicating keeps the color.
- New: Every row under “Manage workspaces…” lists the workspace’s connections in the order of its tabs, deleted ones as “deleted connection”. From seven names on, “+ N more” shortens the list; a click expands it.
- Sync note: As soon as a workspace has its own color, devices running Shellherd 0.42 or older no longer take over new states. They report skipped, unreadable objects and later an error about the encrypted history. Update all devices to 0.43.
```

Beide Dateien haben danach je 8 Punkte (Parität `version.test.ts`). Keine Backticks in CHANGELOG-Punkten.

**`docs/handbuch.md`:** neuer Absatz direkt nach dem Absatz „`Workspaces verwalten …` listet alle Workspaces …“ (endet „…lassen sich nicht mehr anlegen.“, `:337-343`), Zeilenumbruch wie im Umfeld:

> Jede Zeile in `Workspaces verwalten …` zeigt unter der Zusammenfassung die Verbindungen des Workspace in der Reihenfolge seiner Tabs, jede nur einmal, auch die aus Nebenfenstern. Fehlt eine Verbindung im Vault, steht dort `gelöschte Verbindung`. Ab sieben Namen zeigt die Zeile die ersten sechs und `+ N weitere`; ein Klick klappt die Liste auf, `Weniger anzeigen` klappt sie wieder zu. Die Namen sind nur Anzeige, von hier aus wird nichts verbunden.
>
> Darunter wählst du die Farbe des Workspace mit dem Farbwähler; daneben stehen der Wert und `Standardfarbe` zum Zurücksetzen. Die Farbe gilt, sobald du den Farbwähler schließt. Ein farbiger Punkt steht dann vor dem Namen im Umschalter, unter `Wechseln zu` und auf der Willkommensseite. Workspaces ohne Farbe haben keinen Punkt, ihre Namen stehen trotzdem bündig. Die Farbe ist reiner Schmuck und macht einen Workspace nicht `geändert`. Duplizieren übernimmt sie, `Als neuen Workspace speichern …` beginnt ohne Farbe, Speichern und Überschreiben behalten die Farbe des Ziels. Im Sync übernehmen Geräte mit Shellherd 0.42 oder älter keine neuen Stände mehr, sobald ein Workspace eine Farbe hat; bring dann alle Geräte auf 0.43.

**`docs/manual.md`:** an der entsprechenden Stelle (nach dem Absatz „`Manage workspaces…` lists all workspaces …“, `:322-327`):

> Every row in `Manage workspaces…` lists the workspace’s connections below the summary, in the order of its tabs, each only once, including those in detached windows. If a connection is missing from the vault, the row shows `deleted connection`. From seven names on, the row shows the first six and `+ N more`; a click expands the list, `Show fewer` collapses it again. The names are display only; nothing connects from here.
>
> Below that you pick the workspace’s color with the color picker; next to it are the value and `Default color` to reset it. The color applies as soon as you close the picker. A colored dot then appears before the name in the switcher, under `Switch to` and on the welcome page. Workspaces without a color have no dot, and their names still line up. The color is pure decoration and does not mark a workspace `changed`. Duplicating keeps it, `Save as new workspace…` starts without a color, saving and overwriting keep the target’s color. Once a workspace has a color, devices running Shellherd 0.42 or older no longer take over new states through sync; update all devices to 0.43.

**`docs/design-system.md`:**
- `:153` (Zeile `--size-dot`, Spalte Beispiel): `, .workspace-dot` an die Liste anhängen.
- `:363` am Ende ergänzen: ` Einzige Ausnahme ist der Workspace-Punkt (`.workspace-dot`): Schmuck in der Nutzerfarbe, nie Zustand; ohne Farbe hält `.workspace-dot.is-empty` den Platz (`visibility: hidden`), damit Namen fluchten.`
- `:366-367` ersetzen durch:
  ```
    - `ConnectionIcon.tsx`, `FolderIcon.tsx`, `WorkspaceDot.tsx`: die vom Nutzer gewählte Verbindungs-, Ordner- bzw. Workspace-Farbe (Daten, nur gültiges `#RRGGBB` bei Ordnern und Workspaces; der Workspace-Punkt bekommt sie als `color` und malt mit `currentColor`).
    - `ColorField.tsx` (`APPEARANCE_PICKER_FALLBACK`, von `AppearanceFields.tsx` weiter exportiert): der Startwert `#aeb3bc` für `input[type=color]`, der Hex braucht und `--color-text-muted` entspricht.
  ```

**`README.md`:** unverändert (Ruling RF10).

---

## 4. Korrekturen am Nachtrag

- **K1 (CHANGELOG):** Der vorhandene Hinweis „Keine Änderung am Vault-Format; Geräte mit Shellherd 0.42 bleiben kompatibel“ ist mit Ä1 falsch und wird ersetzt (3.8). Ebenso ist Basis-Validierung Abschnitt 6 und Review Abschnitt 2 „Sync-Kompatibilität R1: bestanden“ für `color` überholt.
- **K2 (R1a präzisiert):** Clients ≤ 0.42 verhalten sich genau wie in 0.42/R3 (korrigiert): Sync meldet übersprungene, nicht lesbare Objekte, übernimmt nichts mehr, lädt eigene Änderungen weiter hoch, scheitert nach der nächsten Verdichtung an der Historie. Lokal geöffnet verliert 0.42 die Farbe beim Speichern. Auf dem Server geht nichts verloren. R3 tritt erst auf, wenn jemand eine Farbe setzt (Vaults ohne Farbe bleiben byte-gleich).
- **K3 (Menü):** Der Punkt steht im Namens-Span `.workspace-menu-entry-name`, nicht als eigenes Kind der Flex-Zeile. Sonst verteilt `justify-content: space-between` vier Kinder.
- **K4 (Einzug):** „Gleicher Einzug ohne Farbe“ gilt für Listen (Menü, Willkommensseite) über den unsichtbaren Platzhalter. Im Umschalter gibt es ohne Farbe weder Punkt noch Platzhalter (einzelnes Element, nichts zu fluchten).
- **K5 (Fenster):** Die Verbindungsliste umfasst auch Nebenfenster (nach den Hauptansichten), wie `workspaceSummary` es bei der Tabzahl tut. Der Nachtrag nennt nur `views`.
- **K6 (gelöschte Verbindung):** Im echten Vault praktisch unerreichbar (Befund). Abnahme 3 „gelöschte als ‚gelöschte Verbindung‘“ wird durch Unit-Tests (3.3 Fall 5, 3.7 Fall 3) belegt, nicht in run-app. Dasselbe gilt für das Überspringen der Sondertabs (3.3 Fall 6).
- **K7 (Neustart):** Abnahme 1 „übersteht einen Neustart“ wird in run-app über Sperren und Entsperren belegt (Entsperren liest und entschlüsselt die Vault-Datei neu). Ein App-Neustart ist im Block nicht vorgesehen.
- **K8 (Aufklappen):** Aufgeklappt wird über denselben Knopf wieder zugeklappt („Weniger anzeigen“), damit der Fokus nicht verloren geht, wenn der Knopf sonst verschwände.
- **K9 (Knopf „+ N weitere“):** nie `disabled`. Der Busy-Test prüft deshalb alle Zeilenknöpfe außer `.workspace-manage-more` (im Fixture nicht vorhanden).
- **K10 (Farbe beim Speichern):** „Als neuen Workspace speichern …“ beginnt ohne Farbe, auch wenn der aktive eine hat. Speichern (Ü2) und Überschreiben (Ü4) behalten die Farbe des Ziels. Duplizieren (Ü8) übernimmt sie. Keine Codeänderung nötig (Spread).
- **K11 (Wiederverwendung):** „AppearanceFields oder ein reiner Farbteil daraus“ wird zu `ColorField` (3.4). `AppearanceFields` nutzt es, Markup byte-gleich, keine Kopie.
- **K12 (Validierung der Farbe):** Schema wie Ordner (`z.string().optional()`). Der Renderer wendet nur `isHexColor` an. Die App speichert nur `''` (entfernen) oder ein gültiges `#rrggbb` (klein).
- **K13 (Platz der Farbe):** eigene Zeile `div.workspace-manage-color`, nicht in `.workspace-manage-actions`. Grund: run-app sucht Aktionen über `.workspace-manage-actions button` per Textanfang, und die Aktionszeile würde in 640 px umbrechen.
- **K14 (run-app-Selektoren):** `.workspace-manage-list > li` (B3). Das erste `small` der Zeile bleibt die Zusammenfassung (`rowSummary`).
- **K15 (leere Liste):** Ein Workspace ohne auflösbare Einträge zeigt keine Verbindungsliste. Die Zusammenfassung „… 0 Tabs“ genügt.

---

## 5. Rulings (für das Ledger)

- **RF1:** Feldweise gemischt wird nur `color`. `name` und `comment` bleiben atomar mit Layout und Ansichten. Grund: kleinster Eingriff in den Merge, der bestehende Test bleibt gültig. Kosten: Umbenennen hier + Speichern dort bleibt wie heute ein Konflikt.
- **RF2:** Die Verbindungsliste zählt Nebenfenster mit. Grund: Sie werden beim Öffnen wiederhergestellt und sind in der Tabzahl der Zusammenfassung enthalten. Kosten: Fenster sind gerätelokal, ein anderes Gerät zeigt ggf. weniger Namen.
- **RF3:** Kein Regex für `color` im Schema. Grund: Präzedenz Ordner (0.42 R10), ein schlechter Wert macht den Vault nicht unlesbar. Kosten: Ungültige Werte können im Vault stehen, bleiben aber wirkungslos.
- **RF4:** Gespeichert wird beim Schließen des Farbwählers (`change`), nicht bei jedem Zwischenwert. Grund: kein Schreibsturm, keine Sperre mitten in der Wahl. Kosten: Ein Entwurf, zu dem nie `change` kommt, bleibt bis zum Schließen des Dialogs sichtbar, ohne gespeichert zu sein.
- **RF5:** Während des Speicherns verliert der fokussierte Farbwähler wie jeder andere Zeilenknopf den Fokus (`disabled`). Grund: gleiches Muster wie Duplizieren und Löschen im Dialog. Kosten: Tastaturnutzer setzen nach dem Speichern neu an. Folgearbeit gemeinsam mit M4 (`aria-disabled`).
- **RF6:** Im Verwaltungsdialog gibt es keinen Punkt vor dem Namen. Grund: Der Farbwähler derselben Zeile zeigt die Farbe. Kosten: keine.
- **RF7:** Kein Kontrastausgleich und kein Rand um den Punkt. Grund: wie Ordnerfarben, die Farbe ist Schmuck und der Name trägt die Bedeutung. Kosten: Eine sehr dunkle Farbe ist im dunklen Thema kaum sichtbar.
- **RF8:** Die Persistenz über einen Neustart wird in run-app per Sperren/Entsperren belegt (K7).
- **RF9:** „Gelöschte Verbindung“ und das Überspringen der Sondertabs bleiben defensiv im Helfer, belegt nur durch Unit-Tests (K6).
- **RF10:** README bleibt unverändert. Grund: Die Zeile zu Workspaces bleibt richtig, Details stehen im Handbuch.

---

## 6. i18n-Keys (bindend; Besitzer T3, beide Dateien, sonst fasst keine Task Locale-Dateien an)

`src/shared/locales/de-DE/vault.json` und `src/shared/locales/en-US/vault.json`, neu unter `workspaces`:

| Key | de-DE | en-US | Verwender |
|---|---|---|---|
| `colorLabel` | Farbe von „{{name}}“ | Color of “{{name}}” | `WorkspaceManageDialog` (`aria-label` des Farbwählers) |
| `colorTitle` | Workspace-Farbe wählen | Choose workspace color | `WorkspaceManageDialog` (`title`) |
| `connectionsLabel` | Verbindungen in „{{name}}“ | Connections in “{{name}}” | `WorkspaceManageDialog` (`aria-label` der Liste) |
| `deletedConnection` | gelöschte Verbindung | deleted connection | `WorkspaceManageDialog` |
| `moreConnections` | + {{count}} weitere | + {{count}} more | `WorkspaceManageDialog` |
| `showFewer` | Weniger anzeigen | Show fewer | `WorkspaceManageDialog` |

- Keine Pluralformen (`count` wird über `COUNT_KEYS` formatiert). Keine weiteren Keys. Keine Key-Zusammensetzung.
- „Standard“/„Standardfarbe“ kommen weiter aus `connection:form.appearance.*` (in `ColorField`, unverändert).

---

## 7. Wellen und Tasks (exklusive Dateien)

Nach jeder Welle: `npm run typecheck` und `npx vitest run` grün, `design-tokens.test.ts` und `i18n-catalog.test.ts` eingeschlossen. Höchstens 3 Tasks parallel. Innerhalb einer Welle importiert keine Task etwas, das eine andere Task derselben Welle anlegt.

| Welle | Task | Dateien (exklusiv) | Inhalt und Pflicht-Tests |
|---|---|---|---|
| 1 | **T1 Modell und Merge** | `src/shared/vault/types.ts`, `src/shared/vault/schema.ts`, `src/shared/vault/schema.test.ts`, `src/main/sync-prototype/vault-merge.ts`, `src/main/sync-prototype/vault-merge.test.ts` | Vertrag 3.1, 3.2 samt allen Pflicht-Tests. Keine Änderung an `vault-sync.ts`, `local-parts.ts`, `mutations.ts`, `crypto.ts`. |
| 1 | **T2 Helfer, Farbteil, Punkt** | `src/shared/vault/workspace-connections.ts` (neu), `src/shared/vault/workspace-connections.test.ts` (neu), `src/renderer/src/components/ColorField.tsx` (neu), `src/renderer/src/components/ColorField.test.ts` (neu), `src/renderer/src/components/AppearanceFields.tsx`, `src/renderer/src/components/WorkspaceDot.tsx` (neu), `src/renderer/src/components/WorkspaceDot.test.ts` (neu), `src/renderer/src/components/navigation-ui.css` (nur die drei Punkt-Regeln aus 3.5), `src/renderer/src/styles.css` (nur die Regel aus 3.5) | Vertrag 3.3, 3.4, 3.5 samt Pflicht-Tests. `WorkspaceDot` typisiert `color?: string`, hängt also nicht von T1 ab. `AppearanceFields.test.ts`, `ConnectionForm.test.ts`, `FolderEditor.test.ts` unverändert grün. Keine Locale-Datei. |
| 2 | **T3 Verwalten und App** | `src/renderer/src/components/WorkspaceManageDialog.tsx`, `src/renderer/src/components/WorkspaceManageDialog.test.ts`, `src/renderer/src/App.tsx`, `src/renderer/src/components/navigation-ui.css` (nur Block „Manage dialog“), `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` | Vertrag 3.7, Keys Abschnitt 6, B3 (CSS-Selektor und Busy-Test), B4, B5. Nutzt `Workspace.color` (T1), `workspaceConnections`/`WORKSPACE_CONNECTIONS_SHOWN`/`ColorField` (T2). |
| 2 | **T4 Umschalter und Willkommensseite** | `src/renderer/src/components/WorkspaceControls.tsx`, `src/renderer/src/components/WorkspaceControls.test.ts`, `src/renderer/src/components/WelcomePage.tsx`, `src/renderer/src/components/WelcomePage.test.ts` | Vertrag 3.6 samt Pflicht-Tests. Keine neuen Keys, kein CSS (kommt aus T2). Props von `WorkspaceControls` und `WelcomePage` bleiben unverändert, `App.tsx` wird nicht berührt. |
| 3 | **T5 Doku und run-app** | `docs/handbuch.md`, `docs/manual.md`, `docs/design-system.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | Abschnitt 3.8 wörtlich, Abschnitt 8. Version bleibt 0.43.0 (`package.json`/`package-lock.json` nicht anfassen). Pflichtlauf: run-app-Blöcke `workspaces`, `folder-appearance`, `editor-tabs` und `tree-actions` (die letzten drei wegen `ColorField`/`AppearanceFields`), alle grün, 0 CSP-Meldungen, Screenshots angesehen und im Report genannt. |

`navigation-ui.css` gehört in Welle 1 T2 und in Welle 2 T3, nie zwei Tasks derselben Welle.

---

## 8. run-app: Erweiterung des Blocks `workspaces` (T5, bindend)

Alle bestehenden Schritte und Prüfungen bleiben, mit den Selektor-Anpassungen aus B3/K14. Neu bzw. geändert:

1. **Schritt 2 (Seed):** Im selben `eval` zusätzlich einen dritten Workspace anhängen: `{ id: crypto.randomUUID(), name: 'ws-legacy-viele', layout: { type: 'pane', connectionIds: <IDs aller Verbindungen des Demo-Vaults, rekursiv über Ordner gesammelt> } }`. Vorher prüfen, dass es mindestens 7 sind, sonst `throw new Error('weniger als 7 Verbindungen im Demo-Vault')` (führt in den dokumentierten Ausweg). Der Name beginnt mit `ws-legacy`, `tidy` räumt ihn also mit auf. Die Duplikatprüfung zählt weiter nur `/^ws-legacy$/i`.
2. **Schritt 8, vor 8a (Farbe setzen):**
   - Zeile `ws-dev`: `ul.workspace-manage-connections li` als Texte lesen. Erwartet: die Tabnamen nach der Rückkehr zu `ws-dev` in Schritt 7 (`await tabList()` dort festhalten), dedupliziert in Reihenfolge, ohne `.is-missing`.
   - Farbe setzen per `eval` auf `li` (`ws-dev`) `.workspace-manage-color input[type=color]`: nativer Setter `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#60a5fa')`, dann `input.dispatchEvent(new Event('input', { bubbles: true }))` und `input.dispatchEvent(new Event('change', { bubbles: true }))`.
   - Warten, bis in dieser Zeile `.connection-color-value` den Text `#60a5fa` hat und kein Zeilenknopf `disabled` ist.
3. **Schritt 8a (Duplizieren):** Nach dem Duplizieren hat die Zeile `ws-dev Kopie` den Farbwert `#60a5fa` (`.connection-color-value`). Danach Dialog schließen (`closeManage`, die Fokusprüfung bleibt).
4. **Neu: Punkt im Umschalter und Menü:**
   - `getComputedStyle(document.querySelector('.workspace-save .workspace-dot')).backgroundColor === 'rgb(96, 165, 250)'`.
   - Menü öffnen. Der Eintrag `ws-dev Kopie` unter „Wechseln zu“ hat einen `.workspace-dot` (ohne `is-empty`) mit derselben Hintergrundfarbe. Der Eintrag `ws-prod` hat `.workspace-dot.is-empty`. Die `getBoundingClientRect().left` des Namenstexts (Range über den Textknoten nach dem Punkt) ist in beiden Einträgen gleich (± 1 px).
   - Screenshot `workspace-color.png` mit offenem Menü. Menü schließen.
   - Danach wieder `openManage()` und mit 8a-Umbenennen fortfahren wie bisher (Schritt 8a Umbenennen, 8b, 8c Löschen der Kopie bleiben).
5. **Neu: 8d (lange Liste), nur wenn `seeded`:** In der Zeile `ws-legacy-viele` stehen genau 6 `li` und der Knopf `.workspace-manage-more` mit Text `+ ${total - 6} weitere` und `aria-expanded="false"`. Klick → `total` `li`, Text `Weniger anzeigen`, `aria-expanded="true"`, `document.activeElement` ist der Knopf. Erneuter Klick → 6 `li`. Der Screenshot `workspace-manage.png` entsteht danach im aufgeklappten Zustand (also nach dem ersten Klick, vor dem zweiten) und zeigt Farbzeilen und Verbindungslisten. Ohne Seed: Log `Lange Verbindungsliste übersprungen (kein Seed)`, der Screenshot entsteht wie bisher.
6. **Schritt 9 (Willkommensseite):** Der erste Eintrag unter „Zuletzt benutzt“ (`ws-dev`) hat im `strong` einen `.workspace-dot` mit `rgb(96, 165, 250)`. Ein Eintrag ohne Farbe hat `.workspace-dot.is-empty`. Die Prüfung `firstRecent?.startsWith('ws-dev')` bleibt gültig (der Punkt hat keinen Text).
7. **Schritt 10 (Sperren/Entsperren, K7):** Nach dem Entsperren hat `.workspace-save .workspace-dot` weiter `rgb(96, 165, 250)`.
8. **Neu: Zurücksetzen (nach Schritt 10, vor `finally`):** `openManage()`, in der Zeile `ws-dev` den Knopf „Standardfarbe“ in `.workspace-manage-color` klicken. Erwartet: `.connection-color-value` = `Standard`, nach `closeManage()` gibt es kein `.workspace-save .workspace-dot`.
9. **CSP** wie bisher (0 Meldungen).
10. **`SKILL.md`:** In der Beschreibung „Block `workspaces` (0.43)“ nach „Verwalten (…)“ ergänzen: „Farbe je Workspace (setzen, Punkt in Umschalter, Menü und Willkommensseite, bündige Namen ohne Farbe, Duplizieren übernimmt sie, Sperren/Entsperren, Zurücksetzen), Verbindungsliste je Zeile mit „+ N weitere“ (über den Seed `ws-legacy-viele`)“. In der Usage-Zeile und in der Screenshot-Liste `workspace-color.png` hinter `workspace-switch.png` ergänzen. In `screens.mjs:2` ändert sich nichts (kein neuer Block).

---

## 9. Sicherheit (geprüft)

- **Exec nur per Klick:** Die Verbindungsnamen sind reiner Text ohne Handler. Kein neuer Pfad öffnet eine Sitzung oder einen Workspace. Der Farbwähler persistiert nur den Vault.
- **Gesperrt:** `setWorkspaceColor` prüft `lockedRef.current`. `afterLock` schließt den Dialog weiter (`setAppDialog(null)`).
- **Main:** einzige Main-Änderung ist der reine Merge in `vault-merge.ts` (keine IPC, keine Dateizugriffe, keine Secrets). `vault-sync.ts`, `preload`, IPC-Kanäle und die kubeconfig bleiben unberührt.
- **Sync-Freitext:** `color` aus fremder Quelle wirkt nur nach `isHexColor` und nur als `color` des Punkts (React-Style-Objekt). Workspace-IDs gelangen nicht in DOM-IDs. Namen escapt React.
- **localStorage:** unverändert (nur Recent-IDs, RV8). Die Farbe steht nur im verschlüsselten Vault.

---

## 10. Abnahme (präzisiert)

1. Im Dialog „Verwalten“ lässt sich je Workspace eine Farbe setzen (gespeichert beim Schließen des Farbwählers) und mit „Standardfarbe“ zurücksetzen. Der Punkt erscheint im Umschalter, unter „Wechseln zu“ und auf der Willkommensseite und übersteht Sperren/Entsperren (run-app Schritte 8, 4-neu, 9, 10, Zurücksetzen).
2. Duplizieren übernimmt die Farbe. Ohne Farbe gibt es keinen Punkt, Namen in Menü und Willkommensseite fluchten (Platzhalter, run-app und Unit-Tests).
3. Jede Zeile zeigt die Verbindungsnamen in Tab-Reihenfolge, je einmal; ab 7 Namen mit „+ N weitere“ und Aufklappen (run-app 8d). „Gelöschte Verbindung“ ist per Unit-Test belegt (K6).
4. Merge: `color` feldweise, Tests 3.2 grün. CHANGELOG, Handbuch und Manual tragen den Sync-Hinweis wörtlich.
5. `npm run typecheck` und `npx vitest run` grün. run-app `workspaces` (erweitert), `folder-appearance`, `editor-tabs`, `tree-actions` grün, 0 CSP-Meldungen, Screenshots `workspace-color.png`, `workspace-manage.png`, `welcome-workspaces.png`, `workspace-unlocked.png` angesehen.
