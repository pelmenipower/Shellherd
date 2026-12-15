# Validierung: Verbindungsbaum, Schnellzugriffe, Doppelklick, Kontextmenü (Variante C)

Stand 2026-12-15 · Branch `claude/feature/tree-context-menu` (Basis `9dc3b0b`, 0.38.1) · Prüfer: Opus (Stufe 3)
Geprüft gegen: Spec `docs/superpowers/specs/2026-12-15-tree-context-menu-design.md` („Spec“), Vorgabe `.superpowers/sdd/2026-12-15-tree-context-menu/user-brief-variante-c.md` („Vorgabe“, bindend), Recherche `.superpowers/sdd/tree-context-menu-research.md` („Recherche“) und den Code auf `9dc3b0b`.

**Urteil: ready after corrections** · 6 Blocker (alle mit Fix) · 21 Korrekturen (16 Important, 5 Minor) · 14 Rulings (R-TC-1 bis R-TC-14) · 5 Wellen (0 bis 4) mit 10 Tasks

**Dieser Anhang ist bindend und geht Spec, Recherche und Plan vor.** Wo sie sich widersprechen, gilt dieser Anhang. Die Vorgabe des Nutzers geht auch diesem Anhang vor.

Ausgangslage lokal geprüft: `npm run typecheck` grün, `npx vitest run` grün (249 Dateien, 4181 Tests, 18 übersprungen).

---

## 1. Abgleich mit der Vorgabe

| Vorgabe | Abgedeckt durch | Status |
|---|---|---|
| §1 Schnellzugriffe rechts bei Hover/Fokus/Auswahl, Zeilenhöhe stabil, Ellipsis + Tooltip | Spec 2, T7, §4.6 | ok |
| §1 Icon-Knöpfe mit Tooltip, Name, Fokus; „…“ immer da | T7, §4.6 | ok |
| §1 Klick wählt, Pfeil klappt, Doppelklick genau einmal; Bedienelemente lösen keine Zeilenaktion aus | T7; **B6** (Doppelklick auf Schnellzugriff löst die Aktion zweimal aus) | nach Fix |
| §1 Rechtsklick/Schnellzugriff auf angeklickte ID | heute schon erfüllt (`VaultTree.tsx:181, 220-222`), bleibt (R-TC-7) | ok |
| §1 Erkannte Dienste als Untereinträge, keine Duplikate | Docker/Podman-Kinder bleiben (`ContainerChildren.tsx:96-118`); Kubernetes = verknüpfte Cluster im Menü (Nutzerentscheidung) | ok |
| §1 Erkennung nur über bestehende Auslöser, fünf Zustände | `container-tree.ts:16-19`, §4.1 Zustandstabelle | ok |
| §2 Menüreihenfolge, flach, jede Aktion einmal, leere Gruppen weg | T4, §4.3 | ok |
| §2 Dienstansicht vs. Container-Ansicht geprüft | Recherche 2(4) stimmt mit `App.tsx:901-915, 918-920` überein | ok |
| §2 Kein Erstellungsblock, kein FTP, kein „Neuer Ordner“ im Hostmenü; Neu-Knopf im richtigen Ordner | T4, T6; **B4** (Ordneranlage bei ausgewählter Verbindung wirft) | nach Fix |
| §3 Dialog: Doppelklick, Schnellzugriffe (Drag & Drop + Tastatur), Vorschau, Standard, Speichern, Abbrechen, Geltungsbereich | T5, T9 | ok |
| §3 Enter, F2, Entf unabhängig vom Doppelklick erhalten | **B5** (Spec ändert Enter auf Ordnern) | nach Fix |
| §4 Gemeinsame Definitionen, nur IDs gespeichert, Standard = heute | T1, T3; **B3** (Schema `quick ≤ 8` zu klein) | nach Fix |
| §4 Zustand vor Ausführung prüfen, Schutzabfragen | `runAction` §4.6, App-Handler prüfen erneut (`App.tsx:828, 863, 876, 904`) | ok |
| §4 Dienstaktion nicht verfügbar → Hinweis, keine Ersatzsitzung | §4.1, §4.6 | ok |
| §4 Unbekannte IDs, alte Einstellungen, Ansicht nach Erkennungsänderung | `effectiveTreeActions`; Menü und Zeile werden aus `containers.state` beim Rendern gebaut | ok |
| §4 Layout 240 px, lange Namen, Tiefe, Bildschirmrand | T10-Abnahme §7 | ok |
| §6 Abnahme (10 Punkte) | §7, Zuordnung je Punkt | ok |
| Screenshots Hostzeile, Menü, Einstellungen mit Beispieldaten | T10 | ok |

## 2. Prüfung der Recherche gegen den Code

| Annahme | Befund |
|---|---|
| Handler-Signaturen `connectNode(id, paneId?, asFiles?)`, `openFiles(id, reuse)`, `openContainerView(hostId, runtime?, reuse)`, `setupCluster`, `editNode`, `toggleDisabled`, `renameNode` | stimmt (`App.tsx:806, 825, 860, 873, 901, 958, 971`). Die VaultTree-Prop `onOpenContainerView` nimmt nur `hostId` (`VaultTree.tsx:40`, App `:1084` → `openContainerView(id)`, also neuer Tab). `containers.onOpenView(id, runtime, newTab)` ruft `openContainerView(id, runtime, !newTab)` (`App.tsx:920`): ohne `newTab` wird ein offener Tab fokussiert. |
| Erkennungszustände | stimmt (`container-tree.ts:16-19`). `loading` entsteht nur ohne vorheriges `ready`, sonst `ready.refreshing` (`:30-34`). Kein Eintrag = nie geprüft. |
| Erkennung nur durch Aufklappen, „Laufzeiten anzeigen“, „Aktualisieren“, „Dieser Computer“ | stimmt (`VaultTree.tsx:83-92, 173`, `ContainerChildren.tsx:49, 54, 93`). Hover und Menüöffnen lösen nichts aus. |
| Sync-Schema | stimmt (`vault-merge.ts:138-142`, `schema.ts:254-266`). **Ergänzung (K13):** Auch jedes lokale Speichern läuft durch `VaultSchema.parse` (`main/vault/crypto.ts:103`). Ohne Schemafeld verschwindet `treeActions` also schon beim Speichern, nicht erst beim Sync. `settings` wird beim Sync als ganzes Feld gemergt (`vault-merge.ts:324-329`): Ändern zwei Geräte gleichzeitig verschiedene Einstellungen, entsteht wie heute ein Konflikt (Minor M3). |
| Neu-Knopf-Ziel | stimmt (`App.tsx:1109` Fallback Wurzel, `:274` `canCreateFolder`). Der Fix der Recherche („`canCreateFolder` immer wahr“) ist unvollständig: **B4**. |
| Doppelklick heute | stimmt (`VaultTree.tsx:197`). Ein Doppelklick auf die Zeilenknöpfe erreicht den Namensknopf nicht. |
| „Enter: Ordner nichts“ (Recherche 2(6)) | **falsch** (K18): Enter auf dem Ordner-`<button>` löst den nativen Klick aus und wählt den Ordner aus (`onSelect`). |
| Labels über `labelKey: string` | **kompiliert nicht** (B2b): `t()` ist über `src/shared/i18n.d.ts` auf die Katalog-Keys typisiert. |
| Demo-Server meldet Docker | stimmt, aber für **jeden** SSH-Host auf Port 2222: `sshd.mjs:107` antwortet auf die Erkennungsabfrage immer `has:docker`. web-01, ops-01, mfa-01 und app-intern melden Docker, nie Podman und nie Proxmox. legacy-app (Port zu) und db-main (falsches Passwort) liefern `error`. prod-k8s nutzt web-01 als Zugang (`demo-setup.mjs:94-97`), sofern der Kubernetes-Fake läuft. |
| Bestehende run-app-Szenen | `menuItem(label)` (`screens.mjs:34`) nimmt den ersten nicht gesperrten `[role=menuitem]`, dessen Text mit dem Label beginnt. Die neuen Leisten-Einträge sind `menuitem` und stehen zuerst. `menuItem('Bearbeiten')` trifft dann „Bearbeiten…“ in der Leiste, mit derselben Wirkung. Keine Szene klickt `.tree-row-actions` oder „Neue Verbindung daneben“. `demo-setup.mjs:186-187` nutzt den Neu-Knopf bei ausgewähltem Wurzelknoten und bleibt gültig. |

---

## 3. Blocker (mit Fix)

**B1 – Der Wellenplan der Recherche lässt Typecheck nach Welle 2 rot.**
(a) T6 (Welle 2) übergibt `settings`, `onOpenSettings` und `onNewIn` an `<VaultTree>` (`App.tsx:1082-1084`). Die Props deklariert aber erst T7 in Welle 3. Überzählige JSX-Props sind ein TS-Fehler. (b) T1 importiert `TreeActionGroup` und `TreeActionBinding` aus `shared/vault/types.ts`, die T3 in derselben Welle anlegt. (c) T6 nutzt die neue `SettingsDialog`-Prop und den Fokuswert `'manageTreeActions'`.
*Fix:* Wellenplan §6. **Welle 0** = nur T3 (Typen und Schema). In Welle 2 besitzt T6 zusätzlich den Block `interface VaultTreeProps` in `VaultTree.tsx` (nur dieser Block, `:22-52`) und ergänzt dort die drei Props als **optional** (wörtlich §4.5). Die Destrukturierung und Nutzung macht T7 in Welle 3. `SettingsDialog`/`settings-sections.ts` gehören T5, die neue Prop dort ist optional. Merge-Reihenfolge in Welle 2: T4, T5, dann T6.

**B2 – i18n: Keys zu früh angelegt und nicht typsicher.**
(a) Die Recherche legt alle neuen Keys in T3 (Welle 1) an. Test (d) in `i18n-catalog.test.ts:99-118` zählt einen Key nur als benutzt, wenn `'ns:key'` wörtlich in Nicht-Test-Code steht. Keys für T4, T5 und T7 wären nach Welle 1 verwaist. (b) `t()` ist auf die Katalog-Keys typisiert (`src/shared/i18n.d.ts`). `TreeActionDef.labelKey: string` mit `t(def.labelKey)` kompiliert nicht. Ein Key, der im Code steht, aber im de-DE-Katalog fehlt, bricht den Typecheck.
*Fix:* Jeden Key legt der Task an, der ihn im Code benutzt, in **derselben** Welle (Liste §4.8). Pro Welle besitzt genau ein Task jede Locale-Datei. Labels laufen über Funktionen mit vollen Literalen (`treeActionLabel`, `treeBlockedText`, Muster `kindLabel` in `AiSettingsDialog.tsx:21-26`), nicht über ein `labelKey`-Feld. Wo es passende Keys schon gibt, werden sie wiederverwendet (§4.8). Dadurch verwaisen beim Umbau in Welle 3 keine Keys.

**B3 – Schema `quick ≤ 8` ist kleiner als die erlaubte Auswahl.**
Die SSH-Gruppe hat 11 schnellzugriff-fähige Aktionen (§4.1). Der Dialog verhindert nur Duplikate. Wer mehr als 8 hinzufügt, bekommt beim Speichern einen Fehler aus `VaultSchema.parse` (`crypto.ts:103`), und der Sync lehnt den Vault ab.
*Fix:* `quick: z.array(z.string().min(1).max(40)).max(16)`. Das liegt über der größten Gruppe. Der Dialog braucht keine eigene Grenze (§4.4).

**B4 – „Neuer Ordner“ bei ausgewählter Verbindung wirft.**
`handleCreateFolder` (`App.tsx:524-567`) ruft `addNode(vault.nodes, folder, selectedNodeId)`. Mit einer Verbindungs-ID findet `addNode` keinen Ordner und wirft `AppError('core.vaultFolderNotFound')` (`mutations.ts:62-64`), unbehandelt im Submit. Spec und Recherche machen nur `canCreateFolder` wahr.
*Fix (T6):* Das Ziel kommt aus einer reinen Funktion `newTargetFolder` (`src/renderer/src/new-target.ts`, §4.5): ausgewählter Ordner → dieser; ausgewählte Verbindung → ihr Ordner (`''` = Wurzel); nichts ausgewählt → `''`; Auswahl nicht mehr im Vault → `undefined`. `canCreateFolder = target !== undefined`. Der Zweig mit `app:errors.folderTargetRequired` bleibt (der Key bleibt benutzt). `addNode(…, target || undefined)`. Der Hinweis `app:sidebar.folderIn` nennt den Zielordner (Name des Ordners `target` oder `vault.name`). Das Verbindungsformular nutzt denselben Fallback (`initialParentId`).

**B5 – Spec ändert Enter auf Ordnern; die Vorgabe verlangt, Enter zu erhalten.**
Spec 2 sagt „Enter (… Ordner: auf/zu)“. Vorgabe §3 und Abnahme 2 verlangen, dass Enter seine bisherige Funktion behält. Heute wählt Enter einen Ordner aus (nativer Klick → `onSelect`), auf Verbindungen verbindet es (`VaultTree.tsx:199`).
*Fix (R-TC-5):* Enter bleibt **unverändert**. Verbindung: `onConnect(node.id)` mit `preventDefault`, wie heute, unabhängig vom Doppelklick. Ordner: kein Handler, der native Klick wählt aus. Auf/zu bleibt bei Pfeil links/rechts (`:207-214`) und beim Doppelklick, falls `toggle` gewählt ist.

**B6 – Ein Doppelklick auf einen Schnellzugriff führt die Aktion zweimal aus.**
Abnahme 6: „Doppelklicks auf Bedienelemente lösen keine zusätzliche Hostaktion aus.“ Ein `<button>` bekommt bei Doppelklick zwei `click`. Ein Doppelklick auf „SSH verbinden“ öffnet zwei Sitzungen (heute beim Verbinden-Knopf genauso).
*Fix (R-TC-6):* Schnellzugriffe und „…“ ignorieren jeden Klick mit `event.detail > 1`: `onClick={event => { if (event.detail > 1) return; … }}`. Tastaturauslösung hat `detail === 0` und bleibt wirksam. Dasselbe gilt für die Leisten-Einträge im Menü. Das Menü schließt beim ersten Klick, ein zweiter trifft es nicht mehr.

---

## 4. Vertrag (wörtlich, bindend für alle Tasks)

### 4.1 `src/shared/vault/types.ts` (T3) und `src/renderer/src/tree-actions.ts` (T1)

`types.ts`, Ergänzung vor `VaultSettings`:
```ts
/** Connection-type groups for tree quick actions and double-click (see tree-actions.ts). Ids are a contract: only add. */
export type TreeActionGroup = 'ssh' | 'sftp' | 'rdp' | 'local' | 'kubernetes' | 'folder';
/** Stored ids only; unknown ids are filtered when read (effectiveTreeActions). */
export interface TreeActionBinding { doubleClick?: string; quick?: string[] }
```
In `VaultSettings` als letztes Feld:
```ts
  /** Absent in older vaults: DEFAULT_TREE_ACTIONS apply per group. Travels with sync like viewColors. */
  treeActions?: Partial<Record<TreeActionGroup, TreeActionBinding>>;
```

`tree-actions.ts` (rein, keine React-, `window`- oder IPC-Zugriffe; `t` aus `./i18n` ist erlaubt wie in `container-tree.ts`):
```ts
import type { KubernetesConnectionNode, TreeActionGroup, VaultNode, VaultSettings } from '../../shared/vault/types';
import type { HostDiscovery } from './container-tree';
export type { TreeActionGroup } from '../../shared/vault/types';

export const TREE_ACTION_IDS = ['connect', 'files', 'edit', 'rename', 'docker', 'podman', 'cluster', 'containers',
  'runtimes', 'setupCluster', 'accessHost', 'connectAll', 'toggle', 'none'] as const;
export type TreeActionId = (typeof TREE_ACTION_IDS)[number];
export const TREE_ACTION_GROUPS = ['ssh', 'sftp', 'rdp', 'local', 'kubernetes', 'folder'] as const satisfies readonly TreeActionGroup[];

export interface TreeActionDef { id: TreeActionId; groups: readonly TreeActionGroup[]; quick: boolean; doubleClick: boolean }
export const TREE_ACTIONS: Readonly<Record<TreeActionId, TreeActionDef>>;
export interface TreeActionBindingValue { doubleClick: TreeActionId; quick: TreeActionId[] }
export const DEFAULT_TREE_ACTIONS: Readonly<Record<TreeActionGroup, TreeActionBindingValue>>;

export type TreeBlockedReason = 'disabled' | 'noDocker' | 'noPodman' | 'discoveryFailed' | 'noCluster' | 'noAccessHost';
export type TreeActionState = { kind: 'ready' } | { kind: 'blocked'; reason: TreeBlockedReason } | { kind: 'hidden' };

export interface TreeActionContext {
  nodes: VaultNode[];
  /** containers.state[node.id]; undefined = never checked (or no container support). */
  discovery: HostDiscovery | undefined;
  /** VaultTree got the containers prop (runtime entries and discovery offered). */
  containers: boolean;
  /** Tree search active: folders and hosts cannot expand. */
  searching: boolean;
  /** Ids whose handler prop is wired; others are 'hidden'. 'none' needs no entry. */
  wired: ReadonlySet<TreeActionId>;
}

export function treeActionGroup(node: VaultNode): TreeActionGroup;
/** Ids allowed in the group, in TREE_ACTION_IDS order. */
export function treeActionsFor(group: TreeActionGroup): TreeActionId[];
export function effectiveTreeActions(settings: VaultSettings | undefined, group: TreeActionGroup): TreeActionBindingValue;
export function treeActionState(id: TreeActionId, node: VaultNode, ctx: TreeActionContext): TreeActionState;
/** Effective quick ids of the node's group without 'hidden' ones, in order; limit 2 for the row, undefined for the menu bar. */
export function visibleQuickActions(node: VaultNode, settings: VaultSettings | undefined, ctx: TreeActionContext, limit?: number): TreeActionId[];
/** Clusters (not direct kubeconfig) whose accessHosts contain sshId, in tree order. */
export function clustersVia(nodes: VaultNode[], sshId: string): KubernetesConnectionNode[];
/** Target of the 'cluster' action: first enabled of clustersVia, else the first, else null. */
export function clusterTarget(nodes: VaultNode[], sshId: string): KubernetesConnectionNode | null;
/** New object; deletes the group when value equals the default, deletes treeActions when it becomes empty. Never mutates. */
export function withTreeActions(settings: VaultSettings, group: TreeActionGroup, value: TreeActionBindingValue): VaultSettings;
export function treeActionLabel(id: TreeActionId, group: TreeActionGroup): string;
export function treeBlockedText(reason: TreeBlockedReason): string;
```

`treeActionGroup`: Ordner → `folder`; Protokoll `ssh`/`sftp`/`rdp`/`kubernetes` → gleichnamig; `powershell`, `cmd`, `bash`, `zsh`, `fish`, `aicli` → `local`.

Aktionstabelle (`TREE_ACTIONS`):

| ID | Gruppen | quick | doubleClick | Label (`treeActionLabel`) |
|---|---|---|---|---|
| `connect` | ssh, sftp, rdp, local, kubernetes | ja | ja | ssh: `vault:treeActions.connectSsh`; sonst `common:actions.connect` |
| `files` | ssh | ja | ja | `vault:tree.openFiles` |
| `edit` | alle sechs | ja | ja | `vault:treeActions.edit` |
| `rename` | alle sechs | ja | **nein** | `common:actions.rename` |
| `docker` | ssh | ja | ja | `vault:treeActions.docker` |
| `podman` | ssh | ja | ja | `vault:treeActions.podman` |
| `cluster` | ssh | ja | ja | `vault:treeActions.cluster` |
| `containers` | ssh | ja | ja | `vault:tree.openContainerView` |
| `runtimes` | ssh | ja | ja | `vault:tree.showRuntimes` |
| `setupCluster` | ssh | ja | ja | `vault:tree.setupCluster` |
| `accessHost` | kubernetes | ja | ja | `vault:tree.openAccessHost` |
| `connectAll` | folder | ja | ja | `vault:tree.connectAll` |
| `toggle` | ssh, folder | ja | ja | `vault:treeActions.toggle` |
| `none` | alle sechs | **nein** | ja | `vault:treeActions.none` |

`DEFAULT_TREE_ACTIONS`: ssh `{ doubleClick: 'connect', quick: ['connect', 'files', 'edit'] }`; sftp, rdp, local, kubernetes `{ doubleClick: 'connect', quick: ['connect', 'edit'] }`; folder `{ doubleClick: 'toggle', quick: ['edit', 'rename'] }`.

`effectiveTreeActions`: `binding = settings?.treeActions?.[group]`. `doubleClick` = `binding.doubleClick`, wenn es eine bekannte ID der Gruppe mit `doubleClick: true` ist, sonst der Standard. `quick`: Ist `binding.quick` ein Array, werden bekannte, gruppeneigene, quick-fähige IDs in Reihenfolge behalten, jede nur beim ersten Vorkommen. `[]` bleibt leer. Fehlt `binding.quick`, gilt der Standard.

`treeActionState`, Prüfreihenfolge: (1) ID nicht in der Gruppe des Knotens → `hidden`. (2) `id !== 'none'` und nicht in `ctx.wired` → `hidden`. (3) Regeln je ID („deaktiviert“ = `node.type === 'connection' && node.disabled`):

| ID | Regel |
|---|---|
| `connect`, `files`, `containers`, `setupCluster` | `containers` zusätzlich `hidden`, wenn `!ctx.containers`; deaktiviert → `blocked('disabled')`; sonst `ready` |
| `edit`, `rename`, `connectAll`, `none` | `ready` |
| `docker` / `podman` | `!ctx.containers` → `hidden`; deaktiviert → `blocked('disabled')`; `discovery` fehlt oder `loading` → `ready`; `ready` (auch `refreshing`) mit Laufzeit in `result.runtimes` → `ready`, ohne → `blocked('noDocker')` bzw. `blocked('noPodman')`; `error` → `blocked('discoveryFailed')` |
| `cluster` | deaktiviert → `blocked('disabled')`; `clustersVia` leer → `blocked('noCluster')`; sonst `ready` |
| `runtimes` | `!ctx.containers` → `hidden`; deaktiviert → `blocked('disabled')`; sonst `ready` |
| `accessHost` | `isDirectKubeconfig(node.kubeconfig)` → `hidden`; `firstActiveAccessHost` (`cluster-form.ts:72`) `null` → `blocked('noAccessHost')`; sonst `ready` |
| `toggle` | Ordner: `searching` → `hidden`, sonst `ready`. SSH: `!ctx.containers`, deaktiviert oder `searching` → `hidden` (entspricht `isHost`, `VaultTree.tsx:81`), sonst `ready` |

`treeBlockedText`: `disabled` → `vault:disabled`; `noAccessHost` → `vault:tree.noAccessHost`; `noDocker`, `noPodman`, `discoveryFailed`, `noCluster` → `vault:tree.blocked.<reason>`. Volle Literale je Zweig.

`clustersVia`: alle Verbindungen mit `protocol === 'kubernetes'`, `!isDirectKubeconfig(kubeconfig)` und `accessHosts.includes(sshId)`. Flach über `flattenConnections` (`cluster-form.ts:11`).

### 4.2 `src/renderer/src/components/ContextMenu.tsx` (T2)

```ts
export interface ContextMenuBarItem {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** Reason shown as tooltip; the item stays focusable and clickable (aria-disabled), onSelect reports the reason. */
  blocked?: string;
}
export type ContextMenuEntry =
  | { kind: 'item'; label: string; onSelect: () => void; disabled?: boolean; hint?: string }
  | { kind: 'heading'; label: string }
  | { kind: 'separator' }
  | { kind: 'title'; label: string; hint?: string }
  | { kind: 'bar'; items: ContextMenuBarItem[] };
/** Next index inside the bar for ArrowLeft/ArrowRight, wrapping. */
export function barStep(key: 'ArrowLeft' | 'ArrowRight', index: number, count: number): number;
```
- `title`: `<div className="context-menu-title" role="presentation"><span>{label}</span>{hint && <small>{hint}</small>}</div>`.
- `bar`: `<div className="context-menu-bar" role="presentation">` (kein eigener Key). Jeder Eintrag ist `<button type="button" role="menuitem" className="context-menu-bar-item" aria-disabled={blocked ? true : undefined} title={blocked ?? label}>` mit Icon über dem Label. Klick: `if (event.detail > 1) return; onClose(); item.onSelect();`.
- Tastatur: Auf/Ab/Home/End wie heute über alle `[role=menuitem]:not(:disabled)` in DOM-Reihenfolge. Links/rechts nur, wenn der Fokus in `.context-menu-bar` liegt, per `barStep` innerhalb der Leiste. Der erste Fokus geht wie heute auf den ersten Eintrag (`:43`), also auf die Leiste.
- Bestehende Aufrufer bleiben unverändert (die Union wird nur erweitert; `ContainerView.tsx:172` und `ClusterView.tsx:297` bilden *auf* den Typ ab).

CSS (T2, `navigation-ui.css`, neue Regeln hinter `:64`, nur Tokens, keine Bewegung): `.context-menu-title` (Label `--fs-md`, `font-weight: 600`, Hint `--fs-xs`, `--color-text-muted`, Innenabstand `--space-6 --space-10`). `.context-menu-bar` (`display: flex; flex-wrap: wrap; gap: var(--space-4); padding: var(--space-4)`). `.context-menu-bar-item` (Spalte, Icon über Label, `--fs-xs`, `min-width: calc(var(--control-md) * 2)`). Die Leisten-Regeln brauchen eine Spezifität über `.context-menu [role="menuitem"]` (`:59`), also z. B. `.context-menu .context-menu-bar-item`. Dazu `[aria-disabled='true']` gedämpft wie `:61`. Die Klassen funktionieren auch auf `<span>`, weil T5 sie in der Vorschau nutzt.

### 4.3 `src/renderer/src/vault-tree-menu.ts` (T4)

```ts
import type { ContextMenuEntry } from './components/ContextMenu';
import type { TreeActionContext, TreeActionGroup, TreeActionId } from './tree-actions';
import type { VaultNode, VaultSettings } from '../../shared/vault/types';

export interface TreeMenuContext extends TreeActionContext {
  node: VaultNode;
  settings: VaultSettings | undefined;
}
export interface TreeMenuHandlers {
  /** Runs through VaultTree.runAction (state checked at execution). */
  run: (id: TreeActionId) => void;
  /** Opens one linked cluster (VaultTree: onConnect). */
  openCluster: (clusterId: string) => void;
  toggleDisabled?: () => void;
  remove?: () => void;
  openSettings?: (group: TreeActionGroup) => void;
  /** Folders only: opens the existing "Neu" menu bound to this folder at the menu position. */
  newIn?: () => void;
}
export function treeMenuFor(ctx: TreeMenuContext, handlers: TreeMenuHandlers): ContextMenuEntry[];
```
Icons der Leiste entstehen mit `createElement(TreeActionIcon, { id })` (die Datei bleibt `.ts`).

Aufbau (bindend, R-TC-3). Jede Gruppe ist eine Liste. Nicht leere Gruppen bekommen genau einen vorangestellten `separator`. Nie zwei Trenner hintereinander, nie ein Trenner am Ende. `bar` = `visibleQuickActions(node, settings, ctx)` (alle, nicht nur zwei). IDs in der Leiste fehlen in den Gruppen. `hidden` fehlt überall. `blocked` erscheint in Gruppen als `{ kind: 'item', disabled: true, hint: treeBlockedText(reason) }`, in der Leiste als `blocked: treeBlockedText(reason)`. Jedes `onSelect` einer Aktion ist `() => handlers.run(id)`.

1. `{ kind: 'title', label: node.name, hint }`, `hint` = Ordner `t('vault:tree.typeFolder')`, sonst `protocolLabel(node.protocol)`.
2. `{ kind: 'bar', items }`, nur wenn `items.length > 0`.
3. **Öffnen:** ssh `connect, files`; sftp/rdp/local `connect`; kubernetes `connect, accessHost` (Hint am `accessHost`-Eintrag: Name des Zugangs-Hosts oder `vault:tree.noAccessHost`, wie `VaultTree.tsx:170`); folder `connectAll` (Hint `vault:tree.connectAllHint`).
4. **Erkannte Dienste** (nur ssh, nur wenn der Host nicht deaktiviert ist): zuerst `{ kind: 'heading', label: t('vault:tree.groupServices') }`. Dann `docker` und `podman`, nur bei `discovery.status === 'ready'` mit der Laufzeit in `result.runtimes` und nicht in der Leiste. Dann je Cluster aus `clustersVia` ein Eintrag `t('vault:tree.openCluster', { name })` → `handlers.openCluster(cluster.id)`; deaktivierte Cluster `disabled` mit Hint `vault:disabled`. Steht `cluster` in der Leiste, fehlt der Cluster aus `clusterTarget`. Ohne Einträge entfällt die Gruppe samt Überschrift.
5. **Weitere Hostfunktionen** (ssh): `runtimes, containers, setupCluster`.
6. **Neu** (folder, nur mit `handlers.newIn`): `t('vault:tree.newIn', { name: node.name })`.
7. **Verwaltung:** `edit`, `rename` (Hint `F2`), bei Verbindungen `toggleDisabled` (Label `vault:tree.enable`/`vault:tree.disable`, Hint `vault:tree.disableHint` nur beim Deaktivieren, `disabled: !handlers.toggleDisabled`).
8. **Einstellungen…** (nur mit `handlers.openSettings`): `t('vault:tree.treeSettings')` → `openSettings(treeActionGroup(node))`.
9. **Löschen…:** `t('vault:tree.deleteItem')`, Hint `common:keys.del`, `disabled: !handlers.remove`.

Hints für den Doppelklick: Der Gruppeneintrag `connect` trägt `t('vault:tree.connectHint')`, wenn der effektive Doppelklick `connect` ist, sonst den Literal `'Enter'`. Jeder andere Gruppeneintrag, dessen ID der effektive Doppelklick ist, trägt `t('vault:tree.doubleClickHint')`. Eine Sperr-Begründung geht jedem anderen Hint vor. Der Hint `F2` am Umbenennen-Eintrag bleibt.

Nicht im Menü (R-TC-4): `toggle` (Navigation über Pfeil, Doppelklick, Leiste) und `none`. Kein Eintrag aus `NEW_CONNECTION_KINDS`, kein FTP, kein „Neuer Ordner“ in Host-, Verbindungs- und Ordnermenü. Leere Fläche: unverändert in `VaultTree` (`:153-155`), nicht in `treeMenuFor`. Kindeinträge: unverändert (`ContainerChildren.tsx`).

### 4.4 `src/shared/vault/schema.ts` (T3)

```ts
const TreeActionBindingSchema = z.object({
  doubleClick: z.string().min(1).max(40).optional(),
  quick: z.array(z.string().min(1).max(40)).max(16).optional(),
});
// in VaultSettingsSchema, after viewColors:
    treeActions: z.object({
        ssh: TreeActionBindingSchema.optional(), sftp: TreeActionBindingSchema.optional(), rdp: TreeActionBindingSchema.optional(),
        local: TreeActionBindingSchema.optional(), kubernetes: TreeActionBindingSchema.optional(), folder: TreeActionBindingSchema.optional(),
    }).optional(), // not .strict(): unknown ids stay strings and are filtered by effectiveTreeActions
```
Unbekannte Gruppen-Keys streift Zod. Der Sync lehnt so einen Vault ab („normalized“, `vault-merge.ts:142`), wie bei `viewColors`. Das ist akzeptiert.

### 4.5 `VaultTree`, `App`, `new-target.ts` (T6 und T7)

`VaultTreeProps`, Ergänzung durch **T6** (nur dieser Block, alles optional):
```ts
  /** Vault settings; treeActions decides quick actions and double-click. Omitted = defaults. */
  settings?: VaultSettings;
  /** Context menu "Einstellungen…": opens the tree controls dialog for this group. */
  onOpenSettings?: (group: TreeActionGroup) => void;
  /** Folder menu "Neu in „X“…": opens the existing "Neu" menu bound to folderId at (x, y). */
  onNewIn?: (folderId: string, x: number, y: number) => void;
```
Keine `notify`-Prop (R-TC-9): `VaultTree` importiert `notify` aus `../notice-store` und `disabledTitle`/`disabledNotice` aus `../vault-notices`.

`src/renderer/src/new-target.ts` (T6, neu):
```ts
/** Folder for "Neu": selected folder; parent of a selected connection ('' = root); '' without selection; undefined if the selection is gone. */
export function newTargetFolder(nodes: VaultNode[], selectedNodeId: string | null): string | undefined;
```

`App.tsx` (T6):
- `type AppDialog` bekommt `| { kind: 'treeActions'; group: TreeActionGroup; backToSettings: boolean }`. Der Fokus-Union von `settings` kommt `'manageTreeActions'` hinzu.
- `newMenu: { x: number; y: number; parentId?: string } | null`.
- `const folderTarget = vault ? newTargetFolder(vault.nodes, selectedNodeId) : undefined; const canCreateFolder = folderTarget !== undefined;`. `handleCreateFolder` → `addNode(vault.nodes, folder, folderTarget || undefined)`. `folderIn` nennt den Ordner `folderTarget` bzw. `vault.name`.
- `initialParentId` im Neu-Fall: `newConnectionTarget.parentId ?? folderTarget ?? ''`.
- Neu-Menü: Mit `parentId` lautet die Überschrift `t('vault:tree.newConnectionIn', { name: <Ordnername> })`, die Protokolle rufen `newConnection(protocol, parentId)`, „Neuer Ordner“ ruft `newFolder(parentId)`. Ohne `parentId` bleibt alles wie heute (`newConnection(protocol)`, `setShowFolderForm(true)`). Import bleibt in beiden Fällen.
- `<VaultTree … settings={vault.settings} onOpenSettings={group => setAppDialog({ kind: 'treeActions', group, backToSettings: false })} onNewIn={(folderId, x, y) => setNewMenu({ x, y, parentId: folderId })} />`.
- `{appDialog?.kind === 'treeActions' && <TreeActionsDialog settings={vault.settings} initialGroup={appDialog.group} busy={busy} onSave={settings => persistVault({ ...vault, settings })} onClose={() => appDialog.backToSettings ? setAppDialog({ kind: 'settings', instant: true, focus: 'manageTreeActions' }) : closeDialogs()} />}`.
- `SettingsDialog`: `onManageTreeActions={() => { if (settingsVault) setAppDialog({ kind: 'treeActions', group: 'ssh', backToSettings: true }); }}`.
- Sperren schließt den Dialog schon heute (`afterLock`, `App.tsx:714`).

`VaultTree.tsx` (T7):
- `ctx: TreeActionContext` je Knoten: `nodes`, `discovery: containers?.state[node.id]`, `containers: Boolean(containers)`, `searching`, `wired`. `wired` enthält `connect`/`cluster`/`accessHost` bei `onConnect`, `files` bei `onOpenFiles`, `edit` bei `onEdit`, `rename` bei `onRename`, `docker`/`podman` bei `containers?.onOpenView`, `containers` bei `onOpenContainerView`, `runtimes` bei `containers`, `setupCluster` bei `onSetupCluster`, `connectAll` bei `onConnectAll`, `toggle` immer.
- `runAction(node, id)` ist der einzige Ausführungsweg für Doppelklick, Schnellzugriffe und Menü:
  ```
  if (disabled) return;                                   // busy
  const state = treeActionState(id, node, ctxFor(node));  // evaluated now, not at render
  if (state.kind === 'hidden') return;
  if (state.kind === 'blocked') { reason 'disabled' && connection → notify.info(disabledTitle(), { body: disabledNotice(node) }); else notify.info(treeBlockedText(reason)); return; }
  connect → onConnect(node.id) · files → onOpenFiles(node.id) (new tab, R-TC-8) · edit → onEdit(node.id) · rename → beginRename(node)
  docker|podman → containers.onOpenView(node.id, id) (focuses an open view) · cluster → onConnect(clusterTarget(nodes, node.id)!.id)
  containers → onOpenContainerView(node.id) · runtimes → expandedHosts.has ? containers.onExpand(id) : toggleHost(id)   (unchanged, :173)
  setupCluster → onSetupCluster(node.id) · accessHost → onConnect(firstActiveAccessHost(nodes, node)!.id)
  connectAll → onConnectAll(node.id) · toggle → folder: toggle(node.id), ssh: toggleHost(node.id) · none → nothing
  ```
- Namensknopf: `onDoubleClick={() => runAction(node, effectiveTreeActions(settings, treeActionGroup(node)).doubleClick)}`. Enter, F2, Entf, Menütaste und Pfeile bleiben wie in `:199-214` (B5).
- `.tree-row-actions` = `visibleQuickActions(node, settings, ctx, 2)` als Knöpfe plus fester „…“-Knopf. Der „…“-Knopf erscheint auch bei leerer Liste. Wörtlich:
  ```tsx
  <button type="button" disabled={disabled} aria-disabled={blocked ? true : undefined}
    aria-label={t('vault:tree.actionFor', { action: label, name: node.name })} title={blocked ? `${label} — ${treeBlockedText(reason)}` : label}
    onClick={event => { if (event.detail > 1) return; runAction(node, id); }}><TreeActionIcon id={id} /></button>
  <button type="button" disabled={disabled} aria-haspopup="menu" aria-expanded={menu?.node?.id === node.id}
    aria-label={t('vault:tree.moreActions', { name: node.name })} title={t('vault:tree.moreActions', { name: node.name })}
    onClick={event => { if (event.detail > 1) return; const rect = event.currentTarget.getBoundingClientRect(); openMenu(rect.left, rect.bottom, node); }}><TreeMoreIcon /></button>
  ```
- Menü: `entries={menu.node ? treeMenuFor({ ...ctxFor(menu.node), node: menu.node, settings }, handlers) : rootEntries()}`. `rootEntries` ist der heutige Knoten-lose Zweig (`:153-155`) samt `createEntries` und bleibt unverändert. Handler: `run: id => runAction(menu.node, id)`, `openCluster: id => onConnect?.(id)`, `toggleDisabled`, `remove`, `openSettings: onOpenSettings`, `newIn: onNewIn ? () => onNewIn(menu.node.id, menu.x, menu.y) : undefined`.
- Menütaste-Dedupe (K15): Im `onKeyDown` des Namensknopfs `markKeyMenu()`, im `onContextMenu` der Zeile `if (isKeyboardContextMenu(event)) return;` nach `preventDefault/stopPropagation` (`kube-menu-trigger.ts:15-22`).
- Rechtsklick ändert die Auswahl nicht (R-TC-7, wie heute).

### 4.6 Zeilen-CSS (T7, `navigation-ui.css`, nur Zeilenregeln `:19-29`)

`:28-29` (Opazität) werden ersetzt durch:
```css
.tree-row-actions { display: flex; flex-shrink: 0; gap: var(--space-2); padding-right: var(--space-4); }
/* Quick actions take space only on hover, focus or selection, so other rows show the full name (no motion, gate). */
.vault-tree-row:not(:hover):not(:focus-within):not(.is-selected) .tree-row-actions { display: none; }
.tree-row-actions button[aria-disabled='true'] { color: var(--color-text-muted); opacity: .5; }
```
`:19` bleibt (26-px-Knöpfe, `min-height: var(--control-sm)` innerhalb der 32-px-Zeile, also stabile Zeilenhöhe). Ellipsis und Tooltip gibt es schon (`:26`, `title` `:196`). Ein sichtbarer Fokus kommt aus den globalen Button-Regeln. T7 prüft das im Screenshot.

### 4.7 `TreeActionsDialog` und Entwurfslogik (T5, T9)

`src/renderer/src/tree-actions-draft.ts` (T5, rein):
```ts
export type TreeActionsDraft = Record<TreeActionGroup, TreeActionBindingValue>;
export function draftFromSettings(settings: VaultSettings | undefined): TreeActionsDraft;              // effectiveTreeActions per group
export function settingsFromDraft(settings: VaultSettings, draft: TreeActionsDraft): VaultSettings;    // withTreeActions per group
export function doubleClickOptions(group: TreeActionGroup): TreeActionId[];                           // doubleClick-capable ids of the group, 'none' last
export function quickCandidates(group: TreeActionGroup, quick: readonly TreeActionId[]): TreeActionId[]; // quick-capable, not yet in the list
export function addQuick(quick: readonly TreeActionId[], id: TreeActionId): TreeActionId[];          // appends if absent
export function removeQuick(quick: readonly TreeActionId[], index: number): TreeActionId[];
export function moveQuick(quick: readonly TreeActionId[], from: number, to: number): TreeActionId[]; // to clamped to [0, length-1]
export function resetGroup(draft: TreeActionsDraft, group: TreeActionGroup): TreeActionsDraft;      // only this group back to DEFAULT
```
T9 ergänzt `export function dropIndex(from: number, over: number, position: 'before' | 'after'): number` (Zielindex für `moveQuick`).

`src/renderer/src/components/TreeActionsDialog.tsx` (T5):
```ts
export interface TreeActionsDialogProps {
  settings: VaultSettings;
  /** Preselected in "Gilt für". */
  initialGroup: TreeActionGroup;
  busy: boolean;
  onSave: (settings: VaultSettings) => Promise<boolean>;
  onClose: () => void;
}
export function TreeActionsDialog(props: TreeActionsDialogProps): JSX.Element;
```
- `<dialog className="confirm-dialog tree-actions-dialog" data-instant="" aria-labelledby=…>`, immer sofort (R-TC-10). `showModal()` im Effekt, `useNativeSurfaceBlock(true)`. `onCancel`: `preventDefault`, ohne `busy` → `onClose()` (Esc = Abbrechen).
- Der Entwurf hält alle sechs Gruppen (`draftFromSettings`). Ein Gruppenwechsel verwirft nichts. „Standard wiederherstellen“ setzt nur die gewählte Gruppe zurück (`resetGroup`). „Abbrechen“ verwirft alles. „Speichern“ ruft `onSave(settingsFromDraft(settings, draft))` auf. Bei `true` folgt `onClose()`, sonst oder bei einer Ausnahme `.field-error` mit `app:treeActionsDialog.saveFailed`. Während `busy` sind alle Eingaben gesperrt.
- Aufbau: `h2` (`title`). `.settings-field` „Gilt für“ (`<select>` der sechs Gruppen). `p.settings-hint` (`scopeHint`). `.settings-field` „Doppelklick“ (`<select>`, `doubleClickOptions`, Labels `treeActionLabel(id, group)`). Abschnitt „Schnellzugriffe“: `<ol className="tree-actions-list">`, je Eintrag `li` mit `tabIndex={0}`, Icon, Label und drei Icon-Knöpfen. „Nach oben“/„Nach unten“ (`aria-label` `moveUpNamed`/`moveDownNamed`, `title` `moveUp`/`moveDown`, am Rand `disabled`), „Entfernen“ (`aria-label` `removeNamed`, `title` `common:actions.remove`). Alt+Pfeil hoch/runter auf `li` oder Knopf verschiebt den Eintrag, der Fokus folgt ihm. Bei leerer Liste `quickEmpty`. Darunter `<select aria-label={addLabel}>` mit `quickCandidates` und Knopf `add` (gesperrt ohne Kandidaten). `p.settings-hint` `quickHint` und `keyboardHint`.
- Vorschau (`aria-hidden="true"`, nur `<span>`, nichts fokussierbar): eine Musterzeile in eigenem Stil `.tree-actions-preview-row` (Name `sampleName` bzw. für `folder` `sampleFolder`, die ersten zwei Einträge als Icons, dazu „…“). Darunter die Leiste mit `.context-menu-bar`/`.context-menu-bar-item` (alle Einträge mit Label, aus T2).
- Fußzeile `.form-actions`: `reset` (`secondary-button`), `common:actions.cancel`, `common:actions.save`.

T9 (Pflicht, R-TC-11): `li draggable` (außer bei `busy`), MIME `application/x-shellherd-tree-action`. Beim Ziehen über einen Eintrag entscheidet die Mitte über davor/danach (`.is-drop-before`/`.is-drop-after`, Inset-Schatten mit `--color-accent` wie `navigation-ui.css:71-72`). `.is-dragging` mit Opazität. Drop → `moveQuick(from, dropIndex(…))`. Keine Bewegung.

`SettingsDialog.tsx` (T5): neue optionale Prop `onManageTreeActions?: () => void`. `initialFocus` um `'manageTreeActions'` erweitert, mit Ref auf den neuen Knopf. Im Abschnitt `connections` hinter dem Server-Schlüssel-Hinweis (`:276`): `<button ref={treeActionsRef} type="button" className="secondary-button settings-tree-actions" disabled={busy} aria-describedby={`${id}-treeactions-hint`} onClick={onManageTreeActions}>{t('app:settings.treeActions.manage')}</button><p className="settings-hint" id={`${id}-treeactions-hint`}>{t('app:settings.treeActions.hint')}</p>`, nur wenn die Prop gesetzt ist. `settings-sections.ts`: `initialSettingsSection` bildet `'manageTreeActions'` auf `'connections'` ab (Parametertyp erweitern).

### 4.8 i18n-Keys (vollständig; Task = legt an und benutzt in derselben Welle)

Ellipse immer `…` ohne Leerzeichen, de-DE mit „…“-Anführungen, en-US mit “…”.

**T1 (Welle 1), `vault.json`:**

| Key | de-DE | en-US |
|---|---|---|
| `vault:treeActions.connectSsh` | SSH verbinden | Connect via SSH |
| `vault:treeActions.edit` | Bearbeiten… | Edit… |
| `vault:treeActions.docker` | Docker öffnen | Open Docker |
| `vault:treeActions.podman` | Podman öffnen | Open Podman |
| `vault:treeActions.cluster` | Cluster öffnen | Open cluster |
| `vault:treeActions.toggle` | Auf-/Zuklappen | Expand/collapse |
| `vault:treeActions.none` | Keine Aktion | No action |
| `vault:tree.blocked.noDocker` | Docker wurde auf diesem Host nicht erkannt. | Docker was not detected on this host. |
| `vault:tree.blocked.noPodman` | Podman wurde auf diesem Host nicht erkannt. | Podman was not detected on this host. |
| `vault:tree.blocked.discoveryFailed` | Die Laufzeiten dieses Hosts konnten nicht geprüft werden. | The runtimes of this host could not be checked. |
| `vault:tree.blocked.noCluster` | Kein Cluster nutzt diesen Host als Zugang. | No cluster uses this host for access. |

Wiederverwendet (T1/T4 referenzieren sie wörtlich, damit sie nach Welle 3 nicht verwaisen): `common:actions.connect`, `common:actions.rename`, `common:keys.del`, `vault:disabled`, `vault:tree.openFiles`, `vault:tree.openContainerView`, `vault:tree.showRuntimes`, `vault:tree.setupCluster`, `vault:tree.openAccessHost`, `vault:tree.noAccessHost`, `vault:tree.connectAll`, `vault:tree.connectAllHint`, `vault:tree.enable`, `vault:tree.disable`, `vault:tree.disableHint`.

**T4 (Welle 2), `vault.json`:**

| Key | de-DE | en-US |
|---|---|---|
| `vault:tree.typeFolder` | Ordner | Folder |
| `vault:tree.groupServices` | Erkannte Dienste | Detected services |
| `vault:tree.openCluster` | Cluster „{{name}}“ öffnen | Open cluster “{{name}}” |
| `vault:tree.connectHint` | Doppelklick · Enter | Double-click · Enter |
| `vault:tree.doubleClickHint` | Doppelklick | Double-click |
| `vault:tree.treeSettings` | Einstellungen… | Settings… |
| `vault:tree.deleteItem` | Löschen… | Delete… |
| `vault:tree.newIn` | Neu in „{{name}}“… | New in “{{name}}”… |

**T5 (Welle 2), `app.json`:**

| Key | de-DE | en-US |
|---|---|---|
| `app:treeActionsDialog.title` | Bedienung des Verbindungsbaums | Connection tree controls |
| `app:treeActionsDialog.appliesTo` | Gilt für | Applies to |
| `app:treeActionsDialog.scopeHint` | Gilt für alle Einträge dieses Typs in diesem Vault, auch auf anderen Geräten mit Sync. | Applies to all entries of this type in this vault, also on other synced devices. |
| `app:treeActionsDialog.group.ssh` | SSH-Verbindungen | SSH connections |
| `app:treeActionsDialog.group.sftp` | SFTP-Verbindungen | SFTP connections |
| `app:treeActionsDialog.group.rdp` | Remotedesktop-Verbindungen | Remote desktop connections |
| `app:treeActionsDialog.group.local` | Lokale Terminals und KI-Agenten | Local terminals and AI agents |
| `app:treeActionsDialog.group.kubernetes` | Kubernetes-Cluster | Kubernetes clusters |
| `app:treeActionsDialog.group.folder` | Ordner | Folders |
| `app:treeActionsDialog.doubleClick` | Doppelklick | Double-click |
| `app:treeActionsDialog.quick` | Schnellzugriffe | Quick actions |
| `app:treeActionsDialog.quickHint` | Die ersten zwei erscheinen in der Zeile, alle in der Leiste des Rechtsklickmenüs. | The first two appear in the row, all of them in the context menu bar. |
| `app:treeActionsDialog.quickEmpty` | Keine Schnellzugriffe. Alle Aktionen bleiben über das Menü erreichbar. | No quick actions. All actions stay available in the menu. |
| `app:treeActionsDialog.keyboardHint` | Reihenfolge ändern: ziehen oder Alt+Pfeil nach oben/unten. | Change the order: drag or press Alt+Up/Down. |
| `app:treeActionsDialog.addLabel` | Aktion hinzufügen | Add action |
| `app:treeActionsDialog.add` | Hinzufügen | Add |
| `app:treeActionsDialog.moveUp` | Nach oben | Move up |
| `app:treeActionsDialog.moveDown` | Nach unten | Move down |
| `app:treeActionsDialog.moveUpNamed` | {{action}} nach oben | Move {{action}} up |
| `app:treeActionsDialog.moveDownNamed` | {{action}} nach unten | Move {{action}} down |
| `app:treeActionsDialog.removeNamed` | {{action}} entfernen | Remove {{action}} |
| `app:treeActionsDialog.preview` | Vorschau | Preview |
| `app:treeActionsDialog.sampleName` | web-01 | web-01 |
| `app:treeActionsDialog.sampleFolder` | Produktion | Production |
| `app:treeActionsDialog.reset` | Standard wiederherstellen | Restore defaults |
| `app:treeActionsDialog.saveFailed` | Nicht gespeichert. | Not saved. |
| `app:settings.treeActions.manage` | Bedienung des Verbindungsbaums… | Connection tree controls… |
| `app:settings.treeActions.hint` | Doppelklick und Schnellzugriffe je Verbindungstyp. | Double-click and quick actions per connection type. |

Gruppenlabels über eine Map mit vollen Literalen (`groupLabel(group)`), keine Key-Zusammensetzung.

**T7 (Welle 3), `vault.json`:** neu `vault:tree.moreActions` „Weitere Aktionen für {{name}}“ / „More actions for {{name}}“ und `vault:tree.actionFor` „{{action}}: {{name}}“ / „{{action}}: {{name}}“. **Gelöscht** (in beiden Sprachen, zusammen mit der letzten Verwendung in `VaultTree.tsx`): `vault:tree.connectNamed`, `vault:tree.connectTitle`, `vault:tree.editNamed`, `vault:tree.renameNamed`, `vault:tree.renameTitle`, `vault:tree.newConnectionBeside`.

**Bleiben** (weiter benutzt): `vault:tree.newConnectionIn` (App, Neu-Menü gebunden), `vault:tree.newConnection`, `vault:tree.newFolder`, `vault:tree.menuCreate`, `vault:tree.findRuntimes`, `vault:tree.openLocalView` (Wurzelmenü), `vault:tree.menuLabel`, `common:actions.edit` (FilePane), `common:actions.delete` (FilePane u. a.), `common:planned` (App, Wurzelmenü), `app:errors.folderTargetRequired` (B4).

T9, T8, T10 legen keine Keys an.

---

## 5. Korrekturen

### Important

**K1 – Motion-Gate: Der Dialog ist per Tastatur erreichbar.** Spec 5/Recherche 3.5 lassen ihn wie „Übrige Dialoge“ animieren, mit Ausnahme beim Öffnen per Tastatur aus dem Menü. `ContextMenu` unterscheidet Klick und Tastatur aber nicht. *Fix (R-TC-10):* `TreeActionsDialog` trägt immer `data-instant`. Gate-Zeile in §6/T8.

**K2 – Sperrgründe als Codes statt Text, kein `noHandler`.** `treeActionState` liefert `TreeBlockedReason`. Den Text liefert `treeBlockedText`, das macht Tests sprachunabhängig. Fehlt ein Handler, ist die Aktion `hidden` (heute fehlen solche Einträge oder sind gesperrt; die App verdrahtet alle). `vault:tree.blocked.noHandler` entfällt.

**K3 – „Bearbeiten…“ mit Auslassungspunkten.** Die Vorgabe schreibt „Bearbeiten …“ (Menü und Beispiel). Recherche 3.3 wollte den bestehenden Key ohne Punkte. *Fix (R-TC-12):* neuer Key `vault:treeActions.edit` „Bearbeiten…“. `common:actions.edit` bleibt für FilePane.

**K4 – `files` öffnet immer einen neuen Tab.** Recherche 3.1 nennt `onOpenFiles(id, true)` (fokussieren). Das heutige Menü „SFTP öffnen“ öffnet immer einen neuen Tab (`VaultTree.tsx:167`), der Doppelklick auf `connect` ebenso. *Fix (R-TC-8):* `files` → `onOpenFiles(node.id)` (neuer Tab) für Doppelklick, Schnellzugriff und Menü. `docker`/`podman` fokussieren wie der Kindeintrag. Der Kindeintrag `SFTP` bleibt beim Fokussieren.

**K5 – Gruppenüberschriften.** Die Vorgabe verlangt optische Trennung, keine Überschriften. *Fix (R-TC-3):* Trenner zwischen allen Gruppen, eine Überschrift nur über „Erkannte Dienste“ (dynamischer Inhalt). Die Keys `groupOpen`, `groupHost` und `groupManage` der Recherche entfallen.

**K6 – Cluster doppelt in Leiste und Gruppe.** Steht `cluster` in der Leiste, öffnet die Leiste `clusterTarget`. Dieser Cluster fehlt dann in „Erkannte Dienste“ (§4.3 Punkt 4). Die Konfiguration gilt je Typ, deshalb kann `cluster` nicht nur bei Hosts mit Cluster konfigurierbar sein (Recherche 2(3) widerspricht dem Typmodell). Es ist immer wählbar, ohne Cluster ist es `blocked('noCluster')`.

**K7 – Deaktivierter Host.** „Erkannte Dienste“ entfällt ganz (auch bei veraltetem `ready`). Alle hostgebundenen Aktionen sind `blocked('disabled')`, `toggle` ist `hidden`.

**K8 – Hinweis bei deaktivierter Verbindung.** `runAction` nutzt für `disabled` denselben Hinweis wie die App (`notify.info(disabledTitle(), { body: disabledNotice(node) })`, `App.tsx:134`), keinen neuen Text.

**K9 – Keine `notify`-Prop.** `VaultTree` importiert `notify` direkt (R-TC-9). Die Prop-Liste der Aufgabe („`notify?`“) entfällt.

**K10 – `SettingsDialog.tsx` und `settings-sections.ts` gehören T5, nicht T6.** Damit liegen der Einstiegsknopf und seine Keys in einem Task. Die Prop ist optional, Rückkehr zu den Einstellungen mit Fokus auf den Knopf wie bei der KI (`App.tsx:1122`).

**K11 – Neu-Menü gebunden.** Recherche 3.6 lässt Überschrift und Ordnerweg offen. *Fix:* §4.5 (Überschrift `vault:tree.newConnectionIn`, „Neuer Ordner“ → `newFolder(parentId)`).

**K12 – Speichern und Standard.** `withTreeActions` löscht Gruppen mit Standardbelegung und `treeActions`, wenn es leer wird. So bleibt „ohne gespeicherte Konfiguration = bisheriges Verhalten“ auch nach „Standard wiederherstellen + Speichern“ wahr, und spätere Standardänderungen wirken. Der Entwurf umfasst alle sechs Gruppen, Zurücksetzen nur die gewählte.

**K13 – Lokales Speichern streift unbekannte Felder.** `crypto.ts:103` parst jeden Vault mit `VaultSchema`. Ohne T3 ginge die Belegung schon beim Speichern verloren. Deshalb liegt T3 allein in Welle 0, und T3 testet auch den lokalen Roundtrip über `VaultSchema.parse`.

**K14 – Leiste bricht um.** `.context-menu` ist höchstens 320 px breit (`navigation-ui.css:58`). Fünf Einträge zu je ≥ 64 px laufen über. *Fix:* `flex-wrap: wrap` (§4.2). Klassenbasierte Selektoren, damit die Vorschau (T5) sie nutzen kann.

**K15 – Menütaste doppelt.** Der Baum öffnet bei der Menütaste und danach ggf. beim nativen `contextmenu` (Recherche 4). *Fix:* `markKeyMenu`/`isKeyboardContextMenu` aus `kube-menu-trigger.ts` (§4.5).

**K16 – T9 ist Pflicht.** Die Recherche-Tabelle sagt „Extra, optional“, die Vorgabe §3 verlangt Drag & Drop. T9 liegt in Welle 3, besitzt dann Dialog und Entwurfslogik, Abnahme in T10.

### Minor

**M1 – `toggle` nicht im Menü.** Abnahme 4 („alle erlaubten Funktionen über das Kontextmenü“) bezieht sich auf Funktionen. Auf/zu ist Navigation (Pfeil, Doppelklick, Leiste) und war nie im Menü (R-TC-4).

**M2 – Recherche 2(6): Enter auf Ordnern wählt aus** (nativer Klick), es tut nicht „nichts“. Siehe B5.

**M3 – Gleichzeitige Änderungen an `settings` auf zwei Geräten** ergeben wie heute einen Sync-Konflikt (`vault-merge.ts:324-329`, Feld `settings` als Ganzes). Kein Handlungsbedarf, im Handbuch nicht erwähnen.

**M4 – `aria-expanded` am Neu-Knopf** ist auch beim gebundenen Öffnen aus dem Ordnermenü `true`. Akzeptiert.

**M5 – Ältere Shellherd-Versionen** streifen `treeActions` beim nächsten Speichern. Wie bei `viewColors`, akzeptiert (Recherche 2(1)).

---

## 6. Rulings

- **R-TC-1** Kubernetes am Host = verknüpfte Cluster (`clustersVia`). Keine Erkennung, keine Main-, IPC- oder Preload-Änderung (Nutzerentscheidung).
- **R-TC-2** Speicherort `VaultSettings.treeActions`, wandert per Sync, pro Verbindungstyp (Nutzerentscheidung).
- **R-TC-3** Menüaufbau §4.3: Trenner zwischen Gruppen, Überschrift nur „Erkannte Dienste“, Leiste mit allen Schnellzugriffen.
- **R-TC-4** `toggle` und `none` erscheinen nicht als Menüeinträge.
- **R-TC-5** Enter, F2, Entf, Menütaste und Pfeile bleiben exakt wie heute. Enter auf Ordnern wählt aus.
- **R-TC-6** Schnellzugriffe, „…“ und Leisten-Einträge ignorieren Klicks mit `detail > 1`.
- **R-TC-7** Rechtsklick und Knöpfe arbeiten mit der ID der Zeile und ändern die Auswahl nicht.
- **R-TC-8** `files` öffnet einen neuen SFTP-Tab, `docker`/`podman` fokussieren eine offene Ansicht.
- **R-TC-9** Hinweise aus `VaultTree` direkt über `notify`, ohne Prop.
- **R-TC-10** `TreeActionsDialog` erscheint immer sofort (`data-instant`).
- **R-TC-11** Drag & Drop in der Schnellzugriff-Liste ist Pflicht (T9).
- **R-TC-12** Labels laut Vorgabe: „SSH verbinden“, „SFTP öffnen“, „Bearbeiten…“, „Einstellungen…“, „Löschen…“.
- **R-TC-13** Schema: IDs ≤ 40 Zeichen, `quick` ≤ 16.
- **R-TC-14** Aktions-IDs sind Vertrag: nur ergänzen, nie umbenennen oder entfernen.

---

## 7. Wellen und Tasks (exklusiver Dateibesitz)

Nach jeder Welle müssen `npm run typecheck` und `npx vitest run` grün sein. In einer Welle fasst jede Datei genau ein Task an.

| Welle | Task | Dateien (exklusiv) | Inhalt | Tests |
|---|---|---|---|---|
| 0 | **T3** Typen und Schema | `src/shared/vault/types.ts`, `src/shared/vault/schema.ts`, `src/shared/vault/schema.test.ts`, `src/main/sync-prototype/vault-merge.test.ts` (nur neuer Fall) | §4.1 Typen, §4.4 Schema | Schema: gültige Belegung, `doubleClick` mit 41 Zeichen abgelehnt, `quick` mit 17 Einträgen abgelehnt, mit 16 angenommen, unbekannte ID als String erhalten, unbekannter Gruppen-Key gestreift (dokumentiert). `VaultSchema.parse` eines Vaults mit `treeActions` behält das Feld. vault-merge: `splitVaultForSync` → `materializeVault(portable, local)` liefert `settings.treeActions` gleich. Das Feld steht im `portable`-Teil (wandert). `validatePortableVault` wirft nicht. Ändert nur eine Seite `treeActions`, übernimmt `mergePortableVaults` sie. |
| 1 | **T1** Aktionsmodell | `src/renderer/src/tree-actions.ts` (neu), `src/renderer/src/tree-actions.test.ts` (neu), `src/renderer/src/components/TreeActionIcon.tsx` (neu: `TreeActionIcon({ id })`, `TreeMoreIcon()`; 16-px-SVG, `stroke="currentColor"`, `aria-hidden`), `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` (nur T1-Keys §4.8) | §4.1 komplett | Standard je Gruppe. `effectiveTreeActions` filtert unbekannte, doppelte, gruppenfremde und nicht quick-fähige IDs (`none` in `quick`), ungültiger oder `rename`-Doppelklick → Standard, `quick: []` bleibt leer, `settings` undefined. `treeActionGroup` für alle zehn Protokolle und Ordner. `treeActionState`: Zustände `undefined`/`loading`/`ready` mit und ohne Laufzeit/`refreshing`/`error` für docker und podman, deaktiviert, `!containers`, `wired` fehlt, `files` bei RDP `hidden`, `accessHost` direkt/ohne aktiven Zugang, `cluster` ohne/mit/nur deaktivierten Clustern, `toggle` bei Suche. `visibleQuickActions` überspringt `hidden` und rückt nach, Limit 2. `clustersVia` ignoriert direkte kubeconfig. `withTreeActions` löscht Standard und leeres `treeActions` und mutiert nicht. `treeActionLabel('connect','ssh')` = „SSH verbinden“, für rdp „Verbinden“. |
| 1 | **T2** Menü-Komponente | `src/renderer/src/components/ContextMenu.tsx`, `src/renderer/src/components/ContextMenu.test.ts`, `src/renderer/src/components/navigation-ui.css` (nur neue Menüregeln hinter `:64`) | §4.2 | `barStep` (wrap links/rechts). Static Markup (`// @vitest-environment node`, `renderToStaticMarkup` wie `DeleteNodeDialog.test.ts`): `title` mit `role="presentation"` und Hint. `bar`-Einträge sind `role="menuitem"` mit Klasse `context-menu-bar-item`, `blocked` → `aria-disabled="true"` und `title` = Grund, nicht `disabled`. Bestehende `item`/`heading`/`separator`-Ausgabe unverändert. `clampMenuPosition`-Tests bleiben. |
| 2 | **T4** Menü-Modell | `src/renderer/src/vault-tree-menu.ts` (neu), `src/renderer/src/vault-tree-menu.test.ts` (neu), beide `vault.json` (nur T4-Keys) | §4.3 | Reihenfolge je Typ (ssh, sftp, rdp, lokal, aicli, kubernetes direkt/über Host, Ordner). Leiste = konfigurierte Liste (alle, nicht nur 2). Jede ID höchstens einmal (Leiste ∪ Gruppen). Leere Gruppen ohne Trenner, keine doppelten oder endständigen Trenner. Dienste nur bei `ready` mit Laufzeit, nicht bei unbekannt/`loading`/`error`. Cluster via `accessHosts`, ohne `clusterTarget`-Duplikat bei `cluster` in der Leiste. Deaktivierter Host: keine Dienstgruppe, „Aktivieren“, `connect` gesperrt mit Hint. Kein Label aus `NEW_CONNECTION_KINDS`, kein „Neuer Ordner“, kein FTP. „Neu in „X“…“ nur im Ordnermenü. Doppelklick-Hints. RDP ohne SSH-Aktionen. `handlers.run` bekommt die ID (Klick auf Leiste und Eintrag). Leere `quick` → keine Leiste, alle Funktionen in Gruppen. |
| 2 | **T5** Dialog und Einstieg | `src/renderer/src/components/TreeActionsDialog.tsx` (neu), `src/renderer/src/components/TreeActionsDialog.test.ts` (neu), `src/renderer/src/tree-actions-draft.ts` (neu), `src/renderer/src/tree-actions-draft.test.ts` (neu), `src/renderer/src/settings-ui.css` (Dialog-, Listen- und Vorschauregeln, `.settings-tree-actions`), `src/renderer/src/components/SettingsDialog.tsx`, `src/renderer/src/settings-sections.ts`, `src/renderer/src/settings-sections.test.ts`, `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` (nur T5-Keys) | §4.7 ohne Drag & Drop | Entwurf: hinzufügen, entfernen, verschieben (Rand, Klemmen), Kandidaten, Doppelklick-Optionen je Gruppe (ssh enthält connect, files, toggle, edit, none; nicht rename; folder ohne files), `resetGroup` nur eine Gruppe, `settingsFromDraft` ohne Änderung = Eingabe (keine neuen Keys), Standard → Gruppe gelöscht. Static Markup mit Beispieldaten (ssh: Doppelklick `files`, quick `connect, docker, edit`): `data-instant`, `files` ausgewählt, Reihenfolge SSH verbinden < Docker öffnen < Bearbeiten…, Vorschauzeile mit genau zwei Aktions-Icons plus „…“, Leiste mit drei Labels, `aria-hidden` an der Vorschau, Gruppenauswahl mit sechs Optionen, Hinweis zum Geltungsbereich. `initialSettingsSection(vault, 'manageTreeActions')` = `connections`. |
| 2 | **T6** App | `src/renderer/src/App.tsx`, `src/renderer/src/new-target.ts` (neu), `src/renderer/src/new-target.test.ts` (neu), `src/renderer/src/components/VaultTree.tsx` (**nur** Block `interface VaultTreeProps`) | §4.5 App-Teil, B1, B4 | `newTargetFolder`: Ordner, Verbindung in Ordner, Verbindung in Wurzel → `''`, keine Auswahl → `''`, unbekannte ID → `undefined`. Merge nach T4 und T5. |
| 3 | **T7** Zeile und Verdrahtung | `src/renderer/src/components/VaultTree.tsx` (ganz), `src/renderer/src/components/VaultTree.test.ts` (neu), `src/renderer/src/components/navigation-ui.css` (nur Zeilenregeln `:19-29`), beide `vault.json` (T7-Keys und Löschungen) | §4.5 VaultTree-Teil, §4.6, B5, B6 | Static Markup: ausgewählte SSH-Zeile (Standard) mit genau 2 Schnellzugriffen (SSH verbinden, SFTP öffnen) und „…“ (`aria-haspopup="menu"`). Ordnerzeile mit Bearbeiten…/Umbenennen. Deaktivierter Host: Verbinden mit `aria-disabled="true"` und Tooltip. Belegung `quick: []` → nur „…“. Belegung mit `files` bei RDP → nicht gerendert. Kein Text „verbinden (Enter)“ mehr. |
| 3 | **T9** Drag & Drop | `src/renderer/src/components/TreeActionsDialog.tsx`, `src/renderer/src/components/TreeActionsDialog.test.ts`, `src/renderer/src/tree-actions-draft.ts`, `src/renderer/src/tree-actions-draft.test.ts`, `src/renderer/src/settings-ui.css` (nur Drag-Regeln) | §4.7 T9 | `dropIndex` (vor/nach, nach oben/unten, auf sich selbst = unverändert). Markup: `draggable="true"` an den Listeneinträgen, ohne `busy`. |
| 3 | **T8** Doku und Version | `docs/handbuch.md` (Abschnitt „Aktueller Stand“ `:36-62` und „Container und VMs“ `:462-482`), `docs/manual.md` (entsprechende Stellen), `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md` (Feature-Liste), `docs/design-system.md` (Motion-Gate), `package.json`, `package-lock.json` | `npm run version:minor` → 0.39.0. Abschnitt `## [0.39.0] – 2026-12-15` in beiden Changelogs, ohne Backticks (`version.test.ts:54`), Parität. Handbuch und Manual: Schnellzugriffe, „…“, Doppelklick einstellbar, Menüaufbau, Neu-Knopf-Ziel, Dialog (Rechtsklick → Einstellungen… und Einstellungen → Verbindungen), Enter/F2/Entf unverändert. Der Satz „Über das Bearbeiten-Symbol einer Zeile“ (`handbuch.md:53`) wird angepasst. README: ein Punkt „Connection tree“. Motion-Gate: Zeile „Baum auf/zu, Zeilenaktionen bei Hover“ (`:311`) wird „Baum auf/zu, Schnellzugriffe und „…“ in der Zeile (`.tree-row-actions`, erscheinen per `display`)“, „nicht“. Neue Zeilen: „Schnellzugriff-Leiste im Kontextmenü (`.context-menu-bar`) \| zig/Tag, Tastatur \| nicht \| wie Kontextmenü \| – \| –“ und „Bedienung des Verbindungsbaums (`.tree-actions-dialog`) \| gelegentlich, auch aus dem per Tastatur bedienbaren Kontextmenü \| nicht, erscheint sofort (`data-instant`) \| Tastatur bewegt nicht, ein Element hat ein Verhalten \| greift über die Ausnahme `:not([data-instant])` in `styles.css` \| –“. Drag-Markierungen im Dialog: „folgt dem Zeiger, nicht“. | `npx vitest run` (version- und Katalogtests) |
| 4 | **T10** run-app-Abnahme | `.claude/skills/run-app/screens.mjs` (neuer Block `tree-actions`, Kopfkommentar/Usage), `.claude/skills/run-app/SKILL.md` (Block und Bilder nennen) | §8 | Szene läuft grün, Screenshots angesehen |

`navigation-ui.css` gehört in Welle 1 T2 (nur Menüregeln) und in Welle 3 T7 (nur Zeilenregeln), nie zwei Tasks in derselben Welle. `settings-ui.css`, `TreeActionsDialog.tsx` und `tree-actions-draft.ts` gehören in Welle 2 T5 und in Welle 3 T9. `vault.json` gehört je Welle genau einem Task (T1, T4, T7), `app.json` nur T5.

**Sicherheit und Robustheit, Pflicht für alle Tasks:**
- `tree-actions.ts`, `vault-tree-menu.ts` und `tree-actions-draft.ts` rufen weder `window.desktopApi` noch `containers.onExpand` noch einen Handler beim Rendern auf. Hover, Menüöffnen, Menü-Rendering und der Dialog starten keine SSH-Verbindung und keine Erkennung. Erkennung nur über Aufklappen, „Laufzeiten anzeigen“, `toggle` (SSH) und „Aktualisieren“, also immer per Klick.
- Gesperrte Einträge führen nichts aus außer dem Hinweis. App-Handler prüfen `disabled` zusätzlich (`App.tsx:828, 863, 876, 904`), daran wird nichts geändert.
- Unbekannte und alte IDs filtert `effectiveTreeActions`. Typfremde Aktionen erreichen `runAction` nie (`hidden`).
- Main, IPC und Preload bleiben unverändert. Im Vault stehen nur IDs, keine Geheimnisse.
- Löschen und Deaktivieren sind keine Aktions-IDs. Die Bestätigung über `DeleteNodeDialog` mit Sprunghost-Warnung bleibt (`onDelete` → `setPendingDeleteId`).

---

## 8. Abnahme (T10, nach Welle 3)

Ablauf laut `SKILL.md`: `npx electron-vite build`, `npm run drive:sshd`, `npm run drive`, `node .claude/skills/run-app/demo-setup.mjs`, dann `node .claude/skills/run-app/screens.mjs tree-actions files-entry containers settings views`. Danach ist `GET /console` frei von `Content Security Policy`. Nur Demo-Vault und Demo-Server, nie ein echter Vault. Jeden Screenshot mit Read ansehen.

Block `tree-actions` (Reihenfolge bindend, mit `waitFor` und DOM-Prüfungen; HTML5-Drag per `eval` mit `new DataTransfer()` und synthetischen `dragstart`/`dragover`/`drop`-Events, weil der Treiber kein Ziehen kennt):
1. **Ausgangszustand:** Einstellungen → Verbindungen → „Bedienung des Verbindungsbaums…“ → Gruppe SSH → „Standard wiederherstellen“ → Speichern. Alle Tabs schließen.
2. **Abnahme 1:** Doppelklick (`/dblclick`) auf den Namen von web-01 öffnet genau einen Tab „web-01“, keinen Dateien-Tab. Tabs schließen.
3. **Zeile:** web-01 anklicken (Auswahl), Maus über ops-01 (`/move`). Prüfen: web-01 und ops-01 zeigen je 2 Schnellzugriffe + „…“ (`aria-label` beginnt mit „SSH verbinden“ bzw. „SFTP öffnen“). Eine dritte, nicht gehoverte und nicht ausgewählte Zeile hat `.tree-row-actions` mit `display: none`. Die Zeilenhöhe von web-01 ist vor und nach dem Hover gleich. Screenshot `tree-row.png` (Seitenleiste in Standardbreite 240 px). Langer Name in Tiefe 2: Ordner „Tiefe“ in Staging anlegen und darin die SSH-Verbindung „sehr-langer-hostname-fuer-die-breitenpruefung-01“ (über Neu im richtigen Ordner, deckt Abnahme 8 mit ab). Hover → Name mit Ellipsis, `title` vollständig, Screenshot `tree-row-long.png`. Danach Ordner „Tiefe“ löschen (Rechtsklick → „Löschen…“ → Bestätigen; deckt die Löschbestätigung ab).
4. **Abnahme 5:** web-01 ausgewählt, Klick auf „SSH verbinden“ in der Zeile von ops-01 → genau ein Tab „ops-01“, kein Tab „web-01“. Rechtsklick auf ops-01 → Menütitel „ops-01“. Tabs schließen.
5. **Abnahme 6:** Klick auf den Pfeil von web-01 → kein Tab. Doppelklick auf „…“ und auf „SFTP öffnen“ in der Zeile → höchstens ein Dateien-Tab, kein Terminal-Tab (der zweite Klick wird ignoriert). Tabs schließen, Menü schließen.
6. **Hostmenü (Abnahme 7, 8):** web-01 aufklappen (Erkennung `ready`, Docker). Rechtsklick auf web-01 → Screenshot `tree-menu-host.png`. Prüfen: `.context-menu-title` „web-01“ mit „SSH“. Leiste = „SSH verbinden“, „SFTP öffnen“, „Bearbeiten…“. „Erkannte Dienste“ mit „Docker öffnen“ und, falls der Kubernetes-Fake läuft, „Cluster „prod-k8s“ öffnen“. „Laufzeiten anzeigen“, „Container-Ansicht öffnen“, „Als Kubernetes-Cluster einrichten…“, „Umbenennen“, „Deaktivieren“, „Einstellungen…“, „Löschen…“. Kein Eintrag „Neue Verbindung…“, „SSH“ als Protokolleintrag, „FTP“ oder „Neuer Ordner“. Jedes Label nur einmal. Nicht aufgeklappter Host (ops-01, nie geprüft): kein „Docker öffnen“. legacy-app aufklappen (`error`): kein „Docker öffnen“. Menü per „…“ der untersten Zeile öffnen: Das Menü liegt ganz im Fenster (`getBoundingClientRect`).
7. **Abnahme 9:** web-01 → Rechtsklick → „Deaktivieren“ → Zeile ausgegraut, Schnellzugriff „SSH verbinden“ `aria-disabled`, Klick öffnet keinen Tab und zeigt den Deaktiviert-Hinweis. → „Aktivieren“. F2 auf einem Ordner → Umbenennen-Feld, Esc.
8. **Ordnermenü:** Rechtsklick auf Staging → Screenshot `tree-menu-folder.png`. „Neu in „Staging“…“ → Neu-Menü mit Überschrift „Neue Verbindung in „Staging““ → SSH → Formular mit Zielordner Staging → Abbrechen. web-01 auswählen → Neu → „Neuer Ordner“ ist aktiv, Hinweis nennt den Ordner von web-01 (bzw. den Vault) → Abbrechen.
9. **Dialog (Abnahme 3):** Rechtsklick web-01 → „Einstellungen…“ → Gruppe „SSH-Verbindungen“ vorbelegt. Etwas ändern → Abbrechen → erneut öffnen: unverändert. „Standard wiederherstellen“ nach einer Änderung → Standard sichtbar → Abbrechen → gespeicherter Stand unverändert. Dann die Beispieldaten: Doppelklick „SFTP öffnen“, „Docker öffnen“ hinzufügen, „SFTP öffnen“ entfernen, Reihenfolge per Drag & Drop **und** per Alt+Pfeil auf „SSH verbinden“, „Docker öffnen“, „Bearbeiten…“. Screenshot `tree-actions-dialog.png` vor dem Speichern (Vorschauzeile und Leiste sichtbar). Speichern.
10. **Abnahme 2:** Doppelklick auf den Namen web-01 → genau ein Tab „web-01 · Dateien“, kein Tab „web-01“. Klick auf „SSH verbinden“ in der Zeile → Terminal-Tab „web-01“. Enter auf web-01 → ein weiterer Terminal-Tab (Enter verbindet weiter). Zeile zeigt „SSH verbinden“, „Docker öffnen“. Screenshot `tree-row-configured.png`. Tabs schließen.
11. **Abnahme 4:** Alle Schnellzugriffe der Gruppe SSH entfernen und speichern → Zeile zeigt nur „…“, Menü ohne Leiste, enthält aber Verbinden, SFTP öffnen, Bearbeiten…, Umbenennen, Deaktivieren usw. Danach die Beispieldaten wiederherstellen und speichern.
12. **Persistenz:** Vault sperren und entsperren (wie Block `lock`). Dialog zeigt die Beispieldaten, Doppelklick auf web-01 öffnet wieder genau eine Dateiansicht.
13. **Abnahme 10:** Rechtsklick auf files-01 (SFTP), prod-k8s und eine lokale Shell bzw. lokal-k8s: keine Einträge „SFTP öffnen“, „Docker öffnen“, „Container-Ansicht öffnen“ oder „Als Kubernetes-Cluster einrichten…“. prod-k8s hat „Zugangs-Host per SSH öffnen“.
14. **Aufräumen** (auch im `finally`): SSH auf Standard zurücksetzen und speichern, Hosts zuklappen, Tabs schließen.

Zusätzlich: `files-entry`, `containers`, `settings`, `views` laufen weiter grün. `demo-setup.mjs` läuft auf frischem Profil durch (Neu → „Neuer Ordner“, Rechtsklick → „Als Kubernetes-Cluster einrichten…“).

Endprüfung: `npm run typecheck` und `npx vitest run` grün. Der Abschlussbericht nennt die Screenshots `tree-row.png`, `tree-row-long.png`, `tree-row-configured.png`, `tree-menu-host.png`, `tree-menu-folder.png` und `tree-actions-dialog.png` mit vollem Pfad.
