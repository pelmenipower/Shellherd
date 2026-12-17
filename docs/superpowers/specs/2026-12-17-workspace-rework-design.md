# Workspaces übersichtlich machen (0.43.0)

Branch `claude/feature/workspace-rework` (Basis staging 0.42.0, PR direkt gegen staging).
Grundlage: `.superpowers/sdd/workspace-rework-research.md` – wird übernommen, soweit hier nichts anderes steht.

## Auftrag (Nutzer, 2026-12-17, wörtlich)

> Workspace speichern und laden ist Unübersichtlich. Es fühlt sich an als ob man etwas angefangen hat und es nicht zuende gebracht hat. ich habe mehrere Workspaces die dev oder DEV heißen. Aber mir fehlt heir das tatzächliche mhrwert. bzw der Mehrwert geht durch die unübersichtlichiet verloren. lass usn das optimieren.

## Modell

- Ein **Workspace** umfasst alle Ansichten, Tabs und Nebenfenster. Es ist immer genau einer aktiv, oder es gilt **„Kein Workspace“**.
- **„Geändert“** gibt es nur, wenn ein Workspace aktiv ist. Die Titelleiste zeigt dann den Namen und eine Markierung.
- **„Speichern“** (Strg+Umschalt+S) aktualisiert immer den aktiven Workspace. Ohne aktiven Workspace fragt es nach einem Namen und legt einen neuen an.
- **„Als neuen Workspace speichern …“** legt immer einen neuen Workspace an.
- **Namen** sind ohne Beachtung der Groß- und Kleinschreibung eindeutig.
  - Ist ein Name schon vergeben, erscheint eine Fehlermeldung mit dem Angebot „… überschreiben“.
  - Vorhandene Duplikate wie „dev“ und „DEV“ bleiben erhalten und sind in der Liste als **doppelt** markiert. Aufgeräumt werden sie im Dialog „Workspaces verwalten“. Daten gehen nicht verloren.
  - Ein leerer Workspace ohne Tabs lässt sich nicht speichern.

## UI (Stufe 1)

1. **Umschalter in der Titelleiste:** ein einziger Knopf mit Name und gegebenenfalls Markierung „geändert“, der ein Menü öffnet (`role=menu`). Die Klasse `.workspace-save` bleibt am Knopf. Das Menü enthält:
   - einen Kopf mit Zusammenfassung des aktiven Workspace (Anzahl Ansichten, Tabs und Fenster),
   - die Befehle „Speichern“, „Als neuen Workspace speichern …“ und „Workspace schließen“,
   - „Wechseln zu“: eine Liste der anderen Workspaces, alphabetisch sortiert, jeweils mit Zusammenfassung und ggf. Markierung „doppelt“,
   - „Workspaces verwalten …“.
2. **Wechsel bei ungespeicherten Änderungen:** Ein Dialog mit „Speichern und wechseln“, „Ohne Speichern wechseln“ und „Abbrechen“. Nichts geht mehr still verloren.
3. **„Workspace schließen“:** Danach gilt „Kein Workspace“, und die Willkommensseite öffnet sich.
4. **„Workspaces verwalten“:** Ein Dialog mit Liste, Umbenennen (mit Namensprüfung), Duplizieren und Löschen (mit Rückfrage). Duplikate sind dort markiert.
5. **Willkommensseite:** Ein Abschnitt „Zuletzt benutzt“ mit den letzten Workspaces dieses Vaults (lokal je Gerät gemerkt). Ein Klick lädt den Workspace, baut aber keine Verbindung von selbst auf.

## Kompatibilität (Ruling)

- **R1:** Keine neuen Vault-Felder, kein Eingriff in Schema, Merge oder Main. Die Reihenfolge des Arrays `workspaces` bleibt unangetastet, sortiert wird nur in der Anzeige. Grund: Clients bis 0.42 sollen weiter synchronisieren können. Kosten: Zeitstempel und eigene Reihenfolge kommen später.
- **R2:** „Zuletzt benutzt“ liegt lokal je Gerät und Vault, nicht im Vault. Grund: kein Sync-Format-Bruch. Kosten: Die Liste ist pro Gerät verschieden.
- **R3:** Vorhandene Duplikate werden nicht automatisch umbenannt, nur markiert. Grund: kein Datenverlust und keine überraschenden Namen. Kosten: Der Nutzer räumt einmal von Hand auf.

## Abnahme

1. Ohne aktiven Workspace zeigt die Titelleiste „Kein Workspace“. Mit aktivem Workspace erscheint der Name, und nach einer Änderung die Markierung „geändert“.
2. Speichern aktualisiert den aktiven Workspace. „Als neuen Workspace speichern“ mit „DEV“ meldet bei vorhandenem „dev“ einen Fehler und bietet „überschreiben“ an.
3. Ein Wechsel mit Änderungen zeigt den Dialog mit drei Knöpfen. Jeder Weg tut, was er sagt.
4. Im Dialog „Verwalten“ funktionieren Umbenennen, Duplizieren und Löschen. Duplikate aus älteren Vaults sind markiert.
5. Die Willkommensseite zeigt „Zuletzt benutzt“. Ein Klick lädt den Workspace ohne automatisches Verbinden.
6. Typecheck und vitest sind grün. Der run-app-Block `workspaces` ist grün, mit 0 CSP-Meldungen. Bestehende Szenen, die `.workspace-save` nutzen, bleiben grün.
