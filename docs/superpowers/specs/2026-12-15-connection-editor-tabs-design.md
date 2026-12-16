# Verbindungseditor in Tabs, Löschen ohne Aufklappen (0.40.0)

Branch `claude/feature/connection-editor-tabs`, gestapelt auf `claude/feature/tree-context-menu` (PR #72).
Grundlage: Empfehlung `.superpowers/sdd/connection-editor-tabs-research.md` (wird übernommen, soweit hier nichts anderes steht).

## Auftrag (Nutzer, 2026-12-15, wörtlich)

> die einstellungen einer SSH verbindung, kubernertex oder sonwas . sollte alles einem ähnlichen Prinzip und tabulatorischen aufbaeu  anpassen. Ich will nicht aufklappen müssen pder "verbidnugenn verwalten" aufklappen umd dies ezulöschen! das ist blöd!

## Umfang (Stufe 1)

1. **Ein Tab-Schema für alle Editoren** im rechten Eigenschaften-Panel. Oben steht der Titel, darunter der Name (immer sichtbar), dann die Tab-Leiste. Die Tabs in fester Reihenfolge, je Typ gefiltert (Tabs ohne Inhalt entfallen):
   - **Verbindung:** Host/Port, Anmeldung (Benutzer, Methode, Passwort/Schlüssel), RDP-Domäne/Zwischenablage, Werkzeug und Projektordner bei KI-CLI, Startordner bei lokalen Shells, Kubernetes-Zugang/Context (aus `ClusterForm`).
   - **Sitzung** (SSH/SFTP): sudo-Optionen, Startbefehle (SSH), Jump-Host, Zeitlimits.
   - **Weiterleitungen** (SSH): `ForwardsEditor`.
   - **Cluster** (Kubernetes): Namespace, Produktion, Nur lesen, Weboberflächen/Links (neues `ClusterOptionsForm`, aus `ClusterForm` herausgelöst).
   - **Allgemein:** Symbol und Farbe, Zielordner, Kommentar, Tags.
   - Ergebnis: SSH 4 Tabs, SFTP 3, Kubernetes 3, RDP/lokal/KI 2. Der Ordner-Editor hat nur wenige Felder: keine Tab-Leiste, dieselbe Optik und Aktionsleiste.
2. **Kein `<details>` mehr** in Verbindungs- und Ordner-Editor („Weitere Angaben“ und „… verwalten“ entfallen samt CSS).
3. **Löschen direkt erreichbar:** Danger-Knopf „Löschen…“ links in der Aktionsleiste (bestehender `DeleteNodeDialog` fragt nach), nur bei bestehenden Einträgen.
4. **Tabs wie in den Dialogen:** `role=tablist/tab/tabpanel`, roving `tabIndex`, Pfeiltasten/Pos1/Ende über `nextTabIndex` (`src/renderer/src/tab-keys.ts`), gleiche Tokens wie `.settings-tab`. Im schmalen Panel brechen die Tabs um.
5. **Fehler in einem anderen Tab:** Beim Speichern, Speichern+Verbinden oder Verbindungstest wechselt der Editor in den Tab des fehlerhaften Felds und fokussiert es (State + Effekt, weil `focus()` in `hidden`-Panels nicht wirkt). Alle Panels bleiben gerendert (`hidden`), Eingaben und Prüfzustände gehen beim Tabwechsel nicht verloren.
6. **Tab-Gedächtnis:** Neuer Eintrag startet auf „Verbindung“. Beim Wechsel zu einer anderen Verbindung bleibt der zuletzt gewählte Tab, wenn ihn der Typ hat, sonst „Verbindung“ (Modulzustand, nicht gespeichert).
7. Dirty-Status, Speichern/Verbinden/Testen-Leiste und `App.tsx`-Verdrahtung bleiben unverändert. Kein Schema-, Main- oder Sicherheitswechsel.

## Rulings

- R1: Tab-Namen „Verbindung | Sitzung | Weiterleitungen | Cluster | Allgemein“; Ordner ohne Tabs — ein Tab für 3 Felder wäre Leerlauf — Kosten: Ordner später angleichen.
- R2: Löschen in der Aktionsleiste statt eigenem Tab „Verwaltung“ — Nutzer will nichts suchen/aufklappen — Kosten: gering, Bestätigung bleibt.
- R3: Startbefehle wandern in „Sitzung“ (ersetzt die frühere Regel „sichtbar ohne Aufklappen“, weil nichts mehr aufgeklappt wird) — Kosten: ein Klick mehr.
- R4: Keine Fehlermarkierung am Tab in Stufe 1; der Editor springt zum Feld — Kosten: Extra später.
- R5: Version 0.40.0 (minor), eigener PR gestapelt auf #72.

## Abnahme
1. SSH-, SFTP-, RDP-, lokale, KI- und Kubernetes-Editor zeigen Name + Tabs nach Schema; kein `<details>` mehr; Ordner ohne Aufklappen.
2. „Löschen…“ ist bei bestehenden Einträgen sofort sichtbar und öffnet den Bestätigungsdialog.
3. Pfeiltasten wechseln Tabs; Eingaben bleiben beim Wechsel erhalten; dirty bleibt korrekt.
4. Ungültiger Port bzw. ungültige Weiterleitung beim Speichern: Editor springt in den richtigen Tab und fokussiert das Feld.
5. Kubernetes: Zugang im Tab Verbindung, Namespace/Produktion/Links im Tab Cluster; Prüfzustand der Verbindung bleibt beim Tabwechsel.
6. typecheck, vitest grün; run-app-Szenen, die den Editor nutzen, grün; neuer Block `editor-tabs` mit Screenshots, 0 CSP.
