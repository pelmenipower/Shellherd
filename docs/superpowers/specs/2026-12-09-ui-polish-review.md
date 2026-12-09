# Review: UI-Feinschliff (SFTP-Startordner, KI-Agent, Einstellungs-Tabs, Ansichtsfarben)

Datum: 2026-12-09 · Prüfer (Opus) · Bereich `git diff 42ecbe3..HEAD` (Branch `claude/feature/ui-polish`, 9 Commits bis `b0ed4c2`). Grundlage: Spec `2026-12-09-ui-polish-design.md`, bindende Validierung `2026-12-09-ui-polish-validation.md`, `docs/design-system.md`, `CLAUDE.md`.

**Urteil: approve after fixes.** 0 Blocker, 1 Major, 8 Minor, 5 Prüfer-Rulings (RR1–RR5).

Gegenprüfung: gezielte Suites (`shell-cwd`, `shell-cwd-integration`, `session`, `files-start`, `settings-sections`, `terminal-tabs`, `window-ipc`, `design-tokens`, alles unter `src/shared`) laufen grün, 847/847. Typecheck, die gesamte Suite und die run-app-Szenen hat der Auftraggeber schon als grün gemeldet. Ich habe sie nicht wiederholt.

---

## 1. Sicherheit (zuerst geprüft): in Ordnung

- **Fester Befehl, keine Interpolation.** `SHELL_CWD_SCRIPT` (`src/main/ssh/shell-cwd.ts:9`) ist ein String-Literal in Single-Quotes, also kein Template-Literal und kein `String.raw`. Er stimmt Zeichen für Zeichen mit Validierung 2.1 überein, was der goldene Test belegt (`shell-cwd.test.ts:30`). Er besteht nur aus druckbarem ASCII und hat genau zwei `'`. Weder Session-ID noch Pfad noch sonst ein Nutzerwert gelangen in den Befehl.
- **Kein Pty.** `client.exec(SHELL_CWD_SCRIPT, cb)` wird mit genau zwei Argumenten aufgerufen (`shell-cwd.ts:38`, Test `:62`). Der Integrationstest (`shell-cwd-integration.test.ts:41`) zeigt genau einen Exec, vor dem auf dem Kanal kein `pty`-Request kam. Die Terminal-Eingabe bleibt leer.
- **Parser.** Er verlangt `^\/[^\n]*\n$`, höchstens 4096 Zeichen, kein C0 oder C1 und kein ` (deleted)` (`:15-20`). Davor greifen das 4-KiB-Limit für stdout, strenges UTF-8 und Exit 0. stderr wird gelesen und verworfen. Der Pfad wird nur als SFTP-Pfad genutzt, den Main über `sftpList` erneut prüft, und als React-Text angezeigt.
- **Gates.** `cwd()` (`session.ts:715-722`) prüft `owned` (Fremder Besitzer ergibt `ssh.notAvailable`) sowie `connected`, `client`, `!pty`, `!target`, `!kube` und `toolbarAllowed` (sonst `ssh.notConnected`). Es läuft höchstens eine Abfrage pro Session, eine zweite liefert `null`. `allowed()` wird beim Start und beim Ergebnis erneut geprüft.
- **Abbruch.** Lock (`stopToolbars`, `:725`) und Session-Ende (`finish`, `:740`) rufen `cwdCancel`. Ein Kanal, der erst nach dem Ende ankommt, wird sofort mit TERM und `close` beendet (`:39`).
- **IPC.** `SessionSchema` (UUID, strict) und `requireSshSender` sind gesetzt (`ssh/ipc.ts:86`). Die Antwort ist nur `string | null` oder ein `AppError`-Code. Kein Text und kein Toast kommen aus Main.
- **Kein Exec ohne Klick.** `cwdFrom` entsteht nur in `connectNode(…, asFiles, sourceTabId)`, `openFiles` (Zweig `open`) und `SecondaryWindow.connect`. Restore (`savedLayout`/`restoreLayout`), Adopt und Transfer (`useTabTransfer.ts:54,74` übergibt nur `connection` und `status`) übernehmen das Feld nicht. FilesPanel verbraucht es über `cwdFromRef` einmal pro Mount (`FilesPanel.tsx:161-162`). Bei „Neu verbinden“ gibt es keinen Exec, weil der Ref leer und `known` gesetzt ist.
- **Keine Secrets, kubeconfig unberührt.** `session.kube` ist ausgeschlossen. Der Katalog bekommt nur `viewColors` (`window-ipc.ts:85`), `redactSecrets` bleibt.
- **„Nur lesen“ im Main:** Es gibt keinen neuen Schreibpfad. Der Befehl liest auf dem Server nur `/proc`.

## 2. Major

### M1 Das Skript forkt für jeden Prozess des Servers: Timeout und Wartezeit auf belebten Hosts

`src/main/ssh/shell-cwd.ts:9`, Teil `tr "\0" "\n" < "$p/environ" 2>/dev/null | grep -qxF … || continue`.

- **Szenario:** Ein Linux-Server, etwa ein Kubernetes-Node oder Docker-Host, hat 800 bis 2000 Prozesse, die meisten gehören root oder Dienstkonten. Die Schleife baut für **jeden** `/proc/<pid>` eine Pipeline: zwei Forks und ein `exec grep`, auch wenn `environ` nicht lesbar ist. Die Umleitung scheitert erst im geforkten Kindprozess. `/proc` wird aufsteigend gelesen, die Login-Shell des Nutzers hat meist eine hohe PID und liegt damit am Ende.
- **Folgen:** Mit 1 bis 3 ms pro Prozess braucht der Lauf Sekunden. Bei 3 s greift der Timeout, das Ergebnis ist still `null`, und SFTP öffnet im Home-Ordner, also genau auf dem Zielsystem. Außerdem wartet `Promise.allSettled` in `FilesPanel.tsx:166-169` auf diese Abfrage. Die Remote-Liste zeigt deshalb bei **jedem** SFTP-Öffnen aus einem Terminal bis zu 3 s lang nur „lädt“, auch wenn danach Home kommt.
- **Fix:** Vor die Pipeline kommt der Builtin-Test `[ -r "$p/environ" ] || continue;`. Er braucht keinen Fork, und fremde Prozesse sind damit ohne Fork- und Exec-Kosten übersprungen. Neuer Teil:
  `… [ "$pid" = "$$" ] && continue; [ -r "$p/environ" ] || continue; tr "\0" "\n" < "$p/environ" …`
  Dazu den goldenen String in `shell-cwd.test.ts:30` anpassen. `isShellCwdCommand` (`sshd.mjs:44`) passt weiter, denn Anfang, `/proc/[0-9]*` und Ende bleiben gleich. RR4 erlaubt die Abweichung vom wörtlichen Skript in Validierung 2.1.

## 3. Minor

### m1 Handbuch nennt noch den alten Menüpunkt
`docs/handbuch.md:476`: „`Dateien öffnen (SFTP)` im Kontextmenü der Verbindung fragt nur einmal“. Der Key `vault:tree.openFiles` heißt jetzt „SFTP öffnen“ (`de-DE/vault.json:72`). **Szenario:** Wer dem Handbuch folgt, findet den Menüpunkt nicht. **Fix:** `Dateien öffnen (SFTP)` wird zu `SFTP öffnen`. In `docs/manual.md:455` fehlt der Satz über die doppelte Code-Abfrage. Zur Parität kommt er dort mit `Open SFTP` dazu.

### m2 README-Grammatik
`README.md:26` und `:37`: „has a **SFTP** entry“. **Fix:** „an **SFTP** entry“, weil der Name mit einem Vokal gesprochen wird.

### m3 Changelog-Schreibweise
`CHANGELOG.en.md:10`: „organised“. Die Locales verwenden laut V5 US-Englisch („color“), und im selben Abschnitt steht „color“. **Fix:** „organized“.

### m4 Hover-Basisstil setzt das Farbfeld auf volle Fläche
`src/renderer/src/settings-ui.css:10` und `styles.css:12`. `button:hover:not(:disabled) { background: … }` ist eine Kurzschreibweise mit Spezifität (0,2,1). Sie setzt `background-clip` auf `border-box` zurück und schlägt `.settings-dialog .view-swatch` mit (0,2,0). Die Farbregeln (0,3,0) gewinnen nur bei `background-color`. **Szenario:** Fährt man mit der Maus über ein Farbfeld, füllt die Farbe auch den 4-px-Innenrand, das Feld wirkt plötzlich größer, ähnlich wie „gedrückt“. Das Feld „Keine“ bekommt zusätzlich die Hover-Fläche. Die Validierung K10 hatte nur die Farbe betrachtet. **Fix:** `.settings-dialog .view-swatch:hover:not(:disabled) { background-clip: content-box; }`. Optional kann das Feld „Keine“ mit `background-color: transparent` in derselben Regel bleiben, die Hover-Rückmeldung läuft dann über die Randfarbe `--color-border-strong`.

### m5 `aria-disabled` ohne sichtbaren Zustand
`SettingsDialog.tsx:193`. Während `busy` ignorieren die Farbfelder Klicks (V7), sehen aber unverändert klickbar aus. **Fix:** `.settings-dialog .view-swatch[aria-disabled='true'] { cursor: not-allowed; }`. Für eine Deckkraft wie bei `button:disabled` (`styles.css:13`, `.45`) erst ein Token anlegen, kein Literal.

### m6 Design-System: Farbfeld und Hinweis aus K11 fehlen
`docs/design-system.md:266`: Die Zeile „Gedrückt (`aria-pressed`)“ nennt das Farbfeld nicht (Rand `--color-accent` plus `inset 0 0 0 1px --color-accent`). Außerdem fehlt der Hinweis aus Validierung Abschnitt 4: Helles Orange `#b85000` und der helle Akzent `#94461a` sind verwandt, die Kante sitzt links und die Akzentkante unten. **Fix:** Beides ergänzen, die Farbfeld-Angabe in Zeile 266, den Hinweis unter „Helles Theme“ (`:79`).

### m7 `sync-scene.mjs`: Der Tab-Klick hängt von einem Wettlauf ab
`.claude/skills/run-app/sync-scene.mjs:95`. Direkt nach dem Klick auf das Zahnrad prüft `side.evaluate(has('… [role="tab"]'))` nur einmal. Ist der Dialog noch nicht gerendert, wird kein Tab gewählt. Steht der gemerkte Tab dann nicht auf Allgemein (etwa nach `views` oder `host-keys`), läuft `Selfhosted-Sync-Eintrag` in den Timeout. Die Szene war nicht unter den abgenommenen. **Fix:** Zuerst `await side.waitFor('Einstellungsdialog', has('dialog.settings-dialog[open]'))`, danach die bedingte Tab-Wahl.

### m8 Kleinkram (Formatierung)
`src/shared/vault/schema.ts:254` `VaultSettingsSchema:z.ZodType` ohne Leerzeichen. `src/renderer/src/design-tokens.test.ts:68` `'view-violet','match-bg'` ohne Leerzeichen nach dem Komma. **Fix:** Leerzeichen einfügen.

## 4. Zusammenspiel und Abdeckung der Spec

- **B5, Quelle des cwd:** Der Pane-Knopf übergibt `region.pane.activeTabId` (`SplitTerminalArea.tsx:434`). `openFiles` nimmt den aktiven Tab des fokussierten Bereichs (`App.tsx:815`). Fokussiert `reuse` einen offenen Dateien-Tab, gibt es keine Abfrage (`plan.kind === 'focus'` endet vorher). `cwdSourceFor` (`files-start.ts`) prüft alle Bedingungen aus 2.5, einschließlich `LOCAL_CONTAINER_HOST` und `status === 'connected'`. `liveSessionOf` filtert auf `kind === 'terminal'`, die Registry setzt das in `TerminalPanel.tsx:189`. Das Zweitfenster arbeitet genauso und nutzt `state.current.tabs`.
- **FilesPanel, Wettlauf und Rückfall:** Der Ablauf entspricht 2.7. Weitere Fälle:
  - Scheitert `sftpHome`, gibt es den Fehler und `loading: false`, das cwd wird ignoriert.
  - Navigiert der Nutzer während der Abfrage, gewinnt seine Navigation (`requests`-Vergleich, `:177`).
  - Navigiert er, während `load(cwd)` läuft, liefert `load` `'stale'` und es gibt keinen Rückfall.
  - Scheitert `load(cwd, quiet)`, lädt das Panel still Home, ohne Toast.
  - Ist `cwd === home`, wird nur einmal geladen.
  - Nach `disposed` passiert nichts mehr.
- **Katalog im Zweitfenster:** `catalog()` füllt `viewColors`. `broadcastCatalog` läuft bei `onVaultChange` (`index.ts:445`), Einstellungsänderungen erreichen das Zweitfenster also. Bis der Katalog ankommt, gelten `DEFAULT_VIEW_COLORS`, wie 2.6 es verlangt.
- **Schema:** `viewColors` ist nicht `.strict()`. Unbekannte Arten fallen weg, `'pink'` wird abgelehnt, ein Vault ohne den Block bleibt gültig, alle vier Fälle sind getestet. Zwischen Typen und Laufzeit gibt es keinen Import-Zyklus: `types.ts` importiert nur Typen, `view-colors` zur Laufzeit `view-kind`, und `view-kind` nur Typen aus `windows`.
- **i18n:** Die Keys entsprechen K12 wörtlich und sind in beiden Locales vorhanden. `containers:tree.noRuntime` ist nur aus den UI-Katalogen entfernt, `errors/` bleibt. Die Labels kommen aus Maps mit vollen Literalen (`SettingsDialog.tsx:124-140`). Neue UI-Texte stehen nicht als Literal im Code. K13, die Reihenfolge der Neu-Menüs, ist umgesetzt (`connections.ts:32-35`).
- **Design-Tokens:** Die Werte entsprechen Abschnitt 4, für dunkel und hell. Ansichtskanten werden nur über Attribut-CSS gesetzt, ohne Inline-Style. Die Selektoren `.vault-tree-row.container-row[...]` und `.pane-header .terminal-tab-item[...]` sind spezifisch genug. Es gibt keine Kollision mit der Produktionskante, die nur an Top-Level-Knoten sitzt, und keine mit der Akzent-Unterkante (`border-bottom-color`). Beide Motion-Gate-Zeilen sind eingetragen.
- **Tastatur der Einstellungs-Tabs:**
  - Roving-Tabindex; ←/→ zyklisch, Home und End; die Auswahl folgt dem Fokus mit `.focus()` auf das Ziel. Enter und Leertaste wirken über `onClick`.
  - Die Tabs sind auch bei `busy` bedienbar.
  - Ohne Vault gibt es keine Tablist und kein `role`.
  - Der Startfokus `manageAi`/`manageHostKeys` funktioniert, weil der Tab schon im ersten Render gewählt ist.
- **Tastatur der Farbfelder:** Sie sind per Tab und Leertaste bedienbar, haben `aria-pressed`, liegen in einer `role="group"` mit Label und tragen `aria-label` „{{kind}}: {{color}}“. Siehe m4 und m5.
- **run-app:** `settingsTab()` folgt direkt auf das Warten auf den Dialog, in allen Szenen von K16. `files-cwd` nutzt `/etc/nginx` und den Pane-Knopf, danach öffnet bei aktivem Dateien-Tab das Kontextmenü Home. `views` zählt 35 Farbfelder und prüft `data-view-color="red"` an der Zeile und am Tab. Der Fake merkt sich `cd` pro Verbindung, nur in der Login-Shell. `fakes.test.mjs` bindet den Fake an das echte Skript. Siehe m7 und RR1.
- **Docs und Changelog:** Version 0.36.0 steht in `package.json` und `package-lock.json`. Der Changelog hat in beiden Sprachen je vier Einträge, ohne Backticks. Handbuch und Manual beschreiben die Tabs, „Ansichten“ und den Start im Terminal-Ordner. Siehe m1 bis m3 und m6.

## 5. Prüfer-Rulings

- **RR1 Shot `views-edge` statt `files-entry`.** Die Szene `views` schreibt die Kante nach `views-edge.png` und nicht, wie in K16 vorgesehen, nach `files-entry`. Angenommen: So überschreibt sie den Shot der Szene `files-entry` nicht. SKILL.md nennt die Datei.
- **RR2 Main erzwingt den Klick nicht.** `ssh:cwd` lässt jede eigene, verbundene SSH-Terminal-Session zu, auch ohne vorherigen Klick. Angenommen, nach dem Muster von `sshRemotePath` und `sshToolbar`: Besitzer, Phase, Sperre und Einzelabfrage sind im Main durchgesetzt, und der Befehl ist fest und nur lesend. Den Klick stellt der Renderer sicher (Abschnitt 1).
- **RR3 `tab.cwdFrom` bleibt nach dem Verbrauch im Tab-Zustand.** Angenommen: Es gibt genau eine `SplitTerminalArea`, `FilesPanel` ist nach `tab.id` geschlüsselt und wird nicht neu gemountet. Das Feld wird nicht gespeichert und nicht übertragen.
- **RR4 Das Skript darf von Validierung 2.1 abweichen, aber nur um den Builtin-Vortest aus M1** (`[ -r "$p/environ" ] || continue;` vor `tr`). Der goldene Test wird angepasst, alle anderen Regeln aus 2.1 und V4 bleiben: eine Zeile, druckbares ASCII, zwei `'`, kein Pty.
- **RR5 Startfokus und gemerkter Tab.** Öffnet sich der Dialog mit `manageAi` oder `manageHostKeys`, wird der gemerkte Tab nicht überschrieben, das nächste normale Öffnen landet wieder beim zuletzt selbst gewählten Tab. Angenommen, weil es der Spec entspricht: Gemerkt wird nur ein Wechsel.

## 6. Bekannte Grenzen (K4, unverändert akzeptiert)

tmux/screen, `sudo -i` (es kommt der Ordner der Login-Shell), Nicht-Linux, kein `/proc`, Dropbear ohne `SSH_CONNECTION`, `ForceCommand`. Bei `ForceCommand` läuft auf dem Server statt des Skripts der erzwungene Befehl. Das gilt genauso für Toolbar und `remotePath`, die Ausgabe scheitert am Parser.

---

## 7. Nachprüfung (2026-12-09, Fix-Welle `87d6dbc`, `786afbd`, `git diff a4b4012..HEAD`)

**Urteil: approve.** 9 Befunde: 8 ADDRESSED, 1 ACCEPTED (m5, Deckkraft als Literal). Keine neuen Fehler, ein neuer Hinweis (n1, optional).

Gegenprüfung: `shell-cwd`, `shell-cwd-integration`, `design-tokens` und `.claude/skills/run-app/fakes.test.mjs` laufen grün (87 Tests, 1 übersprungen). Typecheck und die gesamte Suite (3840) hat der Auftraggeber als grün gemeldet. Ich habe sie nicht wiederholt.

| Befund | Status | Beleg |
|---|---|---|
| M1 Fork pro Prozess | ADDRESSED | `src/main/ssh/shell-cwd.ts:9`: `[ -r "$p/environ" ] \|\| continue;` steht direkt nach `[ "$pid" = "$$" ] && continue;` und vor `tr`. Das entspricht wörtlich RR4. Der goldene String `shell-cwd.test.ts:31` ist angepasst. Die Tests für ASCII, eine Zeile und zwei `'` bleiben und sind grün. `isShellCwdCommand` erkennt das neue Skript weiter (`fakes.test.mjs:63` grün). Sonst ist das Skript unverändert, es gibt keine Interpolation und kein Pty. |
| m1 Handbuch, Menüpunkt | ADDRESSED | `docs/handbuch.md:476` lautet jetzt „`SFTP öffnen` im Kontextmenü der Verbindung fragt nur einmal“. `docs/manual.md:455` hat den Satz zur Parität bekommen: „…connections with a code prompt ask twice; `Open SFTP` in the connection's context menu asks only once.“ |
| m2 README „a SFTP“ | ADDRESSED | `README.md:26` und `:37` lauten „an **SFTP** entry“. |
| m3 Changelog „organised“ | ADDRESSED | `CHANGELOG.en.md:10` lautet „organized“. Zusätzlich ist 0.28.0 vereinheitlicht („colored“, „grayed“), ebenso `docs/manual.md` („colors“, „grayed“). Das ist nur Rechtschreibung, der Inhalt bleibt gleich. |
| m4 Hover-Fläche des Farbfelds | ADDRESSED | `settings-ui.css:11`: `.settings-dialog .view-swatch:hover:not(:disabled) { background-clip: content-box; }`. Die Spezifität ist (0,4,0) und schlägt damit `button:hover:not(:disabled)` mit (0,2,1). Der Innenrand bleibt beim Hover frei. Für „Keine“ bleibt die Hover-Fläche erhalten (optionaler Teil des Fixes nicht umgesetzt). Das ist zulässig, weil sie nur im Inhaltsfeld liegt und dort als Hover-Rückmeldung dient. |
| m5 `aria-disabled` ohne Zustand | ACCEPTED (Abweichung angenommen, RR6) | `settings-ui.css:12`: `[aria-disabled='true'] { opacity: .45; cursor: not-allowed; }`. Das Literal statt eines Tokens weicht vom Fix-Vorschlag ab. Angenommen, weil `.45` die dokumentierte globale Disabled-Deckkraft ist (`docs/design-system.md:269` „Disabled `.45` global“, `styles.css:13` `button:disabled`) und `design-tokens.test.ts` es zulässt. Ein eigenes Token nur für diese Stelle würde den globalen Wert doppeln. Sobald die globale Deckkraft ein Token wird, ziehen beide Stellen gemeinsam um. |
| m6 Design-System, Farbfeld und Hinweis | ADDRESSED | `docs/design-system.md:266`: „Farbfeld `.view-swatch`: Rand `--color-accent` plus `inset 0 0 0 1px var(--color-accent)`“. `:81` (Abschnitt „Helles Theme“): Der Hinweis auf `#b85000` und `#94461a` nennt die Kante links und die Akzentkante unten. |
| m7 `sync-scene.mjs`, Wettlauf | ADDRESSED | `.claude/skills/run-app/sync-scene.mjs:95`: `await side.waitFor('Einstellungsdialog', has('dialog.settings-dialog[open]'))` steht vor der bedingten Tab-Wahl. |
| m8 Formatierung | ADDRESSED | `src/shared/vault/schema.ts:254` `VaultSettingsSchema: z.ZodType`, `src/renderer/src/design-tokens.test.ts:68` `'view-violet', 'match-bg'`. |

### Prüfer-Ruling

- **RR6 Disabled-Deckkraft des Farbfelds als Literal `.45`.** Angenommen, siehe m5. Der Wert stammt aus der globalen Disabled-Regel und ist kein neuer Einzelwert.

### Neue Befunde im Fix-Diff

- **n1 (Hinweis, optional, kein Blocker):** `settings-ui.css:11-12`. Ein Farbfeld mit `aria-disabled='true'` ist nicht `:disabled`. Es bekommt deshalb beim Hover weiter die Hover-Fläche und `background-clip: content-box`. Wegen `opacity: .45` und `cursor: not-allowed` ist der Zustand trotzdem klar erkennbar. Wer das ändern will, ergänzt in der Hover-Regel `:not([aria-disabled='true'])`. Außerdem könnte die Zeile „Disabled“ in `docs/design-system.md:269` das Farbfeld (`aria-disabled`, `.45`) mit aufführen.

Sicherheit im Fix-Diff: Die einzige Änderung im Main ist der Builtin-Vortest im festen Skript (nur lesend, kein Fork, keine Interpolation). Es gibt keine neuen IPC-Wege, keine Secrets und keine Berührung mit der kubeconfig.
