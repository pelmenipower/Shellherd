# Review: Ansicht samt Verbindungen schließen, Nachfrage abschaltbar (0.44.0)

Branch `claude/feature/close-view-and-confirm`, Diff `a6890b1..HEAD` (70581fe).
Maßstab: Spec `2026-12-17-close-view-and-confirm-design.md`, bindender Anhang `…-validation.md`, `CLAUDE.md`, `docs/design-system.md`.
Eigene Prüfung: `npm run typecheck` grün; `npx vitest run` für `terminal-views.test.ts`, `src/shared/locales`, `version.test.ts` und `design-tokens.test.ts` grün (109 Tests). Die Volllauf-Zahl (4669) stammt aus T6. Beide Screenshots habe ich angesehen.

**Urteil: ready.** 0 Critical, 0 Important, 4 Minor. Die Fix-Welle ist optional, siehe unten.

---

## 1. Sicherheit

| Punkt | Befund |
|---|---|
| Main, Preload, IPC, Vault-Schema | Im Diff unverändert (`git diff --stat`: kein `src/main`, kein `src/preload`, kein `shared/vault`). Damit ist E7 erfüllt. |
| Bestätigungspfad | Der Weg ist `requestCloseView` → eigener `ConfirmDialog` → `applyCloseView`. `applyCloseView` prüft `lockedRef` und ob die Ansicht noch existiert (`App.tsx:684-693`). Sitzungen enden nur über `terminals.close`, also beim Unmount wie beim einzelnen Tab. Es gibt keinen neuen Exec-Pfad. |
| „Nur lesen“ im Main, Secrets, kubeconfig | Nicht berührt. |
| Nebenfenster (R3) | `SecondaryWindow.tsx` ist unverändert und übergibt `onCloseViewWithTabs` nicht. Den Eintrag gibt es nur bei gesetzter Prop (`SplitTerminalArea.tsx:534-535`). |

## 2. Vertragstreue und Datenverlust

- **Welche Tabs `applyCloseView` schließt.** Es sind genau die Tabs aus `viewTabIds(viewsState, viewId)`, also alle Bereiche der Ansicht im Hauptfenster. Die IDs werden erst beim Bestätigen ermittelt (E3). Tabs anderer Ansichten bleiben unberührt, ebenso Tabs von Nebenfenstern. Das belegen der Test (c) und der eigene `viewsState` des Hauptfensters.
- **Tab-Arten.** SSH-, lokale, RDP-, Datei-, Container-, Cluster- und Pod-Popout-Tabs laufen über denselben `terminals.close` wie das × am Tab. Es gibt keinen Sonderweg. Ungespeicherte Puffer in Tabs hat die App nicht (kein Dirty-Guard in Tab-Komponenten). Das Schließen hat damit dieselbe Datenverlust-Fläche wie das einzelne ×.
- **Willkommens-Tab.** Er wird mitgeschlossen, aber nicht gezählt (`isRunning` ist `false`, Status `closed`). Ein neuer Willkommens-Tab wird nicht geöffnet. Die einzige Ansicht bleibt per `removeView` leer und behält ihren Namen (`terminal-views.ts:168-174`).
- **Auswahl (B3).** Bei einer aktiven Ansicht übersteuert `select(activeTabOf(activeView(next)))` die Wahl des Reducers. Bei einer nicht aktiven Ansicht (Rechtsklick auf eine fremde Ansicht) liegt der ausgewählte Tab nach der Invariante von `useViewControls` in der aktiven Ansicht und wird nicht geschlossen. Der Reducer behält dann `activeTabId`, und es springt nichts.
- **Batching.** `terminalLayout.removeView` (setState) und die `close`-Dispatches fallen in denselben React-Batch. `syncViews` sieht also nie Tabs ohne Ansicht, die es der aktiven Ansicht als `extra` zuschlagen könnte.
- **Genau eine Nachfrage.** Ein einziger `setPendingSshAction`. Der alte Dialog ist per `type !== 'closeView'` ausgeschlossen (B1). Die Szene prüft `dialog[open]` auf genau 1.
- **Einstellung aus.** `requestCloseView` schließt sofort. Die Szene prüft das für Ansicht und Tab (Schritt 9).
- **Workspace geändert.** Wird bei jedem Render aus `liveViews()` berechnet. Dafür ist kein Code nötig (K6), und eine Dirty-Nachfrage gibt es nicht (E4).
- **Einstellung.** Sie ist ohne neue Überschrift nach Verbindungen umgezogen und steht dort an erster Stelle. Keys und Feld sind unverändert. Der Screenshot `settings-close-confirm.png` zeigt das korrekt.
- **Texte.** Alle i18n-Werte stimmen wörtlich mit Anhang 3 überein. Doku und CHANGELOG entsprechen T6 (je 3 Punkte, Parität). Die Version ist 0.44.0.
- **Design.** Kein CSS und keine Inline-Styles. Der Dialog nutzt den vorhandenen `ConfirmDialog` mit rotem Knopf. Der Screenshot `close-view-confirm.png` zeigt Titel, „3 aktive Verbindungen werden beendet. …“, „Abbrechen“ und „Verbindungen beenden“.

## 3. Befunde

### Critical
Keine.

### Important
Keine.

### Minor

**M1: `tree-actions` Schritt 6 prüft die Fokusrückgabe, bevor sie stattfinden kann (Szenen-Timing, nicht dieser Branch).**
- Ort: `.claude/skills/run-app/screens.mjs:2178-2180`.
- Ursache: `VaultTree.closeMenu` gibt den Fokus erst in einem `requestAnimationFrame` zurück (`src/renderer/src/components/VaultTree.tsx:85-93`). Die Szene wartet nur, bis `.context-menu` verschwunden ist. Das passiert schon beim React-Commit, also vor dem rAF. Danach liest sie `document.activeElement` ein einziges Mal. Ist der Frame noch nicht gelaufen, steht der Fokus auf `body`, und der Schritt scheitert. Unter Last und bei einem verdeckten oder Hintergrundfenster drosselt Chromium den rAF zusätzlich, daher 2 von 3 Läufen.
- Einfluss des Branches: keiner. `ContextMenu.tsx`, `VaultTree.tsx` und `kube-menu-trigger.ts` sind im Diff unverändert (zuletzt geändert vor `a6890b1`). Die Änderungen in `App.tsx` rendern nur bei `pendingSshAction.type === 'closeView'` etwas. `SplitTerminalArea.tsx` bekommt nur einen weiteren Menüeintrag im Ansichtsmenü, das kein Fokus-Handling hat. `swallowContextMenu` und `isKeyboardContextMenu` sind unberührt und greifen weiter. Das belegt der Teil der Prüfung, der vorher läuft: „Menü nach Loslassen der Taste“ ist in allen Läufen grün.
- Fix: Die Momentaufnahme durch ein Warten ersetzen.
  ```js
  try { await waitFor(`Fokus nach Esc (${chord})`, `document.activeElement === ${nodeButton('web-01')}`, { timeout: 2000 }); }
  catch { fail(`Schritt 6: Fokus nach Esc (${chord})`, 'Namensknopf von web-01', await evaluate(`document.activeElement?.className + ' ' + (document.activeElement?.title ?? '')`)); }
  ```
  Kein Produktcode. Erst wenn das bei sichtbarem Fenster weiter scheitert, gehört ein Produkt-Fix in einen eigenen Bugfix. Dann wird `requestAnimationFrame` in `VaultTree.closeMenu` durch `setTimeout(…, 0)` ersetzt. Das ist hier ausdrücklich nicht Teil der Fix-Welle.

**M2: Die Abnahme-Szene prüft nicht, welche Ansicht danach aktiv ist (Abnahme 2, B3).**
- Ort: `.claude/skills/run-app/screens.mjs:2487-2489`.
- Szenario: Eine Regression, bei der nach dem Bestätigen eine dritte Ansicht aktiv wird (die globale Nachbarwahl des Reducers, B3), bliebe grün. Für `applyCloseView` gibt es keinen Unit-Test, weil `App.tsx` keinen Test hat. Die Szene ist der einzige automatische Beleg.
- Fix: Vor dem Rechtsklick in Schritt 6 den Namen der linken Nachbaransicht merken: `[...document.querySelectorAll('.view-tab')]`, das Element vor `.view-tab.is-active`, davon der Text ohne Zähler. Nach „Ansicht weg“ dann `waitFor('linke Nachbarin aktiv', …)` auf `.view-tab.is-active` mit diesem Namen. Dafür in Schritt 5 einmal `openView(1)` vor `openView(3)` ausführen, damit die Nachbarin nicht die erste Ansicht sein muss. Alternativ genügt die Prüfung gegen die Nachbarin, die schon da ist.

**M3: Die Zahl im Dialog kann während der Nachfrage auf 0 fallen.**
- Ort: `src/renderer/src/App.tsx:1198` (`count: runningInView(...)` wird bei jedem Render neu berechnet, E3).
- Szenario: Der Dialog ist offen, und der Server trennt alle drei Sitzungen, etwa durch Idle-Timeout oder Neustart. Dann steht da „0 aktive Verbindungen werden beendet. …“. Das ist harmlos, denn Bestätigen schließt nur noch getrennte Tabs, und Abbrechen bleibt möglich. Es ist aber ein irritierender Text.
- Fix (optional): Den Dialog schließen, sobald die Zahl 0 ist, ohne selbst zu schließen. Der Nutzer entscheidet dann erneut ohne Nachfrage. Oder den Fall akzeptieren. Für 0.44 empfehle ich **ACCEPTED**, weil E3 die Neuberechnung bewusst so festlegt.

**M4: Nach Bestätigen oder Abbrechen liegt der Fokus auf `body`.**
- Ort: `src/renderer/src/App.tsx:1196-1201` zusammen mit `SplitTerminalArea.tsx:136` (`closeViewMenu` ohne Fokusrückgabe).
- Szenario: Ein Tastaturnutzer öffnet das Ansichtsmenü per Menütaste auf einem Ansichts-Tab und wählt den Eintrag. Nach dem Dialog muss er sich neu orientieren. Native `<dialog>` geben den Fokus an das auslösende Element zurück, das hier der schon entfernte Menüeintrag ist.
- Einordnung: Das Muster gibt es schon, auch beim Ansichtsmenü ohne Dialog (Umbenennen, Ansicht schließen) und bei „Tab schließen“ aus dem Tab-Menü. Es ist keine Regression. **ACCEPTED** für 0.44. Ein späterer Fix gehört in ein eigenes Thema: das Ansichtsmenü bekommt eine Fokusrückgabe wie `VaultTree.closeMenu`.

## 4. Einordnung der T6-Auffälligkeiten

**(1) `tree-actions` „Fokus nach Esc (ContextMenu)“:** Das ist Szenen-Timing und kein Produktfehler dieses Branches (Begründung und Fix in M1). Die Lösung aus 0.39 (`swallowContextMenu`/`isKeyboardContextMenu`) ist intakt. Sie betrifft das Wiederöffnen beziehungsweise Ersetzen des Menüs, nicht die Fokusrückgabe nach Esc.

**(2) `host-keys` vor `workspaces`/`tree-actions`:** Nicht durch diesen Branch verursacht. Der Block `host-keys` (`screens.mjs:1653-1706`), `src/main/ssh/known-hosts.ts` und die Fixtures sind im Diff unverändert. Die Vermutung „widerrufener Host-Key des Demo-Servers“ widerlegt der Code:
- Widerrufen wird nur per Fingerprint (`known-hosts.ts:100`).
- Die Fixture widerruft einen synthetischen RSA-Schlüssel (`import-fixtures.mjs:133`). Der kann nicht der Schlüssel des Demo-Servers sein.

Wahrscheinlicher ist eine Schwäche der Szene:
- Die Vorbedingung prüft nur, ob **irgendein** bestätigter Eintrag existiert: `some(h => h.origin === 'confirmed')` (`screens.mjs:1656`). Ob `127.0.0.1:2222` bestätigt ist, prüft sie nicht.
- Ist ein anderer Host bestätigt, der Demo-Server aber nicht, importiert der Block den falschen Ed25519-Schlüssel für `[127.0.0.1]:2222` (`import-fixtures.mjs:132`, Pfad „5 neu“).
- Bis zum Aufräumen im `finally` scheitert dann jede web-01-Verbindung mit `ssh.hostKeyChanged` (`known-hosts.ts:110-111`).
- Scheitert dieses Aufräumen still, bleibt der Fehler für alle Folgeblöcke bestehen. `cleanup` ist nicht durch try/catch geschützt, und es gibt keine Prüfung danach.

Das ist ein eigenes Thema (run-app-Härtung) und gehört nicht in diese Fix-Welle. Zum Diagnostizieren:
- `knownHostsList()` vor und nach `host-keys` ausgeben.
- Im scheiternden Folgeschritt die Fehlermeldung des web-01-Tabs ausgeben.

Mögliche Fixes:
- Die Vorbedingung auf `h.origin === 'confirmed' && h.host === '127.0.0.1' && h.port === 2222` verengen.
- Am Ende von `host-keys` prüfen, dass keine `imported`- und `revoked`-Einträge mehr da sind.

## 5. Fix-Welle (optional, vor dem Merge empfohlen nur F1)

| Welle | Task | Datei (exklusiv) | Inhalt |
|---|---|---|---|
| F | **F1** | `.claude/skills/run-app/screens.mjs` | M1: In `tree-actions` Schritt 6 `waitFor` statt Momentaufnahme. M2: Prüfung „linke Nachbarin aktiv“ in `close-view`. |

- Keine zweite Datei, weil M3 und M4 ACCEPTED sind und nichts an `App.tsx` geändert wird.
- Danach prüfen:
  - `npm run typecheck` und `npx vitest run` grün. Sie sind von F1 nicht betroffen, laufen aber trotzdem.
  - run-app `tree-actions` 3 Läufe hintereinander grün.
  - run-app `close-view` grün, 0 CSP.

## Nachprüfung

Fix-Commit `b8020ec` (HEAD), nur `.claude/skills/run-app/screens.mjs` (+7/−2). Kein Produktcode, kein `src/`. Damit entfällt eine erneute Sicherheitsprüfung, und `typecheck`/`vitest` sind nicht berührt. Gemeldeter Stand: `tree-actions` 3× grün, `close-view` grün, 0 CSP.

| Befund | Status | Beleg |
|---|---|---|
| M1 | **ADDRESSED** | `screens.mjs:2179-2181`: Die Momentaufnahme ist durch `waitFor(… document.activeElement === nodeButton('web-01'), { timeout: 2000 })` ersetzt, der Fehlerfall ruft weiter `fail` mit dem beobachteten Element auf. Das entspricht wörtlich dem Fix aus M1. Kein Produkt-Fix an `VaultTree.closeMenu`, wie vorgegeben. |
| M2 | **ADDRESSED** (mit vertretbarer Abweichung) | `screens.mjs:2478-2480` merkt vor dem Rechtsklick die `data-view-id` der linken Nachbarin und bricht ab, wenn es keine gibt (`fail` wirft). `screens.mjs:2493` wartet nach „Ansicht weg“, bis genau diese ID `.is-active` trägt. `data-view-id` sitzt auf jedem `.view-tab` (`SplitTerminalArea.tsx:385`). Die ID ist stabiler als der Name ohne Zähler. Das zusätzliche `openView(1)` aus dem Vorschlag fehlt. Das deckt die im Review genannte Alternative („Prüfung gegen die Nachbarin, die schon da ist“) ab. Die Begründung des Umsetzers, dass sonst ein Tab bliebe und `Tabs weg` (`count(...) === 0`) brechen würde, trifft zu. Erwartung und Produkt passen zusammen: `removeView` wählt `views[max(0, index-1)]` (`terminal-views.ts:173`). |
| M3 | **ACCEPTED** | Wie im Review empfohlen (E3), unverändert. |
| M4 | **ACCEPTED** | Wie im Review eingeordnet (bestehendes Muster), unverändert. |

**Neue Fehler im Fix-Diff:** keine. Ein Hinweis ohne Handlungsbedarf: Weil `.view-add` die neue Ansicht hinten anfügt, ist die geschlossene Ansicht immer die letzte. Die Szene unterscheidet also „linke statt rechte Nachbarin“ nicht, wohl aber den B3-Fall „dritte Ansicht aktiv“, um den es in M2 ging.

**Urteil: ready.** 0 Critical, 0 Important, 0 offene Minor (M1, M2 ADDRESSED; M3, M4 ACCEPTED), 0 neue Befunde.
