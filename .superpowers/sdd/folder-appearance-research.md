# Recherche: Ordner mit eigenem Symbol und eigener Farbe

Branch `claude/feature/folder-appearance`, Ledger `.superpowers/sdd/2026-12-16-folder-appearance/progress.md`. Zielversion 0.42.0 (minor, neues Feature, Vault-Format bleibt Version 2).

## Auftrag (Nutzer, 2026-12-16, wörtlich)

> Ordner Können andere Icon bekommen (mehr als die Verbindungen) und auch Farben!

Gelesen: „mehr als die Verbindungen“ = Ordner bekommen eine größere Symbolauswahl als die sieben Verbindungssymbole. Farbe wie bei Verbindungen: nur über den Farbwähler, kein Hex-Textfeld (Ruling aus 0.39.0, `CHANGELOG.md:30`).

## 1. Bestand

| Was | Wo | Befund |
|---|---|---|
| Symbolnamen der Verbindungen | `src/shared/vault/appearance.ts:1-2` | `CONNECTION_ICONS` = terminal, server, database, desktop, cloud, network, files |
| Symbol-Komponente | `src/renderer/src/components/ConnectionIcon.tsx:20-34` | 24er-Pfade bei 16 px, `strokeWidth 1.5`, round; Farbe als `style={{ color }}` aufs SVG (`data-icon`), Labels über `app:icons.*` per Map mit vollen Literalen (`:4-7`) |
| Weitere Symbolsätze im selben Stil | `components/TreeActionIcon.tsx:4-20`, `components/ToolbarIcon.tsx:7-10` | gleicher Stil, Pfade für `files`, `tools`, `cluster` liegen schon vor |
| Block „Symbol und Farbe“ | `components/ConnectionForm.tsx:274-292` | `<fieldset class="connection-appearance">`, Symbolknöpfe mit `aria-pressed`, `<input type=color>` mit Startwert `#aeb3bc`, lesbarer Wert `.connection-color-value`, Knopf „Standardfarbe“; Fehler `color`/`icon` darunter |
| Farb- und Symbolprüfung | `src/renderer/src/connection-form.ts:245-246` | Hex `^#[\da-f]{6}$`, Symbol muss in `CONNECTION_ICONS` liegen |
| CSS des Blocks | `components/editor-ui.css:9-15, 24` | `.connection-icon-options` ohne `flex-wrap`; Knöpfe 28 px breit; `input[type=color]` 40 px |
| Ordnertyp | `src/shared/vault/types.ts:171-177` | `FolderNode` hat nur `id`, `type`, `name`, `comment`, `children` |
| Ordnerschema | `src/shared/vault/schema.ts:187-193` | kein `.strict()`, aber Zod 4 (`package.json:49`) entfernt unbekannte Schlüssel beim Parsen |
| Ordnereditor | `components/FolderEditor.tsx:17-67` | Name, Kommentar, Leiste mit „Löschen…“ zuerst; `onSave(name, comment)` |
| Speichern | `src/renderer/src/App.tsx:588-597` | `saveFolder(name, comment)` baut den Knoten neu und entfernt `comment`, wenn leer |
| Ordnerzeile im Baum | `components/VaultTree.tsx:75-77, 251` | festes Ordnersymbol `M3 7V5h7l2 2h9v13H3V7Z` über lokale `Icon`; Verbindung bekommt `ConnectionIcon` mit Farbe |
| Baum-CSS | `components/navigation-ui.css:4-8, 23` | `.tree-node-icon { color: var(--color-text-muted) }`; 3-px-Kante links nur für Ansichtsfarben (Unterzeilen) und Produktion (`--color-danger`) |
| Sync-Merge | `src/main/sync-prototype/vault-merge.ts:91, 145-147, 315-321` | `metadata = {name, comment, tags, color, icon}` wird feldweise gemischt, und zwar für alle Knoten, auch Ordner (`flatten` nimmt Ordner mit, `:93-106`) |
| Sync-Schemaprüfung | `vault-merge.ts:137-144` | `checkedVault` verlangt `raw == normalized`; was das Schema entfernt, lässt den Sync mit `Unsupported or normalized sync fields` scheitern |
| Vault-Laden | `src/main/vault/crypto.ts:103`, `src/shared/vault/migrations.ts:51-62` | `VaultSchema.parse` beim Entschlüsseln; v1-Migration kennt nur Ordner ohne Darstellung |
| Tests | `components/FolderEditor.test.ts`, `components/VaultTree.test.ts:29`, `components/ConnectionForm.test.ts:12-23, 78-80`, `src/shared/vault/schema.test.ts`, `vault-merge.test.ts:41, 270` | `renderToStaticMarkup`-Tests; ConnectionForm-Tests prüfen `type="color" id="…-color"`, `.connection-color-value`, genau eine `-icon`-Id |
| run-app | `.claude/skills/run-app/screens.mjs:1189-1198`, `:183-195` | Block `editor-tabs` Schritt 8 prüft den Ordnereditor (keine Tabs, kein `details`, „Löschen…“ zuerst); Demo-Ordner heißt „Staging“ (`demo-setup.mjs:196`) |
| Doku | `docs/handbuch.md:47-53`, `docs/manual.md:48-49`, `docs/design-system.md:364-366`, `CHANGELOG.md`, `CHANGELOG.en.md` | Handbuch nennt „sechs Symbole“ (sind sieben, Stand `appearance.ts`); Design-System listet die Farbausnahmen `ConnectionIcon.tsx:17` und `ConnectionForm.tsx:136` (Zeilen veraltet) |

Lücken: Ordner haben weder Felder noch Schema noch Editor noch Darstellung für Symbol und Farbe. Der Block „Symbol und Farbe“ existiert nur als Inline-JSX im Verbindungseditor. Der Baum kennt genau ein Ordnersymbol.

## 2. Empfehlung je Fläche

| Fläche | Entscheidung | Wert | Aufwand |
|---|---|---|---|
| Datenmodell `FolderNode.icon?`, `color?` + Schema | ja, optional, nur bei Abweichung gespeichert | ★★★ | shared, klein |
| Symbolsatz `FOLDER_ICONS` (20) + `FolderIcon.tsx` | ja, Obermenge der Verbindungssymbole | ★★★ | nur Renderer |
| Gemeinsamer Block `AppearanceFields` für beide Editoren | ja, Extraktion aus `ConnectionForm.tsx:274-292`, keine Kopie | ★★★ | nur Renderer |
| Ordnereditor: Block zwischen Name und Kommentar | ja | ★★★ | nur Renderer, `App.tsx` kleine Signaturänderung |
| Baum: Symbol und Farbe auf der Ordnerzeile | ja, Farbe nur aufs Symbol | ★★★ | nur Renderer |
| Merge-Test Ordner-Metadaten | ja, nur Test (Code reicht schon) | ★★ | Test |
| Farbe wirkt auf Kinder | nein (Begründung 2.6) | ★ | nicht jetzt |
| Offen/zu-Variante des Symbols | nein | – | nicht jetzt |
| Ordnersymbol im „Zielordner“-Select, Neu-Menü, Picker | nein (Picker zeigt keine Ordner; Select ist Text) | ★ | nicht jetzt |
| Farbe als 3-px-Kante der Ordnerzeile | nein, Kante ist Ansichtsfarbe/Produktion | – | nie |

### 2.1 Datenmodell, Schema, Kompatibilität

- `types.ts:171-177`: `icon?: FolderIconName; color?: string;` mit Kommentar „absent = Ordnersymbol, Standardfarbe“.
- `appearance.ts`: `FOLDER_ICONS` als `as const`-Tupel, `FolderIconName`. `CONNECTION_ICONS` bleibt unverändert (Toolbar hängt daran, `src/shared/toolbar.ts:4`).
- `schema.ts:187-193`: `icon: z.enum(FOLDER_ICONS).optional(), color: z.string().optional()`. Farbe im Schema bewusst so locker wie bei Verbindungen (`schema.ts:49`): ein Vault darf wegen einer Farbe nie unlesbar werden; der Editor prüft Hex, der Renderer wendet nur gültiges Hex an.
- Speicherregel in `saveFolder`: `icon` nur schreiben, wenn `!== 'folder'`; `color` nur, wenn gesetzt. Sonst beide Schlüssel entfernen (wie `comment` heute, `App.tsx:593-595`). Folge: Vaults, in denen niemand das Feature nutzt, bleiben byteidentisch.
- Vault-Version bleibt 2; v1-Migration (`migrations.ts:11-20`) unverändert, v1 hatte keine Ordnerdarstellung.
- **Alte Vaults** (ohne Felder): parsen unverändert, Baum zeigt Ordnersymbol in `--color-text-muted`, Editor zeigt „Ordner“ gedrückt und „Standard“.
- **Ältere Clients (≤ 0.41) über Sync:** Zod entfernt die Felder; `checkedVault` (`vault-merge.ts:142`) bricht den Sync-Lauf mit einem allgemeinen Fehler ab, sobald irgendein Ordner Symbol oder Farbe hat. Beim lokalen Öffnen einer solchen Datei (`crypto.ts:103`) gehen die Felder still beim nächsten Speichern verloren. Das ist dasselbe Verhalten wie bei jeder Felderweiterung seit `treeActions` (0.39) und `argoUrl`; es wird nicht gesondert behandelt, aber im CHANGELOG mit einem Satz genannt („alle Geräte auf 0.42 bringen“). Wegen der Speicherregel tritt es erst auf, wenn das Feature benutzt wird.
- **Merge:** `metadata` (`vault-merge.ts:91`) deckt `icon`/`color` für Ordner bereits ab: unabhängige Änderungen (Gerät A Symbol, Gerät B Farbe) mischen sich; gleiche Eigenschaft auf beiden Seiten anders = Konflikt `{ scope: 'metadata', field: 'icon' }` wie bei Verbindungen. Kein Codewechsel, nur Test. `connectionTarget`/„geändert“-Markierung betrifft nur Verbindungen, Ordner lösen keinen Punkt im Tab aus.
- Sync-Server sieht nur verschlüsselte Daten, kein Serverwechsel.

### 2.2 Symbolsatz für Ordner (20)

Obermenge: `folder` als Standard, die sieben Verbindungssymbole (gleiche Pfade, aus `ConnectionIcon.tsx:21-27` übernommen), zwölf neue. Namen beschreiben die Form, Labels den typischen Gebrauch (Kunde, Projekt, Umgebung).

| Name | de | en | Pfad (24er-Raster, Startwert; Umsetzer darf am 16-px-Raster nachziehen) |
|---|---|---|---|
| `folder` | Ordner | Folder | `M3 7V5h7l2 2h9v13H3V7Z` (Bestand `VaultTree.tsx:76`) |
| `terminal` … `files` | wie `app:icons.*` | | Pfade aus `ConnectionIcon.tsx` |
| `building` | Firma | Company | `M4 21V3h10v18M14 9h6v12M7 7h1m3 0h1M7 11h1m3 0h1M7 15h1m3 0h1M17 13h1m-1 4h1M3 21h18` |
| `home` | Zuhause | Home | `m3 11 9-8 9 8v10h-6v-6H9v6H3z` |
| `star` | Stern | Star | `m12 3 2.8 5.9 6.2.8-4.5 4.4 1.1 6.4L12 17.4l-5.6 3.1 1.1-6.4L3 9.7l6.2-.8z` |
| `flask` | Test | Test | `M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10` |
| `factory` | Produktion | Production | `M3 21V9l5 4V9l5 4V9l5 4V4h3v17H3z` |
| `branch` | Entwicklung | Development | `M6 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 7v10M18 9c0 4-12 3-12 8` |
| `shield` | Sicherheit | Security | `M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z` |
| `globe` | Welt | World | `M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18` |
| `users` | Team | Team | `M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0-2-5M21 20a6 6 0 0 0-5-6` |
| `tools` | Werkzeug | Tools | `m4 20 7-7m3-9a5 5 0 0 0-5 7l4 4a5 5 0 0 0 7-5l-4 2-4-4z` (Bestand `ToolbarIcon.tsx:9`) |
| `lock` | Schloss | Lock | `M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4` |
| `archive` | Archiv | Archive | `M3 4h18v4H3zM4 8v12h16V8M10 12h4` |

Reihenfolge im Editor genau so: Ordner zuerst, dann die bekannten sieben, dann die zwölf neuen. Keine Gruppenüberschriften, keine Suche; 20 Knöpfe in zwei bis drei Zeilen (Panel 420 px, `styles.css:82`; 12 Knöpfe à 28 px + Lücken = 380 px). Dafür bekommt `.connection-icon-options` `flex-wrap: wrap` (`editor-ui.css:13`), was auch dem Verbindungseditor im schmalen Fenster hilft.

Labels liegen im bestehenden Namensraum `app:icons.*` (`de-DE/app.json:388-396`, `en-US/app.json:388-396`); dreizehn neue Keys (`folder`, `building`, `home`, `star`, `flask`, `factory`, `branch`, `shield`, `globe`, `users`, `tools`, `lock`, `archive`). `toolbar:icons.tools` bleibt, wo es ist.

Neue Komponente `components/FolderIcon.tsx` nach dem Muster von `ConnectionIcon.tsx`: `FolderIcon({ icon = 'folder', color })`, `className="connection-icon"` (gleiche 16-px-Geometrie aus `terminal-ui.css:82`), `data-icon`, Label-Map `FOLDER_ICON_LABEL_KEYS` mit vollen Literalen, `folderIconLabel(icon)`. Pfade der sieben Verbindungssymbole werden aus `ConnectionIcon.tsx` importiert (dort `export const CONNECTION_ICON_PATHS`), nicht kopiert. Farbe nur anwenden, wenn `/^#[\da-f]{6}$/i` passt.

### 2.3 Darstellung im Baum

- `VaultTree.tsx:251`: `node.type === 'folder' ? <FolderIcon icon={node.icon} color={node.color} /> : <ConnectionIcon …/>`. Die lokale `Icon`-Funktion (`:75-77`) behält nur `chevron`.
- Farbe wirkt nur auf das Symbol (`currentColor` im SVG), nie auf den Namen, nie auf die Zeile, nie auf die 3-px-Kante. Begründung: Design-System Satz 3 („was gefärbt ist, ist ein Zustand“), die Kante ist Ansichtsfarbe bzw. Produktion (`navigation-ui.css:8, 12-18`), und bei Verbindungen ist es heute genauso. Die Nutzerfarbe ist Daten, die bestehende Ausnahme `design-system.md:365` wird um `FolderIcon.tsx` ergänzt.
- Kein Offen/zu-Wechsel des Symbols: Der Chevron zeigt den Zustand, und ein Stern oder eine Fabrik hat keine „offene“ Form. Das Ordnersymbol bleibt in beiden Zuständen gleich (wie heute).
- Kontrast hell/dunkel: frei gewählte Farbe wie bei Verbindungen, keine automatische Anpassung. Ein 16-px-Symbol ist kein Text; wer `#ffffff` im hellen Theme wählt, sieht es, und „Standardfarbe“ ist einen Klick entfernt. Der Farbwähler-Startwert bleibt `#aeb3bc` (= `--color-text-muted` dunkel). Ohne Farbe gilt wie heute `.tree-node-icon { color: var(--color-text-muted) }`.
- Suche im Baum (`searching`) und Umbenennen-Zeile: unverändert, die Zeile rendert das Symbol genauso.

### 2.4 Editor-UI

- Neue Komponente `components/AppearanceFields.tsx`, generisch über den Symbolnamen:
  `AppearanceFields<Name extends string>({ icons: readonly Name[]; icon: Name; color: string; renderIcon: (icon: Name, color?: string) => ReactNode; iconLabel: (icon: Name) => string; labels: { icons: string; color: string; colorTitle: string }; idPrefix: string; busy: boolean; error?: { field: 'icon' | 'color'; message: string }; onChange: (patch: { icon?: Name; color?: string }) => void })`.
  Markup, Klassen (`connection-appearance`, `connection-icon-options`, `connection-color-value`), Ids (`${prefix}-icon` nur am ersten Knopf, `${prefix}-color`, `${prefix}-color-value`, `-color-error`, `-icon-error`), `aria-pressed`, `title`, der Hex-Test fürs `value` und der Knopf „Standardfarbe“ ziehen 1:1 aus `ConnectionForm.tsx:274-292` um. Legende „Symbol und Farbe“ bleibt `connection:form.appearance.legend` für beide, weil der Wortlaut identisch ist; `iconsLabel`/`colorLabel`/`colorTitle` kommen als Props (Verbindung: „Verbindungssymbol“/„Verbindungsfarbe“; Ordner: neue Keys `vault:folderEditor.iconsLabel` „Ordnersymbol“, `colorLabel` „Ordnerfarbe“, `colorTitle` „Ordnerfarbe wählen“). Der Startwert `#aeb3bc` wird eine benannte Konstante in `AppearanceFields.tsx` mit Kommentar; die Ausnahme in `design-system.md:366` zeigt dann auf diese Datei.
- `ConnectionForm.tsx` ruft die Komponente im Panel „Allgemein“ auf; Verhalten und Markup bleiben gleich, `ConnectionForm.test.ts` muss ohne Änderung grün bleiben (das ist die Abnahme der Extraktion).
- `FolderEditor.tsx`: Zustand um `icon` (Start `folder.icon ?? 'folder'`) und `color` (Start `folder.color ?? ''`) erweitern; `saved`/`dirty`/„Verwerfen“ einbeziehen; Reihenfolge Name → Symbol und Farbe → Kommentar (Name bleibt oben, R1 der Tabs-Spec). Prüfung vor dem Speichern wie `connection-form.ts:245-246`: Farbe Hex oder leer (Meldung `connection:validation.colorInvalid` wiederverwenden), Symbol in `FOLDER_ICONS`. Weiterhin keine Tabs, kein `details`, „Löschen…“ zuerst (`screens.mjs:1195` prüft das).
- `onSave` wird `onSave(fields: { name: string; comment: string; icon: FolderIconName; color: string })`; `App.tsx:588-597` schreibt nach der Speicherregel aus 2.1. Kein Main-Wechsel, kein IPC-Wechsel: `persistVault` nimmt den ganzen Vault.
- Farbwähler-only: kein Textfeld, der Wert steht lesbar daneben (`.connection-color-value`), „Standardfarbe“ setzt zurück. Unverändert zur Verbindung.

### 2.5 Neuer Ordner, Umbenennen, Kontextmenü

Unverändert. „Neuer Ordner“ (`sidebar-create-form`) legt weiter nur mit Namen an; Symbol und Farbe kommen über Rechtsklick → „Bearbeiten…“. Kein Eintrag „Farbe…“ im Kontextmenü (Menüs sind seit 0.39 gruppiert und bewusst knapp).

### 2.6 Wirkt die Ordnerfarbe auf Kinder? Nein.

- Verbindungen haben eigene Farbe; Vererbung bräuchte eine Vorrangregel, die im Baum, in den Terminal-Tabs (`TerminalTabs.tsx`) und im Picker gleich aussehen müsste. Das ist Komplexität ohne Auftrag.
- Die Ordnerfarbe ist Orientierung im Baum („Kunde X ist blau“); die Einrückung unter dem farbigen Ordner reicht, um die Zugehörigkeit zu sehen.
- Wer alle Verbindungen eines Ordners färben will, färbt die Verbindungen. Vererbung kann später als Extra kommen („Kinder ohne eigene Farbe erben“), dann mit eigener Spec.

## 3. Regeln und Risiken

- Nicht getan: Vererbung, Offen/zu-Varianten, Kante statt Symbol, Symbole im „Zielordner“-Select, Gruppen oder Suche im Symbolwähler, eigenes Symbolset für Verbindungen erweitern, Kontextmenü-Einträge, Schema-`.strict()`, Vault-Versionssprung.
- Sicherheit: Farbe ist Nutzerdaten im Inline-`style` (React setzt Eigenschaften einzeln, kein CSS-Injection-Pfad); trotzdem Hex-Prüfung im Editor und im Renderer. Keine neuen IPC-Kanäle, kein Main-Code.
- Ältere Clients und Sync (2.1): Sync-Lauf scheitert, bis alle Geräte auf 0.42 sind; CHANGELOG-Satz. Keine Sonderbehandlung.
- `ConnectionForm.test.ts:12-23, 78-80` ist der Wächter der Extraktion: Klassen und Ids dürfen sich nicht ändern. Klassennamen `connection-*` werden bewusst für beide Editoren beibehalten (Ruling-Vorschlag: Umbenennen in `.appearance-*` brächte nur Diff).
- `i18n-catalog.test.ts`: neue Keys in de und en, Label-Maps mit vollen Literalen; verwaiste Keys zwischen Welle 1 und 2 vermeiden, indem T1 die Keys zusammen mit `FolderIcon.tsx` (Verwender) liefert und die Ordner-Editor-Keys erst in T3 angelegt werden.
- `design-tokens.test.ts`: keine CSS-Farbliterale; das einzige neue CSS ist `flex-wrap: wrap`.
- Handbuch nennt „sechs Symbole“ (`handbuch.md:48`, `manual.md:49`); beim Nachziehen auf „sieben“ korrigieren.

## 4. Zerlegung in Tasks

| Task | Dateien (exklusiv) | Inhalt | Abhängig von |
|---|---|---|---|
| **T1 Modell + Symbole** | `src/shared/vault/appearance.ts`, `types.ts`, `schema.ts`, `schema.test.ts`, `components/FolderIcon.tsx`, `components/FolderIcon.test.ts`, `components/ConnectionIcon.tsx` (nur `export` der Pfade), `src/shared/locales/de-DE/app.json`, `en-US/app.json` | `FOLDER_ICONS`, `FolderIconName`, Felder, Schema, 13 Label-Keys, Komponente; Tests: Schema nimmt `icon`/`color`, lehnt unbekanntes Symbol ab, Ordner ohne Felder unverändert; jedes Symbol hat Pfad und Label; `FOLDER_ICONS` enthält alle `CONNECTION_ICONS` und ist eindeutig | – |
| **T2 AppearanceFields** | `components/AppearanceFields.tsx`, `components/ConnectionForm.tsx`, `components/editor-ui.css` | Extraktion, `flex-wrap`, Konstante für `#aeb3bc`; `ConnectionForm.test.ts` bleibt unverändert grün | – |
| **T3 Ordnereditor** | `components/FolderEditor.tsx`, `components/FolderEditor.test.ts`, `src/renderer/src/App.tsx` (nur `saveFolder` und Aufruf), `de-DE/vault.json`, `en-US/vault.json` | Block, Zustand, Prüfung, Speicherregel; Tests: `type="color" id="…-color"`, kein Hex-Textfeld, 20 Symbolknöpfe, `folder` gedrückt, „Standard“ sichtbar, keine Tabs/`details`, „Löschen…“ zuerst | T1, T2 |
| **T4 Baum** | `components/VaultTree.tsx`, `components/VaultTree.test.ts` | `FolderIcon` auf der Ordnerzeile; Tests: `data-icon="star"` plus `style="color:#…"`, Standardordner ohne `style`, Zeile hat weiter nur Toggle und Namensknopf (`:29`) | T1 |
| **T5 Merge-Test** | `src/main/sync-prototype/vault-merge.test.ts` | Ordner: Symbol links, Farbe rechts → beide im Ergebnis, 0 Konflikte; Symbol beidseitig verschieden → `metadata`/`icon`; Portable-Roundtrip behält die Felder | T1 |
| **T6 Doku + Version** | `docs/handbuch.md`, `docs/manual.md`, `docs/design-system.md` (Ausnahmen `:364-366`), `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | Absatz nach `handbuch.md:51` („Ordner haben unter Rechtsklick → Bearbeiten… denselben Block mit 20 Symbolen …“), „sieben“ statt „sechs“, 0.42.0 per `npm run version:minor`, Hinweis auf gleiche Version aller Geräte | T3, T4 |
| **T7 run-app** | `.claude/skills/run-app/screens.mjs`, `SKILL.md` (Blockliste) | Block `folder-appearance`: Staging → Rechtsklick → Bearbeiten → Symbol „Stern“ klicken → Farbe über `evaluate` (`input.value='#60a5fa'` + `input`/`change`-Event, nativer Wähler ist nicht steuerbar) → Speichern → Shot `folder-appearance-editor.png`; Baum: `.vault-tree-row [data-icon="star"]` mit `style` → Shot `folder-appearance-tree.png`; danach „Standardfarbe“ + „Ordner“ zurück, Shot entfällt; 0 CSP; `editor-tabs` Schritt 8 bleibt grün | T3, T4 |

Wellen: **1** = T1 ∥ T2 · **2** = T3 ∥ T4 ∥ T5 · **3** = T6 ∥ T7. Nach jeder Welle `npm run typecheck` und `npx vitest run`; nach Welle 3 run-app.

## 5. Minimale erste Stufe gegenüber Extras

**Stufe 1 (dieser Branch):** T1–T7. Ergebnis: Ordner haben Symbol (20) und Farbe, gesetzt im Ordnereditor im gleichen Block wie bei Verbindungen, sichtbar im Baum, gesynct und gemischt wie Verbindungs-Metadaten, dokumentiert, mit Screenshots.

**Extras (nicht jetzt, je eigene Entscheidung):** Vererbung der Farbe auf Kinder ohne eigene Farbe; Ordnersymbol im „Zielordner“-Select und in „Neu in „X“…“; Symbol schon beim Anlegen wählen; weitere Symbole für Verbindungen (Obermenge dann teilen); Gruppen im Symbolwähler, sobald es mehr als ~30 werden.

## Rulings (Vorschlag für die Spec)

- R1: `FOLDER_ICONS` ist eine Obermenge von `CONNECTION_ICONS` plus `folder` plus zwölf neue, Reihenfolge fest — Kosten: zwei bis drei Knopfzeilen im Editor.
- R2: Farbe nur aufs Symbol, nie Kante, Text oder Zeile — Kosten: dezenter als eine Kante.
- R3: Keine Vererbung auf Kinder — Kosten: Massenfärbung bleibt Handarbeit.
- R4: Ein gemeinsamer Block `AppearanceFields`, Klassen `connection-*` bleiben — Kosten: Name passt nicht ganz, dafür kein Test- und CSS-Diff.
- R5: `icon`/`color` nur bei Abweichung gespeichert; ältere Clients scheitern beim Sync erst, wenn ein Ordner gestaltet ist — Kosten: ein CHANGELOG-Satz, keine Sonderbehandlung.
- R6: Version 0.42.0, PR direkt gegen staging nach #77 (Ledger).
