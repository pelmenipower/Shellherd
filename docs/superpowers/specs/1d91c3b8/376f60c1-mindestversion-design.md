# Mindestversion von App und Server – Design

Change-ID: 376f60c1-a838-4813-a1b9-ec7d16c610a4 · Batch: 1d91c3b8 · Version 0.46.0
Grundlage: Recherche `.superpowers/sdd/1d91c3b8/376f60c1-mindestversion/research.md`. Abschnittsnummern unten verweisen darauf. Regeln: `docs/compatibility.md` (PR #86). Baut auf PR #87 (0.45.0, unbekannte Felder, `device`) auf.

## Ziel

Ist eine Seite zu alt, sagt Shellherd, welche Version fehlt, statt still zu scheitern. Das gilt in drei Richtungen:
1. **App zu alt für den Server.** Meldung: „Dieser Server verlangt Shellherd x.y.z oder neuer“.
2. **Server zu alt für die App.** Meldung: „braucht das Server-Image ab x.y.z“.
3. **Gerät zu alt für einen Stand eines anderen Geräts oder eine Vault-Datei.** Meldung: „braucht Shellherd x.y.z“.

Das ist die Grundlage, um die geplanten Brüche A, B und C anzukündigen und abzufedern (`compatibility.md` §4.5).

## Umfang (Stufe 1)

1. **Server** (E1, E5):
   - Der Server liest den Header `X-Shellherd-Client`.
   - Ist der Client zu alt, antwortet er mit `426 { error: 'client-too-old', minClient }`. Fehlt der Header, gilt der Client als 0.45.0.
   - `minClient` ist das Maximum aus `BUILT_IN_MIN_CLIENT` (in 0.46 `null`) und `SHELLHERD_SERVER_MIN_CLIENT`.
   - `/v1/info` meldet zusätzlich `clientVersion: true` und, falls gesetzt, `minClient`.
   - Die Sitzungsantwort nennt `serverVersion`, gelesen aus `package.json` im Image.
2. **Client** (E1, E2):
   - Der `AccountStore` sendet den Header bei jeder Anfrage, nur `/v1/info` bleibt ohne.
   - Die Probe liest `minClient` und meldet `syncClientTooOld`, bevor die erste Anfrage geschickt wird. Eine 426-Antwort ergibt dieselbe Meldung.
   - `REQUIRED_SERVER_FEATURES` mit `since` erzeugt `syncServerTooOld` statt `unavailable`.
   - Der Dialog zeigt nach der Anmeldung die Server-Version.
3. **Sync-Nutzlast** (E3):
   - Optionales `minAppVersion` in der verschlüsselten Nutzlast von `version` und `keybox`. Geschrieben wird es nur, wenn der Inhalt es verlangt.
   - Die Nutzlast-Schemas werden `loose`.
   - Zu neue `version`-Objekte gelten als `tooNew`: Es gibt einen Hinweis `syncAppTooOld`, der Abgleich läuft weiter, und das Objekt wird nie gelöscht.
   - Bei Keybox und Import ist ein zu neues Objekt fatal (`appTooOld`).
4. **Vault-Datei** (E4):
   - Neues optionales, deklariertes Wurzelfeld `minAppVersion`. Es wird beim Speichern aus `requiredAppVersion(vault)` berechnet und vor der Versionsweiche geprüft (`core.vaultNeedsNewerApp`).
   - Im Sync wird es abgetrennt wie `toolbar` und in `materializeVault` nicht wieder eingesetzt.
   - `src/shared/vault/required-version.ts` enthält eine Regeltabelle mit genau einer Vorlage-Regel: Kubeconfig `inline`/`file` → 0.32.0.
5. **Fehlerparameter bis in die Oberfläche:** `SyncLabReply.params`, `SyncVaultStatus.reasonParams`, Dialog und Chip.
6. **Texte:** de/en wie in Recherche 6.
7. **Doku und Version:**
   - Version 0.46.0.
   - CHANGELOG mit `Veraltet:`-Ankündigung der Brüche A, B, C.
   - README `New in 0.46.0`, Handbuch und Manual.
   - `server/README.md` mit dem neuen Abschnitt „Mindestversion der App“.
   - `architecture.md` 6.1, 6.3 und 8.
   - Bedrohungsmodell: Metadateninventar und Grenzen.
   - `selfhosted-protocol.md`.
8. **run-app:** zwei Schritte in `sync-beta-scene.mjs`, einmal „Client zu alt“ und einmal „Server zu alt“, jeweils mit Screenshot.

**Nicht in dieser Stufe:**
- X1 `docs/compatibility.md`: Folge-Commit nach dem Merge von #86.
- X2 Geräteversion im Roster: eigene Änderung vor C, kann zusammen mit A laufen.
- X3 Checkpoint.
- X4 Admin-Ansicht.

## Rulings

- **R1 Header statt Body oder Nachweis.**
  - Warum: Für alte Server ist das additiv, und es braucht keinen neuen Nachweiskontext.
  - Kosten, falls falsch: Die Version ist nicht signiert. Sie dient nur der Meldung und ist keine Sicherheitsgrenze.
- **R2 Fehlender Header gilt als 0.45.0.**
  - Kosten: Ein `minClient` unter 0.46 sperrt Clients ohne Header nicht.
- **R3 Server-Version nur in der Sitzungsantwort.**
  - Warum: `/v1/info` ist anonym erreichbar, eine Versionsangabe dort wäre ein Banner für Angreifer.
- **R4 `minAppVersion` in der Nutzlast, nie in der Hülle.**
  - Es wird nur bei Bedarf geschrieben, nie blind die eigene Version.
  - Warum: Die Hülle ist auf beiden Seiten strikt. Blindes Schreiben der eigenen Version wäre in jedem Release ein Bruch.
- **R5 Zu neue Versionsobjekte erzeugen nur einen Hinweis. Keybox und Import blockieren.**
  - Warum: Ein Schlüsselinhaber, auch ein widerrufenes Gerät, soll nicht mit einem einzigen Objekt alle Geräte stoppen können.
- **R6 `BUILT_IN_MIN_CLIENT` bleibt in 0.46 `null`.**
  - Warum: Regel 4. Erst der Release eines Bruchs setzt den Wert, und zwar in dessen Spec.
- **R7 Die Vault-Mindestversion steht im Inhalt, nicht im Rahmen, und wird im Sync abgetrennt.**
- **R8 Reihenfolge.** Die Umsetzung startet erst nach dem Merge von #87, auf frischem `staging`. Grund: Version und CHANGELOG sowie `schema.ts`, `types.ts` und `vault-merge.ts` überschneiden sich. Bis dahin gibt es nur Spec und Validierung.
- **R9 Alt-Clients im Feld.** Es gibt keine Geräte, die schon gegen einen Server syncen (Nutzer, 2026-12-18). Für Alt-Clients ist deshalb kein Übergangspfad über R2 hinaus nötig.

## Kompatibilität

Tabelle siehe Recherche 5. Kurzfassung:

- **Art der Änderung:** additiv, kein harter Bruch.
- **Neue `/v1/info`-Flags:** `clientVersion`, `minClient`.
- **Neue optionale Felder:** `serverVersion` in der Sitzungsantwort, `minAppVersion` in Nutzlast und Vault-Wurzel.
- **Neue Umgebungsvariable:** `SHELLHERD_SERVER_MIN_CLIENT`.
- **Tests mit der alten Form:**
  - Client ohne Header
  - Objekt ohne `minAppVersion`
  - Vault ohne `minAppVersion`
  - `/v1/info` ohne die neuen Felder
- **PR-Zeile:** wie in Recherche 5.

## Tests

Bindend wie in Recherche 7.

## Wellen

| Welle | Task | Dateien |
|---|---|---|
| 1 | T1 Shared: Helfer, Typen, Texte | siehe Recherche 8 |
| 1 | T6 Doku und Version | siehe Recherche 8 |
| 2 | T2 Server | siehe Recherche 8 |
| 2 | T3 Client-Transport, Host, Koordinator | siehe Recherche 8 |
| 2 | T4 Sync-Nutzlast | siehe Recherche 8 |
| 2 | T5 Vault-Datei | siehe Recherche 8 |
| 2 | T7 Renderer | siehe Recherche 8 |
| 3 | T8 run-app-Szene, danach Prüfung | siehe Recherche 8 |
