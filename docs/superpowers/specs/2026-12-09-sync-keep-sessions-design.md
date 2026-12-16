# Design: Abgleich ohne Sitzungs- und Datenverlust, automatischer Abgleich mit Intervall

Stand 2026-12-09 · Branch `claude/fix/sync-keep-sessions` · Status: zur Validierung

Fehlerbericht (0.37.0): Nach „Jetzt synchronisieren“ waren alle 6 SSH-Sitzungen geschlossen, die Ansicht leer und die Toolbar-Befehle weg.

Die Recherche unten ist Grundlage und Vertrag. Abschnitt 0 geht vor.

## 0. Festlegungen der Spec

- **Nutzerentscheidungen (bindend):** Beim Übernehmen bleiben Tabs, Ansicht und Sitzungen offen; nur Sitzungen mit geändertem Ziel oder gelöschter Verbindung bekommen den Hinweis „Verbindung wurde geändert – neu verbinden“ und laufen weiter. Auto-Sync: Upload kurz nach dem Speichern plus Abhol-Intervall (1/5/15/60 Min./aus); eingehende Änderungen werden automatisch übernommen.
- **Gerätelokale Teile des eigenen Geräts gehen nie verloren** (Toolbar, Workspace-Fenster, Startbefehle und weitere Knotenfelder); Wiederherstellung aus der Sync-Sicherung per Knopf.
- **Umfang Stufe 1** = Recherche „Stufe 1“; Rulings R-KS-1 … R-KS-8 gelten und ersetzen R-SB-11/R-SB-14; B2/R-SB-13 bleiben bindend.
- **Version:** Doku-Task `npm run version:minor` (0.37.0 → 0.38.0), CHANGELOG de/en ohne Backticks.
- **Design und Texte:** Tokens aus `tokens.css`, Texte über `t()`/`useT()` de+en, `format.ts`.
- **Abnahme:** `npm run typecheck`, `npx vitest run` lokal grün; Regressionstest „Toolbar + Startbefehle + Fenster → erster Abgleich → alles da“; run-app-Szene mit 6 SSH-Tabs und angesehenem Screenshot; Linux-CI und Release-Dry-Run grün.


Stand 2026-12-09 · Code gelesen aus `origin/staging` (97aafdc, Version 0.37.0) · Ledger `.superpowers/sdd/2026-12-09-sync-keep-sessions/progress.md` (bindend)
Betroffene Specs: `docs/superpowers/specs/2026-12-08-server-sync-beta-{design,validation,review}.md`. Dieses Dokument hebt **R-SB-11** (B1/E1: „Auto-Läufe schreiben nie die lokale Datei“) und **R-SB-14** (M-1: `holdApply`) auf und ersetzt sie durch R-KS-1 bis R-KS-8 (Abschnitt 9). Alle übrigen Sicherheitsregeln (B2 „nie ein Code, den niemand sieht“, R-SB-13 Partition nach Ablehnung, K16-Dispatcher, Beta-Gate) bleiben.

## 0. Kurzurteil

Drei Fehler, drei Ursachen, ein Branch:

1. **Ansicht und Sitzungen weg.** Jede Übernahme eines abgeglichenen Vaults läuft über `syncVaultChanged` (`src/main/index.ts:469-477`), das alle SSH-, RDP-, SFTP-, Container- und Kube-Sitzungen und alle Nebenfenster schließt, und über `openFresh` (`src/renderer/src/App.tsx:722-726`), das per `resetForm()` Tabs, Layout, Workspace, Editor und Hinweise leert. Der erste Abgleich schreibt den Vault praktisch immer (`materializeVault` normalisiert `disabled`, `settings`), also tritt der Effekt auch ohne inhaltliche Änderung ein.
2. **Toolbar-Befehle und Fenster weg (Datenverlust).** `materializeVault` (`src/main/sync-prototype/vault-merge.ts:218-261`) setzt Toolbar und Workspace-Fenster nur zurück, wenn der Guard dem Hash des **ganzen** portablen Dokuments entspricht (`:252-256`); Knotenfelder (Startbefehle, Weiterleitungen, Auto-Upload, Schlüsselpfade) nur bei unverändertem `nodeGuard` (`:146`, Ordner + Kerndaten). Jede fremde Änderung irgendwo im Dokument wirft Toolbar und Fenster still weg; `localActionsHeld` wird nirgends ausgewertet (kein Treffer außerhalb von `vault-merge.ts`). Die Teile liegen nur noch in der Sicherung `<vault>.sync-backup-<stamp>.term` (`src/main/vault/session.ts:193`, `storage.ts:88-108`).
3. **Keine automatische Übernahme.** R-SB-11 verbot sie, weil der Renderer eine alte Kopie hält und immer den ganzen Vault ohne Basis speichert (`src/main/vault/ipc.ts:267-281`, `session.ts:129-166`). Das ist mit einer **Basisrevision** je Speicherung lösbar; dann dürfen Auto-Läufe übernehmen, und die Übernahme stört nichts mehr.

**Stufe 1 (ein Branch, 0.38.0):** Basisrevision im Vault-Session-Manager; Übernahme im Renderer als `adoptVault` nach dem Vorbild von `unlockFromLock` (`App.tsx:708-720`) statt `openFresh`; Haupt-Prozess schließt nichts mehr; Hinweis an betroffenen Tabs; Guard-Regel für lokale Teile umgebaut; Auto-Läufe committen; Upload 5 s nach dem Speichern; Abhol-Intervall 1/5/15/60/aus in den Einstellungen; Wiederherstellung lokaler Teile aus der Sync-Sicherung.

---

## 1. Ist-Zustand mit Lücken

### 1.1 Main: Übernahme eines abgeglichenen Vaults

| Stelle | Bestand | Lücke |
| --- | --- | --- |
| `src/main/index.ts:301` | `onSynced: snapshot => syncVaultChanged(snapshot)` für jeden manuellen Lauf mit `vaultChanged`. | – |
| `src/main/index.ts:469-477` | `syncVaultChanged`: `importSession.clear()`, `authPrompts.cancelAll`, `ssh/rdp/sftp.closeAll`, `assistant.cancelAll`, `containerDiscovery.closeAll`, `kubeSessions.closeAll`, `closeSecondaryWindows()`, `announce(vaultUnlocked)`, `broadcastCatalog`, `ai.broadcast`, `rdp.prewarm`, `recent.touch`. | Schließt alles; `kubeSessions.refreshStatus()` fehlt (steht in `onVaultChange` `:483`). |
| `src/main/sync-prototype/lab-ipc.ts:83-91` | `performSync` → bei `reply.vaultChanged` `onSynced`, danach `onManualSynced` (R-SB-12). | – |
| `src/main/sync-prototype/lab-host.ts:426` | Automatik: `recoveryCode` oder `snapshot` im Ergebnis → `syncInteractive`. | Muss `snapshot` zulassen (Code weiterhin nicht). |
| `src/main/sync-prototype/lab-host.ts:434-437` | `vaultChanged: result.snapshot` in der Antwort. | Trägt keine Revision und keine Liste geänderter Verbindungen. |
| `src/main/sync-prototype/vault-sync.ts:438-444` | `automatic && !samePortable(next, snapshot)` → `incoming` ohne Commit; sonst `state.pending`, `lease.commit`. | Zeile 438 entfällt. Vor dem Commit gibt es alte (`lease.snapshot.vault`) und neue (`next`) Knoten: hier gehört der Delta-Vergleich hin. |
| `src/main/sync-prototype/coordinator.ts:242-244` | `performSync(…, { automatic: true })`, Ergebnis nur als Phase. | Kein Hook für eine Übernahme, kein Intervall, `SAVE_DEBOUNCE_MS = 20_000` (`:13`). |
| `src/main/sync-prototype/coordinator.ts:146-149` | `saved()` plant einen Lauf, nicht bei Zertifikatsproblem (R-SB-13). | Dieselbe Sperre braucht das Abholen. |
| `src/main/sync-prototype/status-ipc.ts` | `sync:status`, `sync:set-beta`, `sync:unlink`. | Kein `sync:set-interval`. |
| `src/main/app-settings.ts:23` | `beta`, `vaultSync`. | Kein Intervall. |

### 1.2 Main: Vault-Session und Speichern

| Stelle | Bestand | Lücke |
| --- | --- | --- |
| `src/main/vault/session.ts:129-166` | `save(vault)`: `ensure(!this.syncing, 'changed')`, `saving++`, schreibt den ganzen Vault. | Keine Basisrevision: ein veralteter Renderer-Stand überschreibt den Commit. `SyncFailure('changed')` kommt als generischer Fehler beim Nutzer an. |
| `src/main/vault/session.ts:169-213` | `captureForSync`: Lease mit `assertCurrent` (`!saving`, Hash gleich), `assertDisk`; `commit` setzt `syncing`, Sicherung `backupVaultFile(path, 'sync')`, durable Write, `onCommitted` setzt `session.vault`. | Kein Revisionszähler. Gut: ein laufendes `save` blockiert jeden Commit (`:174`), zwei Schreiber können sich nicht verschränken. |
| `src/main/vault/ipc.ts:86-92, 267-285` | `finishUnlock` → `{ filePath, vault }`; `saveCurrent` → `onVaultChange`, `onSaved`. | Ergebnisse ohne Revision; `SaveCurrentVaultRequest` ohne Basis. |
| `src/main/import-commit.ts:42-90` | `commitImport` → `deps.save(vault)`. | Zweiter Speicherpfad, braucht dieselbe Basis. |
| `src/main/ssh/session.ts:216, 261`, `files/ipc.ts:100-109`, `rdp/ipc.ts:38`, `kubernetes/ipc.ts:40` | Sitzungen lesen die Verbindung beim Verbinden aus dem aktuellen Snapshot; laufende Sitzungen halten nur `connectionId`. Kube `status()` toleriert gelöschte Cluster (`kubernetes/session.ts:502`). | Nichts: laufende Sitzungen überleben einen Vault-Tausch im Main problemlos. |

### 1.3 Renderer

| Stelle | Bestand | Lücke |
| --- | --- | --- |
| `App.tsx:925` | `onVaultChanged={result => { openFresh(result); … }}`. | `openFresh` → `resetForm()` (`:375-393`): `terminals.reset()`, `terminalLayout.reset()`, `setActiveWorkspaceId(null)`, Editor zu, `clearNotices()`. |
| `App.tsx:708-720` | `unlockFromLock`: setzt Vault, behält Tabs, `retainConnections` schließt Tabs gelöschter Verbindungen, Editor nur bei fehlendem Knoten zu, Workspace nur bei fehlendem Workspace zurück. | Vorbild für die Übernahme; abweichend: gelöschte Verbindungen bleiben offen und werden markiert. |
| `src/renderer/src/hooks/usePersistVault.ts:20-55` | Optimistisches Speichern, Rollback auf `previousVault`, Wiederholung nur bei unverändertem Vault, `epoch` gegen Sperren. | Kein Revisionsbegriff; Rollback würde einen zwischenzeitlich übernommenen Vault überschreiben. |
| `src/renderer/src/terminal-tabs.ts:87-96, 150-155` | `TerminalTab { id, connection, ordinal, status, … }`; `retainConnections` filtert Tabs. | Kein Zustand „Verbindung geändert/gelöscht“. |
| `components/TerminalPanel.tsx:465-468, 505-511` | `reconnect()` (neuer `attempt`, Verbindung wird frisch aus dem Main gelesen), `DisconnectedBar` mit „Neu verbinden“. | Keine Leiste für eine **laufende** Sitzung. |
| `components/TerminalTabs.tsx:93-97` | Statuspunkt `tab-status-*`, Aktivitätspunkt `tab-activity` (`terminal-comfort-ui.css`). | Kein Marker. |
| `App.tsx:189-191, 743-746, 1041-1048` | `editorOpen`, `editorDirty`, `editorRevision` (Key des Formulars), `navigateEditor` hält bei schmutzigem Editor an. | Nach einer Übernahme zeigt ein sauberer Editor alte Werte (Key unverändert). |
| `App.tsx:646-668` | `openWorkspace` überspringt fehlende Verbindungen (`restored.skipped`, Hinweis). | Nichts zu tun. |
| `SyncLabDialog.tsx:134, 333`, `sync-lab-view.ts:36-42` | `holdApply` (R-SB-14), Hinweis `syncLab:applyClosesSessions`. | Entfällt. |
| `SettingsDialog.tsx:222-236` | Vault-Tab, Block „Synchronisierung“: `Server: {{url}}`, Chip-Text, „Jetzt synchronisieren“, „Nur lokal verwenden“. | Kein Intervall. |
| `SecondaryWindow.tsx:56-66` | Katalog-Abo, `onVaultLocked/Unlocked`. | Kein Kanal für geänderte Verbindungen. |
| `sync-badge.ts:17-18`, `syncLab.json` `chip.incoming*` | Phase `incoming`. | Entfällt (Auto-Lauf übernimmt). |

### 1.4 Lokale Teile (Abschnitt 4) – Kurzfassung

`splitDocument` (`vault-merge.ts:148-193`) trennt `toolbar`, `workflows`, `workspaces[].windows`, je Verbindung `workingDirectory|autoUpload|login|forwards|containers|disabled`, `keyPath|passphrase`, `kubeconfig.path`, `rdp.clipboard` und die Sitzungsregeln `autoLockMinutes|confirmBeforeClosingSession|timeouts` ab. Guards: Dokument-Hash für Toolbar/Fenster/`retiredData` (`:187-190`), `nodeGuard` = Hash aus Ordner + Kerndaten ohne `name|comment|tags|color|icon` (`:146`, `metadata` `:80`). Die `DeviceBindings` werden **nicht** gespeichert: `vault-sync.ts:265` berechnet sie je Lauf aus dem lokalen Vault; `.sync-state` enthält nur `working`/`projection` (portabel).

---

## 2. Datenverlust-Analyse

### 2.1 Warum R-SB-11 fiel und was es ersetzt

B1 (Validierung Z. 17) beschreibt die Kette: Auto-Commit → Renderer hält alten Stand → nächstes `saveCurrentVault` überschreibt → nächster Lauf verteilt den Rückschritt. Die Kette bricht an **einer** Stelle sicher: Main kennt eine ganzzahlige **Revision** der Session und nimmt nur Speicherungen an, deren `baseRevision` gleich ist.

**Vertrag (bindend):**

- `VaultSessionManager`: `revision` je `ActiveVaultSession`, Start 1 in `open()` (`session.ts:107-127`), `+1` nach jedem erfolgreichen `save` (`:158-159`) und in `onCommitted` (`:198-202`). `VaultSessionSnapshot` bekommt `revision: number` (alle drei Erzeuger: `getSnapshot`, `save`, `commit`; `importSyncedVault` erhält es über `openWithKey`).
- `save(vault, baseRevision: number)`: erste Zeile `if (this.syncing || baseRevision !== session.revision) throw new AppError('core.vaultOutdated')`. Kein `SyncFailure` mehr an dieser Stelle. Die Prüfung vor den `await`s genügt, weil `saving > 0` jeden Commit blockiert (`assertCurrent`, `:174`) und der Renderer nie zwei Speicherungen gleichzeitig schickt (`inProgress`, `usePersistVault.ts:22-23`).
- IPC: `SaveCurrentVaultRequest { vault; baseRevision }` und `ImportCommitRequest { …; baseRevision }`; `baseRevision` muss `z.number().int().min(1)` sein, sonst `core.invalidRequest`. `UnlockVaultResult`, `VaultSessionResult` und `SaveVaultResult` (nicht abgebrochen) tragen `revision`. `SyncLabReply.vaultChanged` ist das Snapshot inklusive `revision`.
- Neuer Fehlercode `core.vaultOutdated` in `src/shared/locales/*/errors/core.json`: de „Der Vault wurde gerade vom Abgleich aktualisiert. Die Änderung wurde nicht gespeichert; bitte wiederhole sie.“ / en “The vault was just updated by the sync. The change was not saved; please repeat it.”

### 2.2 Verschränkungen, durchgespielt

| Reihenfolge | Ergebnis |
| --- | --- |
| Renderer speichert (Basis r0), gleichzeitig Auto-Lauf mit Commit | `saving > 0` → `assertCurrent` wirft `changed` → Koordinator wiederholt einmal (K21). Speichern gewinnt. Kein Verlust. |
| Commit zuerst (r0 → r1), Push `vault:synced` unterwegs, Renderer klickt vorher „Speichern“ mit r0 | Main lehnt mit `core.vaultOutdated` ab. Renderer: Rollback **nur, wenn seine Revision noch r0 ist** (sonst hat die Übernahme schon gesetzt); Hinweis ohne Wiederholen-Knopf. Ein offener Verbindungseditor behält seinen Entwurf (`saveConnection` schließt das Formular nur bei Erfolg, `App.tsx:600-606`); der zweite Klick speichert gegen r1. |
| Speichern während `syncing` (Fenster: Verschlüsseln + Sicherung + Schreiben, unter 1 s) | `core.vaultOutdated`, wie oben. Tritt nur auf, wenn tatsächlich etwas vom Server kam (ohne Änderung gibt es keinen Commit, `vault-sync.ts:439`). |
| Übernahme während ein Dialog (Einstellungen, Toolbar-Editor, Import) offen ist | Diese Dialoge bauen ihr Ergebnis aus dem **aktuellen** `vault`-Prop (`App.tsx:934, 945, 1065`), also aus dem übernommenen Stand. Kein Verlust. |
| Übernahme während `persistVaultWith` auf das Ergebnis wartet | Unmöglich (erste Zeile). |
| Sperre während Übernahme | `afterLock` redigiert den Vault; der Push wird ignoriert, wenn `locked` gesetzt ist. Beim Entsperren liefert `unlockFromLock` den neuen Stand samt Revision. |

### 2.3 Was weiterhin nie automatisch passiert

Bootstrap mit neuem Code, Ersatz einer Keybox, Import, `keepLocal`, Rotation, fremde Objekte entfernen, Zertifikat vertrauen (B2, `vault-sync.ts:307, 352`, `lab-host.ts:426` für `recoveryCode`). Nur das Zulassen von `snapshot` bei `automatic` ändert sich.

---

## 3. Empfehlung je Fläche

### 3.1 Übernahme ohne Neustart (Renderer `adoptVault`) — ★★★, Renderer + kleine Main-Änderung

**Main (`index.ts`):** `syncVaultChanged(snapshot)` wird zu:
`broadcastCatalog(); ai.broadcast(); rdpSessionManager.prewarm(); kubeSessions?.refreshStatus(); recent.touch(filePath)`; dann an das Hauptfenster `IPC_CHANNELS.vaultSynced` (`'vault:synced'`) mit `VaultSyncedInfo { filePath; vault; revision; applied: ConnectionDelta }` und an alle Nebenfenster `IPC_CHANNELS.connectionsChanged` (`'vault:connections-changed'`) mit `{ applied }`. Es entfallen: `importSession.clear()`, alle `closeAll`/`cancelAll`, `closeSecondaryWindows()`, `protectWindows(false)`, `announce(vaultUnlocked)`. Der Koordinator bekommt `onApplied: snapshot => syncVaultChanged(snapshot)`; `lab-ipc.onSynced` bleibt.

`ConnectionDelta { changed: string[]; removed: string[] }` berechnet `vault-sync.ts` direkt vor `lease.commit` aus `lease.snapshot.vault.nodes` und `next.nodes` mit `connectionDelta()` aus `src/shared/vault/connection-delta.ts` (neu, rein, getestet) und hängt es als `applied` an das Ergebnis; `lab-host.ts` reicht es in `vaultChanged` weiter und nimmt es aus `summary` heraus (`:434`).

**Was gilt als „geändert“ (R-KS-5):** Der Knoten ohne `name`, `comment`, `tags`, `color`, `icon`, `timeouts`, `argoUrl`, `harborUrl` und ohne Ordnerposition, kanonisch (sortierte Schlüssel) verglichen. Damit zählen Host, Port, Benutzer, Zugangsdaten (Methode, Passwort, Schlüsselpfad), Sprunghost, Domäne, RDP-Optionen, Kubeconfig/Kontext/Namespace/Zugangshosts, Shell/Tool/Befehl/Arbeitsverzeichnis, `disabled` (also auch „braucht Freigabe“). `removed` = Id vorher Verbindung, nachher fehlend oder Ordner. Timeouts gelten ohnehin erst ab der nächsten Verbindung (Handbuch Z. 179), Namen und Links ändern nichts an der Sitzung.

**Renderer (`App.tsx`):** `adoptVault(info)`:
1. Nur wenn `screen === 'vault' && !locked && vault?.id === info.vault.id && info.revision > vaultRevision.current`; sonst ignorieren (Import oder fremder Vault läuft über den Dialog-Rücklauf, siehe 3.2).
2. `setVault(info.vault); setVaultPath(info.filePath); vaultRevision.current = info.revision;`
3. `terminals.markConnections(info.applied)` (3.3).
4. Editor: Knoten fehlt und `editorDirty` → Editor schließen, `notify.info(app:notices.syncEditorDropped)`; Knoten fehlt und sauber → Editor schließen, `setSelectedNodeId(null)`; Knoten in `changed` und `editorDirty` → Entwurf bleibt, `notify.info(app:notices.syncEditorChanged, { name })`; sauber → `setEditorRevision(r => r + 1)` (Formular zeigt die neuen Werte).
5. `activeWorkspaceId` fehlt im neuen Vault → `setActiveWorkspaceId(null)`. Layout, Tabs, Fokus bleiben.
6. Hinweis nur, wenn `applied.changed.length + applied.removed.length > 0`: `notify.info(app:notices.syncConnectionsChanged, { count })`. Sonst still (Chip zeigt „Sync: aktuell“).

`vaultRevision` ist ein `useRef<number>(0)`; gesetzt in `openFresh`, `unlockFromLock`, `handleCreateVault` (aus `SaveVaultResult.revision`), `adoptVault` und nach erfolgreichem Speichern.

**`usePersistVault.ts`:** `PersistDeps` bekommt `revision: () => number` und `setRevision: (r: number) => void`. `save` schickt `{ vault, baseRevision }` (Standard `window.desktopApi.saveCurrentVault`). Erfolg: `setRevision(result.revision)`. Fehler: Rollback nur wenn `deps.revision() === baseRevision`; bei `core.vaultOutdated` Hinweis `app:notices.vaultNotSaved` mit Text aus dem Fehlercode und **ohne** Wiederholen-Aktion. Import-Pfad in `App.tsx:1072-1076` reicht `baseRevision` an `importCommit` durch (der Custom-`save` bekommt `(vault, baseRevision)`).

### 3.2 Manueller Dialog — ★★★, nur Renderer

`SyncLabDialog.onVaultChanged(result)` in `App.tsx:925`: `if (screen === 'vault' && !locked && vault?.id === result.vault.id) { /* schon per vault:synced übernommen */ } else openFresh(result);` dann wie bisher `setSyncLabOpen(false); notify.ok(t('syncLab:synced'))`. Der Push kommt vor der IPC-Antwort (`lab-ipc.ts:85` ruft `onSynced` vor dem `return`). `openFresh` setzt zusätzlich `vaultRevision.current = result.revision`.

`holdApply` entfällt in `App.tsx:925`, `SyncLabDialog.tsx:134, 333`, `sync-lab-view.ts:36-42` samt Test und Text `syncLab:applyClosesSessions`. Der Chip-Klick gleicht wieder sofort ab (R-SB-14 aufgehoben, weil der Grund entfällt).

### 3.3 Hinweis an betroffenen Tabs — ★★★, nur Renderer

- `terminal-tabs.ts`: `TerminalTab.connectionState?: 'changed' | 'removed'`; Aktion `{ type: 'markConnections'; changed: string[]; removed: string[] }` setzt das Feld auf Tabs mit passender `connection.id` (nie Welcome, nie `LOCAL_CONTAINER_HOST`), `removed` gewinnt; die Aktion `status` mit `connecting` löscht das Feld (Neu verbinden liest die Verbindung frisch, `TerminalPanel.tsx:465`). `useTerminalTabs` exportiert `markConnections`.
- `TerminalTabs.tsx:94-97`: nach dem Statuspunkt `<span className="tab-changed" role="img" aria-label=… />` mit Titel `terminal:changed.tabChanged` bzw. `terminal:changed.tabRemoved`; Stil in `terminal-comfort-ui.css` neben `.tab-activity`, Farbe `var(--color-warn)`, Größe `var(--size-dot)`, keine Bewegung.
- Neue Komponente `components/ConnectionChangedBar.tsx` (`connection-ui.css`): Leiste im Fluss wie `DisconnectedBar`, Punkt + Text + bei `changed` Knopf `terminal:disconnected.reconnect` („Neu verbinden“), bei `removed` kein Knopf. `TerminalPanel.tsx` rendert sie bei `connectionState` und `status === 'connected' | 'connecting'` unter der Ausgabe, `onReconnect={reconnect}`. `SplitTerminalArea.tsx:502` gibt `connectionState={tab.connectionState}` weiter.
- Texte (`terminal.json`, Namespace `changed`): `title` „Verbindung wurde geändert – neu verbinden“, `removedTitle` „Verbindung wurde gelöscht – die Sitzung läuft weiter“, `detail` „Die laufende Sitzung nutzt noch die alten Werte.“, `tabChanged` „Verbindung geändert“, `tabRemoved` „Verbindung gelöscht“. en: “Connection was changed – reconnect”, “Connection was deleted – the session keeps running”, “The running session still uses the old values.”, “Connection changed”, “Connection deleted”.
- Nebenfenster: `SecondaryWindow.tsx` abonniert `onConnectionsChanged` → `terminals.markConnections`. RDP-, Datei-, Container- und Cluster-Tabs bekommen in Stufe 1 nur den Marker im Tab (die Leiste mit Knopf gibt es nur im Terminal-Panel); ihre eigenen „Neu verbinden“-Wege bleiben.

### 3.4 Auto-Sync: Hochladen nach 5 s, Abholen im Intervall, Übernahme — ★★★, kleine Main-Änderung

- `coordinator.ts`: `SAVE_DEBOUNCE_MS = 5_000`. Option `onApplied?: (snapshot: VaultSessionSnapshot) => void`; in `#steps` nach `performSync`: `if (result.ok && result.vaultChanged) this.#o.onApplied?.(result.vaultChanged)` **vor** der `cancelled`-Prüfung (der Commit ist geschehen, der Renderer muss ihn kennen). `syncOutcome` ohne `incoming`-Zweig.
- Intervall: `SyncSettingsPort.read()` liefert zusätzlich `sync?: { intervalMinutes }`; eigener `#pollTimer`; `#schedulePoll()` nach jedem `#finish` und nach `unlocked()`/`manualSynced()`: nur bei `intervalMinutes > 0`, nur wenn `#eligible()`, nicht bei `attention` mit `certificate|certificateChanged` (dieselbe Regel wie `saved()`, R-SB-13). `setInterval(minutes)` schreibt `settings.write({ sync: { intervalMinutes } })`, plant neu, `#emit()`. `locked`, `vaultSwitched`, `unlink`, `setBeta(false)`, `preempt` löschen den Poll-Timer. Der Poll ruft `#start()`; läuft gerade ein Lauf, bleibt es beim `#again`.
- `app-settings.ts`: `export const SYNC_INTERVALS = [0, 1, 5, 15, 60] as const; export type SyncIntervalMinutes = (typeof SYNC_INTERVALS)[number]; export interface SyncSettings { intervalMinutes: SyncIntervalMinutes }`, `AppSettings.sync?: SyncSettings`, `readSync` Feld für Feld, Standard 5 (fehlt oder ungültig → 5). `DEFAULT_APP_SETTINGS` unverändert.
- `sync-status.ts`: `SyncStatus.intervalMinutes: SyncIntervalMinutes`; `SyncPhase` ohne `incoming`.
- `status-ipc.ts`: `sync:set-interval` (`syncSetInterval(minutes): Promise<SyncStatus>`), Schema `z.union` über `SYNC_INTERVALS`, `requireMain`.
- `vault-sync.ts`: Zeile 438 entfällt, `VaultSyncResult.incoming` entfällt, `SyncLabState.sync.incoming` entfällt. `lab-host.ts:426`: nur noch `recoveryCode !== undefined` → `syncInteractive`.
- `SettingsDialog.tsx`, Vault-Tab, Block „Synchronisierung“, unter dem Chip-Text und vor den Knöpfen: `<label>` „Änderungen abholen alle“ + `<select>` mit `1 Minute`, `5 Minuten`, `15 Minuten`, `60 Minuten`, `Aus` (0) und Hinweis „Eigene Änderungen werden wenige Sekunden nach dem Speichern hochgeladen. Eingehende Änderungen werden übernommen, ohne Sitzungen zu schließen. Gilt für alle verknüpften Vaults auf diesem Gerät.“ Keys `app:settings.vaultSync.interval.label|minutes_one|minutes_other|off|hint`. Wert aus `syncStatus.intervalMinutes`, Änderung über `window.desktopApi.syncSetInterval` → `sync.onStatus`.
- Chip: `sync-badge.ts` ohne `incoming`; Keys `syncLab:chip.incoming`, `chip.incomingTitle` werden gelöscht (Katalogtest meldet sie sonst als verwaist).

### 3.5 Lokale Teile — ★★★, kleine Main-Änderung (Abschnitt 4)

### 3.6 Wiederherstellung aus der Sync-Sicherung — ★★, kleine Main-Änderung + Renderer-Knopf (Abschnitt 4.4)

### 3.7 Doku, CHANGELOG, Szene — ★★, nur Doku/Skripte

`docs/handbuch.md:901-913` und `docs/manual.md:869`: Sätze „schließt alle Sitzungen und Nebenfenster“ streichen, Chip-Zeile „Änderungen bereit“ streichen, Intervall und Hinweis-Leiste beschreiben, Abschnitt „Lokale Teile“ (was bleibt lokal, Freigabe bei Zieländerung, Wiederherstellung aus `…sync-backup-….term`). CHANGELOG 0.38.0 über `npm run version:minor`.

---

## 4. Lokale Teile (höchste Priorität, Datenverlust)

### 4.1 Was der Guard schützen soll

Die lokalen Felder sind **Aktionen**, die beim Verbinden oder im Betrieb automatisch laufen: `login.commands` (nach dem Login ausgeführt), `forwards` (Ports, teils `auto`), `autoUpload` (lädt lokale Ordner auf den Server, sobald die Dateiansicht offen ist), `containers.sudo`, Toolbar-Befehle (Modus `execute`; `status`-Einträge laufen ohne Klick, `ssh/session.ts:699`). Der Guard verhindert, dass ein anderes Gerät oder ein Angreifer mit Serverzugang und Sync-Schlüssel das **Ziel** einer Verbindung tauscht (Host/Benutzer → eigener Server) und die lokale Automatik dann dorthin läuft oder dorthin hochlädt. Dieses Ziel bleibt richtig.

Falsch ist die Granularität: Der Dokument-Hash (`vault-merge.ts:187-190, 252-256`) koppelt Toolbar und Fenster an **jedes** Byte des Dokuments, und `nodeGuard` (`:146`) koppelt alle Knotenfelder an Ordner und alle Kerndaten (auch Port-Kommentar-freie Felder wie `timeouts`, `argoUrl`). Toolbar und Fenster kommen **nie** vom Server (sie sind nicht im portablen Teil, `:187-190`); ein Serverstand kann sie nicht einschleusen. Sie zurückzuhalten schützt nichts, verliert aber alles. Außerdem gibt es keine Rückmeldung (`localActionsHeld` wird nie gelesen) und keine Kopie (Bindings werden je Lauf neu berechnet, `vault-sync.ts:265`). Vor dem Guard-Fehlschlag hätte ohnehin `disabled = true` + `needsApproval` (`:233-236`) die Verbindung gesperrt (Renderer `App.tsx:772-889` verweigert das Verbinden deaktivierter Knoten) – die Freigabe ist der richtige Riegel, nicht das Wegwerfen.

### 4.2 Neue Regel (R-KS-4, bindend)

- **Toolbar, Workspace-Fenster, `retiredData` (`workflows`): immer zurücksetzen**, ohne Guard. Toolbar-Einträge, deren `connectionId` im Ziel fehlt, werden entfernt (sonst scheitert `validateReferences`, `:139`) und gezählt: `VaultSyncResult.droppedToolbarItems?: number` → `SyncLabState.sync.droppedToolbarItems` → Dialogzeile `syncLab:toolbarItemsDropped_one|_other` „{{count}} Toolbar-Befehl gehörte zu einer gelöschten Verbindung und wurde entfernt.“ / „{{count}} Toolbar-Befehle gehörten zu gelöschten Verbindungen und wurden entfernt.“ (en: “{{count}} toolbar command belonged to a deleted connection and was removed.” / “… commands belonged to deleted connections …”).
- **Knotenfelder: immer zurücksetzen** (`workingDirectory`, `autoUpload`, `login`, `forwards`, `containers`, `keyPath`/`passphrase`, `kubeconfigPath`, `clipboard`). Nur `disabled` hängt am Guard: `node.disabled = trusted ? (fields.disabled ?? false) : true`, `needsApproval` wie bisher. Dadurch gibt es für vorhandene Knoten kein `bindings`-Blockieren mehr (`needsBindings` nur noch für Knoten ohne Binding, also neue Knoten von anderen Geräten).
- **`targetGuard` statt `nodeGuard`:** Hash über die zielbestimmenden Felder, kanonisch und nur wenn vorhanden: `protocol`, `host`, `port`, `username`, `jumpHost`, `domain` (`rdp.domain`), `authentication.method`, `tool`, `command`, `kubeconfig` (ohne `path`), `context`, `namespace`, `accessHosts`. Nicht enthalten: Ordner (Verschieben ist harmlos), `name|comment|tags|color|icon`, `timeouts`, `argoUrl|harborUrl`, `production|readOnly`, Passwörter (ein Passwortwechsel ändert das Ziel nicht; der Hinweis aus 3.3 deckt ihn trotzdem ab, weil `connectionDelta` ihn sieht).
- Ergebnis: Das eigene Gerät verliert nie etwas. Bei Zieländerung bleibt alles am Knoten, der Knoten ist deaktiviert, und der Nutzer gibt ihn im Editor mit Blick auf Startbefehle, Weiterleitungen und Auto-Upload frei (bestehender Weg, `App.tsx:903-908`). `localActionsHeld` entfällt.
- `ai` bleibt wie bisher (Guard über das Objekt, Freigabe `needsApproval: 'ai'`); nicht Teil dieses Branches.

### 4.3 Sind die Teile noch da?

Nein, nicht im `.sync-state` (nur portabel) und nicht in den Bindings (nicht persistiert). **Ja** in der Sicherung: `session.ts:193` ruft vor jedem Commit `backupVaultFile(session.filePath, 'sync')` → `<vault>.sync-backup-<ISO ohne : .>.term` (`storage.ts:88-108`, nie überschrieben, nie gelöscht), verschlüsselt mit demselben Schlüssel und KDF-Salz wie der Vault. Die älteste Sicherung nach dem Verknüpfen enthält Toolbar, Fenster und alle Knotenfelder des Nutzers.

### 4.4 Wiederherstellung (Stufe 1, Welle 2)

- `src/main/vault/local-parts.ts` (neu, rein): `mergeLocalParts(current: Vault, backup: Vault): { vault: Vault; toolbar: boolean; windows: number; nodes: number }` – übernimmt aus `backup` nur, was in `current` **fehlt**: `toolbar` wenn `current.toolbar === undefined` (Einträge mit unbekannter `connectionId` weglassen), `workspaces[i].windows` für gleiche Workspace-Id ohne `windows`, je Verbindung gleicher Id die fehlenden Felder `workingDirectory|autoUpload|login|forwards|containers`, `authentication.keyPath|passphrase` (nur wenn Methode `privateKey` und `keyPath` fehlt), `kubeconfig.path`, `rdp.clipboard`. Nie `disabled`, nie Zieldaten, nie neue Knoten.
- `VaultSessionManager.openWithSessionKey(file: EncryptedVaultFile): Vault`: `ensure(file.kdf.salt === session.kdf.salt)` sonst `core.wrongPassword`; `unlockVaultWithKey(file, Buffer.from(session.key))`, Schlüsselkopie nullen.
- `src/main/vault/local-parts-ipc.ts`: `vault:restore-local-parts` (`requireMain`, Vault entsperrt): `showOpenDialog` im Vault-Ordner, Filter `*.sync-backup-*.term|terminus`, Pfad muss im Ordner des Vaults liegen; lesen, entschlüsseln, mergen, `saveCurrent(merged, revision())`, Ergebnis `RestoreLocalPartsResult { canceled } | { canceled: false; toolbar; windows; nodes; revision; vault; filePath }`. Der Renderer übernimmt das Ergebnis wie ein Speichern (setVault, Revision).
- `SettingsDialog.tsx`, Vault-Tab, Block „Synchronisierung“: Knopf „Lokale Teile aus Sicherung wiederherstellen …“ mit Hinweis „Holt Toolbar-Befehle, Fenster und gerätelokale Verbindungsdaten aus einer Sicherung `…sync-backup-….term` zurück. Vorhandene Werte bleiben.“ Ergebnis als `notify.ok(app:notices.localPartsRestored, { toolbar, windows, nodes })` „Wiederhergestellt: Toolbar {{toolbar}}, {{windows}} Fenster, {{nodes}} Verbindungen.“ (Toolbar: „ja“/„nein“ aus `common`-Keys, kein dynamischer Key).

### 4.5 Regressionstest (bindend)

`vault-merge.test.ts`: Vault mit Toolbar (`execute`, ein Eintrag mit `connectionId`, einer global), `login.commands`, `forwards`, `autoUpload`, Workspace mit `windows`: (a) `split` → `materialize(portable, local)` → identisch; (b) fremde Änderung `name` an einem Knoten → Toolbar, Fenster, alle Knotenfelder da, `needsApproval` leer; (c) Knoten in anderen Ordner verschoben → gleich; (d) `host` geändert → Felder da, `disabled === true`, `needsApproval` enthält die Id; (e) referenzierte Verbindung gelöscht → Toolbar ohne den Eintrag, `droppedToolbarItems === 1`, globaler Eintrag bleibt. `vault-sync.test.ts`: zwei Geräte, A hat Toolbar/Startbefehle/Fenster, B ändert einen Namen und gleicht ab, A gleicht ab (automatisch) → A's Datei enthält alles noch. `local-parts.test.ts`: Merge füllt nur Lücken.

---

## 5. Regeln und Risiken (was ausdrücklich nicht getan wird)

- Keine Übernahme ohne Revision: Ein Push ohne höhere `revision` wird ignoriert; ein `saveCurrentVault` ohne `baseRevision` ist `core.invalidRequest`.
- Nie Sitzungen schließen oder Nebenfenster schließen wegen eines Abgleichs; auch nicht bei gelöschten Verbindungen. Geschlossen wird nur beim Vault-Wechsel (`onSessionChange`, `index.ts:479`), Sperre mit Trennen, App-Ende.
- Kein Auto-Bootstrap, kein Code, kein Import, kein `keepLocal`, keine Rotation, kein Pin (B2, R-SB-13 unverändert). Kein Abholen, solange ein Zertifikatsproblem steht.
- Der Renderer berechnet den Delta nicht selbst; Main ist die einzige Quelle (auch für Nebenfenster).
- Keine Bewegung an Marker oder Leiste (Motion-Gate); Farben und Größen nur über Tokens.
- `ai`-Guard und `sessionPolicy` bleiben unverändert.
- Secondary-Fenster speichern weiterhin nie.
- Risiko: Ein Speichern im Commit-Fenster scheitert mit `core.vaultOutdated`, der Nutzer wiederholt die Änderung (Entwurf im Verbindungseditor bleibt). Angenommen, weil es nur bei echten eingehenden Änderungen vorkommt und der Alternativpfad (Warten + Mergen im Main) ein Knoten-Merge wäre, der nicht in diesen Branch gehört.
- Risiko: Die Szene mit echtem Sync-Server läuft nur auf Linux (Server verlangt 0700, SKILL.md Z. 103). Unter Windows sind Typecheck, Vitest und `sync-beta-scene.mjs` belegbar; die Sitzungsszene gilt mit grünem Linux-CI (wie R-SB-10).
- Risiko: `VaultSessionSnapshot.revision` ändert einen weit genutzten Typ; nur fünf Main-Dateien nutzen ihn, Tests mit echten Managern brauchen keine Anpassung.

---

## 6. Tests

| Datei | Fälle |
| --- | --- |
| `src/shared/vault/connection-delta.test.ts` (neu) | Rename/Kommentar/Tags/Farbe/Icon/Timeouts/Ordnerwechsel → nichts; Host/Port/Benutzer/Passwort/Methode/Sprunghost/`disabled` → `changed`; gelöscht und „Verbindung wurde Ordner“ → `removed`; Reihenfolge der Ids stabil. |
| `src/main/vault/session.test.ts` | Revision 1 nach `open`; +1 nach `save`; +1 nach `commit`; `save` mit alter Basis → `core.vaultOutdated`, Datei unverändert; `save` während `syncing` → `core.vaultOutdated`; Snapshot trägt Revision. |
| `src/main/vault/ipc.test.ts` | `saveCurrentVault` ohne/mit falscher `baseRevision` → `core.invalidRequest`/`core.vaultOutdated`; Ergebnis mit `revision`; `unlockVault` liefert `revision`. |
| `src/main/import-commit.test.ts` | `baseRevision` wird durchgereicht. |
| `src/main/sync-prototype/vault-merge.test.ts` | Abschnitt 4.5 (a)–(e); bestehender Test `:217-229` wird ersetzt (Toolbar/Fenster bleiben bei geändertem Dokument). |
| `src/main/sync-prototype/vault-sync.test.ts` | `:971` umgeschrieben: Auto-Lauf mit eingehender Änderung committet genau einmal, `snapshot` gesetzt, `applied` nennt die geänderte Id; Zwei-Geräte-Regression aus 4.5; `droppedToolbarItems`. |
| `src/main/sync-prototype/lab-host.test.ts` | Automatik mit `snapshot` → `vaultChanged` mit `applied`; Automatik mit `recoveryCode` → weiterhin `syncInteractive`. |
| `src/main/sync-prototype/coordinator.test.ts` | `onApplied` bei `vaultChanged` (auch bei `cancelled`); `SAVE_DEBOUNCE_MS === 5000`; Poll nach `synced`/`offline` nach `intervalMinutes·60 000`, nicht bei `attention: certificate`, nicht bei `0`; `setInterval` schreibt und plant um; `locked`/`unlink` löschen den Poll. |
| `src/main/sync-prototype/status-ipc.test.ts` | `sync:set-interval` nur Hauptfenster, nur erlaubte Werte. |
| `src/main/app-settings.test.ts` | `sync.intervalMinutes` lesen/schreiben, ungültig → 5. |
| `src/main/vault/local-parts.test.ts` (neu) | Nur Lücken füllen; unbekannte Toolbar-Ids weg; Zieldaten unberührt; falsches Salz → Fehler. |
| `src/renderer/src/hooks/usePersistVault.test.ts` | `baseRevision` im Request; `setRevision` nach Erfolg; Rollback nur bei gleicher Revision; `core.vaultOutdated` ohne Wiederholen-Aktion. |
| `src/renderer/src/terminal-tabs.test.ts` | `markConnections` setzt/überschreibt; Welcome und lokaler Host ausgenommen; `connecting` löscht. |
| `src/renderer/src/sync-lab-view.test.ts`, `SyncLabDialog.test.ts`, `sync-badge.test.ts` | `holdApply` und `incoming` entfernt. |
| `src/shared/locales/i18n-catalog.test.ts`, `design-tokens.test.ts` | laufen mit (Parität, verwaiste Keys, Tokens). |

**run-app-Szene `sync-keep-sessions-scene.mjs` (neu, Linux; Aufruf aus `ci-sync-scene.mjs` nach `sync-scene.mjs`):** zwei Instanzen A/B und eigener Sync-Server wie `sync-scene.mjs`, SSH-Fake `sshd.mjs` (2222). Ablauf: A entsperrt den Demo-Vault, öffnet **sechs** SSH-Tabs (`web-01` ×3, `web-02` ×2, `db-01` ×1; Status `tab-status-connected`), teilt eine Ansicht, setzt Intervall `1 Minute` in den Einstellungen; A verknüpft (Code notieren), B lädt den Vault, ändert bei `web-02` den Benutzer und löscht `db-01`, gleicht ab. A: Auto-Pfad auslösen durch Umbenennen eines Ordners (Speichern → Lauf nach 5 s) oder bis 75 s auf den Poll warten; Prüfungen: sechs Tabs mit `tab-status-connected`, Layout unverändert (gleiche Anzahl Panes), kein `openFresh` (kein Welcome-Tab hinzugekommen), `.tab-changed` an den beiden `web-02`-Tabs und am `db-01`-Tab, Leiste „Verbindung wurde geändert – neu verbinden“ im aktiven `web-02`-Tab, Chip „Sync: aktuell“, Hinweis „3 Verbindungen …“; **Screenshot `sync-keep-sessions.png`**; Klick „Neu verbinden“ → Tab wieder `connected`, Marker weg; Toolbar-Regression: A hatte vor dem Verknüpfen einen Toolbar-Befehl und ein Workspace-Fenster – nach dem Abgleich noch vorhanden (per `window.desktopApi`-Status bzw. Einstellungen prüfen); CSP-Pflichtprüfung. Windows lokal: `sync-beta-scene.mjs` unverändert (Chip, Zertifikat) plus Screenshot der neuen Intervall-Auswahl (`settings`-Szene in `screens.mjs`, Vault-Tab).

---

## 7. Stufe 1 gegenüber Extras

**Stufe 1 (dieser Branch):** 3.1–3.7, Abschnitt 4 komplett (Regel, Regression, Wiederherstellung). Das ist der kleinste Umfang, der den Fehlerbericht und den Datenverlust abschließt und nichts Halbes hinterlässt.

**Später, nicht jetzt:**
- „Neu verbinden“-Knopf in der Leiste für RDP-, Datei-, Container- und Cluster-Tabs (Stufe 1: nur Marker im Tab).
- Knoten-Merge statt `core.vaultOutdated` im Commit-Fenster.
- Freigabe-Dialog mit Vorher/Nachher für geänderte Verbindungen (Stufe 1: Editor + `disabled`).
- `ai`-Guard feiner (je Provider).
- Automatisches Aufräumen alter `sync-backup`-Dateien.

---

## 8. Tasks und Wellen (exklusiver Dateibesitz, bindend)

Alle Tasks programmieren gegen die Verträge in Welle 0; nach jedem Task `npm run typecheck` und `npx vitest run` grün.

| Welle | Task | Dateien (exklusiv) | Abhängigkeit |
| --- | --- | --- | --- |
| 0 | **T0 Verträge und Texte** | `src/shared/ipc.ts` (Kanäle `vault:synced`, `vault:connections-changed`, `sync:set-interval`, `vault:restore-local-parts`; `baseRevision`/`revision` in Request/Result-Typen; `VaultSyncedInfo`, `RestoreLocalPartsResult`), `src/shared/sync-status.ts`, `src/shared/sync-lab.ts` (`vaultChanged` mit `revision`/`applied`, `sync.droppedToolbarItems`, ohne `incoming`), `src/shared/import.ts` (`baseRevision`), `src/shared/vault/connection-delta.ts` + `.test.ts` (neu), `src/preload/index.ts`, `src/main/app-settings.ts` + `.test.ts`, alle Locale-Dateien (`app.json`, `syncLab.json`, `terminal.json`, `errors/core.json`, `common.json` de/en) | – |
| 1 | **T1 Vault-Session, Revision** | `src/main/vault/session.ts`, `session.test.ts`, `src/main/vault/ipc.ts`, `ipc.test.ts`, `src/main/import-commit.ts`, `import-commit.test.ts` | T0 |
| 1 | **T2 Sync-Kern, lokale Teile** | `src/main/sync-prototype/vault-merge.ts`, `vault-merge.test.ts`, `vault-sync.ts`, `vault-sync.test.ts`, `lab-host.ts`, `lab-host.test.ts` | T0 (nutzt `connectionDelta`; `VaultSessionSnapshot.revision` kommt aus T1 – T2 liest nur das Snapshot durch, kein Code gegen das Feld) |
| 1 | **T3 Koordinator, Status-IPC** | `src/main/sync-prototype/coordinator.ts`, `coordinator.test.ts`, `status-ipc.ts`, `status-ipc.test.ts` | T0 |
| 1 | **T4 Renderer: Tabs, Marker, Leiste, Nebenfenster** | `src/renderer/src/terminal-tabs.ts`, `terminal-tabs.test.ts`, `hooks/useTerminalTabs.ts`, `components/TerminalTabs.tsx`, `components/TerminalPanel.tsx`, `components/ConnectionChangedBar.tsx` (neu), `components/connection-ui.css`, `components/SplitTerminalArea.tsx`, `terminal-comfort-ui.css`, `SecondaryWindow.tsx` | T0 |
| 1 | **T5 Renderer: Übernahme, Speichern, Dialog, Einstellungen** | `src/renderer/src/App.tsx`, `hooks/usePersistVault.ts`, `usePersistVault.test.ts`, `components/SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `sync-lab-view.ts`, `sync-lab-view.test.ts`, `sync-badge.ts`, `sync-badge.test.ts`, `components/SettingsDialog.tsx` (Intervall **und** Knopf „Lokale Teile …“, programmiert gegen `restoreLocalParts` aus T0) | T0; nutzt `terminals.markConnections` aus T4 als Vertrag (Signatur in T0-Kommentar festgelegt) |
| 2 | **T6 Verdrahtung und Wiederherstellung (Main)** | `src/main/index.ts`, `src/main/vault/local-parts.ts` + `.test.ts` (neu), `src/main/vault/local-parts-ipc.ts` + `.test.ts` (neu) | T1, T2, T3 |
| 2 | **T7 Doku, Version, Szene** | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`/`package-lock.json` (`npm run version:minor` → 0.38.0), `.claude/skills/run-app/sync-keep-sessions-scene.mjs` (neu), `ci-sync-scene.mjs`, `SKILL.md`, `docs/superpowers/specs/2026-12-08-server-sync-beta-validation.md` (nur Vermerk „R-SB-11/R-SB-14 aufgehoben durch …“) | T4, T5 (Texte und Selektoren) |
| 3 | **Prüfung** | – | Typecheck, Vitest, Windows: `sync-beta-scene.mjs` + `screens.mjs settings`; Linux-CI: `ci-sync-scene.mjs` mit neuer Szene, Screenshot `sync-keep-sessions.png` ansehen; PR mit Rulings. |

Vertragsfestlegungen für die Parallelität (T0 schreibt sie als Kommentare in `src/shared/ipc.ts`): `markConnections(delta: ConnectionDelta): void` (T4 liefert, T5 ruft); `ConnectionChangedBar`-Props `{ kind: 'changed' | 'removed'; onReconnect?: () => void; active: boolean }`; `TerminalPanelProps.connectionState?: 'changed' | 'removed'`; `SyncCoordinatorOptions.onApplied`; `VaultSessionManager.save(vault, baseRevision)`, `.revision()`, `.openWithSessionKey(file)`.

---

## 9. Rulings (neu, gehen R-SB-11 und R-SB-14 vor)

- **R-KS-1 Übernahme stört nichts.** Das Übernehmen eines abgeglichenen Vaults schließt nie Sitzungen, Nebenfenster oder Dialoge und setzt nie Tabs, Layout, Workspace oder Editor zurück. `openFresh` bleibt dem Öffnen eines anderen Vaults vorbehalten.
- **R-KS-2 Basisrevision.** Jede Speicherung trägt die Revision des Standes, auf dem sie aufbaut; Main lehnt veraltete Basen mit `core.vaultOutdated` ab und nimmt Speicherungen ohne Basis nicht an. Der Renderer rollt nur zurück, wenn seine Revision unverändert ist.
- **R-KS-3 Automatik übernimmt.** Automatische Läufe laden hoch, holen ab und committen eingehende Änderungen wie manuelle Läufe. Sie erzeugen weiterhin nie einen Code, ersetzen nie eine Keybox, importieren nie, lösen keine Konflikte und vertrauen keinem Zertifikat (B2). Nach dem Speichern läuft der Upload nach 5 s; das Abholen folgt dem Intervall (Standard 5 min, Werte 1/5/15/60/aus) und pausiert bei Zertifikatsproblemen.
- **R-KS-4 Lokale Teile gehen nie verloren.** Toolbar, Workspace-Fenster und `workflows` werden immer zurückgesetzt; Knotenfelder immer; eine Zieländerung (Protokoll, Host, Port, Benutzer, Sprunghost, Domäne, Auth-Methode, Tool/Befehl, Kubeconfig/Kontext/Namespace/Zugangshosts) deaktiviert den Knoten bis zur Freigabe, statt Felder zu verwerfen. Toolbar-Einträge gelöschter Verbindungen werden entfernt und gemeldet.
- **R-KS-5 „Geändert“ für den Hinweis.** Alles außer `name`, `comment`, `tags`, `color`, `icon`, `timeouts`, `argoUrl`, `harborUrl` und Ordnerposition. Gelöscht = Id fehlt oder ist Ordner. Main berechnet den Delta, Renderer und Nebenfenster zeigen ihn nur.
- **R-KS-6 Hinweis statt Zwang.** Betroffene Sitzungen laufen weiter; Marker im Tab, Leiste „Verbindung wurde geändert – neu verbinden“ im Terminal-Panel. Neu verbinden löscht den Marker.
- **R-KS-7 Editor.** Ein schmutziger Editor behält seinen Entwurf (Speichern ersetzt den Knoten), ein sauberer zeigt die neuen Werte; ein gelöschter Knoten schließt den Editor, bei Entwurf mit Hinweis.
- **R-KS-8 Wiederherstellung.** Lokale Teile werden nur aus einer `sync-backup`-Datei im Ordner des Vaults, nur mit dem Sitzungsschlüssel (gleiches Salz) und nur in Lücken zurückgeholt; nie Zieldaten, nie neue Knoten, nie `disabled`.
