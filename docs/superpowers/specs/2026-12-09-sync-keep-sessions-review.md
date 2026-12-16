# Review: Abgleich ohne Sitzungs- und Datenverlust (sync-keep-sessions)

Stand 2026-12-09 · Prüfer (Opus) · Branch `claude/fix/sync-keep-sessions` (HEAD ce70123) gegen `origin/staging` (`git diff origin/staging...HEAD`, 87 Dateien).
Bindend geprüft gegen `2026-12-09-sync-keep-sessions-validation.md` (geht vor) und `…-design.md`; Ledger `.superpowers/sdd/2026-12-09-sync-keep-sessions/progress.md`.

Lokal (Windows): `npm run typecheck` grün, `npx vitest run` grün (247 Dateien / 4174 Tests, 18 Dateien übersprungen, darunter die Linux-only-Integrationstests).
CI (Draft-PR #70): `check (ubuntu-latest)` und `build-linux` **rot** (4 Tests), Windows-Jobs zum Prüfzeitpunkt noch offen. Die neue Szene `sync-keep-sessions-scene.mjs` ist in CI nie gelaufen, weil `build-linux` vorher an Vitest abbricht.

## Urteil

**not ready.** Blocker 1, Major 1, Minor 8.

Die Logik ist dicht: Datenverlust, Freigabe-Sperre, Push-Schutz und Auto-Sync sind korrekt umgesetzt. Ich habe keinen Weg gefunden, auf dem ein Abgleich Tabs, Layout, Toolbar, Startbefehle, Weiterleitungen, Auto-Upload, Schlüsselpfade oder einen Entwurf verliert, und keinen, auf dem eine deaktivierte Verbindung eine Sitzung öffnet.
„not ready“ gilt allein wegen des Blockers B-1: Linux-CI ist rot, und die Szene ist dadurch nie gelaufen. Nach F1 und einer grünen CI mit gelaufener Szene ist der Branch mergefähig. F2 kann im selben Zug oder direkt danach kommen.

---

## 1. Blocker

### B-1 Linux-CI rot, Szene nie ausgeführt

Lokal unter Windows laufen die betroffenen Tests nicht: die `.mjs`-Tests sind `runIf(linux)`, die `local-parts-ipc`-Tests sind pfadabhängig. Deshalb hat das Ledger „grün“ gemeldet.

| Stelle | Fehler in CI | Ursache | Fix |
| --- | --- | --- | --- |
| `scripts/sync-prototype/password-sync.test.mjs:66` | `§core.vaultOutdated` | `a.save(av)` / `b.save({...})` ohne `baseRevision` (B1/R-V-1) | `await a.save(av, a.getSnapshot().revision)`. Für `b`: `const bs = b.getSnapshot(); await b.save({ ...bs.vault, name: … }, bs.revision)`. `av` muss aus demselben Snapshot stammen (gleiches `updatedAt`). |
| `scripts/sync-prototype/vault-integration.test.mjs:43` | `expected undefined to be true` | Die Erwartung stammt aus der alten Regel: Ein Passwortwechsel deaktivierte den Knoten. Nach 5.1/R-KS-4 gehört das Passwort nicht zum Ziel, der Knoten bleibt also freigegeben. Gewollte Verhaltensänderung. | Zeile 43 auf `toBeUndefined()` setzen. Im selben Test zusätzlich eine Host-Änderung auf der rechten Seite ergänzen (z. B. `children[1].host = 'db2.internal'`) und dafür `disabled === true` erwarten, damit der Schutz weiter belegt ist. |
| `src/main/vault/local-parts-ipc.test.ts:38` | `pickFile` mit `'.'` statt `'C:\vaults'` | Feste Windows-Pfade (`:10-11`). Unter POSIX liefert `dirname('C:\\vaults\\main.term')` den Wert `'.'`. | Fixtures plattformneutral bauen: `const DIR = join(tmpdir(), 'vaults'); const VAULT = join(DIR, 'main.term'); const GOOD = join(DIR, 'main.sync-backup-2026-12-09T10-11-12-123Z.term')`, dann `toHaveBeenCalledWith(DIR)`. |
| `src/main/vault/local-parts-ipc.test.ts:113` | `false` statt `true` | `syncBackupName('C:\\v\\my.vault (1).term')`. Der Produktionscode nimmt korrekt das plattformeigene `basename`, nur der Test ist Windows-gebunden. | `syncBackupName(join('v', 'my.vault (1).term'))`. Code unverändert lassen. |

Danach muss in CI die Szene `ci-sync-scene.mjs` → `sync-keep-sessions-scene.mjs` laufen und `sync-keep-sessions.png` angesehen werden. Das ist Ledger-Bedenken „Szenen-Selektoren ungeprüft“ und Abschnitt 6, Welle 3 der Validierung.
Ich habe die Selektoren gegen den Code abgeglichen: `.terminal-tab:not([data-fixed])`, `.tab-name`, `.tab-status-connected`, `.tab-changed[aria-label]`, `.connect-changed` und `select[id$="-sync-interval"]` existieren. Auch die Erwartung „3 Verbindungen geändert“ (web-02, web-03 + db-01) passt zu `count = changed + removed`. Ob die Szene wirklich durchläuft, belegt erst CI.

---

## 2. Major

### M-1 Nach einer manuellen Reparatur bleibt das Abholen aus

- **Stelle:** `src/main/sync-prototype/coordinator.ts:189-201` (`manualSynced`), zusammen mit `#schedulePoll` (`:141-150`).
- **Fehlerszenario:**
  1. Ein Automatik-Lauf endet mit `attention: certificate`. `#finish` → `#schedulePoll` plant korrekt **keinen** Poll (R-V-8).
  2. Der Nutzer vertraut im Dialog dem Zertifikat. Der manuelle Lauf ist erfolgreich, `manualSynced` setzt `phase = 'synced'`, plant den Poll aber nicht neu. `preempt` tut das auch nicht.
  3. Ergebnis: Bis zum nächsten Speichern, Entsperren oder Intervallwechsel holt die App nichts mehr ab. Das kann stundenlang dauern, obwohl die Einstellung „Alle 5 Minuten“ zeigt.

  Dasselbe passiert nach `attention: certificateChanged`.
- **Fix:** Am Ende von `manualSynced` nach `this.#emit()` `this.#schedulePoll()` aufrufen.
- **Test in `coordinator.test.ts`:** Phase `attention/certificate` → kein Poll; `manualSynced(url)` → Poll nach `intervalMinutes·60 000` geplant.

---

## 3. Minor

| Nr | Stelle | Fehlerszenario | Fix |
| --- | --- | --- | --- |
| m-1 | `src/main/sync-prototype/lab-ipc.ts:72-73, 91` | Ledger-Bedenken bestätigt: Das `@deprecated onSynced` wird nicht mehr benutzt (`index.ts` übergibt es nicht). Der Rückfall `(options.onImported ?? options.onSynced)` ließe einen späteren Aufrufer, der `onSynced` setzt, beim Import doch die Schließ-Semantik bekommen. Das `revision ?? 1` ist seit T8 tot. | `onSynced` aus `SyncLabIpcOptions` und dem Aufruf entfernen; `options.onImported?.(reply.vaultChanged)` ohne `?? 1`. Test in `lab-ipc.test.ts` nachziehen. |
| m-2 | `src/shared/sync-status.ts:12` | Ledger-Bedenken bestätigt: `intervalMinutes` ist noch optional, entgegen 5.2 („W2 Pflicht“). Der Koordinator liefert den Wert immer; die Renderer-Fallbacks `?? DEFAULT_SYNC_INTERVAL` verdecken künftige Lücken. | Feld verpflichtend machen und die `SyncStatus`-Fixtures in `src/main/sync-prototype/status-ipc.test.ts` um `intervalMinutes: 5` ergänzen. Kommentar entfernen. |
| m-3 | `src/renderer/src/App.tsx:953, 960` | `toggleDisabled` setzt **jede** wieder aktivierte Verbindung auf `changed`, auch eine, die der Nutzer selbst deaktiviert hatte, mit laufendem Tab. Der Tab zeigt dann fälschlich „Verbindung wurde geändert – neu verbinden“. Umgekehrt bleibt ein `held`-Tab ohne Knopf, wenn die Freigabe über das Feld „Deaktiviert“ im Editor erfolgt (`connection-form.ts:175`). | `markConnections({ changed: [id], … })` nur aufrufen, wenn `terminals.tabs.some(tab => tab.connection.id === id && tab.connectionState === 'held')`. Dieselbe Umwandlung in `saveConnection` nach erfolgreichem Speichern, wenn der gespeicherte Knoten nicht mehr `disabled` ist und ein Tab `held` trägt. |
| m-4 | `src/renderer/src/SecondaryWindow.tsx:57` | Nebenfenster bekommen nur die Sync-Deltas. Eine Freigabe im Hauptfenster erreicht sie nicht, der Tab im Nebenfenster bleibt `held` ohne Knopf. Kein Sicherheitsproblem, weil Main entscheidet. | Hinnehmbar. Optional zieht `pushCurrent` nach, oder App sendet nach der Freigabe `connectionsChanged { applied: { changed: [id], removed: [], held: [] } }`. Als Folgeaufgabe notieren, nicht in F1/F2. |
| m-5 | `src/renderer/src/terminal-tabs.ts:143` | „Neu verbinden“ über `DisconnectedBar` an einem `held`-Tab setzt `status: connecting` und löscht dabei den Marker. Main lehnt danach mit `core.connectionDisabled` ab (die Sperre hält), aber der Tab verliert den Hinweis „Freigabe nötig“. | Hinnehmbar, weil die Fehlerkarte den Grund nennt. Optional den Zustand `held` beim Wechsel auf `connecting` behalten und nur `changed`/`removed` löschen. Folgeaufgabe. |
| m-6 | `src/shared/locales/{de-DE,en-US}/syncLab.json:60` (`manualNotice`, angezeigt in `SyncLabDialog.tsx:329`) | „Der Abgleich startet bewusst per Klick.“ stimmt nicht mehr: Die Automatik übernimmt jetzt selbst. Der Dialog widerspricht damit Handbuch und Einstellungs-Hinweis. | de: „Vor jeder Übernahme wird eine verschlüsselte Sicherung erstellt. Ändert sich das Ziel einer Verbindung, bleibt sie bis zur Freigabe deaktiviert; offene Sitzungen laufen weiter.“ en: „An encrypted backup is created before every apply. A connection whose target changed stays disabled until released; open sessions keep running.“ |
| m-7 | `src/renderer/src/sync-badge.css:6` | Beim Entfernen des toten `incoming`-Selektors ist `.sync-badge.sync-badge[data-phase='offline']` entstanden: doppelte Klasse mit erhöhter Spezifität, vermutlich ein Ersetzungsrest. | `.sync-badge[data-phase='offline'] .sync-badge-dot`. |
| m-8 | `src/renderer/src/hooks/usePersistVault.ts:43-46` | `result.revision === undefined` ist seit T8 (Pflichtfeld) tot. Fiele die Revision wieder weg, überschriebe ein spätes Ergebnis einen übernommenen Stand (K15). | Bedingung auf `result.revision > deps.revision()` reduzieren, `setRevision` ohne `if`. |

**Beobachtung ohne Fix in diesem Branch (R-V-5):**
`vault-merge.ts:188` speichert die eigene KI-Einstellung lokal, `materializeVault` setzt sie bei abweichendem Guard wieder ein (K6, korrekt). Speichert der Nutzer danach eine beliebige andere Änderung, geht vermutlich die eigene `ai` als lokale Änderung in die nächste Version und überschreibt dann die KI-Änderung des anderen Geräts. Vor dem Branch wäre an dieser Stelle die Löschung von `ai` verteilt worden; die Lage ist also nicht schlechter. Gehört zur ausstehenden Freigabe-UI für `ai` und sollte mit einem Zwei-Geräte-Test verifiziert werden. Folgeaufgabe.

---

## 4. Schwerpunkte im Einzelnen (Belege)

### 4.1 Datenverlust: keine Lücke gefunden

- **Lokale Teile:** Alle Teile kommen aus `splitVaultForSync(lease.snapshot.vault)` (`vault-sync.ts:273`), also aus dem aktuellen lokalen Stand und nicht aus einem alten Zustand.
  - `materializeVault` setzt immer wieder ein: `toolbar` (ohne Einträge gelöschter Verbindungen, gezählt), `workspace.windows` (beschnitten, B3), Knotenfelder, `keyPath`/`passphrase`/`kubeconfigPath`/`clipboard` und `ai` (K6).
  - Die Knotenfelder sind `workingDirectory`, `autoUpload`, `login`, `forwards` und `containers`. Sie kommen auch bei geändertem Ziel zurück (`vault-merge.ts:255-276`).
  - K4 ist umgesetzt (`delete node.disabled`). Damit gibt es keinen Leer-Commit und keine Sicherungsflut.
- **Tabs, Layout, Nebenfenster:** Die Tabs bleiben offen. `onCommitted` → `createVaultPush` (`local-parts-ipc.ts:76-91`) schließt nichts. `importedVaultChanged` (`index.ts:474`) wird nur bei `importVault` aufgerufen (K8, `lab-ipc.ts:91`). Im Renderer tauscht `adoptVault` (`App.tsx:738-757`) den Vault aus, ohne `openFresh`, `reset` oder `retainConnections`.
- **Kein Überschreiben mit altem Stand:**
  - `save` prüft vor jedem `await` Revision, `updatedAt`, `saving` und `syncing` (`session.ts:145`). `nextStamp` steigt streng monoton.
  - `commit` setzt `!saving` voraus (`assertCurrent`). Ein Speichern zwischen Lease und Commit macht den Lauf `changed` und führt zu einem neuen Versuch.
  - Wartende Wege wie `saveWorkspace` (`App.tsx:628`) und `commitImport` nach `takePasswords` werden über `updatedAt` abgelehnt.
  - K15 und der Rollback nur bei gleicher Revision sind umgesetzt (`usePersistVault.ts:43, 51`).
  - Das Rückfallnetz `onOutdated` → `pushCurrent(EMPTY_DELTA)` ist verdrahtet (`ipc.ts:278-281`, `index.ts:503`).
- **Editor:** Ist der Entwurf geändert, bleibt er und es kommt ein Hinweis. Ein unveränderter Editor wird neu gemountet. Ist der Knoten gelöscht, schließt der Editor mit Hinweis (R-V-6). Nebenfenster speichern nie.
- **Wiederherstellung:** Die Reihenfolge entspricht K17 (`local-parts-ipc.ts:41-58`): `getSnapshot` → `merge` → `saveCurrent`, ohne `await` dazwischen. `mergeLocalParts` füllt nur Lücken, übernimmt nie `disabled`, nie Zieldaten und nie neue Knoten, und überspringt Knoten mit anderem Ziel (K7).

### 4.2 Sicherheit: bestätigt

- **Main-Sperre für deaktivierte Verbindungen (T9):**
  - SSH in `prepare` und `connect` (`ssh/session.ts:218, 264`); das deckt Reconnect, Workspace-Wiederherstellung, Container-Terminals und Kube-Terminals ab.
  - SFTP `open` (`sftp-session.ts:85`), RDP `rdpTarget` (`rdp/target.ts:8`), Container `sshConnection` (`discovery.ts:196`).
  - Sprunghost (`jump.ts:28`), Kube-Zugangshosts (`kubernetes/access.ts:96`), Cluster (`kubernetes/session.ts:576…`).
  - Toolbar-Befehle, dynamische Anzeigen und `syncStart` laufen nur in bereits offenen Sitzungen zum alten, freigegebenen Ziel und nutzen nur lokale Daten.
  - Der Verbindungstest arbeitet mit Formularwerten per Klick. Keine Umgehung gefunden.
- **Push-Schutz (B5):**
  - `pushCurrent` sendet nichts, solange gesperrt, und nichts bei anderem Vault oder Pfad. Gesendet wird immer `current`.
  - Nebenfenster bekommen nur `{ applied }`.
  - Kein `autoLock.touch`, kein `announce`, kein `protectWindows` (K10).
  - `restoreLocalParts`, `syncSetInterval` und `saveCurrentVault` sind nur aus dem Hauptfenster erreichbar (`requireMain`).
- **Sicherung:**
  - `realpath` von Datei und Ordner, Vergleich über `recentKey(dirname)`, Namensmuster mit escapetem Vault-Namen (K18); Junction oder Symlink nach außen → `backupNotAllowed`.
  - Gleiches Salz; ein GCM-Fehler wird zu `backupOtherKey`; die Vault-Id wird geprüft; die Schlüsselkopie wird genullt (`session.ts:248-258`).
- **Secrets:** Keine Secrets in Logs oder Fehlern. Die kubeconfig verlässt den Main nicht: `connectionTarget` liest sie nur zum Hashen, nichts davon geht über IPC.

### 4.3 Auto-Sync: korrekt bis auf M-1

- **Keine Schleife:** Ein Commit ruft kein `onSaved`, `adoptVault` speichert nicht, `onOutdated` speichert nicht, und nach K4 gibt es keinen Leer-Commit. Die Wiederherstellung speichert einmal → ein Upload.
- **Timer:**
  - `SAVE_DEBOUNCE_MS = 5000`.
  - Der Poll plant sich zuerst selbst neu (K2) und wird von `preempt` nicht gelöscht.
  - Gelöscht wird er von `locked`, `vaultSwitched`, `unlink` und `setBeta(false)` (alle über `#cancel`), bei Intervall 0 und bei Zertifikatsproblemen (R-V-8).
- **Nie automatisch:** Code, Import, `keepLocal`, Rotation, `removeForeign` und Pin. Belegt durch `vault-sync.ts:266` (`ensure(!automatic || …)`), `lab-host.ts:426` (nur `recoveryCode` → `syncInteractive`) und die Kopfzeile des Koordinators.

### 4.4 Umsetzer-Bedenken aus dem Ledger

| Bedenken | Bewertung |
| --- | --- |
| `onSynced`-Alias in `lab-ipc.ts` unbenutzt | Bestätigt → m-1 (F2). |
| `intervalMinutes` optional | Bestätigt → m-2 (F2). |
| `createVaultPush` in `local-parts-ipc.ts` (Dateibesitz) | ACCEPTED. Die Funktion ist rein, über Abhängigkeiten injiziert und getestet (`local-parts-ipc.test.ts`); `index.ts` verdrahtet nur. Ein Umzug in eine eigene Datei `vault-push.ts` ist optional. |
| `rdp.clipboard` nur `false → true` wiederherstellbar | ACCEPTED. Seit diesem Branch stellt der Sync `clipboard` immer aus der Bindung wieder her. Verloren ging es nur in Läufen vor 0.38; ein bewusstes `false` lässt sich von einem verlorenen nicht unterscheiden. |
| Szenen-Selektoren ungeprüft | Teil von B-1. Die Selektoren existieren im Code, der Lauf in CI steht aus. |
| `connectionState` nur an `TerminalPanel` (RDP/SFTP: nur Marker) | ACCEPTED. Die Main-Sperre gilt für alle Protokolle. |
| en-US `restore.button` ohne Leerzeichen vor der Ellipse | ACCEPTED (Katalogregel). |
| `migration-backup.test.ts` nachgezogen | In Ordnung. |
| Toten Selektor in `sync-badge.css` entfernt | In Ordnung, aber dabei m-7 entstanden. |

### 4.5 i18n, Design, Doku

- **i18n:** Alle neuen Keys sind in de-DE und en-US angelegt und entsprechen 5.5 wörtlich. Die Keys kommen nur über `sync-keep-keys.ts` (Literal-Map). Zahlen laufen über `formatNumber`. Der Katalogtest ist grün.
- **Design:** Die Leiste und der Marker nutzen nur Tokens (`--color-warn*`, `--size-dot`, `--space-*`, `--radius-md`) und haben keine Bewegung. `min-width: 180px` spiegelt `.connect-closed-text`, und der Design-Token-Test ist grün.
- **Doku:** Handbuch und Manual entsprechen der UI: Intervall-Label und -Optionen, Leistentexte, Freigabe-Pflicht, Sicherungsmuster, kein Aufräumen (R-V-7). Einzige Abweichung ist der Dialogtext `manualNotice` → m-6.

---

## 5. Fix-Tasks (getrennte Dateien)

| Task | Dateien (exklusiv) | Inhalt |
| --- | --- | --- |
| **F1 CI grün und Szene** | `scripts/sync-prototype/password-sync.test.mjs`, `scripts/sync-prototype/vault-integration.test.mjs`, `src/main/vault/local-parts-ipc.test.ts`, bei Bedarf `.claude/skills/run-app/sync-keep-sessions-scene.mjs` | B-1. Danach den CI-Lauf auf PR #70 abwarten: `check (ubuntu-latest)` und `build-linux` grün, die Szene ist gelaufen, `sync-keep-sessions.png` ist angesehen. Weitere Folgefehler in den Linux-only-Tests gehören ebenfalls zu F1. |
| **F2 Code-Minors und Poll** | `src/main/sync-prototype/coordinator.ts` + `coordinator.test.ts`, `src/main/sync-prototype/lab-ipc.ts` + `lab-ipc.test.ts`, `src/shared/sync-status.ts`, `src/main/sync-prototype/status-ipc.test.ts`, `src/renderer/src/App.tsx`, `src/renderer/src/hooks/usePersistVault.ts`, `src/renderer/src/sync-badge.css`, `src/shared/locales/{de-DE,en-US}/syncLab.json` | M-1, m-1, m-2, m-3, m-6, m-7, m-8. `npm run typecheck` und `npx vitest run` müssen grün sein. |

m-4, m-5 und die KI-Beobachtung sind Folgeaufgaben außerhalb dieses Branches.
