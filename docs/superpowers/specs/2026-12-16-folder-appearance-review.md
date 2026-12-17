# Review: Ordner mit eigenen Symbolen und Farben (0.42.0)

Geprüft: `git diff 337c6ad HEAD` auf `claude/feature/folder-appearance` (HEAD `27c7ebe`, 11 Commits). Darin sind die beiden Fixes cfc1670 (lokale Shells „Verbinden“) und 9322228 („+“ neben „Leerer Bereich“) sowie das Feature.
Maßstab: `2026-12-16-folder-appearance-design.md`, bindend `2026-12-16-folder-appearance-validation.md` (B1–B4, K1–K9, R1–R10, Vertrag 3.1–3.8), `CLAUDE.md`, `docs/design-system.md`.

Selbst nachgeprüft:
- `npm run typecheck` ist grün.
- `npx vitest run` über die 9 betroffenen Dateien (AppearanceFields, FolderEditor, FolderIcon, VaultTree, ConnectionForm, schema, vault-merge, i18n-catalog, design-tokens) ergibt 222/222 grün.
- Angesehen: die Screenshots `folder-appearance-editor`, `folder-appearance-tree`, `folder-appearance-tree-light`, `connection-color` und `empty-pane`.

**Urteil: ready to merge (mit Minor-Nachbesserungen).** 0 Critical, 0 Important, 5 Minor.

---

## 1. Sicherheit

- **Main, IPC, kubeconfig:** Kein Main-Code geändert, kein neuer IPC-Kanal. Die kubeconfig, der Bestätigungspfad und „Nur lesen“ sind nicht berührt.
- **Exec:** Es gibt keine Exec ohne Klick. Die Fix-Commits ändern nur ein Label (`connection.json`) und eine CSS-Regel.
- **Secrets:** Keine Secrets im Diff. Der run-app-Block nutzt nur das synthetische Demo-Passwort, wie die bestehenden Blöcke.
- **Farbe als Nutzerdatum:**
  - `FolderIcon` setzt sie nur nach `isHexColor` als React-Style-Objekt (`FolderIcon.tsx:33`, R10).
  - `ConnectionIcon` ist vertragsgemäß unverändert (K3).
  - Es gibt keinen Injektionspfad.
- **Sync-Server:** Er sieht weiter nur Chiffrat.

## 2. Schwerpunkte des Auftrags

### 2.1 Speicherung ohne neue Felder (K8)

`App.tsx:590-606` (`saveFolder`) entspricht wörtlich Vertrag 3.6:
- Es verengt auf `folder`.
- Es löscht `comment`, `icon` und `color`.
- `icon` wird nur gesetzt, wenn er `!== 'folder'` ist, `color` nur, wenn sie nicht leer ist.

Ein ungestalteter Ordner bekommt so dieselben Schlüssel in derselben Reihenfolge wie vor dem Feature: `id, type, name, children`, danach `comment`, falls gesetzt. Damit ist er byteidentisch.

Auch das Schema fügt keine `undefined`-Schlüssel ein (`schema.test.ts`: „parses a folder without the keys“). Wer den Ordner nicht anfasst, erzeugt deshalb keinen Unterschied im Vault, und R3 greift erst bei echter Nutzung.

Einschränkung: Für `saveFolder` gibt es keinen automatisierten Test, siehe M1.

### 2.2 Sync- und Schema-Kompatibilität (R3 neu gefasst)

- **Schema:** `schema.ts:192-193` übernimmt `icon: z.enum(FOLDER_ICONS).optional()` und `color: z.string().optional()`. Das ist wie im Vertrag. Die Vault-Version bleibt 2, `migrations.ts` ist unberührt.
- **Merge:** Er mischt `icon` und `color` von Ordnern feldweise (`vault-merge.ts:91`, `flatten`). `splitDocument` überspringt Ordner. Der Test `vault-merge.test.ts:336-345` belegt drei Fälle:
  - Feldweise Übernahme ohne Konflikt.
  - Einen Konflikt bei verschiedenen `icon`.
  - Den Roundtrip über `splitVaultForSync` und `materializeVault`.
- **R3-Ursache:** Sie ist mit `vault-merge.test.ts:346-353` belegt. Ein unbekanntes Feld oder `icon:'rocket'` lässt `portable` und `validatePortableVault` mit `Unsupported` scheitern.
- **Texte:** CHANGELOG DE/EN (`CHANGELOG.md:9-10`, `CHANGELOG.en.md:9-10`), Handbuch (`handbuch.md:53`), Manual (`manual.md:54`) und README (`README.md:33`) stimmen wörtlich mit Abschnitt 7 der Validierung überein. Beide CHANGELOGs haben 4 Punkte (Parität).
- **Inhalt der Texte:** Sie beschreiben das tatsächliche Verhalten, wie es in Validierung 1.3 hergeleitet ist: keine Übernahme mehr, „übersprungen“, später der Fehler zur Historie.

### 2.3 Kontrast der Ordnerfarbe

Die Farbe wird wie bei Verbindungen unverändert angewendet. Die Spec verlangt nur „wie bei Verbindungsfarben“, das ist erfüllt. Gemessen mit der Demo-Farbe `#60a5fa`:

| Thema | Hintergrund | Kontrast |
|---|---|---|
| dunkel | Panel `#151d2a` | 6.66:1 |
| dunkel | Auswahl `#2e2620` | 5.84:1 |
| hell | Panel `#f8f6f3` | 2.36:1 |
| hell | Auswahl `#f5dfcc` | **1.97:1** |

Im hellen Thema liegt der Wert unter 3:1 (WCAG 1.4.11, Grafik). Im Shot `folder-appearance-tree-light` ist der Stern auf der orangen Auswahl gerade noch erkennbar. Der Name daneben bleibt in Textfarbe, die Information geht also nicht verloren. Für Verbindungsfarben gilt seit 0.x dasselbe. Siehe M2: ACCEPTED, kein Fix in dieser Welle.

### 2.4 `AppearanceFields` verändert den Verbindungseditor nicht (K6, Abnahme 4)

- Das Markup ist 1:1 umgezogen: Attributreihenfolge, Ids `-icon`, `-color`, `-color-value`, `-color-error` und `-icon-error`, `aria-describedby`/`aria-invalid`, Fallback `#aeb3bc` als `APPEARANCE_PICKER_FALLBACK`.
- Der Aufruf in `ConnectionForm.tsx:275-279` entspricht wörtlich Vertrag 3.4.
- Die einzige CSS-Änderung ist `editor-ui.css:13` (`flex-wrap: wrap`). Für die 7 Verbindungssymbole ändert das nichts: Flex-Zeilen brechen nach der max-content-Breite um, und die Leiste bleibt einzeilig. Shot `connection-color` zeigt: Symbole und Farbfeld stehen in einer Zeile, „Standardfarbe“ bricht in die zweite. Grund ist die Panelbreite und `.connection-appearance-controls { flex-wrap: wrap }`, das schon vor dem Feature galt.
- `ConnectionForm.test.ts`: Die Wächter-Tests (Regex auf `<input type="color" id=`, genau eine `-icon`-Id) sind im Feature unverändert. Die einzige Änderung in der Datei ist der additive Test aus Fix cfc1670, der vor dem Refactor 8a98c41 liegt (`git log` auf die Datei). Das widerspricht K6 nicht.
- Die run-app-Blöcke `tree-actions` und `editor-tabs` sind laut Auftrag grün.

## 3. Zusammenspiel und Abdeckung der Spec

| Punkt | Stelle | Befund |
|---|---|---|
| 3.1 `appearance.ts` | `appearance.ts:4-10` | wörtlich |
| 3.2 Typen/Schema | `types.ts:176-179`, `schema.ts:192-193` | wörtlich |
| 3.3 `CONNECTION_ICON_PATHS`, `FolderIcon` | `ConnectionIcon.tsx:20`, `FolderIcon.tsx` | wörtlich. 7 Pfade per Spread, Label-Map mit vollen Literalen, `satisfies` |
| 3.4 `AppearanceFields` | `AppearanceFields.tsx` | wörtlich. Rückgabetyp `ReactNode` statt `JSX.Element`, ohne Folgen |
| 3.5 `FolderEditor` | `FolderEditor.tsx:26-58`, `:69-73`, `:81` | Reihenfolge der Prüfungen, `dirty`, „Verwerfen“, Fehler-Löschen: wörtlich |
| 3.6 `saveFolder` | `App.tsx:590-606` | wörtlich |
| 3.7 Baum | `VaultTree.tsx:252` | wörtlich. Die Suche nutzt dasselbe `renderNode` |
| 3.8 CSS | `editor-ui.css:13` | wörtlich. Kein neues Token, keine Bewegung |
| K4/K5 | `handbuch.md:48`, `manual.md:49`, `design-system.md:365-366` | erfüllt |
| K2/K9 i18n | `app.json` (13), `vault.json` (3) | Keys je de/en, Wortlaut nach Tabelle 7.1. `connection:validation.*` wiederverwendet |
| R8 | Picker, Selects, Tabs, Dialoge | unverändert |
| R9 | Neu-Ordner, Kontextmenü | unverändert |
| B4/T6 run-app | `screens.mjs:1201-1285` | nativer Setter, Shots dunkel und hell, Sperren/Entsperren, Zurücksetzen. Usage-Zeile und `SKILL.md` ergänzt |
| Fix cfc1670 | `connection.json` de/en, Test `ConnectionForm.test.ts:92-97` | alle `form.connect.*`-Keys weiter benutzt (`ConnectionForm.tsx:45-46`) |
| Fix 9322228 | `terminal-ui.css:34` | `flex: 0 1 auto` mit Ellipsis. `.pane-header-spacer` (`SplitTerminalArea.tsx:429`) schiebt die Aktionen nach rechts. Shot `empty-pane` korrekt |

Bekannte Abweichung T6 (leeres `style=""` nach „Standardfarbe“) ist **ACCEPTED**:
- Das ist nur DOM-Rest von React. Der Vault ist sauber (2.1).
- Der Block prüft auf `!!getAttribute('style')`, ein leerer String gilt als „ohne“.
- Der Unit-Test `VaultTree.test.ts` belegt für frisches Rendern „kein style“.

---

## 4. Befunde

### Critical

Keine.

### Important

Keine.

### Minor

**M1 – K8 („nie `icon:'folder'`, nie `color:''`“) hat keinen automatisierten Wächter.**
`src/renderer/src/App.tsx:590-606`. Die Logik steht inline in `App.tsx` und wird von keinem Test erreicht. Der run-app-Block prüft nur das SVG, nicht den gespeicherten Knoten.
Fehlerszenario: Ein späterer Umbau setzt zum Beispiel `{ icon, color }` ohne Bedingung. Dann landen `icon:'folder'` und `color:''` im Vault. Jeder Ordner, der nur umbenannt wird, löst damit R3 bei ≤ 0.41-Geräten aus, obwohl niemand etwas gestaltet hat. Typecheck und Tests blieben grün.
Fix: Den Rumpf des `updateNode`-Callbacks als reine Funktion herausziehen:
- Neue Datei `src/renderer/src/folder-edit.ts`: `export function applyFolderEdit(node: FolderNode, values: FolderEditorValues): FolderNode`. `FolderEditorValues` kommt als Typimport aus `./components/FolderEditor`. Der Inhalt ist 1:1 der heutige Block ab `const rest`.
- `App.tsx` ruft `node.type !== 'folder' ? node : applyFolderEdit(node, { name, comment, icon, color })` auf.
- Neuer Test `src/renderer/src/folder-edit.test.ts` (`// @vitest-environment node`) prüft:
  1. `{icon:'folder', color:''}` auf einem Ordner mit `icon:'star', color:'#60a5fa', comment:'x'` und `comment:''` ergibt ein Objekt ohne die Schlüssel `icon`, `color` und `comment`.
  2. `JSON.stringify` eines ungestalteten Ordners nach `applyFolderEdit` mit gleichem Namen ist identisch zur Eingabe (Schlüsselreihenfolge).
  3. `{icon:'star', color:'#60a5fa'}` wird übernommen, Name und Kommentar werden getrimmt.
  4. `children` bleibt dieselbe Referenz.

**M2 – Ordnerfarbe im hellen Thema unter 3:1 (ACCEPTED).**
`src/renderer/src/components/FolderIcon.tsx:33` (und `ConnectionIcon.tsx:31`).
Fehlerszenario: Wer im dunklen Thema ein helles Blau oder Gelb wählt, sieht im hellen Thema auf der Auswahlfarbe ein kaum erkennbares Symbol (gemessen 1.97:1).
Spec Umfang 3 verlangt ausdrücklich „wie bei Verbindungsfarben“, und das ist erfüllt. Kein Fix in diesem PR. Als Folgeidee für beide Symboltypen gemeinsam ist eine Token-Regel im hellen Thema denkbar, zum Beispiel ein `color-mix` mit `--color-text`. Sie braucht einen Motion-Gate-freien Token-Eintrag und eine eigene Spec.

**M3 – `AppearanceFields.test.ts` deckt nicht alle Prüfpunkte aus T2 ab.**
`src/renderer/src/components/AppearanceFields.test.ts:15-32`. Es fehlen:
- der Wert „Standard“ ohne Farbe,
- `aria-invalid="true"` bei Farbfehler,
- der Icon-Fehlerzweig (`x-icon-error`),
- `<input type="color" id="x-color"` in dieser Attributreihenfolge (heute nur indirekt über `ConnectionForm.test.ts`).

Die Datei nutzt 2 statt 3 Dummy-Symbolen. Das ist unkritisch, die Lücken sind es nicht ganz.
Fehlerszenario: Eine Änderung an `AppearanceFields`, die nur den Ordnereditor betrifft (etwa ein vertauschtes `aria-invalid`), fällt erst im run-app auf oder gar nicht.
Fix: Im bestehenden Test ergänzen:
- `expect(render()).toContain('>Standard</span>')`.
- `expect(render()).toMatch(/<input type="color" id="x-color"/)`.
- Im Farbfehlerfall `aria-invalid="true"`.
- Einen Fall `error: { field: 'icon', message: 'F' }` mit `id="x-icon-error"` und ohne `x-color-error`.

Die Labels kommen aus `useT()`. Die erwarteten deutschen Texte wie in `FolderEditor.test.ts` verwenden.

**M4 – Neuer Doku-Absatz verschmilzt mit dem folgenden Satz.**
`docs/handbuch.md:53-54`, `docs/manual.md:54-55`.
Fehlerszenario: Nach dem neuen Absatz fehlt die Leerzeile. Markdown rendert „Ordner bekommen …; bring dann alle Geräte auf 0.42. Die Eigenschaften öffnest du über Rechtsklick …“ als einen Absatz. Der Sync-Hinweis geht so im Fließtext über das Öffnen des Editors unter. Validierung 7.3 verlangt einen „neuen Absatz“.
Fix: In beiden Dateien eine Leerzeile direkt nach Zeile 53 (handbuch) bzw. 54 (manual) einfügen. Der Wortlaut bleibt unverändert.

**M5 – Ledger nicht nachgeführt.**
`.superpowers/sdd/2026-12-16-folder-appearance/progress.md:13`. Alle Stufen stehen auf `[ ]`, obwohl Konzept, Spec, Validierung, Umsetzung und Doku erledigt sind. Die Rulings der Validierung (R1–R10, R3 korrigiert) fehlen in der Ruling-Liste.
Fehlerszenario: Eine fortgesetzte Sitzung liest den Ledger und startet Stufen neu oder nennt am Ende die Rulings nicht (Pipeline-Regel).
Fix: Häkchen für Konzept bis Doku/Version setzen. Unter „Rulings“ je eine Zeile mit Verweis „R1–R10 siehe `docs/superpowers/specs/2026-12-16-folder-appearance-validation.md` §5 (R3 korrigiert: alte Geräte übernehmen still nichts mehr, später Historienfehler)“ ergänzen.

---

## 5. Fix-Welle (eine Welle, 2 Umsetzer, Dateien exklusiv)

| Umsetzer | Befunde | Dateien (exklusiv) |
|---|---|---|
| **U1 Code + Tests** | M1, M3 | `src/renderer/src/folder-edit.ts` (neu), `src/renderer/src/folder-edit.test.ts` (neu), `src/renderer/src/App.tsx` (nur `saveFolder` + Import), `src/renderer/src/components/AppearanceFields.test.ts` |
| **U2 Doku** | M4, M5 | `docs/handbuch.md`, `docs/manual.md`, `.superpowers/sdd/2026-12-16-folder-appearance/progress.md` |

M2 ist ACCEPTED, kein Umsetzer.

Danach `npm run typecheck` und `npx vitest run` ausführen, beide müssen grün sein. Ein erneuter run-app-Lauf ist nicht nötig: M1 ändert `saveFolder` nur strukturell, Verhalten und DOM bleiben gleich. Wer sichergehen will, führt den Block `folder-appearance` erneut aus.
Keine neuen i18n-Keys, kein CSS, keine Versionsänderung. Die CHANGELOG-Punkte bleiben, die Fixes sind intern bzw. reine Doku-Formatierung.

---

## Nachprüfung

Geprüft: `git diff 27c7ebe HEAD` (Fix-Commits `a7e4040`, `8c8e1ee`). `npx vitest run` auf `folder-edit.test.ts` und `AppearanceFields.test.ts` ergibt 10/10 grün. Typecheck und die volle Suite sind laut Auftrag grün.

| Befund | Status | Beleg |
|---|---|---|
| M1 | ADDRESSED | `folder-edit.ts:6-15`: Der Rumpf ist zeichengleich zum alten Callback in `App.tsx` (27c7ebe, Z. 594-604): `rest`-Kopie, `delete` der drei Schlüssel, dieselbe Spread-Reihenfolge, dieselben Bedingungen. `App.tsx:594` ruft `node.type !== 'folder' ? node : applyFolderEdit(node, { name, comment, icon, color })` auf. Signatur, Guard (`!vault \|\| busy \|\| selectedNode?.type !== 'folder'`) und `persistVault` von `saveFolder` sind unverändert, das Verhalten ist also gleich. Der unbenutzte Import `DEFAULT_FOLDER_ICON` wurde entfernt; `FolderNode` wird in `App.tsx:568` weiter gebraucht. `folder-edit.test.ts` deckt alle 4 geforderten Fälle ab, darunter die Byte-Identität per `JSON.stringify` und die `children`-Referenz. |
| M2 | ACCEPTED | unverändert, wie im Review entschieden |
| M3 | ADDRESSED | `AppearanceFields.test.ts:33-46`: „Standard“, Regex `<input type="color" id="x-color"`, kein `aria-invalid` ohne Fehler, `aria-invalid="true"` beim Farbfehler, Icon-Fehler mit `x-icon-error` und ohne `x-color-error` |
| M4 | ADDRESSED | `handbuch.md:54` und `manual.md:55` sind jetzt Leerzeilen, der Wortlaut ist unverändert |
| M5 | ADDRESSED (mit Rest, siehe N1) | `progress.md:18-27`: Verlauf mit Häkchen und Commits sowie Rulings R1–R10 mit Verweis auf die Validierung, R3 korrigiert |

### Neue Befunde im Fix-Diff

**N1 (Minor) – Die alte „Stand“-Zeile im Ledger widerspricht dem neuen Verlauf.**
`.superpowers/sdd/2026-12-16-folder-appearance/progress.md:13`: Alle Stufen stehen weiter auf `[ ]`, während `:18-20` sie als erledigt führen.
Fehlerszenario: Eine fortgesetzte Sitzung liest zuerst „Stand“ und hält Konzept bis Doku für offen.
Fix: Zeile 13 auf `[x]` bis Doku/Version setzen oder durch einen Verweis auf „Verlauf“ ersetzen. Beim Abschluss außerdem „Fix-Welle“ und „Nachprüfung“ in `:20` abhaken.

Sonst gibt es keine neuen Fehler. Der Fix enthält keinen Main-Code, kein IPC, keine i18n-Keys und kein CSS.

**Urteil: ready to merge.** 4 ADDRESSED (M1, M3, M4, M5), 1 ACCEPTED (M2), 0 NOT ADDRESSED, 1 neuer Minor (N1, nur Ledger).
