# Verbindungsbaum und Kontextmenü, Variante C – Recherche

Stand: 2026-12-15 · Konzept: Fable · Branch `claude/feature/tree-context-menu` · Basis 0.38.1
Bindend: `.superpowers/sdd/2026-12-15-tree-context-menu/user-brief-variante-c.md` (Schnellzugriffe in der Zeile + fester „…“, konfigurierbarer Doppelklick, Menü-Reihenfolge laut Tabelle, kein Erstellungsblock im Hostmenü, erkannte Dienste als Einträge). Diese Fassung ersetzt die erste Recherche (Knöpfe ganz weg, „Neu“-Untermenü); was davon noch gilt, steht hier erneut.

## 0. Kurzfassung

- Die festen Knöpfe werden zu **konfigurierbaren Schnellzugriffen** (max. 2 in der Zeile + „…“), sichtbar nur bei Hover, Fokus oder Auswahl; ohne Hover hat der Name die volle Breite.
- Ein **gemeinsames Aktionsmodell** (`tree-actions.ts`) speist Zeile, Menüleiste, Doppelklick und Einstellungsdialog; gespeichert werden nur IDs, **pro Verbindungstyp im Vault** (`VaultSettings.treeActions`), wie die Ansichtsfarben.
- Das Hostmenü wird flach nach der Tabelle des Briefings aufgebaut; der Erstellungsblock fliegt raus, der „Neu“-Knopf zielt künftig auch auf den Ordner der ausgewählten Verbindung.
- **Kubernetes wird heute nicht erkannt.** „Erkannte Dienste → Kubernetes“ heißt in Stufe 1: Cluster-Knoten, die diesen SSH-Host als Zugang eintragen. Eine echte Erkennung wäre eine Main-Änderung (Produktfrage A).
- Neuer Dialog `TreeActionsDialog` (Entwurf, Vorschau, Standard, Speichern/Abbrechen), erreichbar über Rechtsklick → „Einstellungen…“ und Einstellungen → Verbindungen.

## 1. Bestand

### Zeile (`src/renderer/src/components/VaultTree.tsx`)

| Was | Wo | Befund |
|---|---|---|
| Zeilenaufbau | `VaultTree.tsx:180-225` | Toggle/Spacer 26 px + `.tree-node-button` (`flex: 1; min-width: 0`) + `.tree-row-actions` |
| Knöpfe | `:219-223` | Verbindung: Verbinden, Bearbeiten. Ordner: Bearbeiten, Umbenennen. Je 26 px (`navigation-ui.css:19`), immer im Fluss, `flex-shrink: 0` (`:28`) |
| Sichtbarkeit | `navigation-ui.css:28-29` | `opacity: 0`, sichtbar bei `:hover`/`:focus-within`. **Platz immer belegt** → Name wird auch ohne Hover abgeschnitten (`:26`) |
| Doppelklick | `:197` | Verbindung → `onConnect`, Ordner → auf/zu (nicht in der Suche). Ein Doppelklick auf die Knöpfe löst heute **keinen** Zeilen-Doppelklick aus (sie liegen außerhalb des Namensknopfs) |
| Enter / F2 / Entf | `:199-201` | Verbinden (nur Verbindung) / Umbenennen / Löschen |
| Menütaste, Shift+F10 | `:202-206` | Menü an `rect.left + 24, rect.bottom` |
| Pfeil links/rechts | `:207-214` | Ordner auf/zu; SSH-Host Laufzeiten auf/zu |
| Zielknoten | `:181, :220-222` | Rechtsklick und Knöpfe arbeiten mit `node.id` der Zeile, nie mit `selectedNodeId`. **Erfüllt das Briefing schon** |
| Tooltip | `:196` | `Name — user@host:port[ — deaktiviert]` |
| Tab-Stopps je Zeile | `:182-223` | 3–4 |
| Knopf-Keys | `vault.json:92-96` | `connectNamed`, `connectTitle`, `editNamed`, `renameNamed`, `renameTitle` |

### Menü heute (`VaultTree.tsx:144-177`)

`createEntries` (`:144-151`) hängt in jedem Menü: Überschrift, alle Protokolle aus `NEW_CONNECTION_KINDS` (`connections.ts:24-36`, unter Windows 8–9 nach `protocolAvailable`, `platform.ts:3-9`), FTP „geplant“, „Neuer Ordner“. SSH-Menü = 20 Einträge, davon 11 Erstellung; Ordner 16; andere Typen 16–17. `ContextMenu.tsx` kann `item` (label, hint, disabled), `heading` (uppercase, `navigation-ui.css:63`), `separator`; Tastatur auf/ab/Home/End über alle `[role=menuitem]` (`:63-69`); keine Leiste, keine Titelzeile, keine Untermenüs. Test deckt nur `clampMenuPosition` ab.

### Handler in `App.tsx`

| Aktion | Handler | Bemerkung |
|---|---|---|
| Verbinden | `connectNode(id, paneId?, asFiles?)` `:860` | Deaktiviert → `notifyDisabled` `:863`; Sitzungslimit `:865` |
| SFTP öffnen | `openFiles(id, reuse)` `:873` | nur SSH; `reuse` fokussiert offenen Tab |
| Container-Ansicht | `openContainerView(hostId, runtime?, reuse)` `:901` | siehe Frage 4 |
| Laufzeiten | `containerDiscovery.load(id)` `:919` | siehe Frage 3 |
| Cluster einrichten | `setupCluster(sshId)` `:825` | `kubeProbe` per IPC, dann Formular im selben Ordner |
| Bearbeiten | `editNode(id)` `:806` | öffnet Eigenschaften-Panel |
| Umbenennen | `renameNode` `:971` | inline in der Zeile |
| Deaktivieren | `toggleDisabled` `:958` | |
| Löschen | `setPendingDeleteId` → `DeleteNodeDialog` | mit Sprunghost-Warnung (0.38.1) |
| Verschieben | `moveTreeNode` `:950` | Drag & Drop |

## 2. Antworten auf die Klärungsfragen

### (1) Einstellungssystem: wo liegt was, und wohin mit Schnellzugriffen/Doppelklick

Zwei Speicher:

| Speicher | Inhalt | Lesen/Schreiben | Sync |
|---|---|---|---|
| `settings.json` im Benutzerdatenordner (`src/main/app-settings.ts:27`: `language`, `theme`, `mainWindow`, `update`, `recentVaults`, `beta`, `vaultSync`, `sync`) | gerätelokal, gilt vor dem Entsperren | Main per Zod Feld für Feld; je Feld ein IPC-Paar (`preload/index.ts:67-68, 88-89`) | nie |
| `Vault.settings` (`src/shared/vault/types.ts:294-304`: `theme`, `autoLockMinutes`, `confirmBeforeClosingSession`, `timeouts`, `terminal`, `viewColors`) | pro Vault, nur entsperrt | Renderer über `onSaveSettings` → `persistVault` (`App.tsx:995`), Helfer `withViewColors` usw. in `settings-sections.ts` | wandert mit dem Vault; **nur** `autoLockMinutes`, `confirmBeforeClosingSession`, `timeouts` bleiben gerätelokal (`vault-merge.ts:155-158, 247`). Unbekannte Felder lässt der Sync nicht durch (`vault-merge.ts:141-142`, Schema `VaultSettingsSchema` in `schema.ts:263-266, 298`, bewusst nicht `.strict()`) |

**Empfehlung: `VaultSettings.treeActions`, pro Verbindungstyp.**
- Die Einstellung betrifft nur den entsperrten Baum; sie muss nicht vor dem Entsperren gelten (das ist das einzige Argument für `settings.json`, siehe Sprache/Theme im Handbuch `:138, :144`).
- Gleiches Muster wie die Ansichtsfarben (Einstellungen → Ansichten, `SettingsDialog.tsx:304-314`, `withViewColors`): Renderer-only, kein IPC, kein Main-Handler. Mit `settings.json` wären Schema, zwei IPC-Kanäle, Preload und `ipc.ts` zu ändern.
- Sync: Das Feld kommt in `VaultSettingsSchema` (`schema.ts`, shared, kein Main-Code) und wandert damit wie `viewColors` auf die anderen Geräte. Gleiche Bedienung überall ist gewollt; wer es gerätelokal will, müsste es in `splitDocument` zu `sessionPolicy` legen (eine Zeile, `vault-merge.ts:155`). Das ist Produktfrage B.
- Ältere Versionen: Zod ohne `.strict()` streift unbekannte Keys beim Parsen, ein älteres Shellherd würde das Feld beim nächsten Speichern verlieren. Gleiches Risiko wie bei `viewColors`, akzeptiert.

Form (nur IDs, robust gegen Unbekanntes):
```ts
treeActions?: Partial<Record<TreeActionGroup, { doubleClick?: string; quick?: string[] }>>
// TreeActionGroup = 'ssh' | 'sftp' | 'rdp' | 'local' | 'kubernetes' | 'folder'
// Schema: Strings max. 40 Zeichen, quick max. 8; unbekannte IDs filtert effectiveTreeActions() beim Lesen.
```
`local` fasst PowerShell, CMD, Bash, Zsh, Fish und KI-CLI zusammen (gleiche Aktionen, kein Host).

### (2) Gemeinsame Liste: wie viele Icons passen bei 240 px

Seitenleiste: Standard 240 px, 200–360 (`ResizableSidebar.tsx:7, 13`), `.sidebar` mit 8 px Innenabstand je Seite (`styles.css:67`), dünne Scrollleiste ≈ 8 px → ≈ 216 px nutzbar. Zeile: Einrückung `depth × 14` (`VaultTree.tsx:180`) + 26 Toggle + 16 Symbol + 6 Lücke = 48 + 14·depth. Jeder Knopf 26 px, „…“ ebenfalls.

| Tiefe | Schnellzugriffe + „…“ | Rest für den Namen | ≈ Zeichen (Inter 13 px, ~7 px/Zeichen) |
|---|---|---|---|
| 0 | 2 + 1 = 78 px | 90 px | 12 |
| 1 | 2 + 1 | 76 px | 10 |
| 0 | 3 + 1 = 104 px | 64 px | 9 |
| 2 | 3 + 1 | 36 px | 5 |

**Entscheidung:** Zeile zeigt höchstens **2** Schnellzugriffe + „…“; ab dem dritten nur in der Menüleiste. Die Knöpfe sind nur bei Hover, Fokus oder Auswahl im Layout (`display: none` sonst), damit nicht gehoverte Zeilen den vollen Namen zeigen. Beim Hover kürzt sich der Name per Ellipsis, Tooltip hat den vollen Namen (`:196`, bleibt). Zeilenhöhe bleibt `--control-md` (Knöpfe sind 28 hoch, `navigation-ui.css:19`).

### (3) Kindknoten heute, Erkennung, Zustände, Konflikt Kubernetes

Kindknoten unter einer SSH-Verbindung (`ContainerChildren.tsx`), nur wenn `containers` übergeben ist und der Host nicht deaktiviert ist (`VaultTree.tsx:81`):

| Eintrag | Wann | Klick | Menü |
|---|---|---|---|
| `SFTP` | immer, sofort, unabhängig von der Erkennung (`ContainerChildren.tsx:67-89`, Handbuch `:476`) | `openFiles(id, reuse=true)` | „SFTP öffnen“ (neuer Tab) |
| `Docker` / `Podman` | nur wenn `result.runtimes` die Laufzeit enthält (`container-tree.ts:53-55`) | `onOpenView(host, runtime)` → `openContainerView(host, runtime, reuse=true)` | „Docker-Ansicht öffnen“ (neuer Tab), „Aktualisieren“ |
| Proxmox LXC/VM | Gruppen, wenn `runtimes` `proxmox` enthält (`:58-70`) | Doppelklick/Enter Shell nur bei laufendem LXC | Shell/Konsole, Starten, Stoppen, … |

Erkennung: `containerDiscovery.load(hostId)` (`hooks/useContainerDiscovery.ts:12-23`) ruft `desktopApi.containersList`, das **eine SSH-Sitzung öffnet** (Handbuch `:476`: Code-Abfragen fragen deshalb zweimal). Auslöser: nur Aufklappen des Hosts (`VaultTree.tsx:83-92`, jedes Aufklappen lädt neu), „Laufzeiten anzeigen“ im Menü (`:173`), „Aktualisieren“ in den Kindmenüs; „Dieser Computer“ beim Entsperren (`App.tsx:261`). Hover und Menüöffnen lösen nichts aus. Es gibt keinen Cache über die Sitzung hinaus; kein Zustand = nie geprüft.

Zustände (`container-tree.ts:16-20`): **kein Eintrag** = unbekannt, `loading` = Prüfung läuft, `ready` mit `runtimes` = erkannt/nicht vorhanden (je Laufzeit), `ready.refreshing` = aktualisiert, `error` mit Meldung. `RuntimeKind` ist `docker | podman | proxmox` (`shared/containers.ts:3-4`). Alle fünf Zustände aus dem Briefing sind damit abbildbar.

**Konflikt Kubernetes, konkret:**
1. **Es gibt keine Kubernetes-Erkennung am SSH-Host.** `containersList` prüft Docker, Podman, Proxmox. `kubeProbe` (`preload/index.ts:126`, Main `k8s:probe`) liest kubeconfig über SSH, läuft aber nur auf ausdrückliches „Als Kubernetes-Cluster einrichten…“ (`App.tsx:829`). Eine Erkennung beim Aufklappen hieße: Main erweitern (Probe in `containersList` oder eigener Kanal), zusätzliche Befehle auf dem Host, längeres Aufklappen. Das ist eine Main-Änderung und eine Produktentscheidung (Frage A).
2. **Kubernetes ist ein eigener Verbindungstyp.** Die Cluster-Ansicht braucht einen `KubernetesConnectionNode` (kubeconfig inline/Datei oder `accessHosts` = SSH-IDs, `types.ts:155`). Ein „erkanntes“ Kubernetes ohne Clusterknoten ließe sich nur über „Einrichten…“ öffnen, was laut Briefing getrennt bleiben muss. Ein Untereintrag „Kubernetes“ unter dem Host hätte also nichts zu öffnen.
3. **Duplikat:** Cluster, die diesen Host als Zugang nutzen, stehen schon als eigene Knoten im Baum. Ein zweiter Eintrag darunter verdoppelt sie.

**Lösung Stufe 1:** „Kubernetes“ im Hostmenü = Gruppe „Erkannte Dienste“ zeigt je Cluster, dessen `accessHosts` diesen Host enthält, einen Eintrag „Cluster „prod“ öffnen“ (Umkehrung von `firstActiveAccessHost`, `cluster-form.ts:72`; neue reine Funktion `clustersVia(nodes, sshId)`). Öffnen = `connectNode(clusterId)`. **Keine neuen Kindknoten** (die Cluster sind schon Knoten; Briefing: „Erhalte bestehende Kindknoten und vermeide Duplikate“). Schnellzugriff `cluster` ist nur konfigurierbar, wenn der Host mindestens einen Cluster hat, und bei mehreren öffnet er den ersten aktiven; die Menügruppe listet alle. Docker/Podman bleiben, was sie sind: Kindeinträge nach Erkennung, plus Menüeinträge „Docker öffnen“/„Podman öffnen“ in der Gruppe „Erkannte Dienste“, nur bei `ready` und enthaltener Laufzeit.

### (4) Dienstansicht (Docker-Eintrag) vs. „Container-Ansicht öffnen“

Beide enden in `openContainerView` (`App.tsx:901-915`) → `containerViewConnection(hostId, name, address, runtime?)` (`terminal-tabs.ts:43-45`) → Tab mit `view: 'containers'`. Unterschiede:

| Weg | Aufruf | Laufzeit | Wiederverwendung |
|---|---|---|---|
| Kindeintrag `Docker`, Klick | `onOpenView(id, 'docker')` → `openContainerView(id, 'docker', reuse=true)` | fest auf Docker (`runtime` im Tab, Handbuch `:245`) | fokussiert offenen Docker-Tab des Hosts |
| Kindeintrag, Menü „Docker-Ansicht öffnen“ | `newTab=true` → `reuse=false` | fest | immer neuer Tab |
| Hostmenü „Container-Ansicht öffnen“ | `openContainerView(id)` | **ohne** Laufzeit: der Tab erkennt selbst und zeigt alle | immer neuer Tab |

**Gleiches Ziel (Container-Ansicht), andere Funktion** (festgelegte Laufzeit und Fokus vs. frei und neu). Beides bleibt: „Docker öffnen“/„Podman öffnen“ in „Erkannte Dienste“ (reuse=true, wie der Kindeintrag), „Container-Ansicht öffnen“ in „Weitere Hostfunktionen“ (unverändert). Schnellzugriffe `docker`/`podman` verhalten sich wie der Kindeintrag.

Wichtig fürs Briefing („keine andere Sitzung als Ersatz“): Die Container-Ansicht braucht **keine** vorherige Erkennung; sie verbindet selbst und meldet, wenn Docker fehlt. Darum gilt für einen konfigurierten Schnellzugriff `docker`: Zustand unbekannt oder Prüfung läuft → ausführen (die Ansicht meldet selbst), Zustand `ready` ohne Docker oder `error` → nicht ausführen, kurzer Hinweis (`notify.info`), Einstellung bleibt.

### (5) „Neu“-Knopf heute und Zielordner

`App.tsx:1051-1065`: Der Knopf öffnet ein `ContextMenu` mit Protokollen, „Neuer Ordner“ und Import. `newConnection(protocol)` ohne `parentId` → Formular mit `initialParentId = selectedNode?.type === 'folder' ? selectedNode.id : ''` (`App.tsx:1109`). **Also: Ordner ausgewählt → darin; Verbindung ausgewählt → Vault-Wurzel**, obwohl das Formular einen „Zielordner“ (`connection.json:64`) hat, den man umstellen kann. „Neuer Ordner“ ist bei ausgewählter Verbindung sogar gesperrt (`canCreateFolder`, `App.tsx:274`).

Damit der Wegfall von „Neue Verbindung daneben“ nichts verliert:
- `initialParentId`-Fallback wird `parentFolderId(vault.nodes, selectedNodeId) ?? ''`: Verbindung ausgewählt → ihr Ordner.
- `canCreateFolder` wird immer wahr; Zielordner des Ordnerformulars nach derselben Regel (`saveFolder`, `App.tsx:570`).
- Ordnermenü behält einen Eintrag „Neu in „X“…“, der das vorhandene Neu-Menü mit gebundenem `parentId` öffnet (`newMenu`-State bekommt `parentId?`; kein zweites Menü, keine Liste im Ordnermenü mehr). Damit bleibt „am selben Ort wie der ausgewählte Host“ über Auswahl + „Neu“ und „im Ordner X“ über das Ordnermenü erreichbar.
- Der Klick auf eine Zeile wählt aus (`:197` `onSelect`), die Auswahl ist also mit einem Klick gesetzt, bevor man „Neu“ drückt.

### (6) Doppelklick heute je Typ

`VaultTree.tsx:197`: Verbindung → `connectNode(id)`; Ordner → auf/zu (nicht während der Suche). Enter: Verbindung gleich, Ordner nichts (`:199`).

| Typ | `connectNode` öffnet | Bemerkung |
|---|---|---|
| SSH | Terminal-Tab | deaktiviert → Hinweis |
| SFTP | Dateiansicht (`SplitTerminalArea.tsx:494`, Protokoll `sftp`) | |
| RDP | `RdpPanel` | |
| PowerShell, CMD, Bash, Zsh, Fish, KI-CLI | lokaler Terminal-Tab | |
| Kubernetes | Cluster-Tab (`SplitTerminalArea.tsx:496`) | |
| Ordner | auf/zu | kein Handler, nur `toggle` |
| Kindeinträge | SFTP/Docker: Einfachklick öffnet; Proxmox-LXC: Doppelklick Shell (`ContainerChildren.tsx:135`) | unverändert |

Standardbelegung des neuen Modells = genau dieses Verhalten (`connect` für alle Verbindungen, `toggle` für Ordner).

## 3. Empfehlung

### 3.1 Aktionsmodell `src/renderer/src/tree-actions.ts` (neu, rein)

```ts
export type TreeActionId = 'connect' | 'files' | 'edit' | 'rename' | 'docker' | 'podman' | 'cluster'
  | 'containers' | 'runtimes' | 'setupCluster' | 'accessHost' | 'connectAll' | 'toggle' | 'none';
export type TreeActionGroup = 'ssh' | 'sftp' | 'rdp' | 'local' | 'kubernetes' | 'folder';
export interface TreeActionDef { id: TreeActionId; labelKey: string; icon: TreeIcon; groups: TreeActionGroup[]; quick: boolean; doubleClick: boolean }
export const DEFAULT_TREE_ACTIONS: Record<TreeActionGroup, { doubleClick: TreeActionId; quick: TreeActionId[] }>
export function treeActionGroup(node: VaultNode): TreeActionGroup
export function effectiveTreeActions(settings: VaultSettings | undefined, group: TreeActionGroup): { doubleClick: TreeActionId; quick: TreeActionId[] }
export function treeActionState(id: TreeActionId, node: VaultNode, ctx: TreeActionContext): { kind: 'ready' } | { kind: 'blocked'; reason: string } | { kind: 'hidden' }
export function withTreeActions(settings: VaultSettings, group: TreeActionGroup, value: { doubleClick: TreeActionId; quick: TreeActionId[] }): VaultSettings
```
- Standard: `ssh` Doppelklick `connect`, Schnell `[connect, files, edit]`; `sftp`/`rdp`/`local`/`kubernetes` Doppelklick `connect`, Schnell `[connect, edit]`; `folder` Doppelklick `toggle`, Schnell `[edit, rename]` (= heutige Knöpfe).
- `quick`-fähig: alles außer `none`. `doubleClick`-fähig: alles außer `rename`. Löschen und Deaktivieren sind keine Aktions-IDs (Briefing: bewusste Menüaktionen).
- `effectiveTreeActions` filtert unbekannte IDs, Duplikate und IDs, die nicht zur Gruppe gehören; ungültiger Doppelklick → Standard.
- `treeActionState`: `hidden` wenn die Aktion den Knoten nicht betrifft (z. B. `files` bei RDP, `docker` ohne Container-Erkennung); `blocked` mit Begründung bei deaktivierter Verbindung (`vault:disabled`), fehlendem Handler, `ready`-Erkennung ohne Laufzeit („Docker auf diesem Host nicht erkannt.“), Erkennungsfehler, `cluster` ohne Cluster, `accessHost` ohne aktiven Zugang (`noAccessHost`-Key existiert). Unbekannt/`loading` bei `docker`/`podman` → `ready` (die Ansicht meldet selbst, siehe 2(4)).
- Ausführung in `VaultTree` über **eine** Funktion `runAction(node, id)`, die auf die vorhandenen Props zeigt (`onConnect`, `onOpenFiles(id, true)`, `onEdit`, `beginRename`, `containers.onOpenView(id, 'docker')`, `onOpenContainerView`, `toggleHost`/`containers.onExpand`, `onSetupCluster`, `onConnect(accessHost.id)`, `onConnect(clusterId)`, `onConnectAll`, `toggle`). `blocked` → `notify.info(reason)`, nichts anderes öffnen. Zustandsprüfung passiert beim Ausführen, nicht beim Rendern (Briefing 4).
- Icons: 16-px-SVGs in einem `TreeActionIcon` (bestehende Pfade aus `VaultTree.tsx:66` für connect/edit/rename/chevron, Ordner-Download-Pfad aus `ContainerChildren.tsx:84` für `files`, Würfel-Pfad aus `:113` für `docker`/`podman`/`containers`, `network` aus `ConnectionIcon` für `cluster`, Sechseck für `setupCluster`). Keine neuen Rasterbilder.

### 3.2 Zeile

- `.tree-row-actions` bleibt als Element, Inhalt = `effectiveTreeActions(group).quick.slice(0, 2)` (nur Aktionen, die für den Knoten nicht `hidden` sind; ist eine `hidden`, rückt die nächste nach) + fester „…“-Knopf (`aria-haspopup="menu"`, `aria-label` „Aktionen für X“, Klick öffnet dasselbe Menü an `rect.left, rect.bottom`).
- CSS: `.vault-tree-row:not(:hover):not(:focus-within):not(.is-selected) .tree-row-actions { display: none; }` ersetzt das `opacity`-Paar (`navigation-ui.css:28-29`). Kein Platz ohne Hover; keine Bewegung (Gate: Zeilenaktionen bei Hover „nicht“ bleibt gültig).
- `blocked`-Knöpfe: `aria-disabled="true"` statt `disabled` (bleiben klickbar für den Hinweis, bleiben fokussierbar), Tooltip = Begründung. `disabled`-Prop des Baums (busy) sperrt wie heute hart.
- Doppelklick nur auf `.tree-node-button` (wie heute `:197`), die Knöpfe und der Toggle liegen daneben → kein doppelter Auslöser. `onDoubleClick` ruft `runAction(node, effective.doubleClick)`; `none` tut nichts. Enter bleibt `connect` (Verbindung) bzw. wird `toggle` (Ordner), **unabhängig** von der Doppelklick-Wahl (Briefing 3). F2/Entf/Menütaste unverändert.
- Padding rechts `var(--space-6)` an `.vault-tree-row`.
- Entfernen: die fünf Knopf-Keys; neu: `vault:tree.moreActions` („Weitere Aktionen für {{name}}“).

### 3.3 Menü je Knotentyp

`ContextMenu.tsx` bekommt zwei neue, rein additive Einträge (alle anderen Aufrufer unverändert):
```ts
| { kind: 'title'; label: string; hint?: string }                       // Kopf: Name · Typ, normale Schreibung
| { kind: 'bar'; items: { label: string; icon: ReactNode; onSelect: () => void; disabled?: boolean; hint?: string }[] }  // Schnellzugriff-Leiste
```
- `title`: `.context-menu-title` (Label `--fs-md` 600, Hint `--fs-xs` gedämpft), `role="presentation"`.
- `bar`: `.context-menu-bar` = `display: flex; gap: var(--space-4)`; jeder Eintrag `role="menuitem"`, senkrecht Icon über Label (`--fs-xs`), Mindestbreite `calc(var(--control-md) * 2)`. Tastatur: auf/ab laufen wie heute über alle `[role=menuitem]` in DOM-Reihenfolge (Leiste zuerst), zusätzlich links/rechts innerhalb der Leiste. `blocked` → `aria-disabled` + Hint, Klick zeigt Hinweis und schließt.
- Reine Funktion `menuBarItems` nicht nötig; die Leiste entsteht im Menü-Modell (3.4).

Reihenfolge (nach Briefing-Tabelle, leere Gruppen entfallen, jede Aktion nur einmal, Leisten-Aktionen fehlen in den Gruppen):

**SSH-Host**
```
web-01 · SSH                                        title
[▶ SSH verbinden] [⤓ SFTP] [✎ Bearbeiten]            bar (konfiguriert)
─ Öffnen: Verbinden (Enter) · SFTP öffnen            nur was nicht in der Leiste ist
─ Erkannte Dienste: Docker öffnen · Podman öffnen · Cluster „prod“ öffnen   nur bei ready/Treffer bzw. verknüpftem Cluster
─ Weitere Hostfunktionen: Laufzeiten anzeigen · Container-Ansicht öffnen · Als Kubernetes-Cluster einrichten…
─ Verwaltung: Bearbeiten · Umbenennen (F2) · Deaktivieren | Aktivieren
─ Einstellungen…
─ Löschen… (Entf)
```
Mit Standardbelegung: 1 Titel, 1 Leiste, 9–12 Einträge. „Laufzeiten anzeigen“ bleibt (Briefing nennt es ausdrücklich). Deaktiviert: Leiste zeigt `connect`/`files` als `blocked` mit „deaktiviert“, „Aktivieren“ in der Verwaltung.

**SFTP, RDP, lokal, KI-CLI:** Titel, Leiste, Öffnen (Rest), Verwaltung, Einstellungen…, Löschen….
**Kubernetes:** Titel („prod · Cluster“), Leiste, Öffnen: Verbinden · Zugangs-Host per SSH öffnen (Hint Hostname/Begründung, `:168-171`), Verwaltung, Einstellungen…, Löschen….
**Ordner:** Titel („Produktion · Ordner“), Leiste `[✎ Bearbeiten] [Umbenennen]`, Öffnen: Alle verbinden (Hint bleibt), Neu: „Neu in „Produktion“…“ (öffnet das Neu-Menü gebunden), Verwaltung (Rest), Einstellungen…, Löschen….
**Leere Fläche:** unverändert (`:153-155`).
**Kindeinträge:** unverändert.

Wortlaut: „Bearbeiten“ bleibt ohne „…“ (öffnet das Panel, keinen Dialog; bestehender Key), „Löschen…“ und „Einstellungen…“ mit (Dialog folgt; Kube-Konvention). Hints: `Enter` am Verbinden-Eintrag wird „Doppelklick · Enter“ nur, wenn der Doppelklick auf `connect` steht, sonst „Enter“.

### 3.4 Menü-Modell `src/renderer/src/vault-tree-menu.ts` (neu, rein)

`treeMenuFor(node | null, ctx, handlers): ContextMenuEntry[]` ersetzt `menuEntries` (`VaultTree.tsx:152-177`), Vorbild `kube-menus.ts`. `ctx`: `nodes`, `settings`, `discovery: HostDiscovery | undefined`, `available(protocol)` (injiziert, kein `window`), `hostExpanded`. `handlers`: die heutigen Callbacks plus `onOpenSettings(group)`, `onNewIn(folderId, x, y)`. Test `vault-tree-menu.test.ts`: Reihenfolge je Typ, Leiste = konfigurierte Liste, Einmaligkeit, leere Gruppen fehlen, Dienste nur bei Treffer, Cluster via `accessHosts`, deaktivierter Host, Root unverändert.

### 3.5 Einstellungsdialog `TreeActionsDialog.tsx` (neu)

Eigener `<dialog className="confirm-dialog tree-actions-dialog">` wie `AiSettingsDialog` (`:80`), mit Entwurf im State:
- Kopf: „Bedienung des Verbindungsbaums“, Auswahl „Gilt für“ `<select>` der sechs Gruppen („SSH-Verbindungen“, „SFTP-Verbindungen“, „Remotedesktop“, „Lokale Terminals und KI-CLI“, „Kubernetes-Cluster“, „Ordner“), vorbelegt aus dem Menü; Hinweis „Gilt für alle Einträge dieses Typs in diesem Vault.“
- „Doppelklick“: `<select>` mit allen `doubleClick`-fähigen Aktionen der Gruppe + „Keine Aktion“.
- „Schnellzugriffe“: geordnete Liste (Icon + Label, Knöpfe „Nach oben“, „Nach unten“, „Entfernen“; Alt+Pfeil auf/ab im Listeneintrag), darunter „Hinzufügen“ `<select>` + Knopf mit den übrigen `quick`-fähigen Aktionen. Hinweis „Die ersten zwei erscheinen in der Zeile, alle im Menü.“
- Vorschau: eine Beispielzeile mit denselben Klassen (`.vault-tree-row.is-selected`, Name „web-01“, Sample-Key) und die Menüleiste (`.context-menu-bar`), beides `aria-hidden`, nicht klickbar.
- Fußzeile: „Standard wiederherstellen“ (setzt nur den Entwurf), „Abbrechen“ (verwirft alles, auch ein Zurücksetzen), „Speichern“ (`onSave(withTreeActions(settings, group, draft))` → `persistVault`, Dialog schließt bei Erfolg, Fehler als `.field-error`).
- Öffnen: Menü „Einstellungen…“ → `setAppDialog({ kind: 'treeActions', group })` (App-Dialogschalter existiert: `appDialog`), und Einstellungen → Verbindungen: Knopf „Bedienung des Verbindungsbaums…“ (Muster `settings-host-keys`, `SettingsDialog.tsx:270-272`) → gleicher Dialog mit Gruppe `ssh`.
- Drag & Drop in der Liste: Extra (Welle 3, nur diese Datei), Pfeiltasten und Knöpfe erfüllen die Abnahme.
- Motion: `.confirm-dialog` animiert per Klick (Gate-Zeile „Übrige Dialoge“); aus dem Menü per Tastatur geöffnet → `data-instant` wie die Einstellungen. Eintrag in der Gate-Tabelle.

### 3.6 Neu-Knopf und Ordner (App.tsx)

Siehe 2(5): Fallback `initialParentId` auf den Ordner der ausgewählten Verbindung, `canCreateFolder` immer wahr, Ordnerformular mit gleichem Ziel, `newMenu` mit optionalem `parentId` (Ordnermenü „Neu in „X“…“).

## 4. Regeln und Risiken

Nicht getan:
- Keine Kubernetes-Erkennung auf dem Host, keine neue SSH-Sitzung durch Hover, Menü oder Dialog. Erkennung läuft weiter nur beim Aufklappen und „Laufzeiten anzeigen“.
- Keine neuen Kindknoten (Docker/Podman/SFTP bleiben wie sie sind, Cluster bleiben Top-Level).
- Kein Untermenü, keine Erstellungsliste im Host- oder Ordnermenü, FTP „geplant“ nur noch im Neu-Knopf.
- Keine Änderung an Main, IPC, Preload. Schema-Ergänzung nur in `shared/vault/schema.ts`.
- Löschen und Deaktivieren nie als Schnellzugriff oder Doppelklick. Deaktivierte Verbindungen öffnen nichts (`connectNode:863`, `openFiles:876`, `openContainerView:904` prüfen weiter).
- Keine Menüeinträge, die Geheimnisse kopieren. (Die Ideen „Duplizieren“, „Adresse kopieren“ aus der ersten Fassung sind nicht Teil des Briefings und kommen nicht mit.)
- Einfacher Klick bleibt „nur auswählen“; Rechtsklick ändert die Auswahl nicht (Briefing 1, Abnahme „Host A/B“).
- Kein Animieren von Menü, Leiste oder Zeilenknöpfen.

Risiken:
- **Hover-Layoutsprung:** Beim Hover rückt der Name zusammen (Ellipsis). Vom Briefing ausdrücklich erlaubt; Zeilenhöhe bleibt. Falls es stört: `visibility: hidden` statt `display: none` würde wieder Platz reservieren, also nicht.
- **Sync-Schema:** Ohne Eintrag in `VaultSettingsSchema` lehnt der Sync den Vault ab („Unsupported or normalized sync fields“, `vault-merge.ts:142`). Test in `schema.test.ts` und ein Fall in `vault-merge.test.ts` (Roundtrip mit `treeActions`).
- **Alte IDs:** Werden Aktions-IDs später umbenannt, verlieren Nutzer die Belegung still. IDs sind deshalb Teil des Vertrags (nur ergänzen, nie umbenennen).
- **Blocked-Knöpfe mit `aria-disabled`:** Screenreader melden „nicht verfügbar“, Klick zeigt den Grund. Konsistent mit `.busy-button`-Muster (`aria-disabled`, `App.tsx:1312`).
- **Menütaste nach Tastatur:** Chromium schickt nach der `ContextMenu`-Taste ggf. ein natives `contextmenu`; der Baum nutzt die Dedupe aus `kube-menu-trigger.ts:19-22` nicht. Bestehend; beim Umbau von `openMenu` mitnehmen (`isKeyboardContextMenu`), kostet drei Zeilen.
- **Verwaiste Keys:** Löschung der fünf Knopf-Keys muss in derselben Welle wie die Zeilenänderung landen (`i18n-catalog.test.ts:100`).
- **Design-Token-Test:** neue CSS nur `var(--…)`; 16-px-Icons und `font-weight: 600` sind erlaubte Literale.

## 5. Zerlegung

Verbindliche Verträge für die parallelen Tasks: Typen aus 3.1 und 3.3 wörtlich; `VaultSettings.treeActions` wie in 2(1); Prop-Namen `onOpenSettings(group: TreeActionGroup)`, `onNewIn(folderId: string, x: number, y: number)` an `VaultTree`.

**Welle 1** (getrennte Dateien):

| Task | Dateien | Inhalt |
|---|---|---|
| T1 Aktionsmodell | `tree-actions.ts` (neu), `tree-actions.test.ts` (neu), `components/TreeActionIcon.tsx` (neu) | 3.1 komplett; Tests: Standard je Gruppe, Filter unbekannter/doppelter/fremder IDs, `treeActionState` für alle Zustände der Erkennung, deaktiviert, Cluster via `accessHosts` |
| T2 Menü-Komponente | `components/ContextMenu.tsx`, `ContextMenu.test.ts`, `navigation-ui.css` (nur Menü-Regeln `:56-64`) | `title` und `bar`, Tastatur links/rechts in der Leiste, `aria-disabled`-Pfad |
| T3 Typen, Schema, Keys | `shared/vault/types.ts`, `shared/vault/schema.ts`, `schema.test.ts`, `main/sync-prototype/vault-merge.test.ts` (nur neuer Fall), `locales/de-DE/vault.json`, `en-US/vault.json`, `de-DE/app.json`, `en-US/app.json` (nur Ergänzungen) | `treeActions` im Typ und Schema, Sync-Roundtrip-Test, alle neuen Keys aus Abschnitt 6 |

**Welle 2**:

| Task | Dateien | Inhalt | Abhängig von |
|---|---|---|---|
| T4 Menü-Modell | `vault-tree-menu.ts` (neu), `vault-tree-menu.test.ts` (neu) | 3.3/3.4 für alle Typen | T1, T2, T3 |
| T5 Dialog | `components/TreeActionsDialog.tsx` (neu), `TreeActionsDialog.test.ts` (reine Entwurfslogik: hinzufügen/entfernen/sortieren/zurücksetzen/abbrechen), `settings-ui.css` (Dialog-Regeln) | 3.5 ohne Drag & Drop | T1, T3 |
| T6 App | `App.tsx` | `appDialog` `treeActions`, Übergabe `settings` + `onOpenSettings` + `onNewIn` an `VaultTree`, Neu-Menü mit `parentId`, `initialParentId`/`canCreateFolder`/Ordnerziel (3.6), Knopf in `SettingsDialog.tsx` → Verbindungen | T1, T3 (Prop-Zeilen in `VaultTree.tsx:22-52` darf nur T7 anfassen; T6 kompiliert am Wellenende mit T7) |

**Welle 3**:

| Task | Dateien | Inhalt | Abhängig von |
|---|---|---|---|
| T7 Zeile + Verdrahtung | `components/VaultTree.tsx`, `navigation-ui.css` (nur Zeilen-Regeln `:19-29`), beide `vault.json` (nur Löschungen) | 3.2, `treeMenuFor` einbinden, `runAction`, „…“-Knopf, Enter auf Ordner, Dedupe der Menütaste, alte Keys löschen | T4, T6 |
| T8 Doku | `docs/handbuch.md` (`:41-57`, `:462-482`), `CHANGELOG.md` (0.39.0), `docs/design-system.md` (Gate: Zeilenaktionen, `TreeActionsDialog`; Zustände: `aria-disabled`-Knopf), `package.json` | – |
| T9 Extra, optional | `components/TreeActionsDialog.tsx` | Drag & Drop in der Schnellzugriff-Liste (HTML5 `draggable` wie `VaultTree.tsx:111-123`) | T5 |

Prüfung: `npm run typecheck`, `npx vitest run`, run-app-Szene mit Screenshots: Hostzeile (Hover, Auswahl, 240 px, Tiefe 2, langer Name), offenes Hostmenü mit Leiste und Dienstgruppe (Demo-Server hat Docker? sonst Fake), Ordnermenü, Dialog mit Beispieldaten, Doppelklick nach Umstellung auf SFTP (Tab-Titel „Dateien von …“), Neustart-Persistenz (Vault neu laden).

## 6. i18n-Keys (de-DE / en-US)

Namespace `vault:tree` (neu): `moreActions` „Weitere Aktionen für {{name}}“ / „More actions for {{name}}“; `connectHint` „Doppelklick · Enter“ / „Double-click · Enter“; `groupOpen` „Öffnen“ / „Open“; `groupServices` „Erkannte Dienste“ / „Detected services“; `groupHost` „Weitere Hostfunktionen“ / „More host functions“; `groupManage` „Verwaltung“ / „Management“; `openDocker` „Docker öffnen“ / „Open Docker“; `openPodman` „Podman öffnen“ / „Open Podman“; `openCluster` „Cluster „{{name}}“ öffnen“ / „Open cluster “{{name}}”“; `treeSettings` „Einstellungen…“ / „Settings…“; `deleteItem` „Löschen…“ / „Delete…“; `newIn` „Neu in „{{name}}“…“ / „New in “{{name}}”…“; `typeFolder` „Ordner“ / „Folder“; `blocked.noDocker` „Docker auf diesem Host nicht erkannt.“ / „Docker not detected on this host.“; `blocked.noPodman`; `blocked.discoveryFailed` „Laufzeiten konnten nicht geprüft werden.“; `blocked.noCluster` „Kein Cluster nutzt diesen Host als Zugang.“; `blocked.noHandler` „Hier nicht verfügbar.“.

Namespace `vault:treeActions` (neu, Labels der Aktionen, volle Literale): `connect` „SSH verbinden“ (Gruppe ssh) bzw. „Verbinden“ (sonst; zwei Keys `connectSsh`, `connect`), `files` „SFTP öffnen“, `edit` „Bearbeiten“, `rename` „Umbenennen“, `docker` „Docker öffnen“, `podman` „Podman öffnen“, `cluster` „Cluster öffnen“, `containers` „Container-Ansicht öffnen“, `runtimes` „Laufzeiten anzeigen“, `setupCluster` „Als Kubernetes-Cluster einrichten…“, `accessHost` „Zugangs-Host per SSH öffnen“, `connectAll` „Alle verbinden“, `toggle` „Auf-/Zuklappen“, `none` „Keine Aktion“.

Namespace `app:treeActionsDialog` (neu): `title` „Bedienung des Verbindungsbaums“, `appliesTo` „Gilt für“, `scopeHint` „Gilt für alle Einträge dieses Typs in diesem Vault.“, `group.ssh` „SSH-Verbindungen“, `group.sftp` „SFTP-Verbindungen“, `group.rdp` „Remotedesktop-Verbindungen“, `group.local` „Lokale Terminals und KI-CLI“, `group.kubernetes` „Kubernetes-Cluster“, `group.folder` „Ordner“, `doubleClick` „Doppelklick“, `quick` „Schnellzugriffe“, `quickHint` „Die ersten zwei erscheinen in der Zeile, alle im Menü.“, `add` „Hinzufügen“, `remove` „Entfernen“, `moveUp` „Nach oben“, `moveDown` „Nach unten“, `preview` „Vorschau“, `sampleName` „web-01“, `reset` „Standard wiederherstellen“, `save` „Speichern“, `notSaved` „Nicht gespeichert.“; `app:settings.treeActions.manage` „Bedienung des Verbindungsbaums…“, `app:settings.treeActions.hint` „Doppelklick und Schnellzugriffe je Verbindungstyp.“

Gelöscht (T7): `vault:tree.connectNamed`, `connectTitle`, `editNamed`, `renameNamed`, `renameTitle`, `newConnectionBeside`, `newConnectionIn`. `common:actions.cancel/edit/rename/connect`, `common:keys.del`, `vault:disabled`, `vault:tree.connectAll(+Hint)`, `openFiles`, `openAccessHost`, `noAccessHost`, `setupCluster`, `showRuntimes`, `openContainerView`, `enable`, `disable(+Hint)`, `menuLabel`, `menuCreate` bleiben.

Keine dynamischen Keys: Gruppen- und Aktionslabels über Maps mit vollen Literalen.

## 7. Design-Tokens

Keine neuen Tokens. Zeile: `--control-md`, `--space-6`, `--radius-sm`, `--color-bg-raised/selected`. Leiste und Titel: `--space-4/6/10`, `--fs-xs/md`, `--color-text(-muted)`, `--color-bg-active`, `--control-md`. Dialog: wie `.confirm-dialog` plus `settings-ui.css`-Klassen (`.settings-field`, `.settings-hint`, `.secondary-button`, `.field-error`). Motion-Gate: `TreeActionsDialog` wie „Übrige Dialoge“ (Klick animiert, Tastatur `data-instant`); Zeilenknöpfe und Menüleiste „nicht“.

## 8. Vom Projekt beantwortet vs. echte Produktfragen

**Vom Projekt beantwortet (mit Empfehlung, keine Rückfrage nötig):**
1. Geltungsbereich: pro Verbindungstyp (Briefing-Empfehlung; Gruppen `ssh | sftp | rdp | local | kubernetes | folder`; lokale Shells und KI-CLI sind eine Gruppe, weil sie dieselben Aktionen haben).
2. Gemeinsame Liste Baum/Menü: ja; Zeile zeigt die ersten 2 + „…“ (Breitenrechnung 2(2)); Menüleiste alle.
3. Kindknoten/Erkennung: SFTP, Docker, Podman, Proxmox existieren; Erkennung nur beim Aufklappen; Kubernetes wird nicht erkannt. Keine neuen Kindknoten; Docker/Podman/Cluster als Menüeinträge und Schnellzugriffe.
4. Dienstansicht vs. Container-Ansicht: gleiches Ziel, andere Funktion; beide bleiben.
5. Neu-Knopf: Ziel wird Ordner der Auswahl (auch bei ausgewählter Verbindung); Ordnermenü „Neu in „X“…“ öffnet das Neu-Menü gebunden.
6. Doppelklick heute: Verbindung → öffnen, Ordner → auf/zu; wird Standardbelegung.
7. Speicherort: Vault-Einstellungen (Renderer-only, Muster Ansichtsfarben). Siehe aber Frage B.
8. Dialogform: eigener Dialog mit Entwurf/Speichern/Abbrechen (Muster `AiSettingsDialog`), statt Sofort-Speichern im Einstellungsdialog, weil das Briefing Abbrechen/Zurücksetzen als Entwurf verlangt.
9. Wortlaut: „Bearbeiten“ ohne „…“, „Löschen…“ und „Einstellungen…“ mit.
10. Drag & Drop im Dialog: Stufe 1 Pfeiltasten + Knöpfe, Drag & Drop als Welle 3.

**Echte Produktfragen an den Nutzer (jede Wahl wäre geraten):**
- **A. Kubernetes-Erkennung am SSH-Host.** Heute gibt es keine. Option 1 (Empfehlung, Stufe 1): „Kubernetes“ = Cluster-Knoten, die diesen Host als Zugang nutzen; kein Probe, keine Main-Änderung. Option 2: beim Aufklappen zusätzlich kubeconfig/`kubectl` prüfen (Main: `containersList` oder neuer Kanal, erlaubte Befehle erweitern, Aufklappen dauert länger, Ergebnis ohne Clusterknoten nur über „Einrichten…“ nutzbar). Empfehlung: Option 1 jetzt, Option 2 nur wenn der Nutzer Hosts hat, deren Cluster noch nicht eingerichtet sind und er das aus dem Baum heraus sehen will.
- **B. Gerät oder Vault.** Vault-Einstellung wandert per Sync auf alle Geräte (wie Ansichtsfarben); gerätelokal (eine Zeile in `vault-merge.ts:155`, dann wie Auto-Sperre) hieße: jedes Gerät eigene Belegung, Verlust bei „Lokale Teile wiederherstellen“ nicht ausgeschlossen. Empfehlung: Vault, weil Bedienung und Ansichtsfarben zusammengehören und der Nutzer „nach Neustart erhalten“ fordert, nicht „pro Gerät“.
