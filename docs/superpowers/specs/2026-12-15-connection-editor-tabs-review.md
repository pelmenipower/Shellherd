# Review: Verbindungseditor in Tabs, Löschen ohne Aufklappen (0.40.0)

Geprüft: `git diff 85f966c HEAD` auf `claude/feature/connection-editor-tabs` @ `06ee751` (7 Commits, 32 Dateien).
Maßstab: `2026-12-15-connection-editor-tabs-design.md`, bindend `2026-12-15-connection-editor-tabs-validation.md`, `CLAUDE.md`, `docs/design-system.md`.

**Urteil: ready** – 0 Critical, 0 Important, 3 Minor. Die Minor-Befunde blockieren den Merge nicht; die Fix-Welle unten ist optional.

Eigene Läufe: `npm run typecheck` grün. `npx vitest run` für `editor-tabs.test.ts`, `ConnectionForm.test.ts`, `FolderEditor.test.ts`, `ClusterOptionsForm.test.ts`, `src/shared/locales` und `design-tokens.test.ts`: 6 Dateien, 118 Tests grün. Laut Auftrag ist die volle Suite grün. Die 4 Zeit-Tests flaken nur unter Volllast, sie gehören nicht zum Diff. Gesichtet: `editor-tabs.png`, `editor-tabs-error.png`, `cluster-links-form.png`, `kube-direct-form.png`, `forwards-form.png`.

---

## 1. Sicherheit (zuerst geprüft)

| Prüfpunkt | Ergebnis | Beleg |
|---|---|---|
| Main, IPC, Preload, Schema | unverändert | Diff-Stat: nur `src/renderer`, `src/shared/locales`, Doku, run-app |
| Bestätigungspfad Löschen | unverändert, nur über `DeleteNodeDialog` | `ConnectionForm.tsx:308,318`, `FolderEditor.tsx:54,62` – der Knopf setzt nur `confirmDelete` |
| „Nur lesen“ / Produktion | gleicher Handler, nur verschoben | `ClusterOptionsForm.tsx:36-41` = alter Block `ClusterForm.tsx` |
| Exec ohne Klick | nein: `execConsent` bleibt in `ClusterForm` als Checkbox, ein Tabwechsel setzt nichts | `ClusterForm.tsx:189` |
| kubeconfig verlässt den Main nicht | unverändert, kein neuer Pfad | – |
| Secrets | Passwort/Passphrase weiter `type=password` + `visibleSecret`, jetzt im verborgenen Panel statt im `<details>`; run-app nutzt nur synthetische Werte und `.test`-Hosts | `ConnectionForm.tsx:378-381`, `screens.mjs:780-784` |

Keine Befunde.

## 2. Zusammenspiel und Spec-Abdeckung

- **Vertrag §3.1:** `editor-tabs.ts` entspricht ihm exakt. Das betrifft die Signaturen, `FIELD_TABS` mit 38 Keys und den Laufzeitabgleich im Test, außerdem `errorTab`, `focusTargetId` und das Gedächtnis (`creating` schreibt `'connection'`, der Rückfall schreibt nicht). Keine i18n-Imports (B3).
- **§3.2 Feldzuordnung:** stimmt für alle Protokolle. Der Sprunghost steht im Tab „Verbindung“ (B1/E1), die Startbefehle in „Sitzung“. „Allgemein“ hat die Reihenfolge Symbol/Farbe → Zielordner → Kommentar (`${p}-comment`, K7) → Tags.
- **§3.3 ARIA/Tastatur:**
  - Jeder Tab ist `type="button"` (B2), mit roving `tabIndex`, `aria-controls`/`aria-labelledby` paarweise.
  - `onTabKeyDown` ist wie im `TreeActionsDialog` gebaut.
  - Alle Panels sind gerendert. `[hidden]{display:none !important}` (`styles.css:8`) überstimmt `display:flex`.
- **§3.4 Fehler → Tab → Fokus:**
  - `showFieldError` (`ConnectionForm.tsx:186-189`) setzt Tab und Fokus im selben Batch, der Effekt fokussiert nach dem Commit.
  - Gleiches Verhalten in `submit` und `runTest` (K3). `clusterProblem` schaltet nur auf `connection` (K2).
  - Alle Fokusziele existieren: `${p}-icon` am ersten Symbolknopf mit eigener Meldung (B6), `${p}-add-host` (`ClusterForm.tsx:119`), `${p}-kubeconfigPath/Text`, `-forward-<id>-listenPort`. `getElementById` funktioniert mit den `useId`-Doppelpunkten.
  - `detailsRef` und `requestAnimationFrame` sind entfernt (K4).
- **§3.5 ClusterOptionsForm:** Reihenfolge und Markup wie festgelegt. `LINK_FIELDS` ist umgezogen, der Kommentar in `ClusterForm` ist wörtlich übernommen. Der Probe-State bleibt im immer gerenderten Panel erhalten (Abnahme 5).
- **§3.6 CSS:** nur Tokens. Die alten `.editor-details`-, `summary`- und `.editor-management`-Regeln sind gelöscht. Keine Bewegung. Das Motion-Gate und die Zustands-Tabelle in `design-system.md` sind ergänzt.
- **§3.7 FolderEditor:** „Löschen…“ ist erstes Kind der Leiste und immer sichtbar. Kein `<details>`, keine Tabs.
- **§4 i18n:** Keys, Werte und Löschungen wörtlich. U+2026 wird verwendet. `app:settings.timeouts.hint` ist angepasst.
- **§5 Tests:** T1–T4 vorhanden und inhaltlich vollständig. Eine Schwachstelle steht in M1.
- **§6 Doku/Version/run-app:**
  - Version 0.40.0 mit Lockfile. Beide CHANGELOGs wörtlich.
  - Handbuch und Manual an allen Stellen aus §6.4.
  - SKILL.md: Blockliste, Shots, `:231`, Hinweis bei `kube-links` und Absatz `editor-tabs`.
  - Die Abschluss-grep-Prüfung (§6.4) ergibt 0 Treffer, auch in `src/`.
  - Alle Zeilen der Tabelle §6.2 sind umgesetzt. Der neue Block `editor-tabs` deckt die Schritte 1–8 ab.
- **Andere run-app-Szenen:** `remote-`, `sync-`, `sync-beta-`, `ci-sync-scene` und `release-screens` nutzen den Verbindungseditor nicht. Neue Einträge (`demo-setup.mjs:32-48`, `screens.mjs:2008-2019`, `:2158`) starten auf „Verbindung“. Den Zielordner liest die Szene per `eval`, das wirkt auch auf verborgene Felder (E7).

### `sync-keep-sessions-scene.mjs` (nur unter Linux, nicht ausgeführt, auf Plausibilität gelesen)

Plausibel. Die Begründung:
- `editorTab(side, label)` (`:198-201`) nutzt nur API, die die Szene schon verwendet (`side.click` mit `:text-is`, `side.waitFor(label, expr)`).
- `openEditor` wählt danach „Verbindung“ (`:208`). Damit liegen `-username` (web-02) und `-password` (web-03) sichtbar.
- Vor `labelled(B, 'Kommentar', …)` steht `editorTab(B, 'Allgemein')` (`:296`). `labelled` findet das Feld über `label.control` bzw. das umschlossene `textarea`.
- db-01 wird über `.editor-action-bar .danger-button` gelöscht (`:305-306`). Der Knopf ist unabhängig vom Tab sichtbar.
- Mögliches Rennen: Nach dem Speichern von web-01 (Tab Allgemein) kann `openEditor(B,'web-03')` im Moment des Klicks noch den alten Editor treffen. Das ist unschädlich: Der Klick schreibt „Verbindung“ ins Gedächtnis, der neue Editor startet dann ebenfalls dort. Andernfalls trifft der Klick schon den neuen Editor.

## 3. Befunde

### Critical

keine

### Important

keine

### Minor

| # | Datei:Zeile | Fehlerszenario | Fix |
|---|---|---|---|
| M1 | `src/renderer/src/components/ConnectionForm.test.ts:54-56` | Die Schleife über `matchAll(/id="([^"]*-tab-(\w+))"[^>]*aria-controls=…/)` prüft nur, wenn es Treffer gibt. Stellt eine spätere Änderung die Attributreihenfolge um (z. B. `aria-controls` vor `id`), findet die Regex nichts und der Test bleibt ohne Prüfung grün. Die Paarung `aria-controls`/`aria-labelledby` ist dann ungeprüft. | Treffer erst sammeln: `const pairs = [...html.matchAll(…)]; expect(pairs).toHaveLength(4);`, dann die bestehende Schleife über `pairs`. |
| M2 | `.claude/skills/run-app/screens.mjs:1136-1145` (Block `editor-tabs`, Schritt 3) | Abnahme 4 nennt „ungültige Weiterleitung beim Speichern: Editor springt in den richtigen Tab und fokussiert das Feld“. Zur Laufzeit wird nur der Sprung nach „Sitzung“ (Keepalive) geprüft. Der Fokus auf `-forward-<id>-listenPort` ist nur über `focusTargetId` im Unit-Test abgedeckt. Ein Fehler in `ForwardsEditor`-ids (z. B. eine geänderte id-Bildung) bliebe unbemerkt. | Neuer Schritt 3b im Block, speichert nichts: `openEdit('app-intern')`, `editorTab('Weiterleitungen')`, `fill('input[id$="-listenPort"] >> nth=0','0')`, `editorTab('Allgemein')`, Submit. Warten auf: „Weiterleitungen“ ist `aria-selected`, `document.activeElement.id` endet auf `-listenPort`, `[id$="-forwards-error"]` ist vorhanden. Danach den ursprünglichen Wert `15432` zurückfüllen, auf `button[type=submit].busy-button` `disabled` warten und `cancel()`. Schritt 6 öffnet app-intern danach ohnehin neu, das Gedächtnis steht dann auf „Weiterleitungen“, wie Schritt 6 es erwartet. Im SKILL.md-Absatz `editor-tabs` (`SKILL.md:252`) einen Halbsatz ergänzen. |
| M3 | `README.md:34` | Abweichung vom bindenden Anhang: §6.4 sagt „README braucht keine Änderung“ und ordnet `README.md` keiner Task zu. Die neue Zeile ist inhaltlich korrekt und passt zu den übrigen Feature-Zeilen. | **ACCEPTED**, keine Änderung. Nur als Abweichung festgehalten. |

Beobachtungen ohne Befund:
- **Aktionsleiste im schmalen Panel:** Sie bricht bei SSH auf zwei Zeilen um (`editor-tabs.png`). „Löschen…“ steht links in Zeile 1, Speichern/Verbinden rechts in Zeile 2. Das folgt aus `margin-right: auto` und `flex-wrap` wie in §3.6 festgelegt und ist lesbar.
- **Uncommittete Datei:** `docs/superpowers/specs/2026-12-09-sync-keep-sessions-review.md` ist im Arbeitsbaum geändert. Die Datei gehört nicht zu diesem Branch; vor dem Commit nicht versehentlich mit aufnehmen.

## 4. Fix-Welle (optional, 1 Welle, 2 Umsetzer, exklusive Dateien)

| Task | Dateien (exklusiv) | Inhalt | Prüfung |
|---|---|---|---|
| F1 | `src/renderer/src/components/ConnectionForm.test.ts` | M1 | `npx vitest run src/renderer/src/components/ConnectionForm.test.ts`, `npm run typecheck` |
| F2 | `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | M2 | run-app: `demo-setup.mjs`, dann `screens.mjs editor-tabs`, 0 CSP |

M3 braucht keinen Fix. Keine Datei aus `src/` außer F1 wird angefasst. Version und CHANGELOG bleiben wie sie sind, weil sich das Verhalten nicht ändert.
