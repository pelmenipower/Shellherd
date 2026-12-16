# Verbindungsbaum: Schnellzugriffe, konfigurierbarer Doppelklick, neues Kontextmenü (Variante C)

Stand: 2026-12-15 · Version 0.39.0 · Branch `claude/feature/tree-context-menu` (gestapelt auf #71)

Bindende Vorgabe: `.superpowers/sdd/2026-12-15-tree-context-menu/user-brief-variante-c.md` (Nutzer). Recherche mit Code-Belegen: `.superpowers/sdd/tree-context-menu-research.md` (Abschnittsnummern unten = dort). Wo diese Spec schweigt, gilt die Recherche; wo sie der Vorgabe widerspricht, gilt die Vorgabe.

## Nutzerentscheidungen (2026-12-15)

- **Kubernetes am Host = verknüpfte Cluster.** Keine Erkennung auf dem Host, keine Main-Änderung. „Erkannte Dienste“ listet Cluster, deren `accessHosts` diesen Host enthalten (Recherche 2(3)).
- **Speicherort = Vault** (`VaultSettings.treeActions`, wandert per Sync wie `viewColors`).
- **Pro Verbindungstyp, 2 Schnellzugriffe in der Zeile** + fester „…“; das Menü zeigt die ganze Leiste.

## Umfang Stufe 1

1. **Aktionsmodell** `src/renderer/src/tree-actions.ts` (rein) nach Recherche 3.1: IDs `connect | files | edit | rename | docker | podman | cluster | containers | runtimes | setupCluster | accessHost | connectAll | toggle | none`, Gruppen `ssh | sftp | rdp | local | kubernetes | folder`, Standardbelegung = heutiges Verhalten (Doppelklick `connect` bzw. Ordner `toggle`; Schnell: ssh `[connect, files, edit]`, sftp/rdp/local/kubernetes `[connect, edit]`, folder `[edit, rename]`), `effectiveTreeActions` (filtert unbekannte, doppelte, gruppenfremde IDs; ungültiger Doppelklick → Standard), `treeActionState` (`ready | blocked(reason) | hidden`), `withTreeActions`. Löschen und Deaktivieren sind keine Aktions-IDs. IDs sind Vertrag: nur ergänzen, nie umbenennen.
2. **Zeile** (Recherche 3.2): höchstens 2 nicht-`hidden` Schnellzugriffe + fester „…“ (öffnet dasselbe Menü wie Rechtsklick, auch bei leerer Liste). Sichtbar nur bei Hover, Fokus oder Auswahl (`display: none` sonst → volle Namensbreite). Name mit Ellipsis, Tooltip vollständig. Zeilenhöhe unverändert. `blocked` = `aria-disabled` + Tooltip mit Grund, Klick zeigt Hinweis und öffnet nichts anderes. Doppelklick nur auf Name/freie Fläche des Namensknopfs → genau einmal die konfigurierte Aktion; Pfeil, Schnellzugriffe, „…“ lösen keine Zeilenaktion aus. Enter (Verbindung: verbinden; Ordner: auf/zu), F2, Entf, Menütaste unabhängig vom Doppelklick. Rechtsklick und Knöpfe nutzen die ID der Zeile, nie die Auswahl; Rechtsklick ändert die Auswahl nicht.
3. **Menü** (Recherche 3.3/3.4): `ContextMenu` bekommt additive Einträge `title` (Name · Typ) und `bar` (Schnellzugriff-Leiste, beschriftete Icons, Pfeil links/rechts in der Leiste). Neues reines Modul `vault-tree-menu.ts` (`treeMenuFor`) baut die Reihenfolge der Vorgabe: Kopf · Leiste · Öffnen (Standardaktionen, die nicht in der Leiste sind) · Erkannte Dienste (Docker/Podman nur bei `ready` mit Laufzeit; Cluster via `accessHosts`) · Weitere Hostfunktionen (Laufzeiten anzeigen, Container-Ansicht öffnen, Als Kubernetes-Cluster einrichten…) · Verwaltung (Bearbeiten, Umbenennen F2, Deaktivieren/Aktivieren) · Einstellungen… · getrennt Löschen… (Entf). Jede Aktion nur einmal, leere Gruppen entfallen, kein Untermenü. Kein Erstellungsblock und kein FTP-Eintrag im Host-, Verbindungs- oder Ordnermenü. Ordnermenü: zusätzlich „Neu in „X“…“, das das vorhandene Neu-Menü mit gebundenem Zielordner öffnet. Leere Fläche und Kindeinträge unverändert.
4. **Neu-Knopf** (Recherche 3.6): Zielordner = Ordner der Auswahl, bei ausgewählter Verbindung deren Ordner (statt Wurzel); „Neuer Ordner“ immer möglich, gleiches Ziel.
5. **Dialog** `TreeActionsDialog` (Recherche 3.5): Gilt-für-Auswahl der Gruppe (vorbelegt aus dem Menü), Hinweis zum Geltungsbereich, Doppelklick-Auswahl (inkl. „Keine Aktion“, „Auf-/Zuklappen“ wo sinnvoll), geordnete Schnellzugriff-Liste (Hinzufügen, Entfernen, Nach oben/unten, Alt+Pfeil), Vorschau (Zeile + Menüleiste, `aria-hidden`), Standard wiederherstellen (nur Entwurf), Abbrechen (verwirft alles), Speichern (`persistVault`). Erreichbar über Menü „Einstellungen…“ und Einstellungen → Verbindungen. Drag & Drop in der Liste gehört dazu (Vorgabe), als eigene Task nach dem Grunddialog.
6. **Speicher/Sync**: `treeActions?: Partial<Record<TreeActionGroup, { doubleClick?: string; quick?: string[] }>>` in `VaultSettings` und `VaultSettingsSchema` (Strings ≤ 40, `quick` ≤ 8), Sync-Roundtrip-Test.
7. **Ausführung** über eine Funktion `runAction(node, id)` in `VaultTree`, die die vorhandenen Handler nutzt; Zustand wird beim Ausführen geprüft (deaktiviert, Vault gesperrt/busy, Schutzabfragen der Handler bleiben). Konfigurierte Dienstaktion nicht verfügbar → Einstellung bleibt, kurzer Hinweis (`notify`), keine Ersatzsitzung. `docker`/`podman` bei unbekannter oder laufender Erkennung → ausführen (die Ansicht meldet selbst), bei `ready` ohne Laufzeit oder Fehler → Hinweis. Hover, Menü und Dialog starten nie eine SSH-Verbindung.

## Nicht in Stufe 1

Kubernetes-Erkennung auf dem Host; Belegung pro einzelner Verbindung; neue Kindknoten; Duplizieren/Adresse kopieren; Main-, IPC-, Preload-Änderungen.

## Dateien und Wellen

Wie Recherche Abschnitt 5 (T1–T8), mit T9 (Drag & Drop) als Pflicht statt optional. Version 0.39.0 (`npm run version:minor`), CHANGELOG DE/EN, Handbuch/Manual (Baum-Abschnitt), README-Feature-Liste, design-system.md (Motion-Gate: Dialog wie „Übrige Dialoge“, Zeilenknöpfe/Leiste ohne Bewegung).

## Abnahme

Die zehn Punkte aus Abschnitt 6 der Vorgabe, plus: typecheck und vitest grün; run-app-Screenshots von Hostzeile (Hover, Auswahl, 240 px, langer Name, Tiefe 2), offenem Hostmenü, Ordnermenü und Dialog mit Beispieldaten (Doppelklick SFTP, Schnell SSH · Docker · Bearbeiten); Doppelklick nach Umstellung öffnet genau eine SFTP-Ansicht; Belegung übersteht Sperren/Entsperren bzw. Neustart.
