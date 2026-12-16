# Recherche: Eigenschaften-Editor in Tabs, Löschen ohne Aufklappen

Branch `claude/feature/connection-editor-tabs` (gestapelt auf #72). Auftrag wörtlich im Ledger `.superpowers/sdd/2026-12-15-connection-editor-tabs/progress.md`. Vorgänger-Spec `docs/superpowers/specs/2026-12-15-tree-context-menu-followup.md` (R4/R11: „Der Verbindungseditor bleibt in diesem Schritt ohne Tabs … wird dem Nutzer als Option genannt“) – der Nutzer hat die Option jetzt verlangt.

## 1. Bestand

| Fläche | Datei | Heute |
|---|---|---|
| Verbindungseditor (alle Protokolle) | `src/renderer/src/components/ConnectionForm.tsx:149-282` | Eine lange Spalte: Name, Symbol/Farbe, protokollspezifische Felder, dann `<details class="editor-details">` „Weitere Angaben“ (`:227-258`) mit Zielordner, Kommentar, Tags, Sprunghost, Timeouts, Weiterleitungen; danach Aktionsleiste (`:266-274`); **außerhalb** des Formulars ein zweites `<details class="editor-details editor-management">` „Verbindung verwalten“ mit dem einzigen Knopf „Verbindung löschen“ (`:276-279`) |
| Cluster-Felder | `src/renderer/src/components/ClusterForm.tsx:93-228` | Zugang (Modus, SSH-Hosts, Kubeconfig), Context + „Contexts lesen“ (lokaler Probe-State `:26-32`), Namespace, Weboberflächen, Produktion, Nur lesen – alles in einem Block |
| Weiterleitungen | `src/renderer/src/components/ForwardsEditor.tsx:28-76` | eigenes `<fieldset>`, heute nur unter „Weitere Angaben“ |
| Ordner | `src/renderer/src/components/FolderEditor.tsx:41-70` | Name, Kommentar, Leiste; darunter `<details>` „Ordner verwalten“ mit Hinweis und „Ordner löschen“ (`:61-65`) |
| Fehlerfokus | `ConnectionForm.tsx:116-124` | Bei Feldfehler aus `details`-Feldern wird das `<details>` per `detailsRef.current.open = true` geöffnet, dann `requestAnimationFrame(() => getElementById(...).focus())` |
| Verbindungstest | `ConnectionForm.tsx:78-90` | nutzt dieselbe Validierung, setzt den Fehler aber **ohne** Öffnen/Fokus |
| Dirty/Speichern | `ConnectionForm.tsx:69-70, 91, 115` und `App.tsx:197, 820-826, 1119-1134` | `dirty` = Signatur aus `fields`+`parentId`; `onDirtyChange` → `editorDirty`; Wechsel bei dirty über `navigateEditor` mit Bestätigung; Editor wird per `key` neu gemountet (`App.tsx:1124`) |
| Tabs-Vorbild | `TreeActionsDialog.tsx:102-120`, `SettingsDialog.tsx:163-194`, `src/renderer/src/tab-keys.ts`, `settings-ui.css:4-6` | `role=tablist/tab/tabpanel`, roving `tabIndex`, `nextTabIndex`, Klassen `settings-tabs`/`settings-tab`; nur das aktive Panel wird gerendert; Gedächtnis in `settings-sections.ts:17-22` (Modulzustand) |
| CSS Editor | `src/renderer/src/components/editor-ui.css:22-26, 34-36` | `.editor-details`, `summary`, `.editor-details-content`, `.editor-management*` – fallen weg |
| Panel | `src/renderer/src/styles.css:82-93` | 420 px, `container-type: inline-size`, scrollt; unter 1100 px volle Breite. Container-Query bei 370 px (`editor-ui.css:43-47`) klappt Zweispalter einspaltig |
| run-app | `.claude/skills/run-app/demo-setup.mjs:70-80, 88-89`, `screens.mjs:185-187, 1077-1090, 1860, 2181-2185`, `sync-keep-sessions-scene.mjs:290, 298-300` | öffnen `details.editor-details` per `d.open = true`, klicken `.editor-management > summary`, lesen `Zielordner`-Select und `.connection-color-value` |
| Doku | `docs/handbuch.md:47-48, 53-54, 181, 377, 413`, `docs/manual.md:48-49, 55` + Entsprechungen, `src/shared/locales/de-DE/app.json:261`, `.claude/skills/run-app/SKILL.md:181`, `docs/design-system.md:264, 305` | nennen „Weitere Angaben“ / „More options“ |

**Lücken:** Zwei Aufklapper, Löschen nur nach Aufklappen, kein gemeinsames Schema über Protokolle, Testknopf fokussiert Fehlerfelder nicht, Fehlerfokus hängt an direktem DOM-Zugriff.

## 2. Empfehlung

### 2.1 Ein Schema für alle Editoren (★★★, nur Renderer)

**Name steht über den Tabs**, immer sichtbar, als Erstes im Formular. Darunter die Tab-Leiste, darunter die Panels, unten die bestehende klebende Aktionsleiste. Der Verbindungstest (`.connection-test`) und der feldlose Fehler bleiben außerhalb der Panels, direkt über der Leiste.

Feste Reihenfolge der Tabs, pro Protokoll gefiltert. **Ein Tab, der für einen Typ leer wäre, entfällt. Bleibt nur ein Tab, gibt es keine Tab-Leiste** (Ordner).

| Tab (de / en) | SSH | SFTP | RDP | PowerShell, cmd, bash, zsh, fish | KI-CLI | Kubernetes | Ordner |
|---|---|---|---|---|---|---|---|
| **Verbindung** / Connection | Host/Port, Benutzername/Methode, Passwort bzw. Schlüssel+Passphrase, Sprunghost (+Hinweis) | wie SSH plus SFTP-Hinweis | Host/Port, Benutzername/Domäne, Hinweis, Passwort, Zwischenablage | Startordner (+Hinweis) | Werkzeug, Befehl bzw. Preset-Hinweis, Projektordner (+Hinweis) | `ClusterForm` oberer Teil: Zugang (Modus, SSH-Hosts, Kubeconfig), Context + „Contexts lesen“ + Login-Programm-Zustimmung | – |
| **Sitzung** / Session | Container-Befehle mit sudo, Nach dem Anmelden root werden, Startbefehle (+Hinweis), Leerlauf/Verbindungs-Timeout, Keepalive/Fehlversuche (+Hinweis) | nur die vier Timeout-Felder (+Hinweis) | – | – | – | – | – |
| **Weiterleitungen** / Forwards | `ForwardsEditor` (+Listenfehler) | – | – | – | – | – | – |
| **Cluster** / Cluster | – | – | – | – | – | Namespace, Produktion (+Hinweis), Nur lesen (+Hinweis), Weboberflächen (Argo CD, Harbor) | – |
| **Allgemein** / General | Symbol und Farbe, Zielordner, Kommentar, Tags | ebenso | ebenso | ebenso | ebenso | ebenso | (ohne Leiste: Kommentar) |

Ergebnis: SSH 4 Tabs, SFTP 3, Kubernetes 3, RDP/lokale Shells/KI-CLI 2, Ordner 0. „Verbindung“ ist immer der erste und bei neuen Einträgen der aktive Tab: Name + Host + Benutzer sind auf einen Blick da, eine neue SSH-Verbindung braucht keinen Tab-Wechsel. „Allgemein“ steht bewusst zuletzt: Symbol, Zielordner, Kommentar und Tags ändert man selten.

Begründungen:
- Timeouts gehören zu „Sitzung“ (Leerlauf-Trennung, Keepalive sind Sitzungsverhalten); für SFTP bleibt der Tab mit vier Feldern, damit die Werte bei SSH und SFTP am selben Ort stehen.
- Context bleibt bei Zugang/Kubeconfig, weil „Contexts lesen“ aus genau dieser Quelle liest (`ClusterForm.tsx:53-56`). Namespace, Schutzschalter und Links sind Cluster-Eigenschaften ohne Probe-State.
- Startbefehle wandern von „sichtbar im SSH-Teil“ (login-commands-Spec R7) in den Tab „Sitzung“. Das ist kein Aufklapper: der Tab ist beschriftet, ein Fehler schaltet automatisch dorthin (2.3).

### 2.2 Löschen: links in der Aktionsleiste, Danger-Knopf (★★★, nur Renderer)

Kein Tab „Verwaltung“, kein Aufklapper. Der Knopf `Verbindung löschen` bzw. `Ordner löschen` (`.danger-button`, Texte vorhanden: `connection:form.delete`, `vault:folderEditor.deleteFolder`) steht als **erstes Kind** der `.editor-action-bar`, mit `margin-right: auto` vom Rest getrennt (links Gefahr, rechts Abbrechen/Testen/Speichern/Verbinden). Er öffnet wie heute `DeleteNodeDialog` (`ConnectionForm.tsx:280`, `FolderEditor.tsx:66-68`); nur bei bestehenden Einträgen (`connection && onDelete`), bei neuen nicht. Der Ordner-Hinweis „Beim Löschen werden auch alle Unterordner …“ entfällt: der Bestätigungsdialog sagt dasselbe (`vault:folderEditor.confirmDescription`).

Ein Tab „Verwaltung“ wäre ein zweites Versteck mit einem Knopf; das ist genau, was der Nutzer nicht will.

### 2.3 Fehler in einem nicht sichtbaren Tab (★★★, nur Renderer)

- Neues reines Modul `src/renderer/src/editor-tabs.ts` (getestet): `EDITOR_TABS = ['connection','session','forwards','cluster','general']`, `editorTabs(protocol)`, `tabOfField(field): EditorTab | null` (`name` → `null`, steht über den Tabs), `initialEditorTab(protocol, isNew)`, `rememberEditorTab(tab)`.
- Feld → Tab: `host, port, username, method, password, keyPath, passphrase, domain, jumpHost, workingDirectory, command, tool, accessHosts, kubeconfigPath, kubeconfigText, context` → Verbindung; `loginCommands, idleMinutes, keepaliveSeconds, keepaliveCount, connectSeconds` → Sitzung; `forwards` → Weiterleitungen; `namespace, argoUrl, harborUrl` → Cluster; `color, icon, comment, tags` → Allgemein (Farb-/Symbolprüfung `connection-form.ts:245-246` landet damit in „Allgemein“).
- Ablauf bei `ConnectionFieldError` in `submit` **und** in `runTest`: `setError`, `setTab(tabOfField(field) ?? tab)` **ohne** Gedächtnis, `setFocusField(id)`. Ein `useEffect` auf `focusField` fokussiert nach dem Commit (Muster `focusAfter` in `TreeActionsDialog.tsx:58-64`) – kein `requestAnimationFrame`, kein `detailsRef`. Der Verbindungstest fokussiert damit erstmals auch.
- Alle Panels bleiben gerendert, inaktive mit `hidden` (nicht nur das aktive wie im Einstellungsdialog). Grund: `ClusterForm` hält Probe-Ergebnisse lokal (`:26-32`); ein Unmount beim Tab-Wechsel würde die gelesenen Contexts verwerfen. `hidden` nimmt die Panels aus Tab-Reihenfolge und Accessibility-Baum. Enter-Submit im Formular funktioniert aus jedem Tab.
- Feldlose Fehler (`validateCluster`, `saveFailed`) stehen wie heute über der Leiste, sichtbar in jedem Tab.
- **Keine Fehlermarkierung am Tab in Stufe 1.** Es gibt immer nur einen Fehler, der Editor schaltet selbst auf den Tab, und Tippen im Feld löscht ihn. Eine Markierung wäre ein neuer Zustand ohne Nutzen (Extra, siehe 6).

### 2.4 Dirty, Tab-Gedächtnis, Tastatur, schmales Panel (★★, nur Renderer)

- **Dirty** bleibt eine Signatur über alle Felder (`ConnectionForm.tsx:69-70`). Tab-Wechsel ändert nichts, fragt nichts; „Abbrechen“/„Verwerfen“ verwerfen alle Tabs. Überschrift „Ungespeicherte Änderungen“ (`App.tsx:1119`) unverändert.
- **Gedächtnis:** Modulzustand `rememberedEditorTab` in `editor-tabs.ts` (wie `settings-sections.ts:17-22`), gesetzt nur durch Klick/Taste des Nutzers, nicht durch den Fehlersprung. Beim Mounten: neuer Eintrag → `connection`; bestehender → gemerkter Tab, wenn das Protokoll ihn anbietet, sonst `connection`. So bleibt man beim Durchklicken mehrerer SSH-Hosts auf „Weiterleitungen“; RDP danach fällt auf „Verbindung“. Nicht gespeichert, nicht pro Verbindung.
- **Tastatur/ARIA** exakt wie die Dialoge: `role="tablist"` mit `aria-label` (neuer Key `connection:form.tabs.label` „Abschnitte der Verbindung“), `role="tab"` mit `aria-selected`, `aria-controls`, roving `tabIndex`; `nextTabIndex` aus `tab-keys.ts` für Pfeile/Pos1/Ende; `role="tabpanel"` mit `aria-labelledby`. Kein Autofokus beim Öffnen (wie heute). Tabs bei `busy` nicht gesperrt (R8 der Vorgänger-Validierung), Felder schon.
- **Optik:** eigene Klassen `.editor-tabs`/`.editor-tab` in `editor-ui.css` mit denselben Tokens wie `.settings-tabs`/`.settings-tab` (`settings-ui.css:4-6`). Grund: `.compact-editor button` (`editor-ui.css:33`) würde `.settings-tab` auf 32 px und `--fs-sm` überschreiben; `.compact-editor .editor-tab` schlägt das. `[role='tab']` steht schon in der Druck-Ausnahmeliste (`design-system.md:332`). Keine Bewegung; Motion-Gate-Zeile `design-system.md:305` um „Tabs im Verbindungseditor“ erweitern, Zustandstabelle `:264` „Einstellungs-Tab und Editor-Tab“.
- **Schmal:** Tabs **umbrechen** (`flex-wrap: wrap` wie die Dialoge). Vier Tabs passen in 420 px; unter 370 px (Container-Query) wird eine zweite Zeile. Kein horizontales Scrollen, keine Pfeile, keine Kürzung. Die Aktionsleiste bricht mit fünf Knöpfen ebenfalls um (`flex-wrap` vorhanden, `editor-ui.css:32`); der Löschknopf bleibt dank `margin-right: auto` links der Zeile, in der er steht.

### 2.5 ClusterForm aufteilen (★★, nur Renderer)

`ClusterForm.tsx` behält Zugang, Kubeconfig, Context (`:95-198`); die Blöcke `:200-227` ziehen in ein neues zustandsloses `ClusterOptionsForm.tsx` (Namespace, Produktion, Nur lesen, Weboberflächen) mit denselben Props (`idPrefix, fields, busy, error, onChange`). Reihenfolge im Tab: Namespace, Produktion, Nur lesen, Weboberflächen (Schutzschalter vor Links).

## 3. Regeln und Risiken

- **Nicht getan:** kein Tab „Verwaltung“, kein Deaktivieren/Duplizieren im Editor (bleibt Kontextmenü), keine Fehlermarkierung am Tab, kein Tab-Gedächtnis pro Verbindung oder im Vault, kein klebender Tab-Kopf, kein Scroll-Tabstrip, kein Umbau von `connection-form.ts`, `DeleteNodeDialog`, `App.tsx`-Verdrahtung (Props von `ConnectionForm`/`FolderEditor` bleiben), keine neuen Bewegungen, keine Änderung an Schema/Main.
- **Sicherheit unverändert:** Passwortfelder bleiben `type=password`, `visibleSecret` je Editor; die Geheimnisse standen auch bisher im DOM des Editors. `afterLock` (`App.tsx:726-735`) schließt weiter nur den sauberen Editor.
- **Fokus auf verstecktes Element:** `focus()` auf ein Element in einem `hidden`-Panel tut nichts. Deshalb Tab-Wechsel und Fokus strikt über State + Effekt, nie direkt im Catch.
- **`ClusterForm`-State:** nur gesichert, weil Panels gerendert bleiben. Wer später „nur aktives Panel“ will, muss den Probe-State heben.
- **Gedächtnis bei Protokollwechsel:** abgesichert durch Rückfall auf `connection`; Test.
- **Startbefehle/Weiterleitungen sind einen Klick weiter weg** als heute (Startbefehle) bzw. näher (Weiterleitungen, bisher im Aufklapper). Ruling: Tab statt Aufklapper gilt als sichtbar, die Vorgänger-Regel R7 (login-commands) wird damit ersetzt.
- **run-app:** Klicks auf Felder in inaktiven Panels schlagen fehl (Playwright klickt nichts Verstecktes); `eval`-Setter funktionieren auch versteckt. Alle Szenen schalten den Tab deshalb ausdrücklich (`editorTab(label)`-Helfer).
- **i18n-Katalogtest:** entfernte Keys müssen aus beiden Sprachen raus, neue müssen genutzt werden; Keys und Komponenten liegen daher immer in derselben Task.
- **Design-Token-Test:** `margin-right: auto` ist kein px-Literal (R16 prüft Literale), `hidden` ist Attribut, nicht CSS. Vor dem Commit `npx vitest run`.

## 4. Texte (de-DE / en-US)

Neu in `connection.json` unter `form.tabs`: `label` „Abschnitte der Verbindung“ / „Connection sections“, `connection` „Verbindung“ / „Connection“, `session` „Sitzung“ / „Session“, `forwards` „Weiterleitungen“ / „Forwards“, `cluster` „Cluster“ / „Cluster“, `general` „Allgemein“ / „General“.
Entfernen: `connection:form.details.summary`, `connection:form.manage`, `vault:folderEditor.manage`, `vault:folderEditor.manageHint`. Behalten: `connection:form.details.vaultRoot` (Zielordner-Option), `connection:form.delete`, `vault:folderEditor.deleteFolder`.
Ändern: `app.json:261` Timeout-Hinweis „… können unter „Weitere Angaben“ abweichen.“ → „… können im Tab „Sitzung“ abweichen.“ (en entsprechend).

## 5. Zerlegung: zwei Wellen, je zwei Tasks auf getrennten Dateien

| Task | Welle | Dateien | Inhalt |
|---|---|---|---|
| **T1 Tab-Modell + CSS** | 1 | `src/renderer/src/editor-tabs.ts` (neu), `src/renderer/src/editor-tabs.test.ts` (neu), `src/renderer/src/components/editor-ui.css`, `docs/design-system.md` | Modul aus 2.3/2.4; CSS: `.editor-tabs`/`.editor-tab` (Tokens wie `.settings-tab`), `.editor-action-bar .danger-button { margin-right: auto }`, Regeln `.editor-details*`, `summary`, `.editor-management*` (`:22-26, 34-36`) löschen; Design-Doku Zeilen 264 und 305. Tests: Tabs je Protokoll (6 Fälle), jedes Feld aus `ConnectionFields` außer `name`/`disabled` hat einen Tab, der für das Protokoll, das es wirft, angeboten wird; Gedächtnis mit Rückfall |
| **T5 Doku + run-app** | 1 | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `package.json` (0.40.0), `.claude/skills/run-app/SKILL.md`, `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/demo-setup.mjs`, `.claude/skills/run-app/sync-keep-sessions-scene.mjs` | Siehe 5.1/5.2. Selektoren sind in dieser Recherche festgelegt, deshalb parallel zu T1 möglich |
| **T3 ConnectionForm** | 2 (nach T1) | `src/renderer/src/components/ConnectionForm.tsx`, `ClusterForm.tsx`, `ClusterOptionsForm.tsx` (neu), `ConnectionForm.test.ts`, `src/shared/locales/{de-DE,en-US}/connection.json`, `src/shared/locales/{de-DE,en-US}/app.json` | Aufbau 2.1, Löschknopf 2.2, Fehlerpfad 2.3, Gedächtnis 2.4, Split 2.5, Keys aus 4. Tests (SSR wie heute): Anzahl `role="tab"` je Protokoll (ssh 4, sftp 3, kubernetes 3, rdp/powershell/aicli 2), Beschriftungen in Reihenfolge, nur der erste `aria-selected`/`tabindex="0"`, inaktive Panels `hidden=""`, kein `<details`, Name vor der Tab-Leiste, Löschknopf nur mit `connection`+`onDelete` und vor „Abbrechen“, Sprunghost im Panel „Verbindung“, Startbefehle in „Sitzung“, `Zielordner` in „Allgemein“ |
| **T4 FolderEditor** | 2 (nach T1) | `src/renderer/src/components/FolderEditor.tsx`, `FolderEditor.test.ts` (neu), `src/shared/locales/{de-DE,en-US}/vault.json` | `<details>` raus, Danger-Knopf als erstes Kind der Leiste, Keys entfernen. Tests: kein `<details`, Löschknopf vor „Abbrechen“, Hinweis nicht mehr im Markup |

Abhängigkeiten: T3 und T4 brauchen T1 (Modul, CSS, Klassen). T5 ist unabhängig. Danach Prüfer: `npm run typecheck`, `npx vitest run`, run-app `editor-tabs`, `jump-form`, `tree-actions`, `import` (Ordner löschen), unter Linux `sync-keep-sessions`.

### 5.1 run-app (T5)

- Helfer in `screens.mjs` und `demo-setup.mjs`: `editorTab(label)` = Klick auf `section.node-editor [role=tab]:has-text("<label>")`, dann warten bis `aria-selected="true"`.
- `demo-setup.mjs:70-71`: `details.open`-Eval löschen; Sprunghost liegt im Standard-Tab „Verbindung“; vor „Weiterleitung hinzufügen“ (`:73`) `editorTab('Weiterleitungen')`. `:88-89`: vor dem Klick auf „Nach dem Anmelden root werden“ `editorTab('Sitzung')`. `:112-125` (direkter Cluster): unverändert, alles im Tab „Verbindung“, Name über den Tabs.
- `screens.mjs:185-187` und `sync-keep-sessions-scene.mjs:298-300`: statt `.editor-management > summary` + `.danger-button` nur noch `section.node-editor .editor-action-bar .danger-button`; warten auf `input[id$="-name"]`.
- `sync-keep-sessions-scene.mjs:290`: vor `labelled(B, 'Kommentar', …)` Tab „Allgemein“ wählen (Eval-Setter ginge auch versteckt, aber die Szene soll den sichtbaren Weg gehen).
- `screens.mjs:1077-1090` `jump-form`: `details`-Zeilen raus; Shot `jump-form.png` zeigt Tab „Verbindung“ mit Sprunghost im Bild, danach `editorTab('Weiterleitungen')` und neuer Shot `forwards-form.png`. `SKILL.md:25/35/181` ergänzen.
- `screens.mjs:1860, 1908, 2058` (Zielordner-Select lesen): vor dem Lesen `editorTab('Allgemein')`.
- `screens.mjs:2176-2189` Schritt 12b: `editorTab('Allgemein')` vor dem Shot `connection-color.png`; die Prüfung `hexInDetails` durch „kein `details` im Editor“ ersetzen.
- Neuer Block `editor-tabs` (Shots `editor-tabs.png`, `editor-tabs-error.png`): web-01 bearbeiten → 4 Tabs, „Verbindung“ aktiv, Löschknopf in der Leiste sichtbar ohne Klick; Pfeil rechts/links/Pos1/Ende; Tab „Sitzung“, `Keepalive (s)` auf `abc`, zurück zu „Verbindung“, „Verbindung speichern“ → Tab „Sitzung“ aktiv, Fokus im Keepalive-Feld, `.field-error` sichtbar (Shot), Wert leeren, Abbrechen; prod-k8s bearbeiten → 3 Tabs „Verbindung/Cluster/Allgemein“; Ordner `Staging` bearbeiten → keine Tab-Leiste, Löschknopf links, Abbrechen. Nichts speichern, keine echten Gegenstellen.

### 5.2 Doku (T5)

- `handbuch.md:47-48`: „Kommentar, Tags und Zielordner stehen unter `Weitere Angaben`“ → „Der Editor hat Tabs: `Verbindung` (Host, Anmeldung, Sprunghost), bei SSH `Sitzung` (sudo, Startbefehle, Timeouts) und `Weiterleitungen`, bei Clustern `Cluster`, zuletzt `Allgemein` (Symbol und Farbe, Zielordner, Kommentar, Tags). Der Name steht über den Tabs. Pfeiltasten, Pos1 und Ende wechseln den Tab; ein Fehler springt in den passenden Tab.“ `:53-54`: ergänzen „… oder im Editor mit `Verbindung löschen` bzw. `Ordner löschen` links in der Leiste“. `:181` → „im Tab `Sitzung`“, `:377` → „im Tab `Verbindung`“, `:413` → „im Tab `Weiterleitungen`“. `manual.md:48-49, 55` und die Entsprechungen (More options → tabs).
- `CHANGELOG.md`: `## [0.40.0] – 2026-12-15` mit zwei Zeilen: Tabs im Editor für alle Typen; Löschen in der Leiste, Aufklapper „Weitere Angaben“/„… verwalten“ entfallen.
- `design-system.md:264, 305` (T1).

## 6. Minimale erste Stufe gegenüber Extras

**Stufe 1 (alles oben, T1–T5):** Tab-Schema für alle Typen, Name über den Tabs, Löschknopf links in der Leiste, Fehlersprung mit Fokus (auch beim Test), Gedächtnis mit Rückfall, Tastatur/ARIA wie Dialoge, Umbruch bei schmalem Panel, Doku und Szenen.

**Extras, nicht jetzt:**
- Fehlerpunkt am Tab (`--size-dot`, `--color-danger-strong`) – nur sinnvoll, wenn es mehrere Fehler gleichzeitig gäbe (★, nur Renderer).
- Klebender Tab-Kopf unter `.properties-heading` (`top: var(--bar-md)`) – lohnt erst, wenn ein Tab wieder lang wird (★, nur Renderer).
- Tab-Gedächtnis pro Verbindung oder im Vault – niemand hat es verlangt (★, kleine Main-/Schema-Änderung).
- Deaktivieren/Duplizieren als Knöpfe im Editor – gehört laut 0.39.0 ins Kontextmenü (nicht jetzt).
