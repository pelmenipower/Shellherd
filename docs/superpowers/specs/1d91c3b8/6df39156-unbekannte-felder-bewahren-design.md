# Unbekannte Vault-Felder bewahren – Design

Change-ID: 6df39156-3f28-4c0f-82ba-03eadf1d76e0 · Batch: 1d91c3b8 · Version 0.45.0
Grundlage: Recherche `.superpowers/sdd/1d91c3b8/6df39156-unbekannte-felder-bewahren/research.md` (Abschnittsnummern unten verweisen darauf). Regeln: `docs/compatibility.md` (PR #86).

## Ziel

Ein Gerät ab 0.45 übernimmt einen Sync-Stand mit Vault-Feldern, die es nicht kennt, und bewahrt sie unverändert beim Merge, beim lokalen Speichern und beim erneuten Hochladen. Ab dann ist ein neues, optionales, geteiltes Vault-Feld kein Sync-Bruch mehr.

## Umfang (Stufe 1)

1. **Schemas `loose`** (Recherche 3.2, R1): Jedes Objekt-Schema des Vault-Baums in `src/shared/vault/schema.ts` wird `z.looseObject`, Liste in T1. Strikt bleiben die `.strict()`-Layout-Einträge (`containerViews`-Objekt, `containerTabs`, `kubeTabs`), `KubeViewSnapshotSchema`, `ContainerTargetSchema`, `EncryptedVaultFileSchema` und `ToolbarConfigSchema`. Ein Kopfkommentar ersetzt die „not .strict()“-Kommentare.
2. **Sync nimmt an** (3.1): `checkedVault` behält `equal(raw, normalized)` als Invariante „Schema normalisiert nicht“, mit neuem Kommentar und neuer Meldung `Sync schema must not normalize`. Keine weitere Änderung am Merge (R2).
3. **Speichern bewahrt** (3.3, R3): Neues reines Modul `src/shared/vault/unknown-fields.ts` mit `preserveUnknownFields(previous: Vault, next: Vault): Vault`. Anker, Zuordnung und Regeln wie in Recherche 3.3. Die deklarierten Schlüssel stammen aus den Zod-Shapes, nicht aus handgepflegten Listen. Aufruf nur in `session.save` (`session.ts:151`), nie in `commit`, Import oder `mergeLocalParts`.
4. **Reservierter gerätelokaler Bereich `device`** (3.4, R4): `device?: Record<string, unknown>` an Wurzel, Ordner, Verbindung und Workspace. Er wird beim Sync wie `keyPath` abgetrennt, in `materializeVault` wieder eingesetzt und in der portablen Form abgelehnt. `mergeLocalParts` übernimmt ihn aus der Sicherung, wenn er fehlt. Künftige gerätelokale Felder stehen nur noch dort.
5. **Doku und Version** (3.5): 0.45.0, CHANGELOG DE/EN, README `New in 0.45`, Handbuch/Manual (Sync-Kapitel: Absatz „Ältere Geräte und neue Felder“), `architecture.md` 5.2, 5.3, 6.2, 8, SEC-05 im Bedrohungsmodell (Wortlaut R5).

Nicht in dieser Stufe (Recherche 7): offene Aufzählungen, opake Knoten für unbekannte Diskriminanten, Overlay für Layout/Views, Geräteversion im Roster.

## Rulings

- **Ruling R1:** `loose` auf jeder Ebene statt Rest-Overlay oder opaker Knoten. Grund: Eine Zeile je Schema, gleiche Wirkung in Laden, Speichern, IPC und Sync. Kosten, falls falsch: Ein neuer Diskriminanten- oder Aufzählungswert bleibt ein Sync-Bruch mit Mindestversion.
- **Ruling R2:** Unbekanntes gehört zur Einheit, in der es steht: bei Knoten und Workspaces zum atomaren Kern, an der Wurzel zum Feld. Der Merge-Code bleibt unverändert. Grund: Ein altes Gerät kann die Zielrelevanz nicht beurteilen. Kosten: mehr Konflikte, wenn ein neues Feld und `host` gleichzeitig geändert werden.
- **Ruling R3:** Das lokale Speichern wird mitgelöst. Grund: Ohne das verliert ein Editor-Neuaufbau das Feld still, und der nächste Upload löscht es für alle (SEC-05).
- **Ruling R4:** Unbekanntes ist immer geteilt. Neue gerätelokale Felder stehen nur unter `device`. Grund: Ein Gerät mit Sync-Schlüssel soll einem älteren Gerät kein künftiges lokales Feld (Pfad, Befehl) unterschieben können. Kosten: Künftige lokale Felder müssen unter `device` liegen.
- **Ruling R5:** Unbekanntes wird nie interpretiert, angezeigt, in JSX-Props gespreizt, zu Bindings oder in Fehlermeldungen zitiert. Die Grenzen in `json()` bleiben (512 KiB, Tiefe 48, 20.000 Werte, verbotene Schlüssel).
- **Ruling R6:** Kein Flag, keine neue Formatversion. Grund: Ein Flag in der portablen Form wäre selbst ein unbekanntes Feld und bräche genau die Geräte, die es schützen soll.
- **Ruling R7:** `docs/compatibility.md` (Regel 6, Regel 7, Altlast 1) wird erst nach dem Merge von PR #86 angepasst, als kleiner Folge-Commit nach einem Rebase. Kein Stapeln auf #86.

## Kompatibilität

| Vertrag | Berührt | Weg |
|---|---|---|
| Vault-Inhalt `terminus-vault` v2 | unbekannte Schlüssel bleiben erhalten, neuer optionaler Schlüssel `device` | additiv. 0.44 öffnet die Datei und verliert die Schlüssel beim Speichern (Regel 7, wie bisher) |
| portable Vault `shellherd-sync-vault` v1 | Form unverändert, `device` erreicht sie nie | additiv |
| Sync-Zustand v3, Server, Signaturen, Links | nein | – |

- **Kein harter Bruch:** Kein älterer Client verliert etwas, das er vorher konnte.
- **Neues `/v1/info`-Flag:** keins.
- **Alte Form:** Die bisherigen Fixtures ohne Zusatzfelder bleiben grün (Regel 8).
- **CHANGELOG:** „Ab 0.45 übernehmen Geräte Stände mit Feldern, die sie nicht kennen, und bewahren sie. Geräte mit 0.44 oder älter lehnen solche Stände weiterhin ab; bring alle Geräte auf 0.45.“
- **PR-Zeile:** `Kompatibilität: additiv – Geräte ab 0.45 bewahren unbekannte Vault-Felder; reservierter gerätelokaler Bereich device`

## Tests

Bindend wie in Recherche Abschnitt 5:
- `schema.test.ts`, `migrations.test.ts`
- `vault-merge.test.ts` mit der Fixture `futureVault()`: Annahme, Rundlauf altes Gerät, Merge-Fälle 1–8, Grenzen, `device`, Freigabe
- `unknown-fields.test.ts`, `session.test.ts`, `local-parts.test.ts`

Die Tests, die heute die Ablehnung festschreiben (`vault-merge.test.ts` 175–184 und 396–403, `session.test.ts` 183–191, `schema.test.ts` 268), werden zu Bewahrungs-Tests.

## Wellen

| Welle | Task | Dateien |
|---|---|---|
| 1 | T1 Schemas und Typen | `src/shared/vault/schema.ts`, `types.ts`, `schema.test.ts`, `migrations.test.ts` |
| 1 | T2 Sync-Adapter | `src/main/sync-prototype/vault-merge.ts`, `vault-merge.test.ts` |
| 1 | T5 Doku und Version | `docs/architecture.md`, `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md`, `package.json`, `package-lock.json`, `docs/plans/selfhosted-threat-model.md` |
| 2 | T3 Bewahrung beim Speichern | neu `src/shared/vault/unknown-fields.ts` + Test, `src/main/vault/session.ts`, `session.test.ts` |
| 2 | T4 Sicherung | `src/main/vault/local-parts.ts`, `local-parts.test.ts` |
