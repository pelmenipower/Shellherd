# Validierung: Abgleich ohne Sitzungs- und Datenverlust (sync-keep-sessions)

Stand 2026-12-09 · Prüfer (Opus) · Branch `claude/fix/sync-keep-sessions` (Basis `staging` 97aafdc, 0.37.0)
Geprüft: `docs/superpowers/specs/2026-12-09-sync-keep-sessions-design.md` gegen den echten Code; Ledger `.superpowers/sdd/2026-12-09-sync-keep-sessions/progress.md`.
Baseline: `npm run typecheck` grün. `npx vitest run`: 1. Lauf 4075 grün / 2 rot, 2. Lauf ohne FAIL (Windows-Flake, nicht diesem Branch zuzuordnen).

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo er schweigt, gilt die Spec.

## Urteil

**ready after corrections** – Blocker 6, Korrekturen 19, Entscheidungen 10.

Die Richtung stimmt: Übernahme ohne `openFresh`, kein Schließen im Main, Revision gegen veraltete Speicherungen, lokale Teile nie verwerfen, Delta aus dem Main. Aber vier Stellen machen den Datenverlust- bzw. Befehlsschutz in der Spec-Fassung **nicht** dicht (B1–B4), eine schickt Klartext an einen gesperrten Renderer (B5), und der Wellenplan ist nicht grün umsetzbar (B6).

---

## 1. Blocker (mit Fix, bindend)

### B1 Basisrevision ist nicht an den Stand gebunden, aus dem der Renderer speichert (B1-Fall lebt weiter)

- **Code:** Alle Speicherwege bauen den neuen Vault aus dem Render-Closure-`vault` (`App.tsx:546-626, 903-912, 934, 945, 1060, 1066-1076`). `usePersistVault` würde laut Spec `baseRevision = deps.revision()` zum **Sendezeitpunkt** aus dem Ref nehmen.
- **Szenario:** `saveWorkspace` (`App.tsx:618`) wartet in `:621` auf `workspaceWindows()`. Kommt in dieser Zeit `vault:synced` (Auto-Lauf), setzt `adoptVault` Vault **und** `vaultRevision.current = r1`. Danach läuft `persistVault({ ...vault /* Stand r0 */, workspaces })` mit `baseRevision = r1` → Main nimmt an → die übernommenen Änderungen sind überschrieben und werden beim nächsten Upload als Rückschritt verteilt. Genau B1 aus der Beta-Validierung, jetzt nur seltener. Mit Auto-Übernahme alle 1–60 Minuten ist jedes `await` vor einem `persistVault` ein Fenster.
- **Fix:** Zusätzlich zur Revision prüft Main ein **inhaltsgebundenes** Basismerkmal: `vault.updatedAt`.
  - `VaultSessionManager.save(vault, baseRevision)` erste Zeilen (vor jedem `await`):
    `if (this.syncing || this.saving > 0 || baseRevision !== session.revision || vault.updatedAt !== session.vault.updatedAt) throw new AppError('core.vaultOutdated');`
  - `save` und `lease.commit` setzen `updatedAt = nextStamp(session.vault.updatedAt)` mit `nextStamp(prev) = new Date(Math.max(Date.now(), Date.parse(prev) + 1)).toISOString()` (streng monoton, auch bei gleichem Millisekundenwert und Uhr-Rücksprung).
  - Alle Renderer-Wege übernehmen `updatedAt` per Spread unverändert (geprüft: einziger Erzeuger im Renderer ist `createEmptyVault`, `App.tsx:118`; `handleCreateVault` setzt genau den Vault, den Main geschrieben und wieder geöffnet hat).
  - `restore-local-parts` baut aus dem aktuellen Main-Stand und erfüllt die Bedingung von selbst.
- **Test (T1):** `save` mit richtiger Revision, aber `updatedAt` eines älteren Stands → `core.vaultOutdated`, Datei unverändert. Zwei aufeinanderfolgende `save` in derselben Millisekunde → zweites `updatedAt` echt größer.

### B2 „Neu verbinden“ umgeht die Freigabe – untergeschobene Startbefehle laufen

- **Code:** Main prüft `disabled` nur für Cluster (`kubernetes/session.ts:576…`) und Sprunghosts (`ssh/jump.ts:28`). `SshSessionManager.prepare/connect` (`ssh/session.ts:212, 245ff.`), `SftpSessionManager.open` (`files/sftp-session.ts:82`), RDP `getTarget` (`rdp/ipc.ts:37`) und Container `sshConnection` (`containers/discovery.ts:194`) prüfen es **nicht**; nur der Renderer verweigert (`App.tsx:806, 819, 834, 847, 889`). `TerminalPanel.reconnect` (`:465`) ruft direkt `sshPrepare({ connectionId })` und liest die Verbindung frisch aus dem Main.
- **Szenario:** Fremdes Gerät (oder Angreifer mit Serverzugang + Sync-Schlüssel) ändert `host` von `prod-db`. Nach der neuen Regel R-KS-4 bleiben `login.commands`, `forwards`, `autoUpload` am Knoten, der Knoten ist `disabled`. Der Tab bleibt offen (R-KS-1), die neue Leiste bietet „Neu verbinden“ an (Spec 3.3), auch `DisconnectedBar`/`ConnectionErrorCard` (`TerminalPanel.tsx:506, 509`) tun das. Ein Klick verbindet zum **neuen Ziel** und führt die lokalen Startbefehle dort aus, öffnet Weiterleitungen und lädt per Auto-Upload hoch. Bis 0.37.0 war das verdeckt, weil der Abgleich alle Tabs zurücksetzte und die Felder verwarf; mit dieser Spec fallen beide Riegel weg. Der Schutz gegen untergeschobene Befehle hält in der Spec-Fassung **nicht**.
- **Fix (neuer Task T9, Main):** `disabled` wird im Main beim Aufbau jeder Sitzung erzwungen, mit dem neuen Fehlercode `core.connectionDisabled`:
  - `ssh/session.ts`: in `prepare` direkt nach dem Lesen der Verbindung und erneut in `connect` nach `getConnection` (nicht für `LOCAL_CONTAINER_HOST`): `if (connection?.disabled) throw new AppError('core.connectionDisabled')`.
  - `files/sftp-session.ts` `open`: `throw new FileError('core.connectionDisabled')`.
  - `rdp/ipc.ts` `getTarget`: `throw new AppError('core.connectionDisabled')`.
  - `containers/discovery.ts` `sshConnection`: `throw new ContainerInputError('core.connectionDisabled')`.
  - Laufende Sitzungen bleiben unberührt (kein Abbruch); `syncStart` und Toolbar-Prüfungen bestehender Sitzungen unverändert.
- **Renderer (T0/T4/T5):** Zusätzlicher Zustand `held` = geändert **und** durch den Abgleich neu deaktiviert. Die Leiste zeigt dann **keinen** Knopf, sondern den Freigabe-Hinweis (Texte unten). Nach erfolgreichem Aktivieren per `toggleDisabled` (`App.tsx:901`) ruft App `terminals.markConnections({ changed: [id], removed: [], held: [] })`, dann erscheint „Neu verbinden“.
- **Tests (T9):** je Modul „deaktivierte Verbindung → `core.connectionDisabled`, kein Client/Socket erzeugt“; SSH zusätzlich „in `prepare` aktiv, vor `connect` deaktiviert → `connect` wirft“.

### B3 Immer zurückgesetzte Workspace-Fenster legen den Abgleich dauerhaft lahm

- **Code:** `validateVaultConsistency` prüft auch `workspaces[].windows[].layout(.views)` gegen vorhandene Verbindungen (`shared/vault/consistency.ts`, `unknown-connection`); `checkedVault` (`vault-merge.ts:135-141`) wirft dann `Sync vault references`. Bisher fiel das nie auf, weil Fenster bei jeder Dokumentänderung verworfen wurden.
- **Szenario:** Gerät A hat ein Nebenfenster mit `db-01` im gespeicherten Workspace. Gerät B löscht `db-01` (`removeNodeFromVault` räumt nur B's eigene Fenster auf). A materialisiert, setzt laut R-KS-4 die Fenster „immer“ zurück → `checkedVault` wirft → **jeder** weitere Lauf auf A scheitert, automatisch und manuell, ohne Ausweg in der UI.
- **Fix:** `removeConnectionsFromLayout` aus `src/shared/vault/mutations.ts` exportieren (T0, rein additiv). `materializeVault` beschneidet jede wiederhergestellte `window.layout` und `window.views[].layout` um Verbindungs-Ids, die im Ergebnis fehlen oder Ordner sind – vor `checkedVault`. Leere Fenster bleiben (die Layout-Funktion liefert ein gültiges leeres Pane).
- **Test (T2):** Fenster referenziert eine remote gelöschte Verbindung → `materializeVault` liefert einen Vault, das Fenster ist ohne die Id erhalten, kein Wurf.

### B4 Push erst am Laufende oder gar nicht → Renderer bleibt auf alter Revision, jedes Speichern scheitert

- **Code:** Die Spec meldet die Übernahme über `coordinator.onApplied` bzw. `lab-ipc.onSynced` **nach** `performSync`. Zwischen `lease.commit` (`vault-sync.ts:441`) und der Rückkehr liegen Netzwerkschritte (Aufräumen, Verdichtung, `finishSynced`, `:444-480`). `check()` direkt nach dem Commit (`:441`) wirft bei Abbruch (`preempt`, `closeOwner`) – dann trägt die Antwort **kein** `vaultChanged`, obwohl die Datei geschrieben ist.
- **Szenario:** (a) Sekundenlanges Fenster, in dem jedes Speichern mit `core.vaultOutdated` scheitert. (b) Dialog übernimmt während eines Auto-Laufs (`preempt`) genau nach dem Commit → kein Push. Der Renderer bleibt auf r0, Main auf r1 → **jede** weitere Speicherung wird abgelehnt, bis der Nutzer sperrt und entsperrt.
- **Fix:**
  1. `SyncOptions.onCommitted?: (snapshot: VaultSessionSnapshot, info: SyncCommitInfo) => void` in `vault-sync.ts`. Aufruf **unmittelbar** nach `await lease.commit(next, check)`, vor dem folgenden `check()`, in `try/catch` (ein Fehler des Hörers ändert den Lauf nicht). `SyncCommitInfo = { applied: ConnectionDelta; droppedToolbarItems: number }`, `applied = connectionDelta(lease.snapshot.vault, next)` vor dem Commit berechnet.
  2. `lab-ipc.ts` reicht `options.onCommitted` an `synchronizeVault` durch (für `synchronize` und `keepLocal`, automatisch und manuell). `SyncCoordinatorOptions.onApplied` **entfällt**.
  3. Rückfallnetz: `registerVaultIpcHandlers` bekommt `onOutdated?: () => void`. `saveCurrent` ruft ihn, wenn `save` mit `core.vaultOutdated` scheitert, und wirft den Fehler danach weiter. `index.ts` verdrahtet ihn mit `pushCurrent(EMPTY_DELTA, 0)`. Der Renderer übernimmt nur bei höherer Revision, ein doppelter Push ist also harmlos.
- **Tests:** T2: Abbruchsignal genau nach dem Commit → `onCommitted` wurde einmal mit `applied` aufgerufen, Ergebnis ist ein Fehler. T1: `saveCurrentVault` mit veralteter Basis → `onOutdated` einmal, Fehler `core.vaultOutdated`.

### B5 Klartext-Vault an einen gesperrten Renderer bzw. an den falschen Vault

- **Code:** Die Spec sendet in `syncVaultChanged(snapshot)` das Snapshot **des Laufs** ohne Sperrprüfung. Sie ruft `onApplied` ausdrücklich „vor der `cancelled`-Prüfung“; `locked()` bricht den Lauf ab (`coordinator.ts:150`), der Commit kann aber schon geschehen sein.
- **Szenario:** Auto-Sperre während eines Auto-Laufs → Main sendet den vollständigen Vault mit Passwörtern an das Hauptfenster, nachdem `afterLock` ihn redigiert hat (`App.tsx:699`). Der Renderer ignoriert ihn zwar, das IPC-Payload liegt aber im gesperrten Renderer-Prozess.
- **Fix (T6, `index.ts`):** `pushCurrent(applied, dropped)`:
  ```ts
  if (!vaultSessionManager.isUnlocked()) return;
  const current = vaultSessionManager.getSnapshot(); // includes revision
  ```
  `onCommitted(snapshot, info)` ruft `pushCurrent` nur, wenn `current.vault.id === snapshot.vault.id && recentKey(current.filePath) === recentKey(snapshot.filePath)`. Gesendet wird immer `current` (nicht das Lauf-Snapshot). An Nebenfenster geht nur `{ applied }` (Ids, keine Geheimnisse).
- **Test:** T6 (über `pushCurrent`, als reine Funktion mit injizierten Abhängigkeiten in `index`-nahem Modul oder per Unit-Test von `local-parts-ipc`-ähnlicher Fabrik; mindestens: gesperrt → nichts gesendet; anderer Vault → nichts gesendet).

### B6 Wellenplan nicht grün umsetzbar

- **Code/Regeln:** `i18n-catalog.test.ts:100-117` meldet Keys, die in keinem Quelltext als Literal vorkommen. T0 legt laut Spec alle Texte an, benutzt werden sie erst in Welle 1 → Welle 0 rot. T0 macht `baseRevision`/`revision`/`intervalMinutes` zu Pflichtfeldern und entfernt `incoming` → `usePersistVault.ts:64`, `App.tsx:1073`, `coordinator.ts:53, 102-105`, `sync-badge.ts:5-18`, `lab-host.ts:426` brechen den Typecheck nach Welle 0. T5 ruft `terminals.markConnections` aus T4 in derselben Welle. `lab-ipc.ts` gehört keinem Task.
- **Fix:** Wellenplan in Abschnitt 6 (bindend). Grundsätze:
  - Welle 0 ist rein additiv. Neue Felder sind dort optional, die Verschärfung folgt in Welle 2 (T8).
  - Neue Keys stehen in Welle 0 zusätzlich in der Literal-Map `src/renderer/src/sync-keep-keys.ts`, die T4/T5 benutzen.
  - `markConnections` (Reducer + Hook) wandert nach T0.
  - Entfernungen (`incoming`, Chip-Keys) erst in T8, `applyClosesSessions` zusammen mit seiner Verwendung in T5.

---

## 2. Korrekturen (bindend)

| Nr | Stelle | Fehlerszenario | Korrektur |
| --- | --- | --- | --- |
| K1 | Spec 2.1 „Prüfung vor den `await`s genügt“ | `restore-local-parts` (Main) und ein Renderer-Speichern laufen gleichzeitig mit gleicher Basis → beide bestehen die Prüfung, das spätere überschreibt das frühere. | `save` lehnt auch bei `this.saving > 0` mit `core.vaultOutdated` ab (siehe B1). |
| K2 | Spec 3.4 Poll | `#start` bricht bei `host.active` (Dialog offen) oder fehlender Verknüpfung still ab, ohne `#finish` → Poll nie wieder geplant. `preempt` löscht laut Spec den Poll; scheitert der manuelle Lauf, ist der Poll tot. | Poll-Callback plant sich **zuerst** neu, dann `#start()`. `#finish` plant ebenfalls neu (setzt die Frist zurück). Gelöscht wird der Poll nur von `locked`, `vaultSwitched`, `unlink`, `setBeta(false)` und `setPollInterval(0)`. **Nicht** von `preempt`. |
| K3 | Spec 3.3 `ConnectionChangedBar` `active` | Wie `DisconnectedBar` (`focusIfAllowed`, „Enter reconnects“) würde die Leiste bei einem eingehenden Push den Fokus aus dem laufenden Terminal ziehen; ein Enter beim Tippen beendet die Sitzung. | Die Leiste nimmt **nie** den Fokus und hat kein `active`-Prop. Der Knopf ist nur per Klick oder Tab erreichbar. Props: `{ kind: 'changed' \| 'held' \| 'removed'; onReconnect?: () => void }`. |
| K4 | `vault-merge.ts:235` | `node.disabled = fields.disabled ?? false` schreibt ein explizites `false`, wo lokal kein Feld war. Der erste Lauf gilt dann immer als Änderung (`samePortable(next, lease.snapshot.vault)` vergleicht den ganzen Vault): Commit, Sicherung, Push. Regressionstest (a) „identisch“ würde scheitern. | Vertrauenswürdig und `fields.disabled === undefined` → `delete node.disabled`. Sonst `node.disabled = fields.disabled`. Nicht vertrauenswürdig oder ohne Binding → `true`. |
| K5 | Spec 4.2 `droppedToolbarItems` nur im Dialog | Auto-Läufe zeigen den Dialog nicht → Toolbar-Befehle verschwinden still. | Die Zahl geht über `SyncCommitInfo` in `VaultSyncedInfo.droppedToolbarItems`. Der Renderer zeigt `app:notices.syncToolbarDropped_*`. **Kein** Feld in `SyncLabState`/`VaultSyncResult`, keine Dialogzeile, kein Key `syncLab:toolbarItemsDropped_*`. |
| K6 | `vault-merge.ts:227` (`ai`) | Bei geändertem `ai` löscht `materializeVault` die KI-Einstellungen. Neu passiert das automatisch und ohne Klick: Anbieter und Schlüssel des eigenen Geräts sind aus der lokalen Datei weg. | `splitDocument` speichert `local.ai = { guard, fields: { ai: document.ai } }`. Bei abweichendem Guard setzt `materializeVault` `restored.ai = copy(local.ai.fields.ai)`, wenn vorhanden, sonst `delete`. `needsApproval` enthält weiter `'ai'`. Test `vault-merge.test.ts:213` anpassen. |
| K7 | Spec 4.4 `mergeLocalParts` | (a) `toolbar` nur bei `undefined`: wer nach dem Verlust schon einen neuen Befehl angelegt hat, bekommt nichts zurück. (b) Knotenfelder werden auch an Knoten mit inzwischen anderem Ziel gehängt, also an ein untergeschobenes Ziel; die Freigabe ist ein Rechtsklick ohne Blick auf die Befehle. | (a) Auf Ebene der Einträge: Backup-Einträge, deren `id` in `current.toolbar.items` fehlt und deren `connectionId` fehlt oder auf eine vorhandene Verbindung zeigt, werden angehängt. `mode` nur, wenn `current.toolbar` fehlt. (b) Knotenfelder nur bei `connectionTarget(backupNode) === connectionTarget(currentNode)`; sonst wird der Knoten übersprungen und in `skipped` gezählt. |
| K8 | Spec 3.1 `syncVaultChanged` | `importVault` (`lab-ipc.ts:85`) liefe über denselben nicht-schließenden Weg. Beim Import eines anderen Vaults gehen dabei `protectWindows(false)`, `announce(vaultUnlocked)` und das Beenden von Sitzungen des Vorgängers verloren. | `lab-ipc` ruft `onSynced` nur noch für `kind === 'importVault'` (umbenannt in `onImported`). `index.ts` behält dafür den bisherigen Rumpf von `syncVaultChanged` (Wechsel-Semantik). `synchronize` und `keepLocal` laufen nur über `onCommitted`. |
| K9 | Spec 3.1/3.3/4.4 Texte | Für `syncConnectionsChanged`, `syncEditorDropped`, `syncEditorChanged`, den Intervall-Hinweis (en) und den Wiederherstellungsfehler fehlen Wortlaute. „ja/nein aus `common`“ gibt es nicht (`common.json` ohne `yes`/`no`). | Wortlaute in Abschnitt 5.5 (bindend). Die Rückmeldung nach der Wiederherstellung nennt Zahlen statt ja/nein. |
| K10 | Spec 3.1 | Der alte Rumpf enthielt `autoLock?.touch()`. Ein Push darf ihn nicht übernehmen, sonst verhindert der Poll jede Auto-Sperre. | `pushCurrent` ruft **kein** `autoLock.touch()`. |
| K11 | R-KS-5 Delta | Ändert sich der Sprunghost Y, zeigen Tabs von X (über Y) keinen Hinweis, obwohl die nächste Verbindung anders läuft. | `connectionDelta` nimmt eine Stufe Abhängiger dazu: X kommt nach `changed`, wenn `X.jumpHost` in `changed ∪ held` liegt, ein Cluster, wenn eine Id aus `accessHosts` darin liegt. |
| K12 | Spec 4.2 `targetGuard` / 4.4 | Zwei getrennte Definitionen des Ziels (Guard im Sync, Vergleich bei der Wiederherstellung) laufen auseinander. | Eine reine Funktion `connectionTarget(node): string` in `src/shared/vault/connection-delta.ts` (kanonisches JSON, sortierte Schlüssel). `vault-merge` hasht sie, `local-parts` vergleicht sie. Felder siehe 5.1. |
| K13 | `lab-ipc.ts` | Datei in keinem Task, wird aber geändert (K8, B4). | Gehört T2. |
| K14 | Spec 3.4 Einstellungen | „Änderungen abholen alle“ + „Aus“ ergibt „alle Aus“. | Label „Änderungen vom Server abholen“, Optionen per Plural (5.5). |
| K15 | Spec 3.1 `usePersistVault` | Ein spätes Speicherergebnis könnte einen inzwischen höheren Stand überschreiben. | Erfolg: nur wenn `result.revision > deps.revision()` → `setVault`, `setVaultPath`, `setRevision`; sonst nur `setSaved(true)`. Dasselbe gilt für das Ergebnis von `restoreLocalParts`. |
| K16 | Spec 4.4 Fehler | `core.wrongPassword` für eine fremde Sicherung führt in die Irre (Passwortdialog). | Neue Codes `core.backupNotAllowed` (Pfad/Name) und `core.backupOtherKey` (anderes Salz, falscher Schlüssel oder andere Vault-Id). |
| K17 | Spec 4.4 Ablauf | Liest der Main den aktuellen Vault vor dem Dateidialog, ist er nach Sekunden veraltet (dann `vaultOutdated`). | Reihenfolge: Dialog → Pfadprüfung → Datei lesen → `openWithSessionKey` → **dann** `current = getSnapshot()` → `mergeLocalParts` → `saveCurrent(merged, current.revision)` ohne `await` dazwischen. |
| K18 | Spec 4.4 Pfad | Ein Präfix- oder Stringvergleich lässt Junctions/Symlinks und Groß-/Kleinschreibung durch. | `realpath` von Datei und Vault-Ordner, Vergleich über `recentKey(dirname(...))`. Name `^<escaped vault base>\.sync-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-\d{1,2})?\.(term\|terminus)$` (case-insensitiv). Sonst `core.backupNotAllowed`. |
| K19 | Tests `vault-merge.test.ts:217-229`, `:213`; `coordinator.test.ts:236`; `sync-lab-view.test.ts:111-116`; `lab-host.test.ts:944` | Bestehende Tests verlangen das alte Verhalten. | Werden in den besitzenden Tasks ersetzt (siehe 6). `lab-host.test.ts:944`: nur noch `recoveryCode` → `syncInteractive`; `snapshot` → `ok` mit `vaultChanged`. |

---

## 3. Entscheidungen (Rulings, bindend)

- **R-V-1 Basismerkmal.** Main lehnt Speicherungen ab, deren `baseRevision` oder `vault.updatedAt` nicht dem Sitzungsstand entspricht oder die während `saving > 0`/`syncing` kommen. `updatedAt` steigt streng monoton. *Falls falsch:* Ein Renderer-Weg, der `updatedAt` neu setzt, könnte nicht mehr speichern. Der Test in T1 und der Hinweis „nur Spread“ fangen das ab.
- **R-V-2 Push beim Commit.** Die Übernahme meldet `vault-sync` über `onCommitted` direkt nach dem Schreiben, nicht der Koordinator am Laufende. Rückfallnetz ist `onOutdated` → Push des aktuellen Stands. Ersetzt `SyncCoordinatorOptions.onApplied` aus Spec 3.4.
- **R-V-3 Freigabe wird im Main erzwungen.** Deaktivierte Verbindungen öffnen keine SSH-, SFTP-, RDP- oder Containersitzung (`core.connectionDisabled`). Das ist der eigentliche Riegel für R-KS-4; der Renderer-Check bleibt als UX.
- **R-V-4 Zustand `held`.** `ConnectionDelta.held` ⊆ `changed` = durch diesen Abgleich neu auf `disabled: true` gesetzte Verbindungen. Tab-Zustand `held` zeigt keinen Knopf. Erst nach dem Aktivieren erscheint „Neu verbinden“. Priorität innerhalb einer Aktion: `removed` vor `held` vor `changed`. Eine spätere Aktion überschreibt den Zustand.
- **R-V-5 Lokale KI-Einstellungen bleiben bei Zurückhaltung erhalten** (K6). Die Freigabe-UI für `ai` bleibt außerhalb dieses Branches.
- **R-V-6 Entwurf eines remote gelöschten Knotens** wird geschlossen, mit Hinweis (R-KS-7 bestätigt). Das Formular hängt am Knoten im Vault (`App.tsx` Editor-Render); den Entwurf zu behalten wäre ein eigener Umbau. Selten und angenommen.
- **R-V-7 Kein Aufräumen alter Sicherungen** in diesem Branch. Eine Sicherung entsteht nur bei echtem Commit, und nach K4 nur bei echten eingehenden Änderungen. Das Handbuch nennt Ort und Muster.
- **R-V-8 Abholen pausiert nur bei Zertifikatsproblem** (`certificate`, `certificateChanged`; R-SB-13). Andere `attention`-Gründe pollen weiter, weil kein Netzwerkschaden entsteht.
- **R-V-9 Intervall ist gerätelokal** für alle verknüpften Vaults (`settings.json`, Feld `sync`). Standard 5. Der Wert steht im `SyncStatus` auch ohne Beta.
- **R-V-10 Überschneidung mit `claude/feature/server-multi-user`** (pausiert, Merge-Basis 97aafdc): Nur benannt, nicht gelöst. Textuelle Konflikte sind zu erwarten in:
  - `src/shared/sync-status.ts`: dort `admin?`, hier `intervalMinutes` und `incoming` weg.
  - `src/shared/sync-lab.ts`: Zeilen 30 und 41, beide ändern `SyncLabState.sync` bzw. `SyncLabReply`.
  - `src/renderer/src/sync-lab-view.ts` und `-test.ts`: dort `syncErrorKeys`, hier `holdApply` weg.
  - `src/shared/locales/*/syncLab.json`: dort Fehlertexte, hier Chip-Keys und `applyClosesSessions` weg.

  Laut dessen Validierung (T5/T7) überschneiden sich außerdem `lab-host.ts`, `lab-ipc.ts`, `coordinator.ts`, `index.ts`, `SyncLabDialog.tsx`, `SettingsDialog.tsx` und `App.tsx`. Dieser Branch geht zuerst; der Multi-User-Branch rebased.

---

## 4. Antworten auf die Schwerpunkte

1. **Datenverlust-Freiheit.**
   - Mit B1 (Basismerkmal am Inhalt), K1 (keine parallelen Speicherungen) und B4 (Push beim Commit plus Rückfallnetz) ist der alte B1-Fall geschlossen.
   - Speichern während eines Abgleichs ist sicher: Laufendes `save` blockiert den Commit (`session.ts:174`), `syncing` blockiert `save`.
   - Ungespeicherte Formulare: Der Verbindungseditor behält seinen Entwurf. Einstellungen, Toolbar-Editor und Import bauen aus dem aktuellen Prop. Wartende Wege wie `saveWorkspace` lehnt Main jetzt ab (Hinweis, Nutzer wiederholt).
   - Nebenfenster speichern nie.
2. **Lokale Teile.**
   - Die Regel „immer zurücksetzen“ ist richtig, braucht aber B3 (Fenster beschneiden) und K4.
   - Der Schutz gegen untergeschobene Befehle hält **nur mit B2**: `disabled` im Main erzwingen, Zustand `held`.
   - Wiederherstellung nur mit K7 (Ziel gleich, Einträge einzeln) und K16–K18.
3. **Sitzungen und Delta.**
   - Main-Sitzungen überleben den Tausch (geprüft: `ssh/session.ts`, `files/sftp-session.ts` lesen beim Öffnen).
   - Delta-Definition nach K11/K12, Leiste nach K3.
4. **Automatik.**
   - Keine Schleife: Ein Commit ruft kein `onSaved`. Nach K4 gibt es keinen Leer-Commit. `adoptVault` speichert nicht.
   - Drosselung nach R-V-8 und K2.
   - B2 aus der Beta-Spec bleibt: `ensure(!automatic || …)` in `vault-sync.ts:258`, `lab-host.ts:426` nur noch für `recoveryCode`. Import, `keepLocal`, Rotation, `removeForeign` und Pin laufen nie über den Koordinator.
5. **i18n/Design.** Siehe 5.5 und die Literal-Map. Marker und Leiste ohne Bewegung, Farben `--color-warn*`, Größe `--size-dot` (alle vorhanden, `tokens.css:43-45, 75`).
6. **Multi-User.** R-V-10.

---

## 5. Verbindlicher Vertrag

### 5.1 Reine Funktionen – `src/shared/vault/connection-delta.ts` (T0)

```ts
import type { Vault } from './types';
export interface ConnectionDelta { changed: string[]; removed: string[]; held: string[] }
export const EMPTY_DELTA: ConnectionDelta = { changed: [], removed: [], held: [] };
/** Canonical JSON (sorted keys) of the fields that decide where a connection goes and how it authenticates. */
export function connectionTarget(node: ConnectionNode): string;
/** Main-only source of truth for "connection changed" hints (R-KS-5, K11). Ids sorted ascending. */
export function connectionDelta(before: Vault, after: Vault): ConnectionDelta;
```

- `connectionTarget` nimmt, soweit vorhanden:
  - `protocol`, `host`, `port`, `username`, `jumpHost`
  - `authentication.method`, `rdp.domain`
  - `tool`, `command`
  - `kubeconfig` **ohne** `path` (also `source`, Inhalt, `execConsent`)
  - `context`, `namespace`, `accessHosts`

  Nicht enthalten:
  - Ordnerposition
  - `name`, `comment`, `tags`, `color`, `icon`
  - `timeouts`, `argoUrl`, `harborUrl`, `production`, `readOnly`
  - Passwörter, `passphrase`, `keyPath`, `disabled`
  - alle lokalen Felder
- `connectionDelta`: Verglichen wird kanonisch der Knoten ohne `name|comment|tags|color|icon|timeouts|argoUrl|harborUrl` und ohne Ordner.
  - `removed`: Id war vorher Verbindung, nachher fehlt sie oder ist Ordner.
  - `held`: vorher `disabled !== true`, nachher `true`.
  - Abhängige nach K11.
  - Sortierung mit `.sort()` (Ids, keine UI-Sortierung).
- `src/shared/vault/mutations.ts`: `export function removeConnectionsFromLayout(...)`. Nur das Schlüsselwort `export` kommt hinzu, die Signatur bleibt.

### 5.2 Typen und IPC (`src/shared/ipc.ts`, `src/shared/import.ts`, `src/shared/sync-status.ts`, `src/shared/sync-lab.ts`)

In Welle 0 sind die mit „(W2 Pflicht)“ markierten Felder optional; T8 macht sie zu Pflichtfeldern.

```ts
// ipc.ts
export interface UnlockVaultResult { filePath: string; vault: Vault; revision: number /* W2 Pflicht */ }
export interface SaveCurrentVaultRequest { vault: Vault; baseRevision: number /* W2 Pflicht; Main prüft zod int >= 1 schon ab W1 */ }
export interface VaultSessionResult { filePath: string; vault: Vault; revision: number /* W2 Pflicht */ }
export type SaveVaultResult = { canceled: true } | { canceled: false; filePath: string; revision: number /* W2 Pflicht */ };
export interface VaultSyncedInfo { filePath: string; vault: Vault; revision: number; applied: ConnectionDelta; droppedToolbarItems: number }
export interface ConnectionsChangedInfo { applied: ConnectionDelta }
export type RestoreLocalPartsResult = { canceled: true }
  | { canceled: false; filePath: string; vault: Vault; revision: number; toolbar: number; windows: number; nodes: number; skipped: number };
// IPC_CHANNELS
vaultSynced: 'vault:synced',                       // main -> main window only
connectionsChanged: 'vault:connections-changed',   // main -> secondary windows only
syncSetInterval: 'sync:set-interval',              // invoke, main window only
restoreLocalParts: 'vault:restore-local-parts',    // invoke, main window only
// DesktopApi
onVaultSynced: (listener: (info: VaultSyncedInfo) => void) => () => void;
onConnectionsChanged: (listener: (info: ConnectionsChangedInfo) => void) => () => void;
syncSetInterval: (minutes: SyncIntervalMinutes) => Promise<SyncStatus>;
restoreLocalParts: () => Promise<RestoreLocalPartsResult>;

// import.ts
export interface ImportCommitRequest { vault: Vault; passwords: Record<string, string>; baseRevision: number /* W2 Pflicht */ }
export interface ImportCommitResult { filePath: string; vault: Vault; revision: number /* W2 Pflicht */; passwordsImported: number; passwordsFailed: number }

// sync-status.ts
export const SYNC_INTERVALS = [0, 1, 5, 15, 60] as const;
export type SyncIntervalMinutes = (typeof SYNC_INTERVALS)[number];
export const DEFAULT_SYNC_INTERVAL: SyncIntervalMinutes = 5;
export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'attention'; // 'incoming' entfernt erst in T8
export interface SyncStatus { beta: boolean; available: boolean; intervalMinutes: SyncIntervalMinutes /* W2 Pflicht */; vault?: SyncVaultStatus }

// sync-lab.ts
SyncLabReply ok: vaultChanged?: { filePath: string; vault: Vault; revision: number /* W2 Pflicht */ }
SyncLabState.sync: ohne incoming (T8)
```

`SYNC_INTERVALS` steht in `shared` (nicht in `app-settings.ts`), damit Renderer und Main dieselbe Quelle haben. `app-settings.ts` importiert sie.

### 5.3 Main-Verträge

- `VaultSessionManager` (T1):
  - `ActiveVaultSession.revision`: Start 1 in `open()`; `+1` nach erfolgreichem `save` und in `onCommitted` des Commits.
  - `VaultSessionSnapshot { filePath; vault; revision: number }` in `getSnapshot`, `save` und `commit`. `save` gibt die lokal hochgezählte Revision zurück, nicht `this.activeSession`.
  - `save(vault: Vault, baseRevision: number)` nach B1/K1.
  - `revision(): number`: `core.vaultLocked` ohne Sitzung.
  - `openWithSessionKey(file: EncryptedVaultFile): Vault`: anderes Salz → `core.backupOtherKey`. Sonst `unlockVaultWithKey(file, Buffer.from(session.key))`; `core.wrongPassword` → `core.backupOtherKey`. `opened.key.fill(0)` in `finally`.
  - `nextStamp` nach B1.
- `registerVaultIpcHandlers` (T1):
  - Neue Option `onOutdated?: () => void`.
  - `saveCurrent(vault, baseRevision)`.
  - Der Handler `saveCurrentVault` prüft `z.object({ vault: z.unknown(), baseRevision: z.number().int().min(1) })`; Fehler → `core.invalidRequest`.
  - Ergebnisse mit `revision`.
  - `VaultIpcHandles = { saveCurrent(vault, baseRevision) }`.
- `commitImport` (T1): `RequestSchema` + `baseRevision`; `deps.save(vault, baseRevision)`; Ergebnis mit `revision`.
- `materializeVault` (T2): Rückgabe `{ vault; needsBindings; needsApproval; droppedToolbarItems: number }`. `localActionsHeld` entfällt. Regeln: R-KS-4 + K4 + K6 + B3.
- `synchronizeVault` (T2): Zeile 438 entfällt, `VaultSyncResult.incoming` entfällt, `SyncOptions.onCommitted` nach B4.
- `lab-ipc.ts` (T2): `SyncLabIpcOptions.onCommitted?: (snapshot, info: SyncCommitInfo) => void`, `onImported?: (snapshot) => void`. `onSynced` entfällt.
- `lab-host.ts:426` (T2): nur `result.recoveryCode !== undefined` → `syncInteractive`.
- `SyncCoordinator` (T3):
  - `SAVE_DEBOUNCE_MS = 5_000`.
  - `SyncSettingsPort.read(): Pick<AppSettings, 'beta' | 'vaultSync' | 'sync'>`, `write(patch: Partial<Pick<AppSettings, 'beta' | 'vaultSync' | 'sync'>>)`.
  - `setPollInterval(minutes: SyncIntervalMinutes): SyncStatus`: Schreibfehler → `core.settingsWriteFailed`; danach neu planen und `#emit`.
  - Poll nach K2/R-V-8.
  - `syncOutcome` ohne `incoming`-Zweig.
  - `status()` liefert immer `intervalMinutes`.
- `status-ipc.ts` (T3): `sync:set-interval`, `requireMain`, Schema `z.union(SYNC_INTERVALS.map(v => z.literal(v)))`; Fehler → `core.invalidRequest`.
- `app-settings.ts` (T0):
  - `export interface SyncSettings { intervalMinutes: SyncIntervalMinutes }`, `AppSettings.sync?: SyncSettings`.
  - `readSync(value)`: Objekt mit gültigem Wert → übernehmen; sonst `undefined`.
  - Der Koordinator nutzt `?? DEFAULT_SYNC_INTERVAL`.
  - `DEFAULT_APP_SETTINGS` unverändert.
- `index.ts` (T6):
  - `pushCurrent(applied, dropped)` nach B5/K10.
  - `onCommitted` → `pushCurrent`.
  - `onImported` → alter Rumpf von `syncVaultChanged`.
  - `onOutdated` → `pushCurrent(EMPTY_DELTA, 0)`.
  - `settings.read` liefert `sync`.
  - `registerLocalPartsIpc(...)`.
  - `pushCurrent` ruft `broadcastCatalog(); ai.broadcast(); rdpSessionManager.prewarm(); kubeSessions?.refreshStatus(); void recent.touch(filePath)`.
  - Es schließt nichts und ruft kein `announce`/`protectWindows`/`autoLock.touch`.
- `local-parts.ts` (T6): `mergeLocalParts(current: Vault, backup: Vault): { vault: Vault; toolbar: number; windows: number; nodes: number; skipped: number }` nach Spec 4.4 + K7. Rein, kein I/O. Die Vault-Id muss gleich sein, sonst `core.backupOtherKey`.
- `local-parts-ipc.ts` (T6): `vault:restore-local-parts`, `requireMain`, Ablauf K17, Pfad K18. Der Dialog startet im Vault-Ordner mit Filter `*.term;*.terminus`. Nichts gewählt → `{ canceled: true }`. Leeres Ergebnis (alle Zähler 0) wird **nicht** gespeichert und mit der aktuellen Revision zurückgegeben.

### 5.4 Renderer-Zustände

- `TerminalTab.connectionState?: 'changed' | 'held' | 'removed'`.
- Aktion `{ type: 'markConnections'; changed: string[]; removed: string[]; held: string[] }`:
  - setzt den Zustand auf Tabs mit passender `connection.id`;
  - nie bei Welcome-Tabs oder `LOCAL_CONTAINER_HOST`;
  - Priorität nach R-V-4;
  - Ids, die in keiner Liste stehen, bleiben unverändert.
- Aktion `status` mit `connecting` löscht das Feld.
- `useTerminalTabs().markConnections(delta: ConnectionDelta): void` (T0).
- Marker im Tab (T4): nach dem Statuspunkt `<span className="tab-changed" role="img" aria-label={…} title={…} />`. Keys je Zustand: `terminal:changed.tabChanged`, `terminal:changed.tabHeld`, `terminal:changed.tabRemoved`.
- Leiste `ConnectionChangedBar` (T4): sichtbar bei gesetztem Zustand und `status === 'connected'`, im Fluss unter der Ausgabe, kein Fokus (K3), keine Bewegung.

  | Zustand | Titel | Detail | Knopf |
  | --- | --- | --- | --- |
  | `changed` | `changed.title` | `changed.detail` | `terminal:disconnected.reconnect` → `reconnect()` |
  | `held` | `changed.heldTitle` | `changed.heldDetail` | keiner |
  | `removed` | `changed.removedTitle` | `changed.detail` | keiner |

- `adoptVault(info)` (T5): Ablauf wie Spec 3.1 mit den Bedingungen `screen === 'vault' && !lockedRef.current && vault?.id === info.vault.id && info.revision > vaultRevision.current`. Der Listener wird einmal registriert und arbeitet über Refs, wie `afterLockRef`. Ergänzungen:
  - Hinweis `syncConnectionsChanged_*` mit `count = changed.length + removed.length`, Body `syncConnectionsChangedBody`; nur bei `count > 0`.
  - Bei `droppedToolbarItems > 0` zusätzlich `syncToolbarDropped_*`.
  - Editor-Hinweise mit `name` aus dem **alten** Knoten.
- `usePersistVault` (T5): `PersistDeps.revision: () => number`, `setRevision(r: number)`, `save: (vault: Vault, baseRevision: number) => Promise<VaultSessionResult>`.
  - `baseRevision = deps.revision()` beim Start.
  - Erfolg nach K15.
  - Fehler: Rollback nur bei `deps.revision() === baseRevision`.
  - Bei Code `core.vaultOutdated`: `notify.error(t('app:notices.vaultNotSaved'), { body: errorText(e) })` **ohne** `action`.
- Einstellungen (T5): `<select>` im Block „Synchronisierung“ (nur `mode === 'server'`), Wert `syncStatus.intervalMinutes ?? DEFAULT_SYNC_INTERVAL`. Änderung → `syncSetInterval` → `sync.onStatus`, Fehler in `syncFailure`.
- Wiederherstellen-Knopf (T5): im Block bei `mode === 'server'` **und** `local`, `disabled={busy}`.

### 5.5 Fehlercodes und i18n-Keys (wörtlich, de / en)

`errors/core.json`:

| Key | de | en |
| --- | --- | --- |
| `vaultOutdated` | Der Vault wurde gerade vom Abgleich aktualisiert. Die Änderung wurde nicht gespeichert; bitte wiederhole sie. | The vault was just updated by the sync. The change was not saved; please repeat it. |
| `connectionDisabled` | Diese Verbindung ist deaktiviert. Per Rechtsklick → „Aktivieren“ wieder freigeben. | This connection is disabled. Right-click → “Enable” to release it again. |
| `backupNotAllowed` | Wähle eine Sicherung „…sync-backup-….term“ aus dem Ordner dieses Vaults. | Choose a backup “…sync-backup-….term” from this vault's folder. |
| `backupOtherKey` | Diese Sicherung gehört zu einem anderen Vault oder wurde mit einem anderen Passwort verschlüsselt. | This backup belongs to another vault or was encrypted with a different password. |

`terminal.json`, Objekt `changed`:

| Key | de | en |
| --- | --- | --- |
| `title` | Verbindung wurde geändert – neu verbinden | Connection was changed – reconnect |
| `heldTitle` | Verbindung wurde geändert und ist bis zur Freigabe deaktiviert | Connection was changed and stays disabled until released |
| `removedTitle` | Verbindung wurde gelöscht – die Sitzung läuft weiter | Connection was deleted – the session keeps running |
| `detail` | Die laufende Sitzung nutzt noch die alten Werte. | The running session still uses the old values. |
| `heldDetail` | Die laufende Sitzung nutzt noch die alten Werte. Prüfe die Verbindung im Editor und gib sie per Rechtsklick → „Aktivieren“ frei. | The running session still uses the old values. Check the connection in the editor and release it with right-click → “Enable”. |
| `tabChanged` | Verbindung geändert | Connection changed |
| `tabHeld` | Verbindung geändert, Freigabe nötig | Connection changed, release needed |
| `tabRemoved` | Verbindung gelöscht | Connection deleted |

`app.json` → `notices`:

| Key | de | en |
| --- | --- | --- |
| `syncConnectionsChanged_one` | {{count}} Verbindung wurde durch den Abgleich geändert | {{count}} connection was changed by the sync |
| `syncConnectionsChanged_other` | {{count}} Verbindungen wurden durch den Abgleich geändert | {{count}} connections were changed by the sync |
| `syncConnectionsChangedBody` | Offene Sitzungen laufen weiter und sind im Tab markiert. | Open sessions keep running and are marked in their tab. |
| `syncToolbarDropped_one` | {{count}} Toolbar-Befehl gehörte zu einer gelöschten Verbindung und wurde entfernt. | {{count}} toolbar command belonged to a deleted connection and was removed. |
| `syncToolbarDropped_other` | {{count}} Toolbar-Befehle gehörten zu gelöschten Verbindungen und wurden entfernt. | {{count}} toolbar commands belonged to deleted connections and were removed. |
| `syncEditorDropped` | Die Verbindung „{{name}}“ wurde auf einem anderen Gerät gelöscht. Der ungespeicherte Entwurf wurde geschlossen. | The connection “{{name}}” was deleted on another device. The unsaved draft was closed. |
| `syncEditorChanged` | Die Verbindung „{{name}}“ wurde auf einem anderen Gerät geändert. Dein Entwurf bleibt; Speichern überschreibt die neuen Werte. | The connection “{{name}}” was changed on another device. Your draft stays; saving overwrites the new values. |
| `localPartsRestored` | Lokale Teile wiederhergestellt | Local parts restored |
| `localPartsRestoredBody` | Toolbar-Befehle: {{toolbar}} · Fenster: {{windows}} · Verbindungen: {{nodes}} · übersprungen: {{skipped}} | Toolbar commands: {{toolbar}} · Windows: {{windows}} · Connections: {{nodes}} · skipped: {{skipped}} |
| `localPartsNothing` | Nichts wiederherzustellen | Nothing to restore |
| `localPartsNothingBody` | Alle lokalen Teile aus der Sicherung sind schon vorhanden. | All local parts from the backup are already present. |
| `localPartsNotRestored` | Lokale Teile nicht wiederhergestellt | Local parts not restored |

Zahlen werden mit `formatNumber` aus `src/shared/format.ts` übergeben.

`app.json` → `settings.vaultSync`:

| Key | de | en |
| --- | --- | --- |
| `interval.label` | Änderungen vom Server abholen | Fetch changes from the server |
| `interval.minutes_one` | Jede Minute | Every minute |
| `interval.minutes_other` | Alle {{count}} Minuten | Every {{count}} minutes |
| `interval.off` | Nur beim Entsperren und nach dem Speichern | Only on unlock and after saving |
| `interval.hint` | Eigene Änderungen werden wenige Sekunden nach dem Speichern hochgeladen. Eingehende Änderungen werden übernommen, ohne Sitzungen zu schließen. Gilt für alle verknüpften Vaults auf diesem Gerät. | Your own changes are uploaded a few seconds after saving. Incoming changes are applied without closing sessions. Applies to all linked vaults on this device. |
| `restore.button` | Lokale Teile aus Sicherung wiederherstellen … | Restore local parts from a backup … |
| `restore.hint` | Holt Toolbar-Befehle, Fenster und gerätelokale Verbindungsdaten (Startbefehle, Weiterleitungen, Auto-Upload, Schlüsselpfade) aus einer Sicherung „…sync-backup-….term“ neben der Vault-Datei zurück. Vorhandene Werte bleiben unverändert. | Brings back toolbar commands, windows and device-local connection data (startup commands, forwards, auto upload, key paths) from a backup “…sync-backup-….term” next to the vault file. Existing values stay unchanged. |

Zu löschen:

- `syncLab:applyClosesSessions` (de/en, T5 zusammen mit der Verwendung);
- `syncLab:chip.incoming` und `syncLab:chip.incomingTitle` (de/en, T8);
- **nicht** anlegen: `syncLab:toolbarItemsDropped_*` (K5).

`src/renderer/src/sync-keep-keys.ts` (T0, neu): eine `as const`-Map mit allen neuen Keys oben als vollen Literalen, z. B. `TERMINAL_CHANGED_KEYS = { changed: { title: 'terminal:changed.title', detail: 'terminal:changed.detail', tab: 'terminal:changed.tabChanged' }, held: {…}, removed: {…} } as const`, `SYNC_NOTICE_KEYS`, `SYNC_SETTINGS_KEYS`, `VAULT_OUTDATED = 'core.vaultOutdated' as const satisfies ErrorCode`. T4/T5 benutzen ausschließlich diese Map. Die Main-Codes `core.connectionDisabled` und `core.backup*` stehen ab T9 bzw. T6 im Main-Code; bis dahin hält sie die Map als Literal fest.

---

## 6. Wellen und Tasks (exklusiver Dateibesitz, bindend)

Nach **jeder Welle**, auch jeder Task allein auf dem Wellenstand, sind `npm run typecheck` und `npx vitest run` grün. Ein Task ändert nur seine Dateien; braucht er eine fremde Datei, hält er an und meldet das als Ruling-Bedarf.

| Welle | Task | Dateien (exklusiv) | Inhalt |
| --- | --- | --- | --- |
| 0 | **T0 Verträge, Texte, Tab-Reducer** | `src/shared/ipc.ts`, `src/shared/import.ts`, `src/shared/sync-status.ts`, `src/shared/sync-lab.ts`, `src/shared/vault/connection-delta.ts` + `.test.ts` (neu), `src/shared/vault/mutations.ts` (nur `export`), `src/preload/index.ts`, `src/main/app-settings.ts` + `.test.ts`, `src/renderer/src/terminal-tabs.ts` + `.test.ts`, `src/renderer/src/hooks/useTerminalTabs.ts`, `src/renderer/src/sync-keep-keys.ts` (neu), `src/shared/locales/{de-DE,en-US}/{app,terminal}.json`, `…/errors/core.json` | 5.1, 5.2 (Felder optional; `incoming` bleibt), 5.4 Reducer/Hook, 5.5 Keys **hinzufügen** |
| 1 | **T1 Vault-Session, Revision** | `src/main/vault/session.ts`, `session.test.ts`, `src/main/vault/ipc.ts`, `ipc.test.ts`, `src/main/import-commit.ts`, `import-commit.test.ts` | B1, K1, B4.3, 5.3 |
| 1 | **T2 Sync-Kern, lokale Teile** | `src/main/sync-prototype/vault-merge.ts`, `vault-merge.test.ts`, `vault-sync.ts`, `vault-sync.test.ts`, `lab-host.ts`, `lab-host.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts` | R-KS-4, B3, B4.1–2, K4–K6, K8 (lab-ipc-Seite), K19 |
| 1 | **T3 Koordinator, Status-IPC** | `src/main/sync-prototype/coordinator.ts`, `coordinator.test.ts`, `status-ipc.ts`, `status-ipc.test.ts` | Spec 3.4 ohne `onApplied`, K2, R-V-8/9 |
| 1 | **T4 Renderer: Marker, Leiste, Nebenfenster** | `src/renderer/src/components/TerminalTabs.tsx`, `TerminalPanel.tsx`, `ConnectionChangedBar.tsx` (neu) + `ConnectionChangedBar.test.tsx` (neu, falls die Komponenten-Tests im Projekt so laufen; sonst reine `connection-changed-view.ts` + Test), `connection-ui.css`, `SplitTerminalArea.tsx`, `src/renderer/src/terminal-comfort-ui.css`, `src/renderer/src/SecondaryWindow.tsx` | 5.4 Marker/Leiste, K3, Nebenfenster-Abo |
| 1 | **T5 Renderer: Übernahme, Speichern, Dialog, Einstellungen** | `src/renderer/src/App.tsx`, `hooks/usePersistVault.ts`, `usePersistVault.test.ts`, `components/SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `sync-lab-view.ts`, `sync-lab-view.test.ts`, `components/SettingsDialog.tsx`, `src/shared/locales/{de-DE,en-US}/syncLab.json` (nur `applyClosesSessions` löschen) | 5.4 `adoptVault`/Persist/Einstellungen, K15, B2 (Aktivieren → `markConnections`), `holdApply` raus, Spec 3.2 |
| 1 | **T9 Freigabe im Main erzwingen** | `src/main/ssh/session.ts` + Test, `src/main/files/sftp-session.ts` + Test, `src/main/rdp/ipc.ts` (+ vorhandener Test, sonst neuer reiner Test der Zielauflösung), `src/main/containers/discovery.ts` + Test | B2 |
| 2 | **T6 Verdrahtung und Wiederherstellung (Main)** | `src/main/index.ts`, `src/main/vault/local-parts.ts` + `.test.ts` (neu), `src/main/vault/local-parts-ipc.ts` + `.test.ts` (neu) | B4 (Verdrahtung), B5, K7, K8 (index-Seite), K10, K16–K18 |
| 2 | **T7 Doku, Version, Szene** | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json`, `.claude/skills/run-app/sync-keep-sessions-scene.mjs` (neu), `ci-sync-scene.mjs`, `screens.mjs`, `SKILL.md`, `docs/superpowers/specs/2026-12-08-server-sync-beta-validation.md` (nur Vermerk) | Spec 3.7, R-V-7 im Handbuch, Freigabe-Pflicht nach B2 im Handbuch |
| 2 | **T8 Verschärfen und Aufräumen** | `src/shared/ipc.ts`, `src/shared/import.ts`, `src/shared/sync-status.ts`, `src/shared/sync-lab.ts`, `src/renderer/src/sync-badge.ts`, `sync-badge.test.ts`, `src/shared/locales/{de-DE,en-US}/syncLab.json` | „W2 Pflicht“-Felder verpflichtend; `incoming` aus `SyncPhase` und `SyncLabState.sync` entfernen; Chip-Fall und Keys `chip.incoming*` löschen. Bricht das Verschärfen eine Datei außerhalb des Besitzes, bleibt das Feld optional (Meldung). |
| 3 | **Prüfung** | – | Typecheck, Vitest; Windows: `sync-beta-scene.mjs` + `screens.mjs settings` (Intervall und Wiederherstellen sichtbar, Screenshot angesehen); Linux-CI: `ci-sync-scene.mjs` mit neuer Szene, `sync-keep-sessions.png` angesehen; Release-Dry-Run; PR mit allen Rulings (R-KS-*, R-V-*). |

Die Abhängigkeiten in Welle 1 laufen nur über Welle 0, keine Querverweise. Laufzeit-Verträge, die erst am Wellenende zusammenpassen, werden von beiden Seiten getestet:
- T1 verlangt `baseRevision`, T5 sendet sie.
- T2 ruft `onCommitted`, T6 verdrahtet ihn.

Szene (T7, ergänzt Spec 6): zusätzlich prüfen, dass der Tab mit geändertem **Host** (nicht nur Benutzer) `held` zeigt, ohne Knopf. Ein Klick auf „Verbinden“ im Baum liefert den Hinweis „Verbindung deaktiviert“. In der Szene ändert B bei `web-02` den Benutzer (Ziel → `held`) und bei `web-01` nur den Kommentar (kein Marker). Erwartet: `.tab-changed` an `web-02` ×2 (`held`) und `db-01` (`removed`), nicht an `web-01`. Die Leiste „Neu verbinden“ wird an einer Verbindung mit Passwortwechsel geprüft (`changed`, nicht `held`): B ändert bei `web-03` das Passwort; A öffnet vorher einen `web-03`-Tab, der Tab-Zähler bleibt 6.

---

## 7. Testfälle je Task (zusätzlich zu Spec 6; Regressionstests fett)

- **T0** `connection-delta.test.ts`:
  - Umbenennen, Kommentar, Tags, Farbe, Icon, Timeouts, Argo/Harbor oder Ordnerwechsel → leer.
  - Host, Port, Benutzer, Passwort, Methode, Sprunghost, Domäne, `kubeconfig.execConsent`, `command` (aicli), `disabled` → `changed`.
  - Neu `disabled: true` → `held` ⊆ `changed`.
  - Gelöscht oder „Verbindung wurde Ordner“ → `removed`.
  - X über geänderten Sprunghost → X in `changed`.
  - Sortierte Ids.
  - `connectionTarget`: Passwort- und Namenswechsel ändern es nicht, Host und `authentication.method` schon.

  `terminal-tabs.test.ts`:
  - `markConnections` setzt und überschreibt; Priorität `removed` > `held` > `changed`.
  - Welcome und `LOCAL_CONTAINER_HOST` bleiben ausgenommen.
  - `status: connecting` löscht.
  - Nicht genannte Tabs bleiben unverändert.

  `app-settings.test.ts`: `sync.intervalMinutes` lesen/schreiben; ungültig (7, `'5'`, `null`) → `undefined`.
- **T1** `session.test.ts`:
  - Revision 1 nach `open`, +1 nach `save`, +1 nach `commit`.
  - Alte Basis → `core.vaultOutdated`, Datei unverändert.
  - Altes `updatedAt` bei richtiger Revision → `core.vaultOutdated` **(B1-Regression)**.
  - `save` während `saving > 0` → `core.vaultOutdated` (K1).
  - `save` während `syncing` → `core.vaultOutdated`.
  - `updatedAt` streng monoton.
  - `openWithSessionKey`: anderes Salz → `core.backupOtherKey`; gleiches Salz, anderer Schlüssel → `core.backupOtherKey`; Schlüsselkopie genullt.

  `ipc.test.ts`:
  - fehlende oder `0`/`1.5`-`baseRevision` → `core.invalidRequest`;
  - veraltet → `core.vaultOutdated` + `onOutdated` einmal;
  - Ergebnisse von `unlockVault`, `helloUnlock`, `saveVault`, `saveCurrentVault` tragen `revision`.

  `import-commit.test.ts`: `baseRevision` wird an `save` durchgereicht und fehlt → `core.invalidRequest`.
- **T2** `vault-merge.test.ts`:
  - Spec 4.5 (a)–(e); (a) prüft tiefe Gleichheit **inklusive fehlendem `disabled`** (K4).
  - (f) Fenster mit remote gelöschter Verbindung → beschnitten, kein Wurf (B3).
  - (g) geänderte `ai` → lokale `ai` bleibt, `needsApproval` enthält `'ai'` (K6).
  - (h) Ziel geändert und Methode `privateKey` mit Binding → `keyPath` bleibt.
  - **Ersetzt `:217-229`.**

  `vault-sync.test.ts`:
  - Auto-Lauf mit eingehender Änderung committet genau einmal; `onCommitted` mit `applied` (geänderte Id) und `droppedToolbarItems`.
  - Abbruch direkt nach dem Commit → `onCommitted` trotzdem aufgerufen (B4).
  - **Zwei Geräte: A hat Toolbar, Startbefehle, Weiterleitungen, Auto-Upload und Fenster; B ändert einen Namen, A gleicht automatisch ab → A's Datei enthält alles.**
  - Zweiter Lauf ohne Änderung → kein Commit, keine neue `sync-backup`-Datei (K4).
  - **Ersetzt `:971`.**

  `lab-host.test.ts`:
  - Automatik mit `snapshot` → `ok` + `vaultChanged`.
  - Mit `recoveryCode` → `syncInteractive`.
  - `summary` ohne `incoming`.

  `lab-ipc.test.ts`:
  - `importVault` → `onImported`, nicht `onCommitted`.
  - `synchronize` reicht `onCommitted` an den Kern.
- **T3** `coordinator.test.ts`:
  - `SAVE_DEBOUNCE_MS === 5000`.
  - Poll nach `synced`/`offline` nach `intervalMinutes·60 000`.
  - Kein Poll bei `attention: certificate|certificateChanged` und bei `0`.
  - Poll trifft auf `host.active` → bleibt geplant (K2).
  - `preempt` löscht den Poll nicht.
  - `locked`, `vaultSwitched`, `unlink`, `setBeta(false)` löschen ihn.
  - `setPollInterval` schreibt, plant um, sendet Status.
  - `status().intervalMinutes` Standard 5.
  - **Ersetzt `:236`** (kein `incoming`).

  `status-ipc.test.ts`: `sync:set-interval` nur Hauptfenster, nur 0/1/5/15/60.
- **T4**
  - Leiste: `changed` mit Knopf, `held`/`removed` ohne Knopf.
  - Kein Fokuswechsel beim Erscheinen (K3).
  - Marker mit passendem `aria-label`.
  - `design-tokens.test.ts` und `i18n-catalog.test.ts` grün.
- **T5** `usePersistVault.test.ts`:
  - `baseRevision` im Request.
  - `setRevision` nur bei höherer Revision (K15).
  - Rollback nur bei gleicher Revision.
  - `core.vaultOutdated` ohne Wiederholen-Aktion.
  - **Übernahme während laufendem Speichern: Push (r1) vor Ablehnung (r0) → kein Rollback, Vault = r1.**

  `sync-lab-view.test.ts`/`SyncLabDialog.test.ts`: `holdApply` weg, ein `autoSync` synchronisiert sofort.
- **T9** siehe B2.
- **T6** `local-parts.test.ts`:
  - Füllt nur Lücken.
  - Toolbar-Einträge einzeln; unbekannte `connectionId` weg.
  - Knoten mit anderem Ziel → `skipped`.
  - Nie `disabled`, nie Zieldaten, nie neue Knoten.
  - Andere Vault-Id → `core.backupOtherKey`.

  `local-parts-ipc.test.ts`:
  - Datei außerhalb des Ordners, falsches Namensmuster oder Junction → `core.backupNotAllowed`.
  - Nichts zu ergänzen → kein Speichern.
  - Erfolg → `saveCurrent` mit aktueller Revision, Ergebnis mit Zählern.

  `pushCurrent`: gesperrt oder anderer Vault → nichts gesendet; Nebenfenster bekommen nur `{ applied }`.
- **T8** `sync-badge.test.ts` ohne `incoming`; Katalogtest ohne verwaiste Keys.

---

## 8. Kleinere Hinweise (nicht blockierend, später)

- Tab-Titel (`tab.connection.name/address`) bleiben nach einer Umbenennung von außen alt; `unlockFromLock` verhält sich heute genauso.
- `AiSettingsDialog` hält einen Entwurf des ganzen `ai`-Objekts. Speichern überschreibt eine gleichzeitig übernommene KI-Änderung, wie beim Verbindungseditor.
- Bei Tab-Übergabe zwischen Fenstern (`useTabTransfer`) geht `connectionState` verloren.
