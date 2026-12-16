# Design: Mehrere Benutzer pro Sync-Server

Stand 2026-12-09 · Branch `claude/feature/server-multi-user` · Status: zur Validierung

Nutzerauftrag: Firmennetz, mehrere Benutzer pro Sync-Server; Zugang in der App erstellen mit Passwortvorschlag statt Passwort per `docker compose run … cat`; Admin-Oberfläche in Shellherd → Einstellungen; ein Team-Einladungslink für viele Personen.

Die Recherche unten ist Grundlage und Vertrag dieser Spec. Abschnitt 0 geht vor.

## 0. Festlegungen der Spec (gehen der Recherche vor)

- **Nutzerentscheidungen (bindend):** Erstes Konto = Admin per einmaligem Einrichtungscode aus dem Installer, Passwort in der App vorgeschlagen; mehrere Benutzer mit getrennten Speicherbereichen, E2EE unverändert; Admin-Verwaltung in Einstellungen (nur für Admins); ein Team-Link für viele Personen mit Ablauf (Standard 7 Tage), optionaler Höchstzahl, Widerruf und Liste der Beitritte; Link trägt Server-URL und Zertifikats-Fingerabdruck; bestehende Installationen werden automatisch migriert (Altkonto wird Admin).
- **Umfang Stufe 1** = Recherche, Abschnitt „Stufe 1“. Stufe 2 (Deep-Link-Registrierung, Rollenwechsel, Passwort-Reset, Team-Vaults, SSO/Entra ID) bleibt draußen.
- **Rulings R-MU-1 … R-MU-13** aus der Recherche gelten.
- **Version:** Der Doku-Task hebt per `npm run version:minor` (0.37.0 → 0.38.0) und schreibt CHANGELOG de/en ohne Backticks.
- **Design und Texte:** `docs/design-system.md` (nur Tokens), Texte über `t()`/`useT()` in de-DE und en-US, Zahlen/Daten über `src/shared/format.ts`.
- **Abnahme:** `npm run typecheck`, `npx vitest run` lokal grün; sichtbare Änderungen per `run-app` mit angesehenen Screenshots (Zugang anlegen mit Einrichtungscode, Team-Link einlösen, Team-Tab); Container und Installer nur mit grünem Linux-CI und Release-Dry-Run.


Stand 2026-12-09 · Branch `claude/feature/server-multi-user` (Basis `staging`, 0.37.0) · Konzept-Agent

Nutzerauftrag: Firmennetz, mehrere Benutzer pro Sync-Server. Erstes Konto per Einrichtungscode aus dem Installer, Passwort in der App vorgeschlagen; getrennte Speicherbereiche; Admin-Verwaltung in Einstellungen; ein Team-Einladungslink für viele Personen (Ablauf 7 Tage, Höchstzahl, Widerruf, Server-URL + Zertifikats-Fingerabdruck); automatische Migration bestehender Installationen; Nebenbefunde nginx-Anleitung und Fehlercode für komprimierte Antworten.

Bindend bleiben: R-SB-1…R-SB-11 (`2026-12-08-server-sync-beta-design.md` R7, `…-validation.md`), R-SI-* der Installer-Spec, die Sicherheitsregeln SEC-01…SEC-12 (`docs/plans/selfhosted-threat-model.md:212-225`) und H3/H3.1/H4-Grenzen. Lokal gilt: kein Docker, Linux-Tests nur in CI (R-SB-10).

## R1. Kurzurteil

Der Server kennt heute genau **ein** Konto, **einen** Namespace und **ein** Objektverzeichnis; alles andere (Geräte-Roster, Sitzungen, Anmeldecodes, Epochen, Proofs, Rendezvous, Limits) ist bereits so gebaut, dass es **je Namespace** instanziiert werden kann. Mehrbenutzer ist deshalb kein Protokollbruch, sondern ein Umbau des Servers von „ein Store“ auf „ein Store je Benutzer“ plus ein Benutzerregister mit Rollen, Einrichtungscode und Team-Links. Die Nachweise (Einschreibung, Sitzung, signierte Anfrage) bleiben byte-identisch, weil sie weiter an `serverId`, Origin und den **Server-Namespace** aus `/v1/info` binden; nur der **Speicher-Namespace** wird je Benutzer vergeben und mit der Sitzung mitgeteilt. Bestehende Installationen migrieren beim Start automatisch: das vorhandene Konto wird Admin, sein Namespace bleibt, Objekte und `devices.json` wechseln per `rename` in `users/<namespace>/`, kein Client merkt etwas.

Kleinster Umfang, der den Auftrag erfüllt: (1) Benutzerregister + Store je Benutzer im Server, (2) `POST /v1/users` = Zugang anlegen **und** erstes Gerät einschreiben in einem Request (per Einrichtungscode oder Team-Link), (3) Admin-API (Benutzer listen/sperren/entfernen, Team-Links erzeugen/listen/widerrufen) als signierte v4-Anfragen, (4) Installer gibt den Einrichtungscode aus, (5) Dialog bekommt den Modus „Neuen Zugang anlegen“ mit Passwortvorschlag und akzeptiert den Einladungslink im Server-Feld, (6) Einstellungen bekommen den Tab „Team“ (nur Admin), (7) Doku/nginx, Fehlercode `encoded`. **Nicht jetzt:** Deep-Link-Registrierung (`shellherd://` als Betriebssystem-Protokoll), Rollenwechsel in der UI, Passwort-Reset durch den Admin, SSO/Entra ID, Team-Vaults.

## R2. Bestand und Lücken

| Fläche | Bestand | Lücke |
| --- | --- | --- |
| Konto | `server/main.mjs:16` erlaubt in `server.json` nur `account, namespace, serverId, passwordPolicy, enrollment`; `:44-45` übergibt genau ein `account` an `createSyncServer`. `account-auth.mjs:41-110` koppelt Passwortprüfung (scrypt, `:92-99`), Sitzungen (`:75-82`, max. 4 je Gerät, 64 gesamt) und Fehlerzähler (`:46-52`, globale Sperre `:85-88`, ein scrypt gleichzeitig `:89`). `createAccount` verlangt nur 12 Zeichen (`:36`), `CUSTOM_PASSWORD_MIN = 20` (`:19`) greift nur in `account-init.mjs:28`. | Kein Benutzerregister, keine Rolle, kein Sperren/Entfernen, keine Namensvergabe durch Clients. |
| Speicher | `server.mjs:45-53` ein Verzeichnis, eine `objects`-Map, ein Roster (`:48`), ein Broker (`:51`); Sammlung `/v1/vaults/${namespace}/objects` (`:310`); Limits 100 Objekte / 32 MiB (`:91`, `:372`); Roster 16 aktiv / 64 Einträge / 8 temporär (`device-roster.mjs:11`), Datei `objects/devices.json` (`:20`). Anmeldecodes nur im RAM (`server.mjs:110`, 10 min, max. 4 je Gerät, 16 gesamt `:290`). | Alles einmalig; kein Store je Benutzer; Rendezvous (`rendezvous.mjs`) kennt keine Kontogrenze (Sitzungen zwischen beliebigen eingeschriebenen Geräten `:60-100`). |
| Einschreibung | `POST /v1/devices` mit Passwort oder `invite` (`server.mjs:193-224`); Antwort enthält `username` nur beim Invite-Pfad (`:223`); `invite-only` lehnt die Passwortform mit 403 ab (`:198`). Nachweise binden `serverId, namespace, origin` (`device-proof.mjs:37-48`). Client: `account-transport.mjs:18-35`, Host `lab-host.ts:212-282`. | Kein Weg, ein Konto aus der App zu erzeugen; der Client lernt den Namespace nur aus `/v1/info` (`http-common.mjs:18-24`) und vergleicht ihn beim Verbinden mit der gespeicherten Einschreibung (`lab-host.ts:179-183`). |
| Erstkonto | Installer ruft `init --generated <user>` (`install-server.sh:699`), das Passwort landet in `/data/initial-password.txt` (`account-init.mjs:36-37`, `account-auth.mjs:22-32`) und wird nach der ersten Einschreibung gelöscht (`server.mjs:222`); Ausgabe der `cat`-Befehle `install-server.sh:800-806`; CI liest sie (`check-server-installer.mjs:72-90`, `:141-147`; `check-server-container.mjs:53-58`). | Unbequem (Nutzerbefund); kein Einrichtungscode. |
| Admin | Nur Offline-Befehle bei gestopptem Server: `list-devices`, `revoke-device`, `lock-enrollment`, `unlock-enrollment`, `rotate-password` (`server/main.mjs:132-141`, `:116-131`; README `:492-570`). | Keine Admin-Fläche in der App, keine Rolle, nichts online. |
| Signierte Anfragen | Muster für `DELETE /v1/devices/<id>` (`server.mjs:245-266`) und `POST /v1/invites` (`:267-293`): `login.authorize` + Nonce + `requestProofV3` (v4-Tag) mit Body-SHA; Client-Seite `account-transport.mjs:36-42`, `:69-75`. Dispatcher-Guard `lab-ipc.ts:59`. | Zweimal duplizierter Prüfcode; kein allgemeiner `signed(method, path, body)`-Helfer im Client. |
| Einstellungen | Tabs `settings-sections.ts:9-15` (`general, vault, connections, terminal, views, assistant`), Titel `SettingsDialog.tsx:43-50`, Tab-Leiste `:183-186`, Sync-Block im Vault-Tab `:222-236`; Status `sync-status.ts:2-8`; Koordinator läuft nur als `OWNER_MAIN` ohne Admin-Aktionen (`coordinator.ts:15-23`). | Kein Admin-Tab, keine Rolle im Status, kein Weg aus den Einstellungen zu einer Server-Sitzung außer dem Dialog. |
| Dialog | `SyncLabDialog.tsx:290-320`: Umschalter „Mit Serverpasswort“ / „Mit Anmeldecode“; Server-Feld `:271-282` (`type="url"`); Zertifikatsblock `:117-131` verlangt Haken + Klick (R-SB-3). | Kein Modus „Zugang anlegen“, kein Passwortvorschlag, kein Einladungslink. |
| Link/Deep-Link | Dateizuordnung nur Windows über `reg add` (`file-association.ts:28-41`, `:69-101`); Single-Instance und `second-instance` lesen `argv` (`index.ts:261-273`). `electron-builder.yml` hat keinen `protocols`-Eintrag (`:38-52`, `:77-95`), Ziele NSIS **und** Portable. | Kein URL-Schema, kein Parser, keine Weitergabe an den Dialog. |
| Transport-Fehler | `boundedJson` wirft bei `content-encoding` einen generischen Fehler (`http-common.mjs:9`); `lab-host.ts:96-105` und `:199` machen daraus `connection`; Text `syncLab:errors.connection`. | Kein eigener Code für komprimierte Antworten (Nutzerbefund). |
| Doku | README-Abschnitte `:65` (Reverse-Proxy, Caddy), `:151` (Limits), `:352` (Unix-Socket), `:492` (offline); Handbuch `docs/handbuch.md:869` nennt in Schritt 3 „Benutzername (der Installer nennt ihn), Serverpasswort“. Kein `nginx` im Repo. | nginx-Anleitung fehlt; Mehrbenutzer, Einrichtungscode, Team-Link, Admin-Tab fehlen. |
| Tests/CI | `scripts/sync-prototype/{server,account,invites,server-vault,server-main,account-init}.test.mjs`, `server/smoke.mjs` (schreibt `server.json` mit `account` direkt, `:16-17`), `check-server-container.mjs`, `check-server-installer.mjs` (CI-Linux, `ci.yml:61-68`), Szenen `sync-scene.mjs:353` und `rendezvous.mjs:13-14` starten `createSyncServer({ account })`. | Alle setzen das Ein-Konto-Modell voraus. |

## R3. Datenmodell auf dem Server

### 3.1 Dateien (`/data`, alles 0600/0700, atomar wie `devices.json`)

```
server.json      { serverId, namespace, enrollment? }            // ohne account/passwordPolicy nach der Migration
users.json       { format: 'shellherd-users', version: 1, serverId,
                   users: [ { username, namespace, role: 'admin'|'member', account: { algorithm:'scrypt-v1', salt, hash },
                              createdAt, createdVia: 'migrated'|'setup'|'team:<linkId>', disabledAt: null|ms } ],
                   teamLinks: [ { id: <hex16>, digest: <sha256 hex>, createdBy: <username>, createdAt, expiresAt,
                                  maxUses: null|1..100, joined: [ { username, at } ], revokedAt: null|ms } ],
                   setup: null | { digest: <sha256 hex>, createdAt, expiresAt } }
users/<namespace>/*.blob          // Objekte des Benutzers (wie heute objects/*.blob)
users/<namespace>/devices.json    // Roster des Benutzers (Format v3 unverändert)
```

Regeln: `username` wie heute `/^[a-zA-Z0-9_.-]{1,64}$/` (`account-auth.mjs:10`), eindeutig, case-sensitiv; `namespace` 32 Hex-Zeichen zufällig (migriertes Konto: der bisherige Wert); höchstens **100 Benutzer**, höchstens **8 offene Team-Links**; `users.json` ≤ 256 KiB; abgelaufene/widerrufene Links älter als 30 Tage fallen beim nächsten Schreiben weg. Schreibweg: tmp `wx` 0600, fsync, `rename`, Verzeichnis-fsync, Hash-Vergleich gegen den zuletzt gelesenen Stand (fremde Offline-Änderung → 503 wie `device-roster.mjs:75-77`).

Das Serverpasswort bleibt ein reiner Speicherzugang (nie Vault-Schlüssel, SEC-01/03); Vault-Daten bleiben unter dem zufälligen Sync-Schlüssel je Benutzer, der Server und der Admin sehen nur Chiffrat.

### 3.2 Namespaces: Nachweis-Namespace vs. Speicher-Namespace (Kernentscheidung)

- `/v1/info.namespace` bleibt der **Server-Namespace** (nach Migration = der alte Wert). Einschreibung, Sitzung, signierte Anfragen und `inviteEnrollSecret` binden ihn weiter (`device-proof.mjs:37-53`): **kein Format-, kein Tag-, kein Clientbruch**.
- Jeder Benutzer hat einen **Speicher-Namespace** (`users[i].namespace`). Der migrierte Admin hat denselben Wert wie der Server-Namespace, neue Benutzer einen zufälligen. Er bestimmt die Sammlung `/v1/vaults/<ns>/objects`, das Roster und die AAD/Schlüssel-Salze des Clients (`vault-sync-crypto.ts:34-47`, `.sync-state`-Bindung). Der Server liefert ihn in der Antwort von `POST /v1/session` und `POST /v1/devices`/`POST /v1/users` (`namespace`, `username`, `role`) und erzwingt beim Objektzugriff `Pfad-Namespace === Namespace des Sitzungsbenutzers`, sonst 404.
- Client: `AccountStore` merkt sich `vault` aus der Sitzungsantwort und baut die Objektpfade damit (`account-transport.mjs:82-101`); `SyncLabHost` setzt den Sync-Kontext auf `{ ...info, namespace: c.vaultNamespace, device }` (`lab-ipc.ts:40`, `lab-host.ts:406`). Keine Änderung an `identity.ts`: die Einschreibung wird weiter über `(serverId, Origin)` gefunden; der Vergleich `e.namespace === info.namespace` (`lab-host.ts:180`) bleibt der Server-Reset-Schutz N7. Ein Server, der einem Gerät später einen anderen Speicher-Namespace nennt, scheitert am `.sync-state`-Rahmen (`syncOtherServer`), nichts wird geschrieben.

Warum nicht Namespace je Benutzer in den Nachweisen: das Einschreibedokument wird **vor** dem ersten Kontakt mit dem Konto signiert; der Client kennt den Benutzer-Namespace dann noch nicht. Jede Lösung dafür (Lookup-Endpoint, Zweiphasen-Einschreibung, Ableitung aus dem Namen) kostet mehr API und bricht die Migration (bestehende Dokumente binden den alten Namespace). Sicherheitsgewinn wäre null: Nachweise sind bereits an `serverId` + Origin gebunden, und die Objektzuordnung trifft der Server über die Sitzung, nie über den Pfad.

### 3.3 Migration (automatisch, idempotent, bei `serve`-Start)

`migrateSingleAccount(dataDirectory)` in `server/main.mjs`, vor `createSyncServer`:

1. Existiert `users.json` nicht und `server.json.account` → schreibe `users.json` mit genau diesem Benutzer: `namespace = server.json.namespace`, `role: 'admin'`, `account` kopiert, `createdVia: 'migrated'`, `createdAt = jetzt`. (fsync, rename)
2. Existiert `objects/` und nicht `users/<namespace>/` → `mkdir users` (0700), `rename(objects, users/<namespace>)` (gleiches Volume, atomar). Temp-Dateien in `objects/` sind unschädlich (Startkehrung `server.mjs:74-81`).
3. Hat `server.json` noch `account`/`passwordPolicy` → neu schreiben ohne beide Schlüssel (Writer `server/main.mjs:89-97`).

Jeder Schritt prüft seinen Vorzustand, ein Absturz dazwischen wird beim nächsten Start vollendet. `readConfig` akzeptiert beide Formen (`account` optional, sobald `users.json` existiert). Kein Client ändert sich: Einschreibungen, `.sync-state`, Objekte und Roster des migrierten Kontos sind byte-identisch. Eine `initial-password.txt`, die noch existiert (Server installiert, nie genutzt), bleibt liegen und gilt weiter für den migrierten Admin; die README sagt das, und `setup-code` ist der bequemere Weg. Rückweg: Backup (README „Backup und Wiederherstellung“), kein `downgrade`-Befehl.

Die Offline-Befehle `list-devices`/`revoke-device` (`server/main.mjs:61-69`) laufen über alle Benutzer (Spalte `username` vorn); `rotate-password` entfällt (siehe Stufe 2), `lock-/unlock-enrollment` bleiben.

### 3.4 Einrichtungscode

- `init --setup` (ersetzt `init --generated <user>`; das interaktive `init` ohne Argumente entfällt ebenfalls): schreibt `server.json { serverId, namespace }` und `users.json { users: [], setup: { digest, expiresAt: +24 h } }` und gibt **den Code auf stdout** aus (16 Zufallsbytes, Anzeige `formatRecoveryCode`, 8×4 Hex). Begründung gegenüber S10 („generiertes Passwort nie auf stdout“): der Code ist einmalig, 24 h gültig und nur zum Anlegen eines Admin-Zugangs gut; `compose run --rm` hinterlässt keinen Service-Log; der Installer muss ihn ausgeben (Nutzerentscheidung 1).
- Offline-Befehl `setup-code` (Server gestoppt): schreibt ein neues `setup` und gibt den Code aus. Er gilt auch, wenn Benutzer existieren (Admin-Wiederherstellung, Gegenstück zu `unlock-enrollment`).
- Einlösung: `POST /v1/users` mit `setup`; Prüfung timing-safe gegen den Digest, Verbrauch sofort (`setup: null`), Rolle `admin`.
- `/v1/info` bekommt `users: true` (Fähigkeit) und `setupOpen: true|false` (Dialog wählt dann „Neuen Zugang anlegen“ vor). Dass ein Server „unbeansprucht“ ist, verrät nichts Verwertbares: ohne Code gibt es keinen Zugang.

### 3.5 Team-Link

- Erzeugen (Admin, signiert): `POST /v1/admin/team-links { expiresInDays: 1..30 (Standard 7), maxUses: null|1..100 }` → `201 { id, secret (32 hex), expiresAt }`; gespeichert wird nur der Digest. Der Link wird **einmal** angezeigt.
- Format: `shellherd://join?server=<origin>&code=<32 hex>&cert=<64 hex SHA-256 ohne Doppelpunkte, optional>` — `cert` nur, wenn die App für diesen Host einen Pin hat (`sync-trust-store.ts:46`); bei Let's Encrypt entfällt er. Parser/Serializer in `src/shared/join-link.ts` (rein, Zod-frei, mit Test): akzeptiert `cert` mit und ohne Doppelpunkte, verlangt eine Origin, die `normalizeSyncServerUrl(origin + '/', { loopback: true, private: true })` besteht, lehnt alles andere ab.
- Einlösen: `POST /v1/users { team: <32 hex>, username, password, enrollment, ephemeral? }` → Benutzer `member`, `joined.push({ username, at })`, `createdVia: 'team:<id>'`. Abgelehnt mit 401 bei unbekannt/abgelaufen/widerrufen/aufgebraucht (eine Antwort, keine Unterscheidung nach außen), 409 bei vergebenem Namen (erst **nach** gültigem Secret), 429 bei 100 Benutzern.
- Verwalten: `GET /v1/admin/team-links` (Liste mit `joined`), `DELETE /v1/admin/team-links/<id>` (Widerruf; beigetretene Zugänge bleiben).

### 3.6 Rollen, Sperren, Entfernen

- `role` ∈ `admin | member`. Admin-Endpunkte verlangen eine Sitzung, deren Gerät zu einem Benutzer mit `role: 'admin'` gehört, plus signierte v4-Anfrage; sonst 403.
- `GET /v1/admin/users` → `{ users: [ { username, role, createdAt, createdVia, disabledAt, devices: <aktiv>, objects: <n>, bytes: <Summe> } ] }`. Keine Namen von Geräten, keine Inhalte, kein „zuletzt aktiv“ (Metadaten-Sparsamkeit, Threat-Model „Metadateninventar“).
- `POST /v1/admin/users/<username>/disable` | `/enable`: Sperre setzt `disabledAt`, wirft alle Sitzungen des Benutzers (`login.dropUser`), löscht seine Rendezvous-Präsenz, macht seine offenen Anmeldecodes unlösbar. `POST /v1/session` eines gesperrten Benutzers → **403** (nicht 401, damit der Client die Einschreibung nicht vergisst, `lab-host.ts:107-122`), Passwortform → 401 (keine Enumeration).
- `DELETE /v1/admin/users/<username>`: Store/Roster/Broker aus den Maps entfernen, Verzeichnis per `rename` nach `users/<ns>.removed-<hex>` und danach rekursiv löschen (Startkehrung räumt Reste); Sitzungen weg; Link-Einträge in `joined` bleiben als Historie. Verboten: sich selbst, und den letzten nicht gesperrten Admin (409 → Code `lastAdmin`).
- Lokale Vault-Dateien der Geräte bleiben; der Nutzer kann mit einem neuen Zugang neu bootstrappen (neuer Sync-Schlüssel, neuer Wiederherstellungscode).

### 3.7 Limits und Quoten

| Grenze | Heute | Neu |
| --- | --- | --- |
| Objekte / Bytes | 100 / 32 MiB je Server (`server.mjs:91,372`) | **je Benutzer** 100 / 32 MiB (Store je Verzeichnis, Code unverändert); Plattenmaximum 100 × 32 MiB, README nennt es |
| Geräte | 16 aktiv / 64 / 8 temporär | je Benutzer (Roster je Verzeichnis) |
| Sitzungen | 4 je Gerät, 64 gesamt (`account-auth.mjs:78-79`) | 4 je Gerät, 16 je Benutzer, 512 gesamt |
| Anmeldecodes | 4 je Gerät, 16 gesamt (`server.mjs:290`) | 4 je Gerät, 16 je Benutzer, 256 gesamt |
| Benutzer | 1 | 100 |
| Team-Links offen | – | 8 |
| Passwortfehler | 3 je Quelle + Backoff; **global 20/10 min** (`:85-88`, S4) | je Quelle unverändert; **je Benutzer 10/10 min**; global 60/10 min (`DEFAULT_LIMITS.passwordFailuresGlobal`, neu `passwordFailuresPerUser`) |
| `POST /v1/users` | – | Budget `enroll` je Quelle (5/min, `rate-limit.mjs:3`), `sessionGate`/`failSession` bei falschem Code; **scrypt erst nach gültigem Code** |
| Unbekannter Benutzername | – | Dummy-scrypt gegen ein prozessweites Zufallssalz, dann 401 (konstante Kosten, keine Enumeration) |
| Rendezvous | ein Broker | ein Broker je Benutzer (lazy `Map<namespace, broker>`), geroutet über `login.userOf(token)`; `rendezvous.mjs` unverändert |

### 3.8 Server-Umbau (Dateien)

- `scripts/sync-prototype/object-store.mjs` (neu): extrahiert aus `server.mjs:53-139` und `:357-384` den Objektspeicher (`objects`-Map, `readObject`, `removeObject`, `put`, `busy/uncertain`, Startkehrung, Limits) als `createObjectStore({ directory, serverId, namespace, clock, validate })`.
- `scripts/sync-prototype/user-registry.mjs` (neu): `users.json`-Writer, `createUser`, `verifyPassword(username, password, source)` mit Fehlerfenstern je Benutzer/global und Dummy-scrypt, `setupCode`/`redeemSetup`, `createTeamLink`/`redeemTeamLink`/`revokeTeamLink`/`listTeamLinks`, `disable/enable/remove`, `lastAdminGuard`, `dirOf(user)`.
- `account-auth.mjs`: Passwortprüfung wandert ins Register; es bleibt `createSessions({ clock, limits })` (Sitzungen, Session-Backoff, `authorize/refresh/logout`, neu `userOf(key)`, `dropUser(username)`). `accountAuth(account, …)` bleibt als Kompatibilitätshülle (Ein-Benutzer-Register im RAM), damit `account.test.mjs` (10 Aufrufer) und die Szenen (`sync-scene.mjs:353`, `rendezvous.mjs:14`) unverändert laufen.
- `server.mjs`: `createSyncServer({ users: registry | account })` — `account` baut ein RAM-Register mit einem Admin (Namespace = Server-Namespace); Request-Handler löst nach `authorize` den Benutzer auf und greift auf `Map<namespace, { store, roster, invites, broker }>` zu (Start: alle `users/*` einlesen, damit die Datei-Limits weiter gelten). Legacy-Modus `account === null` (`devices`/`access.json`, `server.test.mjs:102-111`) bleibt unberührt. Signierte Anfragen über einen gemeinsamen Helfer `verifySigned(request, method, path)` (ersetzt `:248-261` und `:270-283`).
- `server/main.mjs`: `readConfig` (beide Formen), `migrateSingleAccount`, `init --setup`, `setup-code`, `list-devices`/`revoke-device` über alle Benutzer; `INITIAL_PASSWORD_FILE`, `writeInitialPassword`, `rotate-password`, `replaceAccount` entfallen. `Dockerfile:9` COPY-Liste um `object-store.mjs`, `user-registry.mjs`, `src/shared/password-suggest.mjs` erweitern.
- `account-init.mjs`: nur noch `--setup <target>`; kein Terminal, kein Passwort.

## R4. API-Erweiterungen und Einordnung in Proof/Origin-Bindung

| Endpunkt | Auth | Body / Antwort |
| --- | --- | --- |
| `GET /v1/info` | – | + `users: true`, `setupOpen: boolean`; `namespace` = Server-Namespace (unverändert) |
| `POST /v1/users` | Secret im Body | `{ setup \| team, username, password (≥ 20), enrollment, ephemeral? }` → `201 { username, namespace, role, device }`. Das Einschreibedokument ist das heutige (`enrollmentBody` mit Server-Namespace und Origin, `device-proof.mjs:37-40`); Benutzer und Gerät entstehen in **einem** Schreibschritt (erst `users.json`, dann Roster; schlägt das Roster fehl, wird der Benutzer wieder entfernt). `invite-only` wirkt hier nicht. |
| `POST /v1/devices` | Passwort oder `invite` | unverändert; Antwort zusätzlich `username, namespace, role` in beiden Formen |
| `POST /v1/session` | Nachweis | Antwort + `username, namespace, role`; 403 bei gesperrtem Benutzer |
| `GET /v1/devices`, `DELETE /v1/devices/<id>`, `POST /v1/invites`, `/v1/vaults/<ns>/objects…`, `/v1/rendezvous/…` | wie heute | auf den Benutzer der Sitzung begrenzt; `<ns>` muss dessen Namespace sein, sonst 404. Einträge von `GET /v1/devices` behalten exakt die heutigen Schlüssel (`account-transport.mjs:60` prüft sie strikt; alte Clients). |
| `GET /v1/admin/users` | Sitzung (Admin) | Liste 3.6 |
| `POST /v1/admin/users/<u>/disable` · `/enable` · `DELETE /v1/admin/users/<u>` | signiert v4, Admin | `{ ok: true }`; 403 nicht Admin, 404 unbekannt, 409 `lastAdmin`/selbst |
| `POST /v1/admin/team-links` · `GET …` · `DELETE …/<id>` | signiert v4 (GET nur Sitzung), Admin | 3.5 |

Die signierten Admin-Anfragen nutzen exakt `requestProofV3(serverId, namespace, origin, method, path, nonce, device, bodySha)` (`device-proof.mjs:45-48`); Pfad und Body sind damit an Server, Origin und Gerät gebunden, Replay scheitert an der Nonce. Client: `AccountStore.signed(identity, method, path, body)` verallgemeinert `invite`/`revoke`; neu `createAccount(identity, { setup|team, username, password, name, ephemeral })`, `adminUsers()`, `adminUser(identity, username, 'disable'|'enable'|'remove')`, `adminTeamLinks()`, `adminCreateTeamLink(identity, { expiresInDays, maxUses })`, `adminRevokeTeamLink(identity, id)`; `openSession` übernimmt `namespace/role`.

Abwärtskompatibilität: Alter Client (≤ 0.37) ↔ neuer Server: migrierter Admin funktioniert unverändert (Namespace gleich); ein alter Client kann keine Zugänge anlegen; für einen *neuen* Benutzer würde er den Server-Namespace im Objektpfad nutzen → 404 → Text „Server konnte nicht bestätigt werden“; README/Handbuch: „Clients ab 0.38“. Neuer Client ↔ alter Server (`users` fehlt in `/v1/info`): Modus „Neuen Zugang anlegen“ und Team-Tab bleiben verborgen, alles andere wie heute.

## R5. Client

### 5.1 Host (`lab-host.ts`), IPC (`lab-ipc.ts`), Typen (`sync-lab.ts`, `sync-status.ts`)

- `SyncLabRequest` neu: `{ kind: 'connect', serverUrl, privateNetwork?, joinLink?: string }` (roher Link; Main parst mit `parseJoinLink`, hält `{ origin, token, fingerprint? }` nur in der `Connection`, nie im State); `{ kind: 'createAccount', username, password, deviceName, setupCode?: string, confirmElsewhere?: true }` (ohne `setupCode` zählt der gehaltene Link-Token; keins von beiden → `invalid`); `{ kind: 'adminUsers' }`, `{ kind: 'adminUser', username, action: 'disable'|'enable'|'remove' }`, `{ kind: 'adminTeamLinks' }`, `{ kind: 'adminCreateTeamLink', expiresInDays, maxUses?: number }`, `{ kind: 'adminRevokeTeamLink', id }`.
- `SyncLabState`: `server.users?: true`, `server.setupOpen?: boolean`; `account.role: 'admin'|'member'`; `joinLink?: { host: string; certificate: boolean }` (nur Anzeige); `admin?: { users: AdminUser[]; teamLinks: TeamLink[] }`. `SyncLabReply` zusätzlich `teamLink?: string` (fertiger `shellherd://`-Link, nur in dieser einen Antwort, wie `inviteCode`). `SyncLabCertificate` + `fromLink?: true`.
- Fehlercodes neu: `setupCode`, `teamLink`, `usernameTaken`, `accountDisabled`, `admin`, `lastAdmin`, `encoded`, `certificateMismatch`. Zuordnung: `createAccount` 401 → `setupCode`/`teamLink` (je nach Modus), 409 → `usernameTaken`; Session 403 → `accountDisabled`; Admin 403 → `admin`, 409 → `lastAdmin`; `boundedJson` mit `error.code === 'encoded'` → `encoded` (in `connect` und `#failed`).
- Zertifikat mit Link: bei einer Ablehnung (`lab-host.ts:188-198`) vergleicht Main `rejection.fingerprint` mit dem Link-Fingerabdruck: gleich → `certificate` mit `fromLink: true` (Pin weiter nur per `trustCertificate` mit `confirmed: true`, R-SB-3); ungleich → `certificateMismatch`, **kein** `#pendingCertificate` (nicht vertrauenswürdig). Ohne `cert` im Link: heutiger Weg.
- `SyncVaultStatus` bekommt `admin?: true`; der Koordinator setzt es aus `opened.state.account.role` (`coordinator.ts:239-241`) und löscht es bei `unlink`/`locked`. Der Koordinator ruft nie Admin-Aktionen (Interface `SyncCoordinatorHost` unverändert).
- Dispatcher `kindSchema` (`lab-ipc.ts:59`) um die Kinds erweitern; Admin-Kinds gehen an `host.admin(owner, raw)`, das `signedIn` **und** `role === 'admin'` verlangt (der Renderer wird nicht vertraut, der Server prüft ohnehin).

### 5.2 Dialog (`SyncLabDialog.tsx`, `sync-lab-view.ts`, `syncLab.json`)

**Flow „Zugang mit Einrichtungscode anlegen“ (Admin):** Server-URL (Installer-Ausgabe) → Verbinden → ggf. Zertifikat bestätigen (wie heute) → Schritt 2 zeigt bei `setupOpen` den Modus **„Neuen Zugang anlegen“** vorgewählt: Feld „Einrichtungscode (32 Zeichen)“, „Benutzername“, „Passwort“ (vorgeschlagen, sichtbar, Knopf „Neu vorschlagen“), „Name dieses Geräts“ → „Zugang anlegen“ → angemeldet (Konto, Rolle Admin) → erster Abgleich erzeugt den Wiederherstellungscode wie heute.

**Flow „Zugang mit Team-Link anlegen“ (Kollege):** Feld „Server-URL oder Einladungslink“ (Label geändert, `type="text"`, Prüfung per `parseJoinLink` **oder** `normalizeSyncServerUrl`) → bei Link: URL übernommen, Hinweis „Einladungslink erkannt: Zugang auf {{host}} anlegen.“ → Verbinden (Main hält den Token) → Zertifikat: bei `fromLink` steht „Der Fingerabdruck stimmt mit dem Einladungslink überein.“ und der Haken ist vorgesetzt, der Klick „Zertifikat vertrauen“ bleibt; bei `certificateMismatch` nur die Fehlermeldung, kein Knopf → Schritt 2 „Neuen Zugang anlegen“ ohne Code-Feld (Hinweis „Einladungslink erkannt“) → Benutzername, Passwortvorschlag, Gerätename → „Zugang anlegen“ → Import/Bootstrap wie heute (leeres Konto → Wiederherstellungscode).

Die beiden bisherigen Modi bleiben: „Mit Benutzername und Passwort“ (umbenannt von „Mit Serverpasswort“; weitere eigene Geräte) und „Mit Anmeldecode“ (unverändert). Der Modus „Neuen Zugang anlegen“ erscheint nur bei `server.users === true`.

**Passwortvorschlag:** `src/shared/password-suggest.mjs` (+ `.d.mts`, Test): `generatePassword(randomBytes)` mit dem Alphabet aus `account-auth.mjs:12` (keine `0/O/1/l/I`), 24 Zeichen, Rejection-Sampling; der Server importiert dieselbe Funktion (Dockerfile COPY), der Renderer ruft sie mit `crypto.getRandomValues`. Das Feld ist ein sichtbares Textfeld (kein `type="password"`, damit es abgeschrieben werden kann), `autoComplete="off"`, `spellCheck={false}`; der Nutzer darf es ersetzen (≥ 20 Zeichen, sonst Feldfehler; `samePassword`-Prüfung in Main bleibt). Nach dem Absenden wird das Feld geleert wie heute (`:202`).

### 5.3 Einstellungen: Tab „Team“ (`settings-sections.ts`, `SettingsDialog.tsx`, `TeamSettings.tsx` neu, `app.json`)

- `SETTINGS_SECTIONS` + `'team'`; `settingsSections(vault, sync)` liefert `team` nur, wenn `syncStatus.beta && available && vault.mode === 'server' && vault.admin === true`. Tab-Titel „Team“.
- Panel `TeamSettings` (eigener `clientId`, gleicher `syncLabAction`-Weg wie der Dialog): beim Einblenden `close` → `connect { serverUrl: link }` → `openSession` → `adminUsers` + `adminTeamLinks`; beim Verlassen des Tabs oder Schließen `close`. Der Koordinator wird wie beim Dialog per `beforeConnect` (`lab-ipc.ts:93-98`) angehalten. Fehler (`certificate`, `notEnrolled` …) zeigt das Panel als Text mit Knopf „Im Sync-Dialog öffnen“ (ruft `sync.onOpen(false)`); das Panel pinnt nie und schreibt sich nie ein.
- Inhalt: Hinweis „Du bist Admin dieses Servers. Der Server speichert nur verschlüsselte Daten; du siehst Benutzer, Geräte und Belegung, keine Inhalte.“ · Liste „Benutzer auf {{host}}“: Name, Badges „Admin“ / „du“ / „gesperrt“, „{{devices}} Geräte · {{size}} von 32 MiB“ (`formatNumber`), „seit {{date}}“ (`formatDateTime`), Knöpfe „Sperren“/„Entsperren“ und „Entfernen“ (ConfirmDialog, destruktiv: „Zugang „{{name}}“ entfernen?“ / „Alle Serverdaten und Geräte dieses Zugangs werden gelöscht. Lokale Vault-Dateien auf den Geräten bleiben erhalten.“); eigene Zeile ohne Knöpfe · Block „Einladungslink“: Felder „Gültig (Tage)“ (1–30, Standard 7) und „Höchstzahl Beitritte (optional)“ (1–100), Knopf „Einladungslink erzeugen“; Ergebnis einmal als `<code>` mit Knopf „Kopieren“ (`desktopApi.writeClipboardText`, `ipc.ts:35`) und Satz „Der Link wird nur einmal angezeigt. Jede Person legt damit ihren eigenen Zugang an. Verloren? Widerrufen und neu erzeugen.“ · Liste offener Links: „Gültig bis {{date}} · {{used}} von {{max}} Beitritten“ bzw. „… · {{used}} Beitritte“, „Beigetreten: {{names}}“ / „Noch niemand beigetreten“, Knopf „Widerrufen“; widerrufene/abgelaufene Links ausgegraut mit „Widerrufen am {{date}}“ / „Abgelaufen“.
- Design: nur bestehende Klassen (`settings-stack`, `settings-field`, `settings-numbers`, `settings-hint`, `settings-summary`, `secondary-button`, `sync-lab-badge`, `sync-lab-code`) und Tokens; Listen als `<ul>` wie `SyncDeviceList`; keine Bewegung. Kopieren-Knopf ist beim Team-Link erlaubt (geteiltes Geheimnis auf Zeit, kein Schlüssel) — beim Wiederherstellungs- und Anmeldecode bleibt es dabei: kein Kopieren.

### 5.4 Texte (Deutsch, Vorschlag wörtlich)

`syncLab:` `serverUrlOrLink` „Server-URL oder Einladungslink“ · `joinLinkDetected` „Einladungslink erkannt: Zugang auf {{host}} anlegen.“ · `enrollCreate` „Neuen Zugang anlegen“ · `enrollWithPassword` → „Mit Benutzername und Passwort“ · `setupCodeLabel` „Einrichtungscode (32 Zeichen)“ · `setupCodeHint` „Vom Installer ausgegeben. Gilt 24 Stunden und genau einmal. Der erste Zugang ist Admin.“ · `usernameHint` „1–64 Zeichen: Buchstaben, Ziffern, _ . -“ · `newServerPassword` „Passwort“ · `suggestedPasswordHint` „Vorgeschlagen und nur hier sichtbar. Du brauchst es nur, um weitere eigene Geräte anzumelden; notiere es. Nicht dein Vault-Passwort.“ · `suggestAgain` „Neu vorschlagen“ · `createAccount` „Zugang anlegen“ · `creatingAccount` „Zugang wird angelegt …“ · `certificate.fromLink` „Der Fingerabdruck stimmt mit dem Einladungslink überein.“ · `signedInRole` (Ergänzung zu `signedInDevice`) „Rolle: Admin“ ·
`errors.setupCode` „Der Einrichtungscode ist falsch, abgelaufen oder schon verwendet. Erzeuge auf dem Server mit setup-code einen neuen.“ · `errors.teamLink` „Der Einladungslink ist ungültig, abgelaufen, widerrufen oder aufgebraucht. Bitte den Admin um einen neuen.“ · `errors.usernameTaken` „Dieser Benutzername ist auf dem Server schon vergeben.“ · `errors.accountDisabled` „Dein Zugang auf diesem Server ist gesperrt. Wende dich an den Admin.“ · `errors.admin` „Diese Aktion ist nur für Admins.“ · `errors.lastAdmin` „Der letzte Admin kann nicht gesperrt oder entfernt werden.“ · `errors.encoded` „Der Server oder ein Proxy davor liefert komprimierte Antworten (Content-Encoding). Schalte die Kompression für /v1/ aus, in nginx mit „gzip off“ im Serverblock.“ · `errors.certificateMismatch` „Das Zertifikat des Servers stimmt nicht mit dem Einladungslink überein. Es wurde nichts übertragen. Frage die Person, die den Link erstellt hat.“
`app:settings.sections.team` „Team“, `app:settings.team.*` wie in 5.3. `errors.authentication` wird angepasst: „Benutzername oder Passwort ist falsch, oder dieses Gerät wurde am Server entfernt.“ Alle Keys in de-DE **und** en-US; keine dynamische Key-Zusammensetzung.

## R6. Installer (`install-server.sh`, Tests, CI)

- `setup_account` (`:682-703`): statt `init --generated "$account"` → `code=$("${compose[@]}" run --rm -T server init --setup </dev/null)`; Validierung `^[0-9a-f]{4}(-[0-9a-f]{4}){7}$`, sonst `fail 'Die Einrichtung des Servers ist fehlgeschlagen.'`. `--user` entfällt (`fail '--user gibt es nicht mehr: Zugänge legst du in Shellherd an (Einrichtungscode).'`); `ACCOUNT` in `shellherd-server.conf` wird optional gelesen (`:244`) und nicht mehr geschrieben. Usage-Zeile `:88` wird „Der Installer fragt nie nach einem Passwort. Beim ersten Lauf gibt er einen einmaligen Einrichtungscode aus.“
- `print_summary` (`:774-827`), neue Zeilen statt `:800-806` und `:820-821`:

```
Einrichtungscode (24 Stunden gültig, genau einmal): XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
Nächste Schritte:
  1. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.
  2. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL <ORIGIN>/ eingeben, „Neuen Zugang anlegen“ und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren.
  3. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an.
Neuer Einrichtungscode, falls abgelaufen:
  <C> stop server && <C> run --rm -T server setup-code && <C> up -d
```

  Beim Lauf mit vorhandener Konfiguration: `Konfiguration vorhanden, init übersprungen.` und, wenn `ACCOUNT` in der Konf stand: `Das bestehende Konto „<ACCOUNT>“ wird beim Start zum Admin; Daten und Geräte bleiben erhalten.`; statt Code-Zeile: `Zugänge verwaltest du in Shellherd: Einstellungen → Team.` Die `lock-enrollment`-Zeile entfällt aus der Zusammenfassung (Befehl bleibt, README beschreibt ihn als Option).
- `scripts/server-installer.test.mjs`: Stub `init --setup` druckt einen Fixture-Code; Fälle: Code-Zeile im `--local`/`--origin`/`--https`-Lauf, keine `initial-password`-Zeile mehr, `--user` → Abbruch, zweiter Lauf ohne Code, Konf ohne `ACCOUNT` gültig, alte Konf mit `ACCOUNT` gültig + Migrationshinweis.
- `scripts/check-server-installer.mjs`: Code aus stdout parsen, `AccountStore.createAccount` (Admin) → `openSession` (`role === 'admin'`) → `adminCreateTeamLink` → zweiter Store tritt per Link bei → eigener Namespace → Objekt von A erscheint nicht in B's `list()` → `adminUsers` zeigt beide → `adminUser(remove)` auf B → B's Sitzung 401. `check-server-container.mjs:53-66`: `init --setup` statt `--generated`, Zugang per `createAccount`. `server/smoke.mjs:16-17` schreibt weiter ein Alt-`server.json` mit `account` → das ist der CI-Test der **Migration** (Admin behält Passwort, Objekte und Geräte); zusätzlich ein zweiter Benutzer per Setup-Code aus `setup-code`.

## R7. Nebenbefunde

**(a) nginx-Anleitung** — neuer Abschnitt in `server/README.md` direkt nach „Docker Compose aus dem Checkout (Betrieb hinter Reverse-Proxy)“ (`:65`) mit Überschrift „Hinter einem vorhandenen nginx (`--origin`)“, Datei `server/nginx.example.conf` (Pendant zu `Caddyfile.example`), Kurzfassung im Handbuch „Server einrichten“:

```nginx
# /etc/nginx/conf.d/shellherd.conf — Shellherd-Sync hinter nginx auf Port 8443 (install-server.sh --origin https://sync.example.org:8443)
server {
    listen 8443 ssl;
    http2 on;
    server_name sync.example.org;
    ssl_certificate     /etc/nginx/certs/sync.example.org.crt;   # eigenes Zertifikat (intern oder Let's Encrypt)
    ssl_certificate_key /etc/nginx/certs/sync.example.org.key;
    gzip off;                         # Pflicht: Shellherd lehnt komprimierte Antworten ab (Content-Encoding)
    client_max_body_size 1m;          # Objekte sind höchstens 1 MiB
    server_tokens off;
    access_log off;                   # keine Authorization-Header oder Pfade protokollieren
    location /v1/ {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;   # nur die Clientadresse, nichts anhängen
        proxy_set_header X-Forwarded-Proto https;
        proxy_connect_timeout 2s;
        proxy_send_timeout 10s;
        proxy_read_timeout 20s;
        proxy_buffering off;
    }
    location / { return 404; }
}
```

  Text dazu: Einbinden per `include /etc/nginx/conf.d/*.conf;` bzw. im Container-nginx als zusätzliche Datei; `--origin https://host:8443` und `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"` (Proxy-Modus setzt es bereits, `install-server.sh:604-608`); ein globales `gzip on` im `http`-Block wird durch `gzip off` im Serverblock aufgehoben; **Einzeldatei-Bind-Mount nicht mit `sed -i` bearbeiten** (neuer Inode, der Container sieht die alte Datei) — mit `cat > datei` oder einem Editor in place schreiben oder das Verzeichnis mounten, danach `nginx -s reload`; Firewall nur 8443; Prüfen mit `curl -sS https://host:8443/v1/info` (muss `"origin":"https://host:8443"` zeigen, Header ohne `content-encoding`).

**(b) Fehlercode `encoded`** — `http-common.mjs:9`: bei `content-encoding` `Object.assign(Error('Sync transport rejected'), { code: 'encoded' })`; `lab-host.ts` ordnet `error.code === 'encoded'` in `connect` (`:199`) und `#failed` (`:104`) dem Code `encoded` zu; `SyncLabErrorCode`, `syncErrorKeys` (`sync-lab-view.ts:45-57`), Texte de/en. Der Koordinator (`coordinator.ts:36-45`, `default`) macht daraus „Aktion nötig“ mit Grund `encoded` — richtig, es ist eine Fehlkonfiguration, nie „offline“.

## R8. Sicherheit und Risiken

Ausdrücklich **nicht**:

- Kein Zugriff des Servers oder Admins auf Klartext: Sync-Schlüssel, Wiederherstellungs- und Anmeldecodes bleiben je Benutzer und nur auf dessen Geräten (SEC-01, SEC-11). Der Admin sieht Benutzernamen, Rollen, Zeitstempel, Gerätezahl und Bytes.
- Kein Pin ohne Klick: der Link-Fingerabdruck ersetzt nur den Vergleich, nicht die Bestätigung (R-SB-3). Ein abweichender Fingerabdruck blockiert das Vertrauen.
- Kein Deep-Link-Handler in Stufe 1; kein Token im Renderer-State; der Link-Token lebt nur in der Main-`Connection` und wird bei `close`/`reset` gelöscht.
- Kein Passwort im Installer, keine Passwortdatei mehr; der Einrichtungscode ist das einzige Geheimnis auf stdout, einmalig und 24 h.
- Kein Anlegen von Zugängen mit Passwort allein (immer Setup-Code oder Team-Link); keine Selbstregistrierung ohne Secret; keine Benutzerliste ohne Admin-Sitzung.
- Kein scrypt vor einem gültigen Secret; keine Antwortunterschiede zwischen falschem Namen und falschem Passwort.
- Keine Änderung an Hüllen, Keyboxen, Epochen, Autorenstempeln, Roster-Format, Nachweis-Tags oder Rendezvous-Protokoll.
- Kein `0.0.0.0`, keine neuen Ports, kein `sudo`, keine Firewall-Änderung; Caddy/compose unverändert.
- Umbenennen von Benutzern, Rollenwechsel in der UI, Passwort-Reset, Team-Vaults, SSO: nicht in dieser Stufe.

| Risiko | Einschätzung | Umgang |
| --- | --- | --- |
| Brute-Force auf Einrichtungscode/Team-Link | 128 Bit, Digest-Vergleich timing-safe, Budget `enroll` 5/min je Quelle + Backoff, kein scrypt vorher | praktisch ausgeschlossen; Server-Log zählt nichts Geheimes |
| Link-Leak (Chat, Mail) | Wer den Link hat, kann bis Ablauf/Höchstzahl **leere** Zugänge anlegen (je ≤ 32 MiB, Server ≤ 100) und sieht nichts von anderen | Admin sieht `joined`, entfernt Fremde, widerruft den Link; Standard 7 Tage, Höchstzahl empfohlen; Handbuch sagt „nur intern teilen“ |
| Einrichtungscode-Leak binnen 24 h | Angreifer wird Admin: kann Daten löschen/sperren, nicht lesen | Code einmalig; der rechtmäßige Admin merkt den Verbrauch sofort; `setup-code` offline erzeugt einen neuen; Backup-Hinweis |
| Admin-Kompromittierung | Verfügbarkeit (Löschen, Sperren, Links); keine Vertraulichkeit; kein Einschreiben in fremde Konten ohne deren Passwort/Anmeldecode | Threat-Model-Eintrag „Stand H6“; letzter Admin ist unlöschbar; Rotation des Sync-Schlüssels bleibt Nutzersache |
| Benutzernamen-Enumeration | 409 `usernameTaken` nur mit gültigem Secret (Link-Inhaber sind Kollegen); Passwortform antwortet konstant 401 nach Dummy-scrypt | akzeptiert, dokumentiert |
| Globale Passwortsperre als Team-DoS (S4) | ein Kollege mit Tippfehlern sperrte heute alle | Fenster je Benutzer 10/10 min, global 60/10 min; `invite-only` schließt die Form weiter ganz |
| Migration | `rename` des Objektverzeichnisses, Konfig-Umschreiben | idempotente Schritte, fsync, `smoke.mjs` testet den Pfad in CI; README: Backup vorher, kein Downgrade |
| Alte Clients | migrierter Admin unbetroffen; neue Benutzer brauchen ≥ 0.38 | README/Handbuch „Kompatibilität“ |
| Umbau von `server.mjs` | dichtester Code des Repos | bestehende Tests + `account`-Zucker halten die Ein-Konto-Semantik; Legacy-Modus unangetastet; Validierung legt den Vertrag der neuen Module vorher fest |
| Admin-Tab ohne Sitzung | das Panel braucht Verbindung + Sitzung; der Host hat nur eine | Panel nutzt den Dialog-Weg (`clientId`), `beforeConnect` hält den Koordinator an, `close` beim Verlassen; Fehler führen in den Dialog, nie zum Pin |
| Kopieren-Knopf beim Link | Zwischenablage ist für geteilte Geheimnisse gedacht | nur beim Team-Link; nie bei Codes |
| Lokale Prüfung | kein Docker, Linux-Only-Tests (`server-installer.test.mjs`, Szenen) | wie R-SB-10: Container-/Installer-Zusagen nur mit grünem Linux-CI |

## R9. Deep-Link: Prüfung und Entscheidung

Vorbild `file-association.ts` registriert nur unter Windows per `reg add` in `HKCU\Software\Classes` (`:28-41`); ein `shellherd`-Schema bräuchte denselben Weg (`URL Protocol`-Wert + `shell\open\command`) oder den `protocols`-Schlüssel von electron-builder (NSIS registriert dann, Portable nicht: `electron-builder.yml:48-52`), unter Linux `MimeType=x-scheme-handler/shellherd` in der `.desktop` (`:91-95`) plus `xdg-mime`; dazu `second-instance`/`argv`-Parsen (`index.ts:261-273`), Kaltstart-Weitergabe in den Renderer, Szenen. Jede Anwendung und jede Webseite könnte die App damit mit beliebigen Parametern öffnen; CI kann die Registrierung nicht prüfen. Nutzen in Stufe 1: ein Klick statt Einfügen.

**Entscheidung:** Stufe 1 nutzt den Link als **einfügbaren Text** im Feld „Server-URL oder Einladungslink“; das Format ist bereits `shellherd://join?…`, damit Stufe 2 nur die Registrierung und die `argv`-Weitergabe ergänzt, ohne Link oder Parser zu ändern. Stufe 2: ★★, kleine Main-Änderung + Builder-Konfiguration + Szene; Regel schon jetzt: ein Deep-Link füllt nur den Dialog vor, löst nie Verbinden, Pinnen oder Anlegen aus.

## R10. Stufe 1 gegenüber Extras

**Stufe 1 (dieser Auftrag):** Benutzerregister + Store je Benutzer + Migration (3.1–3.3, 3.6–3.8) ★★★ · Einrichtungscode, `init --setup`, `setup-code` (3.4) ★★★ · Team-Link mit Ablauf/Höchstzahl/Widerruf/`joined` (3.5) ★★★ · `POST /v1/users` + Admin-API + signierte Client-Aufrufe (R4) ★★★ · Dialog-Modus „Neuen Zugang anlegen“, Passwortvorschlag, Link im Server-Feld, Link-Fingerabdruck (5.2) ★★★ · Tab „Team“ (5.3) ★★★ · Installer-Ausgabe + CI-Prüfungen (R6) ★★★ · nginx-Anleitung, Code `encoded` (R7) ★★ · Rendezvous je Benutzer, Limits je Benutzer (3.7) ★★ (nötig für die Trennung) · Offline `list-devices`/`revoke-device` über alle Benutzer ★ (Pfadänderung zwingt dazu).

**Stufe 2 (nicht jetzt):** Deep-Link-Registrierung ★★ · Rollenwechsel (Admin ernennen/entziehen) in der UI ★★ · Passwort-Reset durch Admin oder offline `reset-password <user>` ★★ · „zuletzt aktiv“ je Benutzer ★ · konfigurierbare Quoten je Benutzer ★ · `lock-enrollment` als Schalter im Team-Tab ★ · Zugang umbenennen ★ · Team-Vaults (mehrere Personen, ein Vault) — ausdrücklich später, braucht Schlüsselverteilung je Person (Threat-Model „gemeinsame Vaults“ `:171`) · SSO/Entra ID — ausdrücklich später; das Passwort dient nur der Geräte-Einschreibung, ein OIDC-Login würde genau diesen Schritt ersetzen, nicht die E2EE.

## R11. Zerlegung in Tasks und Wellen (exklusiver Dateibesitz)

Die Spec fixiert vorab: Dateiformat `users.json`, API-Bodies/Antworten, Fehlercodes/-status, `SyncLabRequest`/`SyncLabState`-Erweiterungen, Request-Kinds, Modulschnittstellen `createObjectStore`/`createUserRegistry`/`createSessions`, Link-Format, Texte und Installer-Ausgaben. Damit programmiert jede Welle gegen den Vertrag.

| Welle | Task | Dateien (exklusiv) | Inhalt | Abhängigkeit |
| --- | --- | --- | --- | --- |
| 1 | **T1 Server-Module** | `scripts/sync-prototype/object-store.mjs` (neu), `object-store.test.mjs` (neu), `user-registry.mjs` (neu), `user-registry.test.mjs` (neu), `rate-limit.mjs`, `rate-limit.test.mjs`, `src/shared/password-suggest.mjs` (neu), `password-suggest.d.mts` (neu), `password-suggest.test.ts` (neu) | 3.1, 3.4–3.7 als reine Module; Limits; Passwortgenerator | Vertrag |
| 1 | **T2 Client-Transport + Shared** | `scripts/sync-prototype/http-common.mjs`, `http-common.d.mts`, `account-transport.mjs`, `account-transport.d.mts`, `account-transport.test.mjs`, `src/shared/sync-lab.ts`, `src/shared/sync-status.ts`, `src/shared/join-link.ts` (neu), `join-link.test.ts` (neu) | `encoded`; `createAccount`, `signed`, Admin-Aufrufe, `vault`-Namespace; Typen; Link-Parser | Vertrag |
| 1 | **T3 Server-Doku** | `server/README.md`, `server/nginx.example.conf` (neu), `scripts/sync-prototype/README.md`, `docs/plans/selfhosted-threat-model.md`, `docs/plans/selfhosted-protocol.md` | nginx-Abschnitt (R7a), Mehrbenutzer, Einrichtungscode, Team-Link, Migration, Kompatibilität, „Stand H6“ | Vertrag |
| 2 | **T4 Server-Verdrahtung** | `scripts/sync-prototype/server.mjs`, `account-auth.mjs`, `account-init.mjs`, `server.test.mjs`, `account.test.mjs`, `invites.test.mjs`, `server-vault.test.mjs`, `account-init.test.mjs`, `users.test.mjs` (neu), `server/main.mjs`, `server/smoke.mjs`, `server/Dockerfile`, `scripts/sync-prototype/server-main.test.mjs` | 3.2, 3.3, 3.8, R4 serverseitig; Migration; Befehle; COPY-Liste | T1 |
| 2 | **T5 Host + Koordinator** | `src/main/sync-prototype/lab-host.ts`, `lab-host.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts`, `coordinator.ts`, `coordinator.test.ts` | 5.1: Kinds, Link-Token, Fingerabdruck-Vergleich, Rolle, `encoded`, Admin-Dispatcher | T2 |
| 2 | **T6 Installer + CI** | `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs`, `scripts/check-server-container.mjs`, `.github/workflows/ci.yml` (nur falls nötig) | R6 | T2 (Client-API für die Checks), Vertrag T4 |
| 3 | **T7 Renderer** | `src/renderer/src/components/SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `TeamSettings.tsx` (neu), `TeamSettings.test.ts` (neu), `SettingsDialog.tsx`, `settings-sections.ts`, `settings-sections.test.ts` (falls vorhanden), `sync-lab-view.ts`, `App.tsx`, `sync-lab.css`, `settings-ui.css`, `src/shared/locales/de-DE/syncLab.json`, `app.json`, `en-US/syncLab.json`, `app.json` | 5.2–5.4; Tokens nur aus `tokens.css` | T2, T5 |
| 3 | **T8 Szenen + App-Doku + Version** | `.claude/skills/run-app/sync-scene.mjs`, `ci-sync-scene.mjs`, `sync-beta-scene.mjs`, `rendezvous.mjs`, `SKILL.md`, `docs/handbuch.md`, `docs/manual.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | Szenen an neue Labels/Modi (Passwortpfad bleibt), Handbuch-Abschnitt „Mehrere Benutzer (Firmennetz)“ mit beiden Flows, Team-Tab, nginx-Kurzfassung; Version 0.38.0 | Texte der Spec, T7 (DOM-Ids) |
| 4 | **T9 Prüfung** | – | `npm run typecheck`, `npx vitest run`, `run-app`-Szene (Dialog „Neuen Zugang anlegen“, Team-Tab, Link-Zertifikat), Screenshots; PR; grüner Linux-CI (smoke = Migration, Container, Installer mit Setup-Code und Team-Link). Bericht nennt: lokal kein Docker, kein echter HTTPS-Lauf. | T1–T8 |

## R12. Vorgeschlagene Rulings

- **R-MU-1 Namespaces:** Nachweise binden weiter den Server-Namespace aus `/v1/info`; jeder Benutzer hat einen Speicher-Namespace, den Sitzung und Einschreibung mitteilen und den der Server je Sitzung erzwingt. Kein Nachweis-, Hüllen- oder Identitätsdateiformat ändert sich.
- **R-MU-2 Migration:** Beim `serve`-Start automatisch und idempotent: das vorhandene Konto wird Admin mit altem Namespace, `objects/` wird `users/<namespace>/`, `account` verlässt `server.json`. Kein Client ändert sich, kein Downgrade-Befehl, Backup-Hinweis in README und Handbuch.
- **R-MU-3 Einrichtungscode:** 128 Bit, 24 Stunden, genau einmal, legt einen Admin an. `init --setup` und der Installer geben ihn aus; `setup-code` (offline) erzeugt einen neuen, auch bei vorhandenen Benutzern. `init --generated`, `rotate-password` und `initial-password.txt` entfallen.
- **R-MU-4 Zugang + Gerät in einem Schritt:** `POST /v1/users` legt Benutzer und erstes Gerät atomar an; `invite-only` betrifft nur `POST /v1/devices`. Ohne Setup-Code oder Team-Link entsteht kein Zugang.
- **R-MU-5 Team-Link:** `shellherd://join?server=…&code=…&cert=…`, Standard 7 Tage (1–30), optionale Höchstzahl (1–100), widerrufbar, einmal angezeigt, `joined` sichtbar für Admins; der Server speichert nur den Digest. Stufe 1 fügt den Link in das Server-Feld ein; die Protokollregistrierung ist Stufe 2 und darf später nur vorbefüllen.
- **R-MU-6 Fingerabdruck aus dem Link:** ersetzt den Vergleich, nicht die Bestätigung: gleich → Haken vorgesetzt, Klick bleibt; ungleich → `certificateMismatch`, kein Pin möglich (R-SB-3 bleibt).
- **R-MU-7 Admin:** Rolle in `users.json`; Admin-API nur mit Sitzung eines Admin-Geräts und signierter v4-Anfrage; Admin sieht Metadaten, nie Inhalte; letzter Admin und man selbst sind unsperrbar/unlöschbar. Sperren → 403 bei `/v1/session`, Sitzungen weg, Daten bleiben; Entfernen löscht das Benutzerverzeichnis.
- **R-MU-8 Passwort:** In der App vorgeschlagen (24 Zeichen, gleicher Generator wie der Server, sichtbar, ersetzbar); neue Zugänge verlangen ≥ 20 Zeichen; `samePassword`-Prüfung bleibt. Fehlerfenster je Benutzer 10/10 min, global 60/10 min; unbekannte Namen kosten einen Dummy-scrypt; scrypt nie vor einem gültigen Secret.
- **R-MU-9 Trennung:** Objekte, Roster, Anmeldecodes, Sitzungslimits und Rendezvous sind je Benutzer; Quoten 100 Objekte / 32 MiB / 16 Geräte je Benutzer, 100 Benutzer, 8 offene Team-Links je Server.
- **R-MU-10 Kompatibilität:** `GET /v1/devices`-Einträge behalten ihre Schlüsselmenge; alte Clients funktionieren für den migrierten Admin weiter; andere Benutzer brauchen ≥ 0.38; ein alter Server (ohne `users` in `/v1/info`) blendet Anlegen-Modus und Team-Tab aus.
- **R-MU-11 Nebenbefunde:** nginx-Anleitung mit `gzip off`, `client_max_body_size 1m`, nur `/v1/`, Timeouts, `X-Forwarded-For $remote_addr`, Port-8443-Beispiel, `include`, kein `sed -i` auf Einzeldatei-Mounts; neuer Fehlercode `encoded` mit eigenem Text; beides in diesem Branch.
- **R-MU-12 Installer-Ausgabe:** Der Installer gibt genau ein Geheimnis aus, den Einrichtungscode; keine Passwortdatei, kein `cat`-Befehl, keine `lock-enrollment`-Zeile mehr in der Zusammenfassung; `--user` ist ein Fehler mit Hinweis.
- **R-MU-13 Version und Wortlaut:** 0.37.0 → 0.38.0 (`npm run version:minor`); „Beta · ohne unabhängigen Sicherheitsreview“ bleibt an allen vier Stellen; interne Namen (`sync-prototype`, `SyncLabHost`, `syncLab:`) bleiben (R-SB-9).
