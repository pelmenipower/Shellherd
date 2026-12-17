# Validierung: Ordner mit eigenen Symbolen und Farben (0.42.0)

Geprüft: `docs/superpowers/specs/2026-12-16-folder-appearance-design.md` samt Grundlage `.superpowers/sdd/folder-appearance-research.md` gegen den Code auf `claude/feature/folder-appearance` (HEAD `d0a6ef2`). Ausgangslage: `npm run typecheck` grün, `npx vitest run` grün (4506 passed, 346 skipped).

**Dieser Anhang ist bindend und geht Spec und Recherche vor.** Wo er schweigt, gilt die Recherche, soweit die Spec nichts anderes sagt.

**Urteil: ready after corrections.** 4 Blocker (mit Fix), 9 Korrekturen, 10 Rulings.

---

## 1. Befunde der Prüfung

### 1.1 Bestätigt

- `FolderNode` (`src/shared/vault/types.ts:171-177`) und `FolderNodeSchema` (`src/shared/vault/schema.ts:187-193`) haben weder `icon` noch `color`. Zod 4.6.5 entfernt unbekannte Schlüssel, deshalb muss das Schema beide Felder kennen.
- Der Merge (`src/main/sync-prototype/vault-merge.ts:91`, `:315-321`) mischt `name`, `comment`, `tags`, `color` und `icon` für jeden Knoten feldweise, auch für Ordner (`flatten` `:93-106`). Es braucht keine Codeänderung, nur einen Test.
- `splitDocument` (`vault-merge.ts:158-162`) überspringt Ordner beim Abtrennen gerätelokaler Felder, damit wandern `icon` und `color` von Ordnern mit dem Sync.
- Speicherregel „nur bei Abweichung“: Vaults ohne gestaltete Ordner bleiben byteidentisch. Damit tritt R3 erst auf, wenn jemand das Feature nutzt.
- Den Block „Symbol und Farbe“ gibt es nur inline in `ConnectionForm.tsx:274-292`. Die Wächter sind `ConnectionForm.test.ts:13-23` (`<input type="color" id="…-color"`, `.connection-color-value`) und `:78-80` (genau eine `-icon`-Id).
- `design-tokens.test.ts` prüft keine Hex-Literale in TSX. Dass `#aeb3bc` nach `AppearanceFields.tsx` umzieht, verletzt also keinen Test, nur die Doku-Ausnahmeliste (`design-system.md:364-366`, Zeilennummern dort veraltet).
- Der Orphan-Test (`i18n-catalog.test.ts:100-117`) sucht jeden de-DE-Key als quotiertes Literal `'ns:key'` irgendwo in `src`. Ein Key ist also nur dann nicht verwaist, wenn er in derselben Task wie sein Verwender angelegt wird.

### 1.2 Wird Ordnerfarbe/-symbol auch anderswo gebraucht?

| Darstellung | Code | Befund | Entscheidung |
|---|---|---|---|
| Baum | `VaultTree.tsx:251` | festes Ordnersymbol | **ja** (T4) |
| Suche im Baum | `vault-search.ts:6-18` liefert auch Ordner; `VaultTree.tsx:272` rendert sie über dasselbe `renderNode` | bekommt das Symbol automatisch mit T4 | keine eigene Arbeit; T4 testet es |
| Pfad/„Breadcrumb“ in Suchtreffern | `VaultTree.tsx:252` `<small>{path}</small>`, `ConnectionPicker.tsx:103` | reiner Text `A / B` | **nein** |
| Verbindungs-Picker | `ConnectionPicker.tsx:100` | zeigt nur `node.type === 'connection'` | **nein** |
| „Zielordner“ (Verbindungseditor, Import) | `ConnectionForm.tsx:293-296`, `ImportDialog.tsx:258` | natives `<select>`/`<option>`, kann kein SVG darstellen | **nein** |
| Terminal-Tabs, Toolbar | `TerminalTabs.tsx:98`, `SplitTerminalArea.tsx:116` | nur Verbindungen | **nein** |
| Löschdialog, „Neu in …“, Drag-Ghost | `DeleteNodeDialog.tsx:17`, `App.tsx:282`, `src/main/drag-ghost.ts` | nur Text | **nein** |

Die Recherche hat recht: Der Baum ist die einzige Stelle (R8).

### 1.3 R3 ist in der Sache falsch

Die Spec sagt, ältere Clients (≤ 0.41) „brechen den Sync ab“. Der Code verhält sich anders, und zwar schlechter:

1. Ein älterer Client liest jede Serverversion über `Graph.tryAdd` (`vault-sync.ts:89-103`). Darin scheitert `validatePortableVault` → `checkedVault` (`vault-merge.ts:137-144`, `raw ≠ normalized`) an den Ordnerfeldern, die sein Schema nicht kennt. Der `catch` macht daraus `null`, also ein **fremdes, übersprungenes Objekt** (`vault-sync.ts:99`, `:245-246`), keinen Abbruch.
2. Der Lauf endet mit Status `synced`. Angezeigt wird nur „{{count}} fremde oder nicht lesbare Objekte wurden übersprungen.“ (`syncLab.json:82-83`).
3. Jede spätere Version stammt von einem gestalteten Stand ab und trägt die Felder. **Das alte Gerät übernimmt deshalb nichts mehr.** Seine eigenen Änderungen lädt es weiter hoch (gültig, ohne neue Felder). Neue Geräte mischen sie ein (`vault-sync.ts:418-430`). Der Sync läuft einseitig und still, der Nutzer am alten Gerät arbeitet auf einem veralteten Stand.
4. Sobald ein neues Gerät verdichtet (mehr als `SYNC_COMPACT_AT = 32` Versionen, `vault-sync.ts:54`, `:466`), fehlen dem alten Gerät bestätigte Versionen in der Liste. Die verdichtende Version kann es nicht lesen. `pull` bricht dann mit `history` ab (`vault-sync.ts:260`), Meldung `syncLab:errors.syncHistory`: „Die verschlüsselte Historie ist unvollständig oder ungültig. Der lokale Vault wird nicht überschrieben.“ Ab hier bricht der Sync wirklich ab, aber mit einer irreführenden Meldung.
5. Kein Datenverlust auf dem Server: „Fremde Objekte entfernen“ verschont Versionen, die sich mit dem Kontoschlüssel öffnen lassen, „regardless of schema“ (`vault-sync.ts:588-592`). Lokal auf dem alten Gerät gibt es auch keinen Verlust (`history` überschreibt nichts).
6. Wird eine Vault-Datei lokal mit ≤ 0.41 geöffnet (`crypto.ts:103`), gehen `icon`/`color` der Ordner beim nächsten Speichern still verloren. Das gilt wie in der Recherche.

Die Folgerung „akzeptieren, wie bei `treeActions` 0.39“ bleibt richtig (gleicher Mechanismus, alte Clients lassen sich nicht mehr ändern). Damals gab es allerdings keinen CHANGELOG-Hinweis. Text und Doku müssen das tatsächliche Verhalten nennen, siehe B1 und korrigiertes R3.

---

## 2. Blocker (mit Fix, bindend)

**B1 – R3 beschreibt das Verhalten falsch.** Folge: Der CHANGELOG-Hinweis „alle Geräte aktualisieren“ erklärt dem Nutzer nicht, warum das alte Gerät „synchronisiert“ meldet und trotzdem nichts übernimmt.
Fix: R3 wird durch das korrigierte R3 in Abschnitt 5 ersetzt. CHANGELOG, Handbuch und Manual verwenden die wörtlichen Texte aus Abschnitt 7. T5 dokumentiert die Ursache mit einem Test (Abschnitt 6, T5 Fall 4). Keine Codeänderung an Sync oder Merge.

**B2 – Vertrag von `AppearanceFields` bricht den Typecheck.** Die Recherche gibt `icon: Name` vor, `ConnectionFields.icon` ist aber `string` (`connection-form.ts:32`). `onChange(patch)` mit optionalen Teilen lässt außerdem offen, wie ConnectionForm (`setField` je Feld) und FolderEditor reagieren.
Fix: Der Vertrag in Abschnitt 3.4 gilt (`selected: string`, getrennte Rückrufe `onIcon`/`onColor`).

**B3 – `saveFolder` nach Rezept der Recherche bricht den Typecheck.** `updateNode` übergibt `VaultNode` (`mutations.ts:127-131`). Ein Spread `{ ...rest, icon }` über der Union erzeugt für die Verbindungs-Zweige `icon: FolderIconName`, und das ist nicht `VaultNode`.
Fix: Erst auf `node.type === 'folder'` verengen, wörtlicher Code in Abschnitt 3.6.

**B4 – Der run-app-Schritt „Farbe per `input.value = …` + Event“ löst React-`onChange` nicht aus.** Reacts Value-Tracker sieht keinen Wechsel, der Schritt scheitert oder bleibt still wirkungslos. Außerdem verlangt Abnahme 6 Shots in hell und dunkel, und T7 der Recherche macht keinen Shot in hell. Sperren/Entsperren (Abnahme 5) prüft dort niemand.
Fix: Die Farbe wird über den nativen Setter gesetzt, wie schon im Bestand (`screens.mjs:1900`, `sync-keep-sessions-scene.mjs:214`):
`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#60a5fa'); el.dispatchEvent(new Event('input', { bubbles: true }));`
Block-Ablauf mit Shot in hell und Sperren/Entsperren: Abschnitt 6, T6.

---

## 3. Bindender TypeScript-Vertrag

### 3.1 `src/shared/vault/appearance.ts` (T1)

```ts
export const CONNECTION_ICONS = ['terminal', 'server', 'database', 'desktop', 'cloud', 'network', 'files'] as const; // unverändert
export type ConnectionIconName = typeof CONNECTION_ICONS[number];                                                   // unverändert

/** Folder icons: the default folder, every connection icon, then twelve folder-only icons. Order = order in the editor. */
export const FOLDER_ICONS = ['folder', ...CONNECTION_ICONS,
  'building', 'home', 'star', 'flask', 'factory', 'branch', 'shield', 'globe', 'users', 'tools', 'lock', 'archive'] as const;
export type FolderIconName = typeof FOLDER_ICONS[number];
export const DEFAULT_FOLDER_ICON: FolderIconName = 'folder';
/** `#RRGGBB`; the only colour form the renderer applies (editor check and tree). */
export const isHexColor = (value: string | undefined): value is string => !!value && /^#[\da-f]{6}$/i.test(value);
```

### 3.2 `types.ts` / `schema.ts` (T1)

```ts
// types.ts – Import erweitern: import type { ConnectionIconName, FolderIconName } from './appearance';
export interface FolderNode {
  id: string;
  type: 'folder';
  name: string;
  comment?: string;
  /** Absent = default folder icon; never stored as 'folder'. */
  icon?: FolderIconName;
  /** User colour of the folder icon, #RRGGBB; absent = default colour. Not inherited by children. */
  color?: string;
  children: VaultNode[];
}
```

```ts
// schema.ts – Import: import { CONNECTION_ICONS, FOLDER_ICONS } from './appearance';
export const FolderNodeSchema: z.ZodType<FolderNode> = z.object({
    id: z.string().min(1),
    type: z.literal('folder'),
    name: z.string().min(1),
    comment: z.string().optional(),
    icon: z.enum(FOLDER_ICONS).optional(),
    color: z.string().optional(),
    children: z.array(VaultNodeSchema),
});
```

Vault-Version bleibt 2, `migrations.ts` bleibt unverändert.

### 3.3 Symbol-Komponenten (T1)

`ConnectionIcon.tsx`: Die lokale Konstante `paths` wird zu
`export const CONNECTION_ICON_PATHS: Record<ConnectionIconName, string> = { …unverändert… };`, und `ConnectionIcon` nutzt sie. Sonst ändert sich nichts, `style={color ? { color } : undefined}` eingeschlossen.

Neue Datei `components/FolderIcon.tsx`:

```ts
const FOLDER_ICON_LABEL_KEYS = {
  folder: 'app:icons.folder', terminal: 'app:icons.terminal', server: 'app:icons.server', database: 'app:icons.database',
  desktop: 'app:icons.desktop', cloud: 'app:icons.cloud', network: 'app:icons.network', files: 'app:icons.files',
  building: 'app:icons.building', home: 'app:icons.home', star: 'app:icons.star', flask: 'app:icons.flask',
  factory: 'app:icons.factory', branch: 'app:icons.branch', shield: 'app:icons.shield', globe: 'app:icons.globe',
  users: 'app:icons.users', tools: 'app:icons.tools', lock: 'app:icons.lock', archive: 'app:icons.archive',
} as const satisfies Record<FolderIconName, string>;
export const folderIconLabel = (icon: FolderIconName): string => t(FOLDER_ICON_LABEL_KEYS[icon]);
export const FOLDER_ICON_PATHS: Record<FolderIconName, string> = { folder: 'M3 7V5h7l2 2h9v13H3V7Z', ...CONNECTION_ICON_PATHS, /* zwölf Pfade aus Recherche 2.2 */ };
export function FolderIcon({ icon = 'folder', color }: { icon?: FolderIconName; color?: string }): JSX.Element;
```

Das Markup ist identisch zu `ConnectionIcon`: `<svg className="connection-icon" data-icon={icon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={isHexColor(color) ? { color } : undefined} aria-hidden="true"><path d={FOLDER_ICON_PATHS[icon] ?? FOLDER_ICON_PATHS.folder} /></svg>`. `t` kommt aus `../i18n`. Pfade der zwölf neuen Symbole: Startwerte aus Recherche 2.2, der Umsetzer darf sie am 16-px-Raster nachziehen. Pfade der sieben Verbindungssymbole kommen nur per Spread aus `CONNECTION_ICON_PATHS`, sie werden nicht kopiert.

### 3.4 `components/AppearanceFields.tsx` (T2)

```ts
/** Start value of input[type=color] without a colour: the picker needs hex; equals --color-text-muted (dark). */
export const APPEARANCE_PICKER_FALLBACK = '#aeb3bc';

export interface AppearanceFieldsProps<Name extends string> {
  idPrefix: string;
  icons: readonly Name[];
  /** Currently chosen icon; compared with ===, may be any string (ConnectionFields.icon is string). */
  selected: string;
  /** '' = default colour. */
  color: string;
  busy: boolean;
  labels: { icons: string; color: string; colorTitle: string };
  iconLabel: (icon: Name) => string;
  renderIcon: (icon: Name, color: string | undefined) => ReactNode;
  error?: { field: 'icon' | 'color'; message: string } | null;
  onIcon: (icon: Name) => void;
  onColor: (color: string) => void;
}
export function AppearanceFields<Name extends string>(props: AppearanceFieldsProps<Name>): JSX.Element;
```

Das Markup zieht 1:1 aus `ConnectionForm.tsx:274-292` um, Attributreihenfolge eingeschlossen (`<input type="color" id=…` – der Test-Regex hängt daran). Ersetzt wird nur:
- Legende `t('connection:form.appearance.legend')` (bleibt).
- Gruppe `aria-label={labels.icons}`.
- Knopf `aria-label={t('connection:form.appearance.iconButton', { name: iconLabel(icon) })}`, `title={iconLabel(icon)}`, `aria-pressed={selected === icon}`, `onClick={() => onIcon(icon)}`, Inhalt `renderIcon(icon, color || undefined)`, `id` nur am ersten Knopf `${idPrefix}-icon`.
- `input`: `aria-label={labels.color}`, `title={labels.colorTitle}`, `value={/^#[\da-f]{6}$/i.test(color) ? color : APPEARANCE_PICKER_FALLBACK}`, `onChange={event => onColor(event.target.value)}`.
- Wert `{color || t('connection:form.appearance.colorDefaultValue')}`, Knopf `t('connection:form.appearance.defaultColor')` mit `disabled={busy || !color}` und `onClick={() => onColor('')}`.
- Fehler `error?.field === 'color'` → `${idPrefix}-color-error`, `error?.field === 'icon'` → `${idPrefix}-icon-error`, gleiche `aria-describedby`/`aria-invalid` wie heute.

T2 importiert **nichts** aus T1 (`isHexColor`, `FOLDER_ICONS`, `FolderIcon` existieren in Welle 1 noch nicht). Deshalb steht der Regex hier inline.

`ConnectionForm.tsx` ruft im Panel „general“ an genau dieser Stelle auf:

```tsx
<AppearanceFields idPrefix={prefix} icons={CONNECTION_ICONS} selected={fields.icon} color={fields.color} busy={busy}
  labels={{ icons: t('connection:form.appearance.iconsLabel'), color: t('connection:form.appearance.colorLabel'), colorTitle: t('connection:form.appearance.colorTitle') }}
  iconLabel={icon => connectionIconLabels[icon]} renderIcon={(icon, color) => <ConnectionIcon icon={icon} color={color} />}
  error={error?.field === 'icon' || error?.field === 'color' ? { field: error.field, message: error.message } : null}
  onIcon={icon => setField('icon', icon)} onColor={color => setField('color', color)} />
```

### 3.5 `components/FolderEditor.tsx` (T3)

```ts
export interface FolderEditorValues { name: string; comment: string; icon: FolderIconName; color: string }
interface FolderEditorProps {
  folder: FolderNode;
  busy: boolean;
  onSave: (values: FolderEditorValues) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onDirtyChange?: (dirty: boolean) => void;
  onCancel?: () => void;
}
```

- Zustand: `icon` startet mit `folder.icon ?? DEFAULT_FOLDER_ICON`, `color` mit `folder.color ?? ''`. `saved` bekommt zusätzlich `icon` und `color`. Neuer Zustand `appearanceError: { field: 'icon' | 'color'; message: string } | null`. `const prefix = useId();`
- `dirty = name.trim() !== saved.name || comment.trim() !== saved.comment || icon !== saved.icon || color !== saved.color`.
- `save()` in dieser Reihenfolge: busy → Name leer (wie heute) → `!dirty` → `color && !isHexColor(color)` ergibt `{ field: 'color', message: t('connection:validation.colorInvalid') }` mit Fokus auf `#${prefix}-color` → `!FOLDER_ICONS.includes(icon)` ergibt `{ field: 'icon', message: t('connection:validation.iconInvalid') }` mit Fokus auf `#${prefix}-icon` → `onSave({ name, comment, icon, color })`. Bei Erfolg wird `saved` mit getrimmtem Namen und Kommentar sowie `icon` und `color` gesetzt.
- `onIcon` und `onColor` setzen den Wert und löschen `appearanceError`, wenn er dasselbe Feld betrifft. „Verwerfen“ setzt zusätzlich `icon`, `color` und `appearanceError = null` zurück.
- Reihenfolge im Formular: Name-Label → Namensfehler → `AppearanceFields` → Kommentar → Leiste (unverändert, „Löschen…“ zuerst). Weiterhin keine Tabs und kein `details`.
- Aufruf: `<AppearanceFields idPrefix={prefix} icons={FOLDER_ICONS} selected={icon} color={color} busy={busy} labels={{ icons: t('vault:folderEditor.iconsLabel'), color: t('vault:folderEditor.colorLabel'), colorTitle: t('vault:folderEditor.colorTitle') }} iconLabel={folderIconLabel} renderIcon={(name, value) => <FolderIcon icon={name} color={value} />} error={appearanceError} onIcon={…} onColor={…} />`

### 3.6 `App.tsx` `saveFolder` (T3, wörtlich)

```ts
async function saveFolder({ name, comment, icon, color }: FolderEditorValues): Promise<boolean> {
  if (!vault || busy || selectedNode?.type !== 'folder') return false;
  return persistVault({
    ...vault,
    nodes: updateNode(vault.nodes, selectedNode.id, (node) => {
      if (node.type !== 'folder') return node;
      const rest: FolderNode = { ...node };
      delete rest.comment; delete rest.icon; delete rest.color;
      return {
        ...rest, name: name.trim(),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(icon !== DEFAULT_FOLDER_ICON ? { icon } : {}),
        ...(color ? { color } : {}),
      };
    }),
  });
}
```

Imports: `FolderEditorValues` aus `./components/FolderEditor`, `DEFAULT_FOLDER_ICON` aus `../../shared/vault/appearance`, `FolderNode` als Typ. Die Aufrufstelle `onSave={saveFolder}` (`App.tsx:1135`) bleibt. Kein Main-Code, kein IPC.

### 3.7 `VaultTree.tsx` (T4)

`<span className="tree-node-icon">{node.type === 'folder' ? <FolderIcon icon={node.icon} color={node.color} /> : <ConnectionIcon icon={node.icon} color={node.color} />}</span>`. Die lokale `Icon`-Funktion kennt nur noch `chevron` (`{ kind: 'chevron' }`, Pfad unverändert). Kein CSS-Wechsel in `navigation-ui.css`: Die Farbe sitzt nur am SVG, nicht an Zeile, Kante oder Name.

### 3.8 CSS (T2)

Einzige Änderung in `editor-ui.css:13`: `.connection-icon-options { display: flex; flex-wrap: wrap; gap: var(--space-4); }`. Kein neues Token, keine Bewegung.

---

## 4. Korrekturen (bindend)

- **K1 – Task-Schnitt:** Doku, Version und run-app bilden eine gemeinsame Task T6 (Vorgabe des Auftrags). Die Recherche-Tasks T6 und T7 werden zusammengelegt. Neue Wellentabelle in Abschnitt 6.
- **K2 – Welle 1 bleibt grün:** T1 legt die 13 `app:icons.*`-Keys zusammen mit `FolderIcon.tsx` an, das sie verwendet. T2 legt keine Keys an. T3 legt die 3 `vault:folderEditor.*`-Keys zusammen mit `FolderEditor.tsx` an. `connection.json` fasst niemand an.
- **K3 – Hex-Prüfung:** `FolderIcon` und `FolderEditor` nutzen `isHexColor` aus `appearance.ts`. `AppearanceFields` behält den Inline-Regex (1:1 umgezogen, siehe 3.4). `ConnectionIcon` bleibt wie es ist (nicht Teil des Auftrags).
- **K4 – Handbuch und Manual:** „sechs Symbole“ wird zu „sieben Symbole“ (`handbuch.md:48`), „six icons“ zu „seven icons“ (`manual.md:49`).
- **K5 – Design-System `design-system.md:364-366`:** Statt veralteter Zeilennummern stehen dort Dateinamen:
  - `` `ConnectionIcon.tsx`, `FolderIcon.tsx`: die vom Nutzer gewählte Verbindungs- bzw. Ordnerfarbe (Daten, nur gültiges `#RRGGBB` bei Ordnern). ``
  - `` `AppearanceFields.tsx` (`APPEARANCE_PICKER_FALLBACK`): der Startwert `#aeb3bc` für `input[type=color]`, der Hex braucht und `--color-text-muted` entspricht. ``
- **K6 – Abnahme 4:** Der Verbindungseditor gilt als unverändert, wenn `ConnectionForm.test.ts` **ohne Änderung** grün ist und die run-app-Blöcke `tree-actions` (Shot `connection-color`, Schritt 12b) und `editor-tabs` (Schritt 8, Ordnereditor) grün sind.
- **K7 – Abnahme 5 (Sperren/Entsperren):** Belegt durch den Schema-Roundtrip-Test (T1) und den Schritt Sperren/Entsperren im run-app-Block (T6).
- **K8 – Speicherregel:** `icon: 'folder'` wird nie gespeichert, auch nicht bei ausdrücklicher Wahl. `color: ''` wird nie gespeichert.
- **K9 – Neue Keys nur in `app.json` und `vault.json`:** Die Fehlermeldungen werden aus `connection:validation.colorInvalid` / `iconInvalid` wiederverwendet. Ihr Wortlaut passt für Ordner („Die gespeicherte Farbe ist ungültig. Wähle eine Farbe oder „Standardfarbe“.“).

---

## 5. Rulings (bindend)

- **R1** (Spec): Ordnersymbole sind die Obermenge `folder` + 7 Verbindungssymbole + 12 neue, in der Reihenfolge aus 3.1.
- **R2** (Spec): Die Farbe färbt nur das eigene Symbol. Kein Erben, keine Kante, kein Text, keine Variante für offen/zu.
- **R3 (korrigiert, ersetzt Spec-R3):** Sobald ein Ordner gestaltet ist, übernehmen Geräte mit ≤ 0.41 per Sync keine neuen Stände mehr. Sie melden „fremde oder nicht lesbare Objekte übersprungen“ und laden ihre eigenen Änderungen weiter hoch. Nach der nächsten Verdichtung durch ein neueres Gerät scheitern sie mit der Meldung zur verschlüsselten Historie. Auf dem Server und lokal geht nichts verloren. Das wird ohne Sonderbehandlung akzeptiert, mit den wörtlichen Hinweisen aus Abschnitt 7 in CHANGELOG, Handbuch und Manual. Kosten: Wer gemischte Versionen hat, muss alle Geräte aktualisieren.
- **R4** (Spec): Die Farbe wird nur über den Farbwähler gesetzt, ohne Hex-Textfeld.
- **R5:** Ein gemeinsamer Block `AppearanceFields`. Die Klassen `connection-*` bleiben für beide Editoren, Umbenennen brächte nur Diff.
- **R6:** Version 0.42.0 (minor). Präzedenz `treeActions` 0.39. Das Vault-Format bleibt Version 2.
- **R7:** `icon` ist im Schema ein striktes `z.enum(FOLDER_ICONS)` wie bei Verbindungen (`schema.ts:50`). Festgehalten wird die Folge: Jedes später hinzugefügte Ordnersymbol löst für 0.42 dasselbe R3-Verhalten aus.
- **R8:** Ordnersymbol und -farbe gibt es nur im Baum (samt Suchtreffern im Baum). Picker, Zielordner-Selects, Pfadtexte, Tabs und Dialoge bleiben unverändert (Tabelle 1.2).
- **R9:** Beim Anlegen eines Ordners gibt es keine Symbolwahl und keinen Kontextmenü-Eintrag „Farbe…“. Gestaltet wird nur über Rechtsklick → „Bearbeiten…“.
- **R10:** Die Farbe wird im Renderer nur als gültiges `#RRGGBB` angewendet. Ein ungültiger gespeicherter Wert lässt den Vault lesbar, das Symbol erscheint dann in der Standardfarbe, und der Editor meldet beim Speichern `colorInvalid`.

---

## 6. Wellen und Tasks (exklusive Dateien)

Nach jeder Welle: `npm run typecheck` und `npx vitest run` grün. Höchstens 3 Tasks parallel. Jede Locale-Datei gehört genau einer Task.

| Welle | Task | Dateien (exklusiv) | Inhalt und Tests |
|---|---|---|---|
| 1 | **T1 Modell + Symbole** | `src/shared/vault/appearance.ts`, `src/shared/vault/types.ts`, `src/shared/vault/schema.ts`, `src/shared/vault/schema.test.ts`, `src/renderer/src/components/ConnectionIcon.tsx`, `src/renderer/src/components/FolderIcon.tsx` (neu), `src/renderer/src/components/FolderIcon.test.ts` (neu), `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` | Vertrag 3.1–3.3, 13 Keys aus Abschnitt 7. Tests Schema: `FolderNodeSchema` behält `icon:'star'` und `color:'#60a5fa'`. Lehnt `icon:'rocket'` ab. Ordner ohne Felder parst ohne die Schlüssel. `VaultSchema.parse` eines Vaults mit gestaltetem **verschachteltem** Ordner ist `toEqual` der Eingabe. Tests FolderIcon (`// @vitest-environment node`, `renderToStaticMarkup`): `FOLDER_ICONS` hat 20 eindeutige Einträge, beginnt mit `folder`, enthält jedes `CONNECTION_ICONS`-Element. Jedes Symbol rendert `data-icon="<name>"` mit nicht-leerem `d`, `folderIconLabel` ist nicht leer und nicht der Key. `color:'#60a5fa'` ergibt `style="color:#60a5fa"`, `'red'` und `undefined` ergeben kein `style`. |
| 1 | **T2 AppearanceFields** | `src/renderer/src/components/AppearanceFields.tsx` (neu), `src/renderer/src/components/AppearanceFields.test.ts` (neu), `src/renderer/src/components/ConnectionForm.tsx`, `src/renderer/src/components/editor-ui.css` | Vertrag 3.4, 3.8. `ConnectionForm.test.ts` bleibt **unverändert** grün. Tests AppearanceFields mit 3 Dummy-Symbolen: 3 Knöpfe, genau einer `aria-pressed="true"`, genau eine Id `-icon"`, `<input type="color" id="p-color"`, `value="#aeb3bc"` ohne Farbe, Wert „Standard“, Knopf „Standardfarbe“ `disabled` ohne Farbe. Bei `error={{field:'color',…}}` gibt es `id="p-color-error"` und `aria-invalid="true"`. |
| 2 | **T3 Ordnereditor** | `src/renderer/src/components/FolderEditor.tsx`, `src/renderer/src/components/FolderEditor.test.ts`, `src/renderer/src/App.tsx` (nur `saveFolder` + Imports), `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` | Vertrag 3.5, 3.6, 3 Keys aus Abschnitt 7. Bestehende Tests bleiben. Neu: 20 Knöpfe (`aria-label="Symbol: `), `title="Ordner"` gedrückt, Wert „Standard“, `<input type="color" id="…-color"`, genau eine `-icon"`-Id, kein `#RRGGBB`-Textfeld. Ordner `{icon:'star', color:'#60a5fa'}` ergibt `title="Stern"` gedrückt und den Wert `#60a5fa`. Reihenfolge `Ordnername` < `Symbol und Farbe` < `Kommentar`. |
| 2 | **T4 Baum** | `src/renderer/src/components/VaultTree.tsx`, `src/renderer/src/components/VaultTree.test.ts` | Vertrag 3.7. Tests: Ordner `{icon:'star', color:'#60a5fa'}` ergibt `data-icon="star"` und `style="color:#60a5fa"`. Standardordner ergibt `data-icon="folder"` ohne `style`. `color:'red'` ergibt kein `style`. Eine Verbindung unter einem farbigen Ordner hat kein `style` (R2). Mit `query`/Suchmodus zeigt ein passender Ordner sein Symbol. Die Ordnerzeile hat weiter genau Toggle + Namensknopf (bestehender Test). |
| 2 | **T5 Merge-Test** | `src/main/sync-prototype/vault-merge.test.ts` | Nur Tests, kein Code. (1) Ordner `other`: links `icon:'star'`, rechts `color:'#60a5fa'` → beide in `materializeVault(result.portable).vault`, `conflicts` `[]`. (2) Beide setzen verschiedene `icon` → `conflicts` enthält `{ scope:'metadata', id:'other', field:'icon' }`. (3) `materializeVault(portable(v), splitVaultForSync(v).local).vault` ist `toEqual(v)` bei gestaltetem Ordner. (4) R3-Ursache: Ein Ordner mit einem Feld, das das Schema nicht kennt (`badge:'x'`, so sieht ≤ 0.41 `icon`/`color`), lässt `portable(…)` und `validatePortableVault(…)` mit `'Unsupported'` scheitern. `icon:'rocket'` scheitert ebenso. |
| 3 | **T6 Doku + Version + run-app** | `docs/handbuch.md`, `docs/manual.md`, `docs/design-system.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json`, `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | `npm run version:minor` (→ 0.42.0). CHANGELOG DE und EN im selben Schritt mit gleicher Punktzahl (`version.test.ts`). Texte aus Abschnitt 7, K4, K5. run-app-Block siehe unten. Danach `npx vitest run`, `npm run typecheck` und die run-app-Blöcke `folder-appearance`, `editor-tabs`, `tree-actions`: alle grün, 0 CSP-Meldungen. |

Abhängigkeiten: T3 braucht T1 und T2, T4 und T5 brauchen T1, T6 braucht alle.

**run-app-Block `folder-appearance` (T6, bindend):**
1. `inTree('Staging')`, sonst `fail` (kein Überspringen, der Block ist Abnahme).
2. Rechtsklick auf `.vault-tree-row >> text=Staging >> nth=0`, dann `menuItem('Bearbeiten')`, dann warten auf `section.node-editor .connection-appearance`.
3. Per `evaluate` prüfen: 20 `.connection-icon-options button`, gedrückt ist `title="Ordner"`, `.connection-color-value` = „Standard“, genau 1 `input[type=color]`, 0 `[role=tablist]`, 0 `details`, erstes Kind der Leiste `.danger-button`.
4. `button[title="Stern"]` klicken. Die Farbe `#60a5fa` mit dem nativen Setter + `input`-Event setzen (B4). Prüfen, dass der Wert `#60a5fa` ist. Shot `folder-appearance-editor`.
5. Auf „Änderungen speichern“ klicken. Warten auf `.vault-tree-row [data-icon="star"]` mit `getComputedStyle(...).color === 'rgb(96, 165, 250)'`.
6. Shot `folder-appearance-tree` (dunkel). `setTheme('light')`, dann Shot `folder-appearance-tree-light`, dann `setTheme('dark')` (Muster `screens.mjs:1496-1505`).
7. Sperren und Entsperren (Muster `screens.mjs:2273-2278`). Danach zeigt `data-icon="star"` weiter die Farbe.
8. Zurücksetzen: Editor öffnen, `button[title="Ordner"]`, „Standardfarbe“, speichern. Ergebnis `data-icon="folder"` ohne `style`-Attribut am SVG, Editor über „Abbrechen“ schließen. So bleiben `editor-tabs` und alle Folgeblöcke unberührt.
9. Den Block in der Usage-Zeile `screens.mjs:2` und in der Blockliste von `SKILL.md` eintragen.

---

## 7. Wörtliche Texte

### 7.1 i18n-Keys

`app:icons.*` (T1, `de-DE/app.json` und `en-US/app.json`, im bestehenden Objekt `icons` nach `files`):

| Key | de-DE | en-US |
|---|---|---|
| `folder` | Ordner | Folder |
| `building` | Firma | Company |
| `home` | Zuhause | Home |
| `star` | Stern | Star |
| `flask` | Test | Test |
| `factory` | Produktion | Production |
| `branch` | Entwicklung | Development |
| `shield` | Sicherheit | Security |
| `globe` | Welt | World |
| `users` | Team | Team |
| `tools` | Werkzeug | Tools |
| `lock` | Schloss | Lock |
| `archive` | Archiv | Archive |

`vault:folderEditor.*` (T3, `de-DE/vault.json` und `en-US/vault.json`, im Objekt `folderEditor` nach `commentLabel`):

| Key | de-DE | en-US |
|---|---|---|
| `iconsLabel` | Ordnersymbol | Folder icon |
| `colorLabel` | Ordnerfarbe | Folder color |
| `colorTitle` | Ordnerfarbe wählen | Choose folder color |

### 7.2 CHANGELOG (T6)

`CHANGELOG.md`, oben:

```
## [0.42.0] – 2026-12-16

- Neu: Ordner haben ein eigenes Symbol und eine eigene Farbe. Unter Rechtsklick → „Bearbeiten…“ zeigt der Ordner-Editor den Block „Symbol und Farbe“ mit 20 Symbolen (alle Verbindungssymbole und zwölf weitere wie Firma, Stern oder Archiv) und dem Farbwähler. Die Farbe färbt nur das Ordnersymbol im Baum; Verbindungen im Ordner behalten ihr eigenes Aussehen.
- Hinweis zum Sync: Sobald ein Ordner ein eigenes Symbol oder eine eigene Farbe hat, übernehmen Geräte mit Shellherd 0.41 oder älter keine neuen Stände mehr. Sie melden übersprungene, nicht lesbare Objekte und später einen Fehler zur verschlüsselten Historie. Bring alle Geräte auf 0.42.
```

`CHANGELOG.en.md`, oben:

```
## [0.42.0] – 2026-12-16

- New: Folders have their own icon and color. Under right-click → “Edit…” the folder editor shows the “Icon and color” block with 20 icons (all connection icons plus twelve more such as Company, Star or Archive) and the color picker. The color only tints the folder icon in the tree; connections inside the folder keep their own look.
- Sync note: As soon as a folder has its own icon or color, devices running Shellherd 0.41 or older no longer take over new states. They report skipped, unreadable objects and later an error about the encrypted history. Update all devices to 0.42.
```

### 7.3 Handbuch / Manual (T6)

`docs/handbuch.md`: neuer Absatz direkt nach dem Absatz „Unter `Symbol und Farbe` …“ (endet „…verwenden das Terminalsymbol.“, `:51`):

> Ordner bekommen über Rechtsklick → „Bearbeiten…“ zwischen Name und Kommentar denselben Block `Symbol und Farbe` mit 20 Symbolen: Ordner (Standard), die sieben Verbindungssymbole sowie Firma, Zuhause, Stern, Test, Produktion, Entwicklung, Sicherheit, Welt, Team, Werkzeug, Schloss und Archiv. Die Farbe färbt nur das Ordnersymbol im Baum; Verbindungen im Ordner behalten ihr eigenes Aussehen. Ordner ohne eigene Wahl sehen aus wie bisher. Im Sync übernehmen Geräte mit Shellherd 0.41 oder älter keine neuen Stände mehr, sobald ein Ordner gestaltet ist; bring dann alle Geräte auf 0.42.

`docs/manual.md`: an der entsprechenden Stelle (nach `:52`):

> Folders get the same `Icon and color` block between name and comment under right-click → “Edit…”, with 20 icons: Folder (default), the seven connection icons and Company, Home, Star, Test, Production, Development, Security, World, Team, Tools, Lock and Archive. The color only tints the folder icon in the tree; connections inside the folder keep their own look. Folders without a choice look as before. Once a folder is styled, devices running Shellherd 0.41 or older no longer take over new states through sync; update all devices to 0.42.

### 7.4 README (T6)

Der Punkt „**Connection tree**“ (`README.md:33`) wird zu:

> - **Connection tree** – a grouped right-click menu with a configurable bar and double-click per connection type, settings in tabs. Folders get their own icon (20 to choose from) and color.

---

## 8. Sicherheit

Es gibt keinen neuen IPC-Kanal und keinen Main-Code. Die kubeconfig, die Bestätigungspfade und „Nur lesen“ sind nicht berührt. Die Farbe ist Nutzerdatum im Inline-`style`. React setzt sie als einzelne Eigenschaft, und nur geprüftes `#RRGGBB` wird angewendet (R10). Daraus entsteht kein Injektionspfad. Ein Sync-Server sieht weiterhin nur verschlüsselte Daten.
