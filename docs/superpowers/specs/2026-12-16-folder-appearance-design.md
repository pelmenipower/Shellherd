# Ordner mit eigenen Symbolen und Farben (0.42.0)

Branch `claude/feature/folder-appearance` (Basis `claude/feature/multi-user-server`, PR direkt gegen `staging` nach Merge von #77).
Grundlage: `.superpowers/sdd/folder-appearance-research.md` – wird übernommen, soweit hier nichts anderes steht.

## Auftrag (Nutzer, 2026-12-16, wörtlich)

> Ordner Können andere Icon bekommen (mehr als die Verbindungen) und auch Farben!

## Umfang

1. **Datenmodell:** `FolderNode.icon?` und `FolderNode.color?` (wie bei Verbindungen: `color` als `#RRGGBB`). Gespeichert wird nur, was vom Standard abweicht. Die Vault-Version bleibt 2. Das Schema nimmt beide Felder auf, sonst gehen sie beim Speichern oder Sync verloren. Der Merge mischt beide Felder bereits feldweise; ein Test belegt das.
2. **Symbole:** 20 Ordnersymbole als Obermenge: `folder` (Standard), alle 7 Verbindungssymbole und 12 neue (Firma, Zuhause, Stern, Test, Produktion, Entwicklung, Sicherheit, Welt, Team, Werkzeug, Schloss, Archiv). Eigene SVGs im Stil von `ConnectionIcon`, neue Komponente `FolderIcon`. Labels de/en.
3. **Baum:** Die Ordnerzeile zeigt das gewählte Symbol. Die Farbe färbt nur das Symbol: keine Kante, keine Variante für offen/zu, keine Vererbung auf Kinder. Kontrast in hell und dunkel wie bei Verbindungsfarben.
4. **Editor:** Der Block „Symbol und Farbe“ wird aus `ConnectionForm` in eine gemeinsame Komponente `AppearanceFields` ausgelagert. Klassen und Ids bleiben, die bestehenden Tests von `ConnectionForm` wachen darüber. Der `FolderEditor` nutzt ihn zwischen Name und Kommentar. Die Farbe wird nur über den Farbwähler gesetzt, mit lesbarem Wert und „Standardfarbe“, ohne Hex-Textfeld. Die Symbolleiste bricht um, wenn sie nicht in eine Zeile passt.
5. Doku (handbuch, manual, CHANGELOG DE/EN, README-Punkt), Version 0.42.0, run-app-Block `folder-appearance` mit Screenshots.

## Rulings

- **R1:** Die Ordnersymbole sind eine Obermenge der Verbindungssymbole, damit ein Ordner zum Beispiel wie ein Server aussehen kann. Kosten, falls falsch: die Liste kürzen.
- **R2:** Die Farbe gilt nur für das eigene Symbol, nicht für Kinder. Vererbung würde die Farben der Verbindungen überdecken und wäre schwer zu erklären. Kosten: später als Option nachrüsten.
- **R3:** Ältere Clients (≤ 0.41) brechen den Sync ab, sobald ein Ordner gestaltet ist (strenger Vergleich im Merge). Das wird wie bei `treeActions` (0.39) akzeptiert, mit einem Hinweis im CHANGELOG: „alle Geräte aktualisieren“. Kosten: Nutzer mit gemischten Versionen müssen aktualisieren.
- **R4:** Die Farbe wird nur über den Farbwähler gesetzt, wie es der Nutzer für Verbindungen verlangt hat.

## Abnahme

1. Im Ordner-Editor gibt es den Block „Symbol und Farbe“ mit 20 Symbolen und dem Farbwähler. Speichern wirkt sofort im Baum.
2. Ein Ordner ohne eigene Wahl sieht aus wie bisher. Ein Vault ohne die neuen Felder lädt unverändert.
3. Die Farbe färbt nur das Ordnersymbol. Kinder behalten ihr eigenes Aussehen.
4. Der Verbindungseditor sieht nach dem Auslagern genauso aus wie vorher (Tests, Screenshot `connection-color`).
5. Symbol und Farbe überstehen Speichern, Sperren/Entsperren und einen Sync-Merge (Test).
6. `npm run typecheck` und `npx vitest run` sind grün. Der run-app-Block `folder-appearance` ist grün, mit 0 CSP-Meldungen und Screenshots in hell und dunkel.
