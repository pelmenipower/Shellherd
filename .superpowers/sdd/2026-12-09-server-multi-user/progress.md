# Ledger: server-multi-user (2026-12-09)

Auftrag: Mehrere Benutzer pro Sync-Server fürs Firmennetz. Zugang in der App erstellen mit Passwortvorschlag statt Passwort per docker-cat vom Server. Admin-Oberfläche in Shellherd → Einstellungen. Ein Team-Einladungslink für viele Personen.

## Nutzerentscheidungen (2026-12-09)
- Erstes Konto (Admin) per einmaligem Einrichtungscode, den der Installer anzeigt; Passwort wird in der App vorgeschlagen.
- Mehrere Benutzer, jeder mit eigenem, getrenntem Speicherbereich (Server sieht weiter nur Verschlüsseltes).
- Admin-Verwaltung in Shellherd → Einstellungen (nur für Admins sichtbar): Benutzer, Team-Link, Sperren/Entfernen.
- Team-Einladungslink: ein Link für viele Personen; jede legt ihren eigenen Zugang an.

## Kontext aus dem Praxistest auf s1ai1
- Host hat Horizon-nginx (Container, Host-Netz) auf 80/443 -> Server im --origin-Modus hinter nginx-Block auf 8443 mit selbstsigniertem Zertifikat.
- Horizon-nginx hat gzip global an -> App lehnt Content-Encoding ab -> "konnte nicht bestätigt werden". Fix vor Ort: gzip off im Block.

## Rulings
- Ruling: Team-Link mit Ablauf (Standard 7 Tage), optionaler Höchstzahl, widerrufbar; Admin sieht Beitritte — Nutzer will einen Link für alle — falls falsch: nur Einzelcodes.
- Ruling: Nebenbefunde aus dem Praxistest (nginx-Anleitung mit gzip off; eigener Fehlercode für komprimierte Antworten) kommen mit in diesen Branch — gleiche Fläche Server-Einrichtung — falls falsch: eigener Fix-Branch.
- Validierung: ready after corrections, 8 Blocker mit Fix, bindend. rotate-password und init ohne Argumente bleiben (s1ai1-Weg funktioniert). Gate: CI-Linux grün nach Welle 2, bevor Welle 3 startet (Server-Tests nur Linux).
- T2 fertig. Minor: SyncLabState.server.users als boolean statt true (Probe liefert false). Kein Report-File (Agent-Regel), Bericht in Nachricht.
- T1 fertig (DONE_WITH_CONCERNS): Dateitests nur Linux (CI); Registry-Verhalten für T4 im Report. T3 läuft noch.
- PAUSE nach Welle 1: Nutzer meldet Sitzungsverlust beim Sync (alle 6 SSH-Sitzungen + Ansicht weg). Vorgezogen: Fix-Branch claude/fix/sync-keep-sessions (Basis staging). Multi-User danach auf neuen staging-Stand bringen (Überschneidung: index.ts, coordinator, lab-host, SettingsDialog, App.tsx).
- Welle 1 committet (typecheck+vitest grün 245/19). Branch gepusht, pausiert.
- 2026-12-16 FORTSETZUNG: Welle-1-Commits per cherry-pick auf neuen Branch `claude/feature/multi-user-server` (Basis: claude/fix/loose-ends, PR #74). Ruling: neuer Branch statt Force-Push auf den alten — alter Branch bleibt bis Nutzer-OK — Kosten: ein verwaister Remote-Branch. Konflikt in src/shared/sync-lab.ts gelöst (sync ohne `incoming`, Reply mit `revision` + `teamLink`). typecheck+vitest grün (4423).
- Hinweis an Welle 2: sync-keep-sessions (#70) hat coordinator.ts, lab-host.ts, lab-ipc.ts, index.ts seit dem Spec-Stand geändert (Auto-Sync, Intervall, createVaultPush, revision im Reply) — Vertrag auf aktuellen Code anwenden.
- Welle 2 committet (T4 4992446, T5 f22c927, T6 52e782b). Minor T5: Konstruktor-Feld createAccount -> accountFactory; adminUser.username-Schema alte Regel. Minor T4: git stash/pop-Zwischenfall (ohne Folgen, alles grün); K7 nur in T1-Tests. Gate: Linux-CI erst rot (unhandled rejection object-store.test; check-server-container übergab username an setPassword) -> zwei Test-Fixes, dann ci grün (PR #75).
- Welle 3 committet (T7 07b70f7, T8 d895a51; Orchestrator: sync-keep-sessions-scene auf input[id$="-server-url"]). Review: 0 Critical, I-1, I-2, 10 Minor. Fix F1 666cabb, F2 4b7adf9. team-scene mit frischen Treibern grün (A+B Screenshots, 0 CSP).
- Nachprüfung: N-1 (Test-Wettlauf, 429 durch geteiltes scrypt-Budget) und N-2 (Datenverlust bei doppelt gescheitertem Entfernen) direkt behoben (systematic-debugging, Einzelursachen) — Ruling: keine zweite Fix-Welle, aber CI muss grün sein und N-2 ist Datenverlust — Kosten: keine Agenten-Nachprüfung dieser zwei Commits. Linux-CI grün.
