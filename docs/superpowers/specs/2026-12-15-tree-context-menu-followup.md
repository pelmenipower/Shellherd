# Nachtrag 1 zu „Verbindungsbaum und Kontextmenü“ (0.39.0) – nach dem Nutzertest

Basis: `2026-12-15-tree-context-menu-design.md` und `…-validation.md` (bleiben gültig, soweit dieser Nachtrag nichts anderes sagt). Branch: `claude/feature/tree-context-menu` (PR #72, noch nicht gemergt, Version bleibt 0.39.0).

## Nutzer-Rückmeldung (2026-12-15, wörtlich)

> in den einstellungen sollten die optionalen Farben über eine picker laufen! .das doof! die icon sollten rechts von der Verbindung verschwinden! das ist doof! ich sagte ja alles über kontext. in den einstellugnen sollte es amchbar sein einzustellen was via doppeltklick passiert. die einstlelungen sollten so in tabs organisiert werden wie auch die allgemeinen einstellungen

## Rulings (Auslegung)

- R1: „Icons rechts von der Verbindung“ = alle Knöpfe in der Baumzeile, also die Schnellzugriffe **und** „…“. Alles geht über das Kontextmenü (Rechtsklick, Menütaste, Umschalt+F10). Kosten, falls falsch: „…“ wieder einbauen (klein).
- R2: „Schnellzugriffe“ bleiben als Leiste oben im Kontextmenü bestehen und bleiben konfigurierbar (Datenmodell `treeActions.quick` unverändert, kein Vault-Format-Bruch). Sie heißen in der UI ab jetzt „Leiste im Kontextmenü“.
- R3: „Optionale Farben über einen Picker“ = das Textfeld „Farbe (optional, #RRGGBB)“ in den Details des Verbindungseditors entfällt. Die Farbe wählt man nur noch über den Farbwähler unter „Darstellung“ (gibt es schon) plus „Standardfarbe“. Ordner haben kein Farbfeld.
- R4: „Einstellungen in Tabs wie die allgemeinen Einstellungen“ = der Dialog „Bedienung des Verbindungsbaums“ bekommt statt der Auswahl „Gilt für“ eine Tab-Leiste mit den sechs Typen, gleiche Optik und Tastatur wie der Einstellungsdialog. Der Verbindungseditor bleibt in diesem Schritt ohne Tabs (nicht eindeutig verlangt; wird dem Nutzer als Option genannt).
- R5: „Doppelklick einstellbar“ ist schon da, war aber nicht auffindbar. Er steht je Tab als erstes Feld, und der Einstieg in den allgemeinen Einstellungen heißt „Doppelklick und Kontextmenü…“. Kein Doppelklick pro einzelner Verbindung (nicht verlangt).

## Änderungen

### Ä1 Baumzeile ohne Knöpfe (VaultTree)
- Zeile = Einrückung, Auf-/Zuklapper, Symbol, Name, vorhandene Status-Badges. Keine `.tree-row-actions`, kein Schnellzugriff, kein „…“-Knopf, auch nicht bei Hover, Fokus oder Auswahl. Der Name nutzt die ganze Breite.
- Unverändert: Klick wählt, Doppelklick führt die eingestellte Aktion aus (`runTreeAction`, `ignoreRepeatClick` bleibt für den Doppelklick-Pfad), Enter wie bisher, F2, Entf, Rechtsklick, Menütaste und Umschalt+F10 öffnen das Menü an der Zeile. Das Menü gilt immer für die angeklickte Zeile.
- Toter Code fällt weg: Rendering der Schnellzugriffe, `TreeMoreIcon` (falls sonst unbenutzt), `visibleQuickActions` (falls sonst unbenutzt, samt Test), CSS für `.tree-row-actions`, Fokus-Rückgabe-Logik, die nur dem „…“-Knopf diente. Ein Esc im Menü bringt den Fokus auf den Namen-Knopf der Zeile zurück, wenn das Menü per Tastatur geöffnet wurde (darf, muss nicht; Restbefund M7 aus dem Review bleibt sonst bestehen).

### Ä2 Dialog „Bedienung des Verbindungsbaums“ mit Tabs (TreeActionsDialog)
- Statt `<select>` „Gilt für“: `role="tablist"` mit sechs `role="tab"`-Knöpfen (SSH, SFTP, Remotedesktop, Lokale Terminals und KI-Agenten, Kubernetes-Cluster, Ordner), Klassen `settings-tabs`/`settings-tab`, roving `tabIndex`, Pfeil links/rechts, Pos1, Ende wie in `SettingsDialog`. Panel `role="tabpanel"` mit `aria-labelledby` auf den aktiven Tab. Erster Tab = `initialGroup`.
- Die Tastatur-Logik der Tabs soll nicht kopiert werden: ein kleiner gemeinsamer Helfer (z. B. `src/renderer/src/tab-keys.ts`, rein, getestet), den beide Dialoge benutzen.
- Im Panel in dieser Reihenfolge: Hinweis auf den Geltungsbereich (Typ, ganzer Vault, Sync), **Doppelklick** (`<select>`, erstes Feld), Überschrift „Leiste im Kontextmenü“, Liste, Hinzufügen, Hinweise, Vorschau.
- Vorschau zeigt nur noch die Menüleiste (keine Hostzeile mit Symbolen mehr). Ist die Leiste leer, zeigt die Vorschau einen kurzen Text statt nichts.
- Entwurf über alle Tabs, „Speichern“ speichert alle Typen, „Abbrechen“ verwirft alles, „Standard wiederherstellen“ nur den aktiven Tab (wie bisher). Ein Tab, dessen Entwurf vom Gespeicherten abweicht, darf eine Markierung tragen (optional).
- Texte: alles, was von „Zeile“ oder „…“ spricht, wird angepasst oder entfernt; verwaiste Keys raus (de-DE und en-US).

### Ä3 Einstieg in den allgemeinen Einstellungen
- Einstellungen → Verbindungen: Knopf heißt „Doppelklick und Kontextmenü…“ (en: „Double-click and context menu…“), mit einem Satz Hinweis darunter, was man dort einstellt. Rechtsklick → „Einstellungen…“ bleibt.

### Ä4 Farbe nur per Farbwähler (ConnectionForm)
- Das Textfeld `connection:form.fields.color` entfällt samt Key (de/en). Der Farbwähler unter „Darstellung“ bekommt `id={`${prefix}-color`}`, `aria-invalid`/`aria-describedby` bei Fehler und eine Fehlermeldung darunter (wie andere Felder). Ein Fehler am Feld `color` öffnet die Details nicht mehr, sondern fokussiert den Farbwähler.
- „Standardfarbe“ bleibt. Neben dem Farbwähler steht der aktuelle Wert lesbar als Text (Hex oder „Standard“), damit man ohne Öffnen sieht, ob eine Farbe gesetzt ist.
- Gespeicherte Farben und das Schema bleiben unverändert.

### Ä5 Doku, Abnahme
- `docs/handbuch.md` und `docs/manual.md` (Abschnitt „Verbindungsbaum bedienen“ und Stellen, die das Bearbeiten-Symbol der Zeile nennen), CHANGELOG.md/CHANGELOG.en.md 0.39.0 (Einträge ersetzen, nicht neue Version), README-Punkt, `docs/design-system.md` Motion-Gate-Zeile zu `.tree-row-actions` entfernen.
- `.claude/skills/run-app/screens.mjs` Block `tree-actions` an die neue Zeile und die Tabs anpassen: Schritte mit Zeilenknöpfen werden über Rechtsklick/Menütaste/Doppelklick geprüft; neuer Prüfpunkt „keine Knöpfe in der Zeile, auch bei Hover und Auswahl“; Tab-Wechsel per Pfeiltaste im Dialog; Farbwähler statt Textfeld im Editor (nur ansehen, nichts Veränderndes gegen echte Gegenstellen). Screenshots `tree-row`, `tree-actions-dialog`, `tree-menu-host` neu.

## Abnahme
1. Keine Baumzeile hat Knöpfe, weder ohne noch mit Hover, Fokus oder Auswahl; lange Namen in Tiefe 2 sind bei 240 px Breite nur noch am Rand gekürzt.
2. Rechtsklick, Menütaste und Umschalt+F10 öffnen das Menü mit Kopf, Leiste und Gruppen wie bisher.
3. Doppelklick auf SFTP umstellen (über Einstellungen → Verbindungen → „Doppelklick und Kontextmenü…“, Tab SFTP oder SSH) wirkt sofort und nach Neustart.
4. Der Dialog hat Tabs; Pfeiltasten wechseln den Tab; Speichern übernimmt Änderungen aus mehreren Tabs auf einmal.
5. Im Verbindungseditor gibt es kein Hex-Textfeld mehr; Farbwähler setzt die Farbe, „Standardfarbe“ setzt sie zurück, der Wert steht lesbar daneben.
6. `npm run typecheck`, `npx vitest run` grün; run-app-Block `tree-actions` grün, 0 CSP-Meldungen.
