# Shellherd – Kompatibilität

Shellherd arbeitet abwärtskompatibel. Wer aktualisiert, verliert keine Daten und bleibt mit Geräten und Servern verbunden, die noch nicht aktualisiert sind. Ein harter Bruch ist die Ausnahme: Er wird vorher entschieden und deutlich mitgeteilt (Abschnitt 4).

Diese Datei ist verbindlich für jede Änderung (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, Skill `feature-pipeline`). Hintergrund zu Schema und Sync steht in [architecture.md](architecture.md), Abschnitt 5.3 und 6.

## 1. Was ein Vertrag ist

Alles, was eine Version schreibt und eine andere Version (oder ein anderes Gerät, ein Server, ein Agent) liest, ist ein Vertrag:

| Schnittstelle | Ort | Kennung heute |
|---|---|---|
| Vault-Datei (äußeres Format) | `src/shared/vault/file-format.ts`, `src/main/vault/crypto.ts` | `terminus-encrypted-vault`, `version: 1` |
| Vault-Inhalt | `src/shared/vault/schema.ts` | `terminus-vault`, `version: 2`; Wurzelfeld `minAppVersion` (ab 0.46, berechnet) |
| IDs im Vault (Symbole, Baum-Aktionen, Ansichtsfarben, Protokolle) | `schema.ts`, `src/shared/toolbar.ts` u. a. | Zeichenketten |
| Sync-Objekte und portable Vault | `vault-sync-crypto.ts`, `vault-sync.ts`, `vault-merge.ts` (`src/main/sync-prototype/`), `scripts/sync-prototype/sync-object-wire.mjs` | `shellherd-sync-object`, `shellherd-sync-vault`; `minAppVersion` in der verschlüsselten Nutzlast von `version` und `keybox` (ab 0.46) |
| Lokaler Sync-Zustand | `vault-sync-state.ts` | `shellherd-private-sync-state-v3` |
| Server-HTTP-API | `scripts/sync-prototype/server.mjs` | Pfad `/v1/…`, `/v1/info` mit `protocol: 1` und Fähigkeits-Flags (ab 0.46 `clientVersion`, `minClient`); Header `X-Shellherd-Client`; 426 `client-too-old`; `serverVersion` in der Sitzungsantwort |
| Serverdaten im Volume | `user-registry.mjs`, `file-store.mjs` | `users.json`, `users/<namespace>/` (alt: `server.json`, `objects/`) |
| Signatur- und Beweis-Kontexte | `device-proof.mjs`, `client-access.mjs`, `rendezvous*.mjs` | `shellherd-device-*-vN`, `shellherd-server-*-v1`, `shellherd-rendezvous-*-v1` |
| Links und Codes | `src/shared/join-link.ts`, `src/shared/recovery-code.ts` | `shellherd://join?…`, Wiederherstellungscode |
| Dateien im Benutzerdatenordner | `src/main/app-settings.ts`, `remote/identity.ts`, `ssh/known-hosts.ts`, `vault/hello.ts` | `settings.json`, `remote-identity.json` (`-v4`), `known-hosts.json`, `hello-unlock.json`, `sync-trust.json` |
| Serverbetrieb | `install-server.sh`, `server/compose*.yaml`, `server/main.mjs` | `shellherd-server.conf`, Umgebungsvariablen `SHELLHERD_SERVER_*` (ab 0.46 `SHELLHERD_SERVER_MIN_CLIENT` aus `.env`), Befehle bei gestopptem Server |
| Fernzugriff (künftig auch der Agent als Dienst) | `src/main/remote/`, `rendezvous*.mjs` | Signalkanal, Freigabe- und Sitzungsnachrichten |

Neue Schnittstellen kommen in diese Tabelle, sobald sie entstehen.

## 2. Regeln

1. **Altes lesen.** Jede Version liest alles, was frühere Versionen geschrieben haben. Umstellungen laufen als Migration im Code, wiederholbar (ein Abbruch heilt beim nächsten Start) und mit Sicherung vorher (Vorbild: `backupVaultFile`, `server.json.pre-users`).
2. **Nur ergänzen.** Neue Felder sind optional und haben einen Standardwert. Felder, Werte und IDs werden nie umbenannt, nie entfernt und behalten ihre Bedeutung und ihren Typ.
3. **Neue Kennung statt stiller Änderung.** Muss sich ein Format inkompatibel ändern, bekommt es eine neue Kennung (`…-v2` → `…-v3`, `/v1/` → `/v2/`). Der Leser kennt die alte weiter. Signatur- und Beweis-Kontexte werden nie für eine andere Bedeutung wiederverwendet.
4. **Server bleibt rückwärts offen.** Ein neuer Server bedient jeden Client weiter, den die vorige Server-Version bedient hat. Bestehende Routen behalten Anfrage, Antwort und Fehlercodes; Antworten bekommen nur zusätzliche Felder.
5. **Fähigkeiten statt Versionsnummern.** Ein neuer Client erkennt am Server, was dieser kann, über Flags in `/v1/info` (Vorbild: `users`, `setupOpen`), und blendet aus, was fehlt. Jeder neue Endpunkt oder jedes neue Verhalten bekommt ein eigenes Flag.
6. **Sync und neue Vault-Felder.** Ab 0.45 bewahren Geräte Felder, die sie nicht kennen, unverändert beim Merge, beim Speichern und beim Hochladen (`z.looseObject`, `preserveUnknownFields`, architecture.md 5.3). Ein neues, optionales, geteiltes Vault-Feld ist damit additiv; alle Geräte brauchen nur mindestens 0.45. Weiterhin ein **Sync-Bruch** nach Abschnitt 4 sind: neue Werte einer Diskriminante (`protocol`, `kubeconfig.source`, `authentication.method`, `forwards[].kind`, Layout-`type`) oder einer Aufzählung (Symbole, Farben, `theme`, `cursorStyle`, `tool`, `kind`, `runtime`) und neue Felder in den `.strict()`-Einträgen `containerViews`, `containerTabs`, `kubeTabs`. Ein Feld, dessen Name `connectionTarget` liest (`host`, `port`, `username`, `jumpHost`, `tool`, `command`, `context`, `namespace`, `accessHosts`), zählt auch in einer Variante, die es nicht deklariert, zum Ziel und verlangt eine Freigabe. Neue gerätelokale Felder stehen ausschließlich im reservierten Bereich `device` (Wurzel, Ordner, Verbindung, Workspace); er wird nie geteilt.
7. **Ältere Version, neuere Daten.** Ab 0.45 bewahrt eine ältere Version unbekannte Felder auch beim lokalen Speichern; nur Versionen bis 0.44 verlieren sie. Unbekannte Felder in Layout-Panes und Views überleben das Speichern eines Workspace auf einem älteren Gerät nicht. Ein solcher Verlust steht als `Hinweis:` im CHANGELOG. Kann eine ältere Version Daten gar nicht mehr öffnen, ist das ein Bruch.
8. **Test mit der alten Form.** Jede Formatänderung hat einen Test, der die bisherige Form liest (Fixture oder wörtliches Beispiel), und bei Servern einen Test mit einem Client, der das neue Flag nicht kennt.
9. **Sicherheit geht vor.** Eine Sicherheitslücke darf sofort brechen, ohne Vorankündigung. Mitgeteilt wird trotzdem nach Abschnitt 4, im selben Release.
10. **Mindestversion melden (ab 0.46).** Wer etwas schreibt, das eine ältere Version nicht lesen kann, sorgt dafür, dass sie die nötige Version nennt statt still zu scheitern:
    - **Neuer Diskriminanten- oder Aufzählungswert im Vault:** eine Regel `{ since: 'x.y.z', uses }` in `REQUIRED_VERSION_RULES` (`src/shared/vault/required-version.ts`). Daraus entstehen `minAppVersion` an der Vault-Wurzel und in der Sync-Nutzlast. Geschrieben wird nur, was über `MIN_APP_VERSION_FLOOR` (0.46.0) liegt, nie die eigene Version blind; sonst wäre jedes Release ein Bruch.
    - **Formatbruch der Sync-Nutzlast:** `SYNC_PAYLOAD_SINCE` in `vault-sync.ts` anheben.
    - **Neue Server-Fähigkeit, ohne die der Sync nicht sicher läuft:** ein Flag in `/v1/info` und ein Eintrag mit `since` in `REQUIRED_SERVER_FEATURES` (`lab-host.ts`). Flags, die der Client nur ausblendet, bekommen keinen Eintrag.
    - **Server verlangt neuere Apps:** `BUILT_IN_MIN_CLIENT` in `server/main.mjs` auf die Version des Bruchs setzen (nur im Release eines angekündigten Bruchs); Betreiber können mit `SHELLHERD_SERVER_MIN_CLIENT` früher sperren. Apps vor 0.46 senden keinen Header und gelten als 0.45.0.
    - Die Versionsangabe ist eine Meldungshilfe, keine Sicherheitsgrenze; zu neue Sync-Stände sind ein Hinweis, kein Abbruch (Details: `docs/plans/selfhosted-threat-model.md`, „Mindestversion (0.46)“).

## 3. Was ein harter Bruch ist

Ein Bruch liegt vor, wenn nach dem Update mindestens eines gilt:

- Ein älterer Client kann sich nicht mehr anmelden, nicht mehr syncen oder keine neuen Stände mehr übernehmen.
- Eine ältere Version kann Vault, Sync-Zustand oder Gerätedateien nicht mehr öffnen, oder ein Downgrade ist ohne Sicherung nicht mehr möglich.
- Serverkonfiguration, Umgebungsvariablen, Befehle, Ports oder Volumes entfallen oder ändern ihre Bedeutung.
- Geräte oder Server müssen in einer bestimmten Reihenfolge aktualisiert werden.
- Eine Funktion, Einstellung oder ID entfällt.

## 4. Wenn wir hart brechen

1. **Vorher entscheiden.** Die Spec hat einen Abschnitt „Kompatibilität“ mit dem Ruling: was bricht, warum, welche abwärtskompatible Alternative geprüft und verworfen wurde. Ein Bruch braucht die Zustimmung des Maintainers; die Pipeline hält dafür an.
2. **Ankündigen.** Wo möglich, kündigt eine Minor-Version vorher den Bruch mit `Veraltet:` im CHANGELOG an. Ausnahme: Sicherheit (Regel 9).
3. **Version.** Vor 1.0 mindestens MINOR, nie PATCH. Eine Änderung am äußeren Vault-Dateiformat ist immer MAJOR.
4. **Mitteilen**, in derselben Änderung:
   - `CHANGELOG.md` und `CHANGELOG.en.md`: erster Punkt der Version `**Bruch:** …` bzw. `**Breaking:** …` mit: was bricht, wer betroffen ist, Mindestversionen von App und Server, Reihenfolge des Updates, Rückweg (Sicherung, Downgrade). Die Release-Notizen entstehen daraus (`scripts/release-notes.mjs`).
   - `README.md`, Abschnitt `## New in x.y`: ein Satz mit Verweis auf den CHANGELOG.
   - `docs/handbuch.md` und `docs/manual.md`, wenn Nutzer etwas tun müssen; `server/README.md` mit einem Abschnitt „Upgrade auf …“, wenn der Server betroffen ist.
   - PR-Titel enthält `(Bruch)`, die PR-Zeile `Kompatibilität:` nennt den Bruch (Abschnitt 5).
5. **Abfedern.** Die ablehnende Seite sagt, was fehlt, statt still zu scheitern: ein `AppError`-Code mit Mindestversion im Client, eine eindeutige Fehlerantwort mit Mindestversion am Server. Die Mittel dafür stehen in Regel 10 (`syncClientTooOld`, `syncServerTooOld`, `syncAppTooOld`, `core.vaultNeedsNewerApp`).

## 5. Pflichtzeile im PR

Jeder PR-Body nennt nach `Change-ID` und `Batch` eine Zeile:

```
Kompatibilität: keine Auswirkung
Kompatibilität: additiv – <was neu ist, z. B. Flag `xyz` in /v1/info>
Kompatibilität: Bruch – <was bricht, Mindestversionen, Update-Reihenfolge>
```

## 6. Bekannte Altlasten (Stand 0.46)

- Geräte mit 0.44 oder älter lehnen Sync-Stände mit unbekannten Feldern weiter ab (0.42 Ordner-Symbol und -Farbe, 0.43 Workspace-Farbe). Ab 0.45 bewahren Geräte sie (Regel 6); neue Diskriminanten- und Aufzählungswerte bleiben ein Bruch.
- Ein Vault mit direktem Kubernetes-Zugang (`kubeconfig.source` `inline`/`file`, 0.32) öffnet sich in älteren Versionen nicht.
- Ein Server vor H1 kennt kein `DELETE`; das Konto wächst bis `507`.
- Clients vor 0.41 können keine neuen Zugänge anlegen; sie arbeiten nur für Konten weiter, die vor der Migration bestanden.
- Apps vor 0.46 senden keine Version und kennen `minAppVersion` nicht: Bei einer Ablehnung durch `minClient` sehen sie nur einen Verbindungsfehler, und zu neue Sync-Stände zählen sie als nicht lesbare Objekte.
