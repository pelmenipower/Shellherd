# Nachtrag 1 zu „Workspaces übersichtlich machen“ (0.43.0) – nach dem Nutzertest

Basis: `2026-12-17-workspace-rework-design.md` und `…-validation.md`, die weiter gelten, soweit dieser Nachtrag nichts anderes sagt. Branch `claude/feature/workspace-rework` (PR #80, noch nicht gemergt). Die Version bleibt 0.43.0.

## Nutzer-Rückmeldung (2026-12-17, wörtlich)

> geht alles! hier würde ich noch in den branch farbe einfügen. beim verwalten soltle man auch sehen können welche verbindungen da sind.

Rückfrage beantwortet: „Ja, Farbe je Workspace“. Sie wird im Vault gespeichert und synchronisiert. Geräte mit 0.42 oder älter müssen dann auf 0.43 aktualisiert werden, so wie bei den Ordnerfarben.

## Ä1 Farbe je Workspace

- **Datenmodell:** `Workspace.color?` im Format `#RRGGBB`, nur gespeichert, wenn gesetzt, mit Schema-Eintrag. Damit fällt R1 („keine neuen Vault-Felder“) für genau dieses eine Feld. Neu gilt R1a: Clients bis 0.42 verhalten sich bei einem eingefärbten Workspace wie bei gestalteten Ordnern (0.42, R3). Sie überspringen dann neue Stände als unlesbar. In CHANGELOG und Handbuch steht deshalb ein Hinweis: „alle Geräte auf 0.43 aktualisieren“. Der Merge mischt das Feld feldweise; ein Test belegt das. Die Validierung prüft, ob der Merge bei `workspaces` überhaupt feldweise arbeitet.
- **Eingabe:** Der Dialog „Workspaces verwalten“ bekommt je Zeile einen Farbwähler. Gewählt wird nur über den Farbwähler, dazu kommen ein lesbarer Wert und „Standardfarbe“, wie bei Verbindungen und Ordnern. Die Komponente wird wiederverwendet (`AppearanceFields` oder ein reiner Farbteil daraus), keine Kopie.
- **Anzeige:**
  - Umschalter in der Titelleiste: ein farbiger Punkt vor dem Namen.
  - Menü „Wechseln zu“: ein Punkt vor jedem Namen.
  - Willkommensseite (Zuletzt benutzt / Alle): ein Punkt vor jedem Namen.
  - Ohne Farbe: kein Punkt, aber gleicher Einzug, damit die Namen fluchten.
  - Kontrast wie bei den Ordnerfarben; die Farbe ist Schmuck und trägt keine Bedeutung.
- **Duplizieren** übernimmt die Farbe.

## Ä2 Verbindungen im Dialog „Verwalten“

- Jede Zeile zeigt unter der Zusammenfassung, welche Verbindungen der Workspace enthält: die Namen aus den gespeicherten Tabs (`views` → Bereiche → Tabs → Verbindungs-ID → Knotenname), in der Reihenfolge der Tabs, jeder Name nur einmal.
- Eine fehlende Verbindung (gelöscht) erscheint als „gelöschte Verbindung“ in gedämpfter Farbe.
- Lange Listen werden nach den ersten 6 Namen mit „+ N weitere“ gekürzt. Ein Klick auf „+ N weitere“ klappt die Liste innerhalb der Zeile auf. Das ist nur Anzeige, keine versteckte Funktion.
- Lokale Sonder-Tabs (Willkommen, lokale Container-Ansicht) zählen nicht als Verbindung.
- Die Namen sind reiner Text ohne Klickaktion: kein Verbinden aus dem Dialog.

## Abnahme

1. Im Dialog „Verwalten“ lässt sich je Workspace eine Farbe setzen und zurücksetzen. Der Punkt erscheint im Umschalter, im Menü und auf der Willkommensseite und übersteht einen Neustart.
2. Duplizieren übernimmt die Farbe. Ein Workspace ohne Farbe sieht aus wie vorher (kein Punkt, Namen fluchten).
3. Im Dialog „Verwalten“ zeigt jede Zeile die Verbindungsnamen, gelöschte als „gelöschte Verbindung“, ab 7 Namen mit „+ N weitere“.
4. Typecheck und vitest sind grün. Der run-app-Block `workspaces` ist um Farbe und Verbindungsliste erweitert und grün, mit 0 CSP-Meldungen und angesehenen Screenshots.
