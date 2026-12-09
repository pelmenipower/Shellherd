# Validierung: Mehrere Benutzer pro Sync-Server

Stand 2026-12-09 · Branch `claude/feature/server-multi-user` · Prüf-Agent (Stufe 3) · geprüft gegen `690e8ff`

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo Spec (`2026-12-09-server-multi-user-design.md`) und Anhang sich widersprechen, gilt der Anhang. R-MU-1 bis R-MU-13 gelten mit den Änderungen aus Abschnitt 3. Neu sind R-MU-14 bis R-MU-19.

## 0. Urteil

**ready after corrections**: 8 Blocker, 16 Korrekturen, 12 Entscheidungen.

Das Kernmodell der Spec trägt. Die Nachweise binden weiter den Server-Namespace, jeder Benutzer bekommt einen eigenen Speicher-Namespace, und die Trennung je Benutzer setzt der Server über die Sitzung durch. Die Spec übersieht aber vier Dinge:

- Anmeldecodes binden auf beiden Seiten verschiedene Namespaces und scheitern deshalb für jeden neuen Benutzer.
- Eine Geräte-ID kann in zwei Rostern stehen.
- Die Sperre je Benutzer verrät, ob ein Benutzername existiert.
- Mehrere Wellen sind nach dem Merge nicht grün, weil Dateien keinem Task gehören und die Fehlercodes erschöpfend typisiert sind.

Alle diese Punkte haben unten einen festen Fix.

**Lokaler Ausgangszustand:** `npm run typecheck` ist grün. `npx vitest run` ist grün (242 Dateien bestanden, 18 übersprungen, 4077 Tests bestanden, 306 übersprungen). Alle Server-Tests unter `scripts/sync-prototype/*.test.mjs` mit Dateisystem laufen nur unter Linux (`linuxIt.runIf`). Lokal prüft vitest den Server also **nicht** (siehe B8).

---

## 1. Blocker (mit Fix)

### B1: Anmeldecode und Namespace-Kontext für neue Benutzer
**Befund:**
- `createInvite` (`vault-sync.ts:688`) berechnet `inviteEnrollSecret(code, context, origin)` mit dem Sync-Kontext.
- Laut Spec 3.2 trägt dieser Kontext den Speicher-Namespace. Das einlösende Gerät rechnet aber mit `current.info`, also dem Server-Namespace (`lab-host.ts:256`). Es kennt seinen Benutzer zu diesem Zeitpunkt noch nicht.
- Folge: Für jeden nicht migrierten Benutzer passt der Digest nie, und jedes Einlösen eines Anmeldecodes endet mit 401 `invite`.
- Zusätzlich gibt `lab-host` heute `current.info` (Server-Namespace) an `syncVault` weiter (`lab-host.ts:406`, `lab-ipc.ts:40-41`). Synchronisieren, Import und `removeForeign` würden für neue Benutzer am `.sync-state`-Rahmen scheitern (`otherServer`).

**Fix (T5, nur `lab-host.ts`):**
- `Connection` bekommt `vaultNamespace?: string` und `role?: 'admin' | 'member'`. Beide werden aus jeder Sitzungs- und Anlegeantwort gesetzt. Fehlt der Wert (alter Server), gilt `info.namespace`.
- Jeder Aufruf von `this.syncVault(...)` bekommt `{ ...current.info, namespace: current.vaultNamespace ?? current.info.namespace }`.
- Im Zweig `invite` (`lab-host.ts:413-415`) wird das Secret **neu** berechnet: `inviteEnrollSecret(issued.code, current.info /* Server-Namespace */, new URL(current.info.serverUrl).origin)`. `issued.enrollSecret` wird ignoriert.
- Keybox und AAD bleiben am Speicher-Namespace. Das Ziel öffnet sie nach seiner Sitzung mit demselben Kontext.
- `vault-sync.ts` bleibt unverändert.
- Test: Ein Anmeldecode von Benutzer B (Speicher-Namespace ≠ Server-Namespace) schreibt ein zweites Gerät ein, und das Ziel importiert über die Keybox.

### B2: Eine Geräte-ID darf nur in einem Benutzer aktiv sein
**Befund:**
- Die Einschreibung prüft nur `deviceId(noiseKey) === id` (`device-roster.mjs:97`). Der Signierschlüssel kommt frei aus dem Dokument.
- Die Identität des Clients ist für alle Server dieselbe (`identity.ts`, eine Einschreibung je `(serverId, Origin)`).
- Mit getrennten Rostern kann deshalb dieselbe ID in zwei Benutzern stehen, aus Versehen (dasselbe Gerät legt einen zweiten Zugang an) oder absichtlich (fremder Noise-Schlüssel, eigener Signierschlüssel).
- `POST /v1/session` sucht das Gerät nur über `body.device`. Die Zuordnung zum Benutzer wäre damit mehrdeutig: im besten Fall ein DoS, im schlechtesten eine Sitzung im falschen Konto.

**Fix (T1 Vertrag, T4 Verdrahtung):**
- **Invariante:** Eine Geräte-ID ist in höchstens einem Benutzer aktiv (persistent nicht widerrufen oder temporär).
- Jeder Schritt, der ein Gerät hinzufügt oder reaktiviert (Passwortform, Anmeldecode, `POST /v1/users`), läuft durch **eine** serverweite serielle Warteschlange `enrollChain`. Sie prüft die Invariante dort erneut.
- Verletzung bei `POST /v1/devices`: **409** (wie heute bei Roster-Konflikten). Bei `POST /v1/users`: **412** (Client-Code `deviceTaken`), und zwar erst **nach** gültigem Secret.
- `POST /v1/session` findet den Benutzer über `userOfActiveDevice(id)`: über alle Roster, wegen der Invariante höchstens ein Treffer. Kein Treffer ergibt 401 (`failSession`).
- Sitzungen speichern `{ username, device }`.
- Der Main lehnt `createAccount` ab, solange `current.enrolled` gesetzt ist (`invalid`).

### B3: Typecheck nach Welle 1 rot (erschöpfende Typen)
**Befund:**
- `syncErrorKeys` ist `satisfies Record<SyncLabErrorCode, string>` (`sync-lab-view.ts:57`).
- Die i18n-Keys sind typisiert (`src/shared/i18n.d.ts`, `CustomTypeOptions`).
- Wenn T2 in Welle 1 neue Codes zu `SyncLabErrorCode` hinzufügt, die Texte aber erst T7 in Welle 3 liefert, ist der Typecheck nach Welle 1 rot.
- Dasselbe gilt für `account.role`, wenn das Feld Pflicht wird: `lab-host` (T5) baut `signedIn` ohne `role`.

**Fix:**
- T2 besitzt in Welle 1 zusätzlich `src/renderer/src/sync-lab-view.ts` (nur `syncErrorKeys`) und `src/shared/locales/{de-DE,en-US}/syncLab.json` (nur `errors.*`, Texte §5.10a).
- `account.role` ist **optional**: `role?: 'admin' | 'member'`. Alte Server liefern keine Rolle.
- Alle neuen Felder in `SyncLabState`, `SyncVaultStatus` und `SyncServerInfo` sind optional.

### B4: Lücken im Dateibesitz
Ohne die folgenden Zuordnungen sind Tests oder der Container-Build nach Welle 1 oder 2 rot:

| Datei | Warum | Neuer Besitzer |
| --- | --- | --- |
| `scripts/sync-prototype/rate-limit.mjs`, `rate-limit.test.mjs` | `passwordFailuresGlobal` 20→60 bricht `account.test.mjs:347` („20 wrong passwords“), das erst T4 anpasst | **T4** (nicht T1). T1 bekommt `limits` injiziert und hat eigene Standardwerte. |
| `scripts/sync-prototype/rendezvous.test.mjs` | importiert `replaceAccount` (`:13`, `:219`) und erwartet `readConfig(...)` mit `account` | **T4** |
| `.dockerignore` | Whitelist (`!scripts/sync-prototype/server.mjs` …). Neue Module fehlen im Build-Kontext, und `docker build` endet mit „module not found“ | **T4** (zusammen mit `Dockerfile`) |
| `scripts/sync-prototype/device-roster.mjs`, `device-roster.test.mjs` | `OLD_VERSION_HINT` nennt `objects/devices.json` | **T4** (nur der Hinweistext) |
| `src/main/index.ts` | `onManualSynced` muss die Rolle weitergeben (K12) | **T5** |
| `src/renderer/src/tokens.css` | Falls T7 einen fehlenden Wert braucht (Designregel: zuerst Token) | **T7** |

### B5: Benutzernamen-Enumeration über die Sperre je Benutzer
**Befund:**
- Die Spec führt „je Benutzer 10/10 min“ ein, sagt aber nicht, was bei unbekannten Namen passiert.
- Zählt nur ein existierender Benutzer, antworten bekannte Namen nach 10 Fehlversuchen mit 429, unbekannte weiter mit 401. Daran lässt sich ablesen, welche Namen existieren.
- Dasselbe gilt für gesperrte Benutzer, falls deren Prüfung kürzer läuft.

**Fix (T1, bindend):**
- Das Fehlerfenster je Benutzer ist nach dem **übergebenen Namensstring** geschlüsselt, für jeden Namen nach `/^[a-zA-Z0-9_.-]{1,64}$/`, ob er existiert oder nicht. Es ist eine LRU mit `limits.maxKeys`.
- Reihenfolge vor scrypt:
  1. Backoff je Quelle
  2. Fenster je Name (≥ 10 → 429 mit `retryAfter` bis zum Fensterende)
  3. globales Fenster (≥ 60 → 429)
  4. ein scrypt gleichzeitig serverweit (429, `retryAfter` 1)
- Danach läuft **immer genau ein scrypt**:
  - unbekannter Name: gegen einen prozessweiten Zufalls-Salt und Hash
  - gesperrter Benutzer: der echte Hash
- Danach folgt der Vergleich mit `timingSafeEqual`. Jeder Fehlschlag (falsches Passwort, unbekannt, gesperrt) zählt auf Quelle, Name und global und antwortet 401.

### B6: Atomarität und Absturzfestigkeit von `POST /v1/users`
**Befund:**
- Die Spec verbraucht den Einrichtungscode „sofort“ und schreibt „erst `users.json`, dann Roster“.
- Ein Absturz oder ein Fehler beim Roster hinterlässt einen Benutzer ohne Gerät, und der Code ist weg.
- Bricht die Antwort im Netz ab, kennt der Client sein Konto nicht. Der Dialog hat das Passwortfeld schon geleert (`SyncLabDialog.tsx:202`-Muster): Zugang verloren.
- Bei `maxUses` können zwei parallele Einlösungen beide durchkommen, weil zwischen Prüfung und Schreiben ein `await` liegt.

**Fix (Vertrag §5.4):**
- Die Reservierung läuft **synchron** vor dem ersten `await`: Secret-Treffer, Name in `pendingNames`, `pending`-Zähler je Link bzw. Setup-Sperre.
- Danach folgen der scrypt-Hash, das Benutzerverzeichnis mit Roster und Gerät, und erst dann der **Commit-Punkt** `users.json` (seriell). Dabei wird alles neu geprüft: Link gültig und nicht widerrufen, Kapazität, Name frei, Benutzerzahl.
- Schlägt etwas vor dem Commit fehl, wird das Verzeichnis gelöscht und die Reservierung freigegeben. Das Secret bleibt einlösbar.
- Ein Absturz vor dem Commit hinterlässt nur ein verwaistes Verzeichnis. Es wird beim Start ignoriert und gemeldet (§5.2).
- **Idempotenz:** Ist `username` schon vorhanden und dieses Gerät dort mit identischen Schlüsseln aktiv, antwortet der Server **200** mit derselben Form, ohne Secret-Prüfung und ohne Zustandsänderung. Das signierte Dokument beweist den Schlüsselbesitz, eine Sitzung gibt es trotzdem nur mit dem Schlüssel.
- **Client:** Im Modus „Neuen Zugang anlegen“ wird das Passwortfeld nur bei Erfolg geleert, bei einem Fehler bleibt es sichtbar.

### B7: Benutzername im Admin-Pfad
**Befund:**
- `/^[a-zA-Z0-9_.-]{1,64}$/` erlaubt `.` und `..`.
- `/v1/admin/users/../disable` normalisiert `new URL(...)` im Client zu `/v1/admin/disable`, nginx und Caddy ebenso.
- Folge: Die signierte Pfadangabe stimmt nicht, oder die Anfrage landet auf einer anderen Route.

**Fix:**
- Admin-Aktionen tragen den Namen im **signierten Body**: `POST /v1/admin/users/action { username, action }`.
- Neue Benutzernamen müssen `/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/` erfüllen und sind **ohne Beachtung der Groß-/Kleinschreibung eindeutig** (Schutz gegen `Alice`/`alice` in der Admin-Liste).
- Die Anmeldung (Passwortform) vergleicht weiter exakt.
- Migrierte Namen behalten die alte Regel.

### B8: „Grün nach jeder Welle“ ist lokal für den Server nicht prüfbar
**Befund:** Alle Server-Tests mit Dateisystem laufen nur unter Linux. Lokal unter Windows würden T1 und T4 „grün“ melden, ohne dass eine Zeile Server-Logik gelaufen ist.

**Fix:**
- (a) `user-registry.mjs` und `object-store.mjs` trennen die Logik von der Persistenz. `createUserRegistry` nimmt ein `persist`-Backend. Die Tests der Logik (Secrets, Reservierung, Fenster, Links, letzter Admin, Gerät-Invariante als reine Funktion) laufen mit einem In-Memory-Backend **auch unter Windows**. Nur Dateitests laufen hinter `linuxIt`.
- (b) **Gate nach Welle 2:** Branch pushen, `gh run watch` auf `ci.yml`. Der Job `check (ubuntu-latest)` muss grün sein (vitest Linux, `server/smoke.mjs`, Container- und Installer-Check), **bevor** Welle 3 beginnt.
- (c) Nach Welle 3 erneut. Der Release-Dry-Run läuft über den Pfadfilter (`package.json`, `install-server.sh` …) und muss vor dem Merge grün sein.

---

## 2. Korrekturen

**K1: `rotate-password` bleibt.**
- Der Befehl ist in README (`:517`, `:560`) und Handbuch (`:971`, `:983`) die dokumentierte Reaktion auf ein Passwortleck. Ohne ihn hätte ein Mitglied mit vergessenem oder geleaktem Passwort keinen Ausweg außer Entfernen. Die Startwarnung (`main.mjs:147`) verweist ebenfalls darauf.
- Neu: `rotate-password [username]`, nur interaktiv (TTY), eigenes Passwort ≥ 20 Zeichen, zweimal stumm abgefragt. Bei genau einem Benutzer darf `username` fehlen (kompatibel zum Handbuch).
- Kein generierter Modus, keine Passwortdatei, nichts auf stdout außer den Abfragen.
- `account-init.mjs` behält dafür den interaktiven Zweig: `--password <tmpfile>` schreibt `{ account }` 0600. `main.mjs` übernimmt mit `setPassword(dataDirectory, username, account)`.

**K2: `init` bleibt kompatibel.**
- `init` ohne Argumente ist `init --setup`. Damit funktioniert `docker compose run --rm server init` aus dem README weiter.
- `init --generated <x>` bricht mit Hinweis ab: `init --generated is no longer supported: run init (it prints a one-time setup code) and create the first account in Shellherd`.

**K3: `--user` im Installer: warnen und ignorieren statt abbrechen.**
- Gespeicherte Befehle und die Shell-History (`--origin … --user x`, z. B. s1ai1) dürfen nicht brechen.
- Ausgabe: `--user wird nicht mehr gebraucht und ignoriert: Zugänge legst du in Shellherd an (Einrichtungscode).`
- R-MU-12 wird entsprechend geändert.

**K4: `initial-password.txt` bei Altinstallationen.**
- Der Server löscht die Datei weiter nach der ersten Geräteeinschreibung **des migrierten Admins** (`initialPasswordFile` bleibt als Option von `createSyncServer`).
- Der Installer gibt keinen `cat`-Befehl mehr aus. Bei vorhandener Konfiguration nennt er stattdessen immer den `setup-code`-Befehl (§5.11), der für jedes Szenario reicht.

**K5: Sicherung bei der Migration.**
- Vor Schritt 3 schreibt `migrateSingleAccount` `server.json.pre-users` (0600, `wx`, Kopie des alten `server.json`). Die Datei wird nie automatisch gelöscht, `cleanDataDirectory` ignoriert sie. Das README beschreibt den Rückweg.
- Existieren **sowohl** `objects/` **als auch** `users/<ns>/`: Startabbruch mit Hinweis, keine Zusammenführung.
- Fehlt `users.json` und hat `server.json` kein `account`: Startabbruch.

**K6: Anlegen und Entfernen von Verzeichnissen.**
- Entfernen in dieser Reihenfolge:
  1. RAM: Sitzungen, Broker, Anmeldecodes, Links des Benutzers
  2. `store.close()` wartet auf eine laufende Operation
  3. `rename users/<ns> → users/<ns>.removed-<16hex>`
  4. `users.json` ohne den Benutzer
  5. `rm -r`
- Beim Start werden `*.removed-*` gelöscht. Unbekannte Verzeichnisse werden **nicht** geladen und **nicht** gelöscht: `Ignoring unknown user directory <name>` auf stderr.

**K7: Sperren und Entfernen eines Admins widerruft seine Team-Links** (`revokedAt = now`, analog K2 der Anmeldecodes).

**K8: `authorize` prüft bei jedem Aufruf** Existenz und Nicht-Sperre des Benutzers sowie `roster(user).isActive(device)`. Laufende Anfragen, die nach dem Body-Lesen erneut autorisieren (Muster `server.mjs:261`, `:335`, `:363`), scheitern damit sofort mit 401.

**K9: Geräte-Routen gelten nur für den eigenen Benutzer.**
- `DELETE /v1/devices/<id>` auf ein Gerät eines anderen Benutzers: **404**.
- `GET /v1/devices` liefert nur das eigene Roster.
- `POST /v1/invites.object` muss im eigenen Speicher liegen.
- Beim Einlösen eines Anmeldecodes wird über die Anmeldecodes **aller** Benutzer verglichen, ohne frühes Ende. Die Ausgabe von Anmeldecodes prüft die Digest-Eindeutigkeit **global** (409).

**K10: `/v1/vaults/…`:**
- Für jeden Pfad mit `^/v1/vaults/[^/]+/objects(/…)?$` wird **zuerst** autorisiert (401). Danach folgt der Namespace-Vergleich (404).
- Damit gibt es keine unauthentifizierte Unterscheidung von Namespaces.

**K11: `createSyncServer`-Verzeichnisse.**
- Mit `users` (Datei-Register) ist `directory` das Elternverzeichnis `…/users`, und der Speicher jedes Benutzers liegt in `join(directory, ns)`.
- Mit `account` (Kompatibilität) ist `directory` wie heute **direkt** der Speicher. Alle bestehenden Tests und Szenen, die Dateien in `directory` lesen, laufen unverändert.
- `/v1/info.users` gibt es **nur** mit Datei-Register.

**K12: Admin-Status sofort nach dem manuellen Abgleich.**
- `manualSynced` löst keinen Lauf aus. Laut Spec erschiene der Tab „Team“ erst nach dem nächsten automatischen Lauf, was die Abnahme „Zugang anlegen → Team-Tab“ verfehlt.
- Fix: `onManualSynced(serverUrl, role?)` in `lab-ipc.ts` gibt `reply.state.account?.role` weiter. `index.ts` ruft `coordinator.manualSynced(url, role)`.
- Der Koordinator setzt `#admin = role === 'admin'` und setzt es auch nach jedem automatischen `openSession`. `#reset()` (lock, Wechsel, unlink, Beta aus) löscht es, `preempt()` nicht.

**K13: Team-Tab und Dialog teilen sich die eine Host-Verbindung.**
- Der Knopf „Im Sync-Dialog öffnen“ schickt zuerst `close` mit der eigenen `clientId`, wartet darauf und ruft dann `sync.onOpen(false)` auf.
- Das Panel schließt beim Unmount und beim Tabwechsel.

**K14: `users.json` bleibt begrenzt.**
- Höchstens 32 Links insgesamt, davon ≤ 8 offen. Darüber fällt der älteste geschlossene Link weg.
- `joined` ≤ 100 je Link. Ein Link ohne Höchstzahl gilt bei 100 Beitritten als aufgebraucht.
- Geschlossene Links älter als 30 Tage fallen beim nächsten Schreiben weg.

**K15: nginx-Beispiel.**
- `http2 on;` entfällt: braucht nginx ≥ 1.25.1, Horizon-nginx ist unbekannt, der Client spricht HTTP/1.1.
- Ergänzt wird `brotli off;  # nur falls das Brotli-Modul geladen ist` als Kommentarzeile.
- `client_max_body_size 2m;` statt `1m` (Marge über dem 1-MiB-Wire, der Server prüft selbst).

**K16: SEC-08 (Geheimnisse in URLs).**
- Der Team-Link ist ein **Teilformat**, keine HTTP-URL.
- Das Secret geht nur im JSON-Body von `POST /v1/users` an den Server, nie in einen Request-Pfad, eine Query, ein Log oder `argv`.
- Der Main loggt weder `joinLink` noch Secrets.
- Für Stufe 2 festgehalten: Ein Deep-Link über `argv` verletzt SEC-08 (Prozessliste) und braucht einen eigenen Weg, z. B. die Zwischenablage oder ein einmaliges `second-instance`-Token ohne Secret.

---

## 3. Entscheidungen (Rulings)

- **E1 (R-MU-14): Geräte-Invariante.** Eine Geräte-ID ist serverweit in höchstens einem Benutzer aktiv. Eine App-Installation hat höchstens einen Zugang je Server (B2).
- **E2 (R-MU-15): Reservieren und Commit.** Secrets werden erst beim Commit verbraucht. Bis dahin hält eine synchrone Reservierung sie fest, `users.json` ist der Commit-Punkt, und `POST /v1/users` ist für dasselbe Gerät idempotent (B6).
- **E3 (R-MU-16): Sperre je Name.** Die Sperre je Benutzer gilt je übergebenem Namen, auch für unbekannte. Immer genau ein scrypt (B5).
- **E4 (R-MU-17): Namen.** Neue Namen: `^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$`, ohne Groß-/Kleinschreibung eindeutig. Admin-Aktionen tragen den Namen im Body (B7).
- **E5 (R-MU-18): Kompatibilität der Befehle.** `rotate-password [user]` (interaktiv) und `init` ohne Argumente bleiben. `init --generated`, Passwortdatei-Erzeugung und `replaceAccount` entfallen. `--user` wird ignoriert (K1–K3). R-MU-3 und R-MU-12 sind entsprechend geändert.
- **E6:** Setup- und Team-Secrets werden **nicht** an die Origin gebunden (anders als Anmeldecodes). Ein Relay setzt voraus, dass ein Angreifer den Link manipuliert oder die URL fälscht. Das entspricht einem Link-Leck und ist in „Stand H6“ des Threat-Models dokumentiert.
- **E7:** Gesperrt heißt: `POST /v1/session` antwortet **403** nach gültiger Signatur (kein `failSession`). Passwortform und Anmeldecode antworten 401. Geräte und Daten bleiben.
- **E8:** Fehlerstatus von `POST /v1/users`: 401 bei einem Secret-Fehler (einheitlich), 409 bei vergebenem Namen, **412** bei einem Gerät, das in einem anderen Zugang aktiv ist, 429 bei Limit, Budget oder belegtem scrypt.
- **E9:** Admin-409 umfasst „selbst“ und „letzter Admin“. Der Text `errors.lastAdmin` nennt beides, die UI bietet für die eigene Zeile keine Knöpfe.
- **E10:** Der Passwortgenerator ist `src/shared/password-suggest.ts` (reines TS, nur im Renderer). Der Server erzeugt keine Passwörter mehr. `generatePassword` und `writeInitialPassword` verschwinden aus `account-auth.mjs`, das Dockerfile braucht **keine** neue `src/shared`-Datei.
- **E11:** Der Link-Fingerabdruck ersetzt nur den Vergleich:
  - **gleich:** `certificate.fromLink: true`, der Haken „Der Fingerabdruck stimmt überein“ ist vorgesetzt, der Klick „Zertifikat vertrauen“ bleibt
  - **ungleich:** `certificateMismatch`, kein `#pendingCertificate`, kein Knopf
  - **kein `cert` im Link oder eine erfolgreiche Verbindung (CA oder bestehender Pin):** Der Link-Wert wird ignoriert, der lokale Pin geht vor.
- **E12 (R-MU-19): Abnahme-Gates.** Nach Welle 2 und Welle 3 muss das Linux-CI grün sein. Lokal gelten Typecheck und vitest (B8).

---

## 4. Bewertung der Sicherheitsfragen aus dem Auftrag

| Frage | Ergebnis nach Korrektur |
| --- | --- |
| Isolation: fremde Namespaces, Objekte, Geräte | Sitzung → `{username, device}` (B2). Objektpfad nach Autorisierung gegen den Namespace des Benutzers (K10). Roster, Anmeldecodes und Rendezvous je Benutzer. Widerruf nur im eigenen Roster (K9). Eine manipulierte Sitzung (fremdes Token) scheitert am Digest-Lookup, und Pfad-Namespaces werden nie aus dem Request übernommen. |
| Einrichtungscode, Team-Link | 128 Bit `randomBytes(16)`, gespeichert nur als SHA-256-Digest. Vergleich mit `timingSafeEqual` über **alle** Kandidaten ohne frühes Ende. Budget `enroll:<Quelle>` 5/min plus `sessionGate`/`failSession`. Kein scrypt vor gültigem Secret. Ablauf, Höchstzahl und Widerruf werden im Commit neu geprüft, die Reservierung ist synchron (B6). |
| Benutzernamen-Enumeration | B5 (Passwortform). 409 erst nach gültigem Secret (akzeptiert, Kollegen). 412 erst nach gültigem Secret. `/v1/info` nennt keine Namen. |
| Admin-Rechte | Der Server prüft bei jeder Admin-Anfrage `role` aus dem Register plus eine v4-Signatur. Der Main-Check ist nur UX. |
| Sperren und Entfernen wirken sofort | `dropUser`, Broker leeren, Anmeldecodes und Links widerrufen, `authorize` prüft bei jedem Aufruf (K7, K8). |
| Migration | Idempotent, jeder Schritt prüft seinen Vorzustand. Commit über `rename`. Sicherung `server.json.pre-users`. Fail-closed bei Doppelzustand (K5). |
| Kompatibilität | Alter Client ↔ neuer Server: Der migrierte Admin ist unverändert, Info und Antworten haben nur zusätzliche Felder, die Schlüssel von `GET /v1/devices` sind identisch. Gesperrt ergibt beim alten Client `connection`. Neuer Client ↔ alter Server: `users` fehlt, also kein Anlegen und kein Team-Tab. Ohne Session-`namespace` gilt der Server-Namespace. |
| Wegfall `rotate-password`, `initial-password`, `--user` | K1–K4: `rotate-password` bleibt, `--user` wird ignoriert, ohne `cat`-Zeile hilft `setup-code`. s1ai1 (`--origin` hinter nginx): Ein Update ohne Argumente oder mit den alten Argumenten läuft durch, das Konto wird Admin, das Handbuch bleibt gültig. |
| Link-Fingerabdruck | E11 |

---

## 5. Verbindlicher Vertrag

### 5.1 Dateien unter `/data` (alles 0600/0700, `O_NOFOLLOW`, `nlink === 1`, Modus `& 0o077 === 0`)

```
server.json            { "serverId": "<64hex>", "namespace": "<ns>", "enrollment"?: "password"|"invite-only" }
                       (alt: zusätzlich "account", "passwordPolicy" — nur bis zur Migration)
server.json.pre-users  Kopie des alten server.json (nur nach Migration)
users.json             siehe unten, ≤ 262144 Bytes
users/                 0700
users/<ns>/            Speicher des Benutzers: *.blob, devices.json (Format v3 unverändert, bindet den Server-Namespace, siehe unten)
users/<ns>.removed-<16hex>/   Rest eines Entfernens, wird beim Start gelöscht
```

**Roster-Bindung:** `devices.json` bindet heute `serverId` und `namespace`, und `createDeviceRoster({ namespace })` prüft das (`device-roster.mjs:41`). Jeder Roster wird mit dem **Server-Namespace** erzeugt. Das Einschreibedokument bindet ebenfalls den Server-Namespace (`:98`). Das Format bleibt byte-identisch, und der migrierte Roster lädt unverändert.

`users.json`, genau diese Schlüsselreihenfolge. Geschrieben wird mit `JSON.stringify` ohne Einrückung. Beim Lesen gilt die Prüfung `JSON.stringify(parse(text)) === text`, sonst Startabbruch (500):

```json
{"format":"shellherd-users","version":1,"serverId":"<64hex>",
 "users":[{"username":"<name>","namespace":"<ns>","role":"admin|member",
           "account":{"algorithm":"scrypt-v1","salt":"<b64,16B>","hash":"<b64,32B>"},
           "createdAt":0,"createdVia":"migrated|setup|team:<16hex>","disabledAt":null,
           "legacyPassword":true}],
 "teamLinks":[{"id":"<16hex>","digest":"<64hex>","createdBy":"<name>","createdAt":0,"expiresAt":0,
               "maxUses":null,"joined":[{"username":"<name>","at":0}],"revokedAt":null}],
 "setup":null}
```

- `legacyPassword` gibt es nur bei migrierten Konten ohne `passwordPolicy` in `server.json`, sonst fehlt der Schlüssel.
- `setup`: `null` oder `{"digest":"<64hex>","createdAt":0,"expiresAt":0}`.
- Digest ist immer `sha256(utf8(<32hex secret>))` in Hex.
- Namespace neuer Benutzer: `randomBytes(16).toString('hex')`, eindeutig und ≠ Server-Namespace.
- Höchstens 100 Benutzer.
- Schreibweg wie Roster: tmp `<32hex>.users-tmp` `wx` 0600, fsync, Hash-Vergleich mit dem zuletzt gelesenen Stand (sonst `uncertain`, 503), rename, Verzeichnis-fsync. Alle Schreibvorgänge seriell.

### 5.2 Migration und Start (`server/main.mjs`)

`migrateSingleAccount(dataDirectory)` läuft vor `createSyncServer`. Jeder Schritt prüft seinen Vorzustand:

1. `users.json` fehlt:
   - Hat `server.json` ein `account`: schreibe `users.json` mit `[{ username: account.username, namespace: server.namespace, role:'admin', account:{algorithm,salt,hash}, createdAt: now, createdVia:'migrated', disabledAt:null, ...(passwordPolicy===undefined?{legacyPassword:true}:{}) }]`, `teamLinks:[]`, `setup:null`.
   - Hat es keins: Abbruch mit `users.json is missing and server.json has no account: restore the backup or run init`.
2. `objects/` existiert:
   - `users/<ns>` fehlt: `mkdir users` (0700, rekursiv) und `rename(objects, users/<ns>)`.
   - Beide existieren: Abbruch mit `objects/ and users/<ns>/ both exist: an older server ran after the migration; move objects/ to a backup and start again`.
3. `server.json` hat noch `account` oder `passwordPolicy`:
   - `server.json.pre-users` existiert nicht: schreibe die Datei (`wx`).
   - Danach `server.json` atomar ohne beide Schlüssel neu schreiben.

`readConfig`: Pflicht sind `serverId` und `namespace`. `account` und `passwordPolicy` sind optional (nur Altform), `enrollment` ist optional. Unbekannte Schlüssel ergeben einen Fehler.

Start:
- `cleanDataDirectory` kennt zusätzlich `users-tmp`.
- `startServer` ruft `createUserRegistry({ file: <data>/users.json, serverId, namespace })` und `createSyncServer({ users: registry, directory: <data>/users, serverId, namespace, origin, initialPasswordFile, rendezvous: true, trustedProxy, enrollment })`.

Warnungen auf stderr beim Start:
- `Warning: password enrollment is open although devices are enrolled; run lock-enrollment to accept new devices only with an enrollment code.` (unverändert, Summe über alle Benutzer)
- je Benutzer mit `legacyPassword`: `Warning: account "<u>" predates the H3.1 password policy; its password may be shorter than 20 characters. Run rotate-password <u>.`

### 5.3 Befehle und Ausgaben (`server/main.mjs`)

| Befehl | stdout | Fehler/Hinweis |
| --- | --- | --- |
| `init`, `init --setup` | genau eine Zeile `<xxxx-…-xxxx>` (8×4 Hex, klein) | Fehler, falls `server.json` existiert. Schreibt erst `users.json` (überschreibbar), dann `server.json` (`wx`). |
| `init --generated <x>` | – | Hinweis aus K2, Exit 1 |
| `setup-code` (Server gestoppt) | `Setup code (valid for 24 hours, single use): <code>` | – |
| `list-devices` | `username\tid\tname\tenrolledAt\trevokedAt\tpassword\|invite:<id>[\tephemeral]` | – |
| `revoke-device <id>` | `Device revoked.` | findet den Benutzer über die ID |
| `rotate-password [user]` | Abfragen (TTY), dann `Password replaced. Start the server; enrolled devices keep working.` | ohne TTY: `Interactive terminal required`; ohne `user` bei ≠ 1 Benutzern: `Usage: rotate-password <username>` |
| `lock-enrollment`, `unlock-enrollment` | unverändert | – |

Exporte: `readConfig`, `startServer`, `serveConfig`, `listDevices`, `revokeDevice`, `setEnrollment`, `cleanDataDirectory`, `migrateSingleAccount`, `initSetup(dir): Promise<string /*32hex*/>`, `newSetupCode(dir): Promise<string>`, `setPassword(dir, username, account)`. `replaceAccount` entfällt.

### 5.4 Server-Module (Schnittstellen)

`scripts/sync-prototype/object-store.mjs` (T1):

```js
export async function createObjectStore({ directory, validateStored /* (wire)=>void, wirft */, clock = Date.now })
// → { list(): string[]; has(id): boolean; read(id): Promise<string>;
//     put(wire: string): Promise<{ id: string; created: boolean }>; remove(id): Promise<void>;
//     usage(): { objects: number; bytes: number }; assertHealthy(): void; close(): Promise<void> }
```

- Das Verhalten entspricht `server.mjs:45-139` und `:357-384`: mkdir 0700 mit Modus-Check, Temp-Kehrung > 1 h (`tmp|devices-tmp|access-tmp`), ≤ 256 Dateien, `devices.json`/`access.json` übersprungen, Quarantäne.
- Grenzen 100 Objekte, 32 MiB, 1 MiB je Objekt. Status 503 (`uncertain`), 409 (`busy`), 507 (Quota), 404.
- `close()` wartet auf die laufende Operation, danach wirft jede Operation 404.
- `validateStored` wird vom Server übergeben: Login-Modus `isLegacyVaultObject || validateSyncObject`, Legacy-Modus `opaque`.

`scripts/sync-prototype/user-registry.mjs` (T1):

```js
export async function createUserRegistry({ file, serverId, namespace, clock = Date.now,
  limits = { passwordFailuresPerUser: 10, passwordFailuresGlobal: 60, maxKeys: 4096 }, fault = async () => {} })
export function memoryRegistry({ account /* {username,algorithm,salt,hash} */, namespace, serverId, clock, limits }) // RAM, ein Admin, setupOpen false
// gemeinsames Interface:
// list(): UserView[]   UserView = { username, namespace, role, createdAt, createdVia, disabledAt, legacyPassword?: true }
// get(username): UserView|undefined;  isEnabled(username): boolean;  setupOpen(): boolean;  canCreate(): boolean (false für memoryRegistry)
// verifyPassword({username,password}, source): Promise<UserView>   // B5; 400/401/429
// matchSecret(hex32): { kind:'setup' } | { kind:'team', id } | null   // alle Kandidaten, timingSafeEqual, Gültigkeit inkl. Reservierungen
// reserve(match, username): Reservation   // synchron; wirft 409 (Name, inkl. pendingNames, case-insensitiv) / 429 (100 Benutzer) / 401 (erschöpft)
// release(reservation): void
// commit(reservation, { username, account /*{algorithm,salt,hash}*/, namespace }): Promise<UserView>  // seriell, prüft alles erneut
// setDisabled(actor, username, disabled): Promise<void>   // 404/409(selbst|letzter aktiver Admin)
// remove(actor, username): Promise<UserView>              // 404/409; Aufrufer räumt das Verzeichnis (K6)
// createTeamLink(actor, { expiresInDays /*1..30*/, maxUses /*null|1..100*/ }): Promise<{ id, secret, expiresAt }>  // 429 bei 8 offenen
// listTeamLinks(): TeamLinkView[]   (ohne digest)
// revokeTeamLink(id): Promise<void> // 404 unbekannt, idempotent
// revokeLinksBy(username): Promise<void>
// setPassword(username, account): Promise<void>;  newSetupCode(): Promise<string>
// assertHealthy(): void   // 503
```

`account-auth.mjs` (T4):
- `createAccount(username, password)` bleibt.
- Neu: `createSessions({ clock, limits, isActive: (username, deviceId) => boolean })` liefert `{ authorize(header): key; userOf(key); deviceOf(key); isActive(key); hasSession(username, deviceId); openSession(username, deviceId): { token, expiresAt }; refresh; logout; dropDevice(username, deviceId); dropUser(username); sessionGate; failSession; clearSession }`.
- Grenzen: 4 je Gerät (älteste weicht), 16 je Benutzer (429), 512 gesamt (429). `authorize` prüft bei jedem Aufruf `isActive` (K8).
- `accountAuth(account, clock, limits, roster)` bleibt als Hülle (`memoryRegistry` + `createSessions`) für `account.test.mjs`.

`createSyncServer` (T4): `{ users?: Registry, account?: Account, directory, … }`. Genau eines von beiden oder keins (Legacy). Mit `account` wird intern `memoryRegistry` verwendet, und es gilt K11. Zustand je Benutzer: `Map<username, { store, roster, invites[], broker }>`. Die serverweite `enrollChain` erzwingt B2.

### 5.5 API

Für alle Routen gelten die bestehenden Budgets. `POST /v1/users` nutzt den Bucket `enroll:<Quelle>` (`limits.login`). Admin-Schreibvorgänge nutzen `device:<id>` (`deviceWrites`). Fehlerantworten bleiben `{ "error": "request-rejected" }` mit Status.

| Methode, Pfad | Auth | Request | Antwort | Status |
| --- | --- | --- | --- | --- |
| `GET /v1/info` | – | – | + `users: true` (nur Datei-Register), `setupOpen: boolean` | 200 |
| `POST /v1/users` | Secret im Body | `{ setup: <32hex> \| team: <32hex>, username, password (20..1024), enrollment, ephemeral? }` (Schlüssel exakt) | `{ username, namespace, role, device: { id, name, enrolledAt, ephemeral } }` | 201 neu, 200 idempotent (B6), 400, 401, 409, 412, 429, 503 |
| `POST /v1/devices` | Passwort \| `invite` | unverändert | + `username, namespace, role` in beiden Formen | wie heute; 409 bei B2 |
| `POST /v1/session` | Signatur | unverändert | `{ token, expiresAt, device, username, namespace, role }` | 200, 401, **403 gesperrt** |
| `GET /v1/devices`, `DELETE /v1/devices/<id>`, `POST /v1/invites`, `/v1/vaults/<ns>/objects…`, `/v1/rendezvous/…`, `/v1/refresh`, `/v1/logout` | wie heute | wie heute | wie heute | nur der eigene Benutzer (K9, K10) |
| `GET /v1/admin/users` | Bearer, Admin | – | `{ users: [{ username, role, createdAt, createdVia, disabledAt, devices, objects, bytes }] }` (`devices` = aktive persistente + temporäre) | 200, 401, 403 |
| `POST /v1/admin/users/action` | Bearer + v4, Admin | `{ username, action: 'disable'\|'enable'\|'remove' }` | `{ ok: true }` | 200, 400, 401, 403, 404, 409 |
| `GET /v1/admin/team-links` | Bearer, Admin | – | `{ links: [{ id, createdBy, createdAt, expiresAt, maxUses, joined:[{username,at}], revokedAt }] }` | 200, 401, 403 |
| `POST /v1/admin/team-links` | Bearer + v4, Admin | `{ expiresInDays: 1..30, maxUses: null\|1..100 }` | `{ id, secret, expiresAt }` | 201, 400, 401, 403, 429 |
| `DELETE /v1/admin/team-links/<16hex>` | Bearer + v4 (Body leer, `EMPTY_SHA`), Admin | – | `{ revoked: true }` | 200, 401, 403, 404 |

Signierte Prüfung über einen gemeinsamen Helfer `verifySigned(request, method, nonce, device, signature, bodySha)`. Die Reihenfolge ist wie `server.mjs:267-283`: Nonce zuerst und immer verbrauchen, `authorize`, Budget, Body, `requestProofV3` mit **Server-Namespace**, erneut `authorize`, dann die Rollenprüfung (403).

`POST /v1/users`, Reihenfolge (bindend):
1. Body lesen (16 KiB), Schlüssel exakt.
2. Namensregel E4, Passwortlänge, Dokument gebunden an Server-Namespace und Origin, `deviceId`, Signierschlüssel. Ein Fehler ergibt `failSession` und 400.
3. Idempotenz-Fall: 200.
4. `sessionGate`.
5. `matchSecret`; kein Treffer ergibt `failSession` und 401.
6. `reserve` (409/429/401).
7. Invariante B2 (412).
8. scrypt-Gate, `createAccount`.
9. `mkdir users/<ns>`, Roster, `enroll` über `enrollChain`.
10. `commit`.
11. Maps registrieren, 201.

Jeder Fehler ab 6 gibt die Reservierung frei und löscht das Verzeichnis.

### 5.6 Client-Transport (`account-transport.d.mts`, T2)

```ts
export interface AccountSession { signedIn: true; expiresAt: number; device: string; username?: string; namespace: string; role?: 'admin' | 'member' }
export interface AdminUserEntry { username: string; role: 'admin' | 'member'; createdAt: number; createdVia: string; disabledAt: number | null; devices: number; objects: number; bytes: number }
export interface TeamLinkEntry { id: string; createdBy: string; createdAt: number; expiresAt: number; maxUses: number | null; joined: { username: string; at: number }[]; revokedAt: number | null }
class AccountStore {
  readonly vault: string; // Speicher-Namespace; vor openSession = info.namespace
  createAccount(identity, input: { kind: 'setup' | 'team'; secret: string /*32hex*/; username: string; password: string; name: string; ephemeral: boolean }): Promise<{ username: string; namespace: string; role: 'admin' | 'member' }>;
  openSession(identity): Promise<AccountSession>;
  adminUsers(): Promise<AdminUserEntry[]>;
  adminUser(identity, input: { username: string; action: 'disable' | 'enable' | 'remove' }): Promise<{ ok: true }>;
  adminTeamLinks(): Promise<TeamLinkEntry[]>;
  adminCreateTeamLink(identity, input: { expiresInDays: number; maxUses: number | null }): Promise<{ id: string; secret: string; expiresAt: number }>;
  adminRevokeTeamLink(identity, id: string): Promise<{ revoked: true }>;
}
```

- Ein privater Helfer `#signed(identity, method, path, body?)` ersetzt den Code von `invite` und `revoke`. Die Signaturen bleiben byte-gleich.
- `openSession`:
  - Fehlt `namespace` in der Antwort, gilt `info.namespace`.
  - Vorhandene Werte werden geprüft: `^[a-zA-Z0-9_-]{1,100}$`, `role ∈ {admin, member}`, `username` gegen die Namensregel.
  - Ein späterer Wechsel des Namespace wirft.
- `list`, `get`, `put` und `remove` verwenden `this.vault`. `createAccount` setzt `this.vault` aus der Antwort.
- Antworten werden strikt geprüft: `device.id === identity.id`, Schlüsselmengen exakt.
- `http-common.mjs`: Bei `content-encoding` wirft der Client `Object.assign(Error('Sync transport rejected'), { code: 'encoded' })`.
- `probeSyncServer` liefert zusätzlich `users: info.users === true`, `setupOpen: info.setupOpen === true`. `SyncServerInfo` bekommt dafür die optionalen Felder `users?`, `setupOpen?`.

### 5.7 Geteilte Typen (T2)

`src/shared/sync-lab.ts`:

```ts
export interface SyncAdminUser { username: string; role: 'admin' | 'member'; createdAt: number; createdVia: 'migrated' | 'setup' | 'team'; disabledAt: number | null; devices: number; objects: number; bytes: number }
export interface SyncTeamLink { id: string; createdBy: string; createdAt: number; expiresAt: number; maxUses: number | null; joined: { username: string; at: number }[]; revokedAt: number | null }
// SyncLabRequest zusätzlich bzw. geändert:
| { kind: 'connect'; serverUrl: string; privateNetwork?: boolean; joinLink?: string }
| { kind: 'createAccount'; username: string; password: string; deviceName: string; setupCode?: string; confirmElsewhere?: true }
| { kind: 'adminUsers' } | { kind: 'adminTeamLinks' }
| { kind: 'adminUser'; username: string; action: 'disable' | 'enable' | 'remove' }
| { kind: 'adminCreateTeamLink'; expiresInDays: number; maxUses?: number }
| { kind: 'adminRevokeTeamLink'; id: string }
// SyncLabState: server.users?: true; server.setupOpen?: boolean; account.role?: 'admin' | 'member';
//   joinLink?: { host: string; certificate: boolean }; admin?: { users?: SyncAdminUser[]; teamLinks?: SyncTeamLink[] }
// SyncLabReply ok: teamLink?: string    SyncLabCertificate: fromLink?: true
// SyncLabErrorCode += 'setupCode' | 'teamLink' | 'usernameTaken' | 'deviceTaken' | 'accountDisabled' | 'admin' | 'lastAdmin' | 'encoded' | 'certificateMismatch'
```

- `createdVia: 'team:<id>'` vom Server wird im Main auf `'team'` abgebildet.
- `src/shared/sync-status.ts`: Der Zweig `mode: 'server'` bekommt `admin?: true`.

`src/shared/join-link.ts` (rein, ohne Zod):

```ts
export interface JoinLink { server: string /* Origin ohne Slash */; code: string /* 32 hex klein */; fingerprint?: string /* FINGERPRINT_RE-Form */ }
export function parseJoinLink(text: string): JoinLink | null
export function formatJoinLink(link: JoinLink): string
```

`parseJoinLink`:
- `trim`, ≤ 2048 Zeichen, `new URL`, `protocol === 'shellherd:'`, `host === 'join'`, `pathname` leer oder `/`.
- Query-Schlüssel genau `{server, code}` oder `{server, code, cert}`, jeweils höchstens einmal.
- `server` muss `normalizeSyncServerUrl(server + '/', { loopback: true, private: true }) === server + '/'` erfüllen.
- `code` muss `normalizeRecoveryCode` bestehen.
- `cert`: 64 Hex oder 95 Zeichen mit Doppelpunkten, beliebige Groß-/Kleinschreibung. Normalisiert wird auf Großbuchstaben mit Doppelpunkten.
- Alles andere ergibt `null`.

`formatJoinLink` erzeugt `shellherd://join?` + `URLSearchParams({ server, code[, cert: 64 Hex groß ohne Doppelpunkte] })`.

`src/shared/password-suggest.ts` (T1):
- `PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'`
- `generatePassword(random: (n: number) => Uint8Array, length = 24): string` mit Rejection-Sampling (Grenze `256 - 256 % 57`).
- `SERVER_PASSWORD_MIN = 20`.

### 5.8 Host und IPC (T5)

- `lab-ipc.ts` `kindSchema` bekommt zusätzlich `createAccount`, `adminUsers`, `adminUser`, `adminTeamLinks`, `adminCreateTeamLink`, `adminRevokeTeamLink`.
- `createAccount` geht an `host.createAccount(owner, raw)`, die fünf Admin-Kinds gehen an `host.admin(owner, raw)`.
- `onManualSynced(serverUrl, role?)` (K12).

`connect` mit `joinLink`:
- Zod: `joinLink: z.string().max(2048).optional()`.
- Der Main parst. `serverUrl` muss gleich `link.server + '/'` sein, sonst `invalid`.
- Er hält `joinToken: Buffer` (32 Byte) und `joinFingerprint` nur in `Connection`. Beide werden in `#wipe`, `#close`, `reset` und nach erfolgreichem `createAccount` genullt.
- Der State bekommt `joinLink: { host: new URL(server).hostname, certificate: Boolean(fingerprint) }`.
- Zertifikat nach E11. Gibt es keine Ablehnung, wird der Fingerabdruck verworfen.

`createAccount`:
- Zod `{ kind, clientId, username: /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/, password: min 20 max 1024, deviceName, setupCode?: max 64, confirmElsewhere? }`.
- Ohne `server.users` oder mit `current.enrolled`, `busy` oder `signedIn`: `stale` bzw. `invalid`.
- Hält die Verbindung einen Join-Token, ist ein `setupCode` **verboten** (`invalid`). Ohne Token ist `setupCode` Pflicht (über `normalizeRecoveryCode`).
- Danach `enrolledElsewhere`-Regel und `samePassword`, dann `account.createAccount`, dann `openSession`, dann `rememberEnrollment` (Server-Namespace). Ab hier gilt `enrolled`.
- Weiter mit `passwordDigest` (E3), `list`, `#roster`, `signedIn` mit `role`.
- Fehlerzuordnung: 401 ergibt `setupCode` bzw. `teamLink`, 409 `usernameTaken`, 412 `deviceTaken`, 429 `limit`, 400 `invalid`, sonst `connection`. `error.code === 'encoded'` ergibt `encoded`.

`openSession`, `#open`, `#renew`:
- 403 ergibt `accountDisabled` (kein Vergessen der Einschreibung).
- `role` und `vaultNamespace` werden gesetzt. Ein Wechsel des `vaultNamespace` ergibt `connection`.

`admin`:
- Voraussetzung: `signedIn` und `role === 'admin'`, sonst `admin`.
- `#renew`, dann Aktion. Nach `adminUser` und Link-Aktionen werden die betroffenen Listen neu geladen und in `c.admin` gesetzt.
- `adminCreateTeamLink` antwortet mit `teamLink = formatJoinLink({ server: origin, code: secret, fingerprint: trust?.pinned(hostname) })`, nur in dieser einen Antwort.
- Fehler: 403 ergibt `admin`, 409 `lastAdmin`, 404 `invalid`, 401 über `#failed`.

`#failed` und `connect`: `error.code === 'encoded'` ergibt `encoded`.

Koordinator: `SyncVaultStatus.admin` nach K12. `failureOutcome` bleibt (`accountDisabled` und `encoded` werden zu „attention“).

### 5.9 UI-Zustände (T7)

**Dialog, Schritt Server:**
- Label `syncLab:serverUrlOrLink`, `type="text"`, Hinweis `syncLab:joinLinkHint` unter dem bestehenden `serverHint`.
- Die Eingabe gilt als Link, wenn `parseJoinLink` greift. Dann ist `normalized = link.server + '/'`, `privateCandidate = needsPrivateNetwork(normalized)`, und `connect` sendet `joinLink`.
- Beginnt die Eingabe mit `shellherd:` und ist ungültig: `aria-invalid`, Text `syncLab:joinLinkInvalid`, Knopf deaktiviert.

**Zertifikat:**
- Bei `certificate.fromLink` steht `syncLab:certificate.fromLink` über dem Haken, und `certChecked` startet mit `true`.
- Bei `certificateMismatch` gibt es nur die Fehlermeldung.

**Schritt 2:**
- Modus `'create'` gibt es nur bei `server.users === true && !state.enrolled`.
- Startmodus: `joinLink` → create, `setupOpen` → create, `invite-only` → invite, sonst password.
- Der Umschalter hat drei Knöpfe: `enrollCreate`, `enrollWithPassword`, `enrollWithInvite`. Ohne `users` gibt es nur die zwei bisherigen.
- Formular „create“:
  - optional `EnrolledElsewhere`
  - mit Link: `joinLinkDetected` ({{host}}), ohne Link: Feld `setupCodeLabel` und Hinweis `setupCodeHint`
  - `username` mit `usernameHint`
  - `newServerPassword`: Textfeld, sichtbar, `autoComplete="off"`, `spellCheck={false}`, `maxLength 1024`, beim ersten Betreten mit `generatePassword(n => crypto.getRandomValues(new Uint8Array(n)))` befüllt
  - Knopf `suggestAgain`, Hinweis `suggestedPasswordHint`, bei < 20 Zeichen Feldfehler `serverPasswordTooShort`
  - Gerätename
  - Absenden mit `createAccount` / `creatingAccount`
- `createReady(username, password, deviceName, setupCode, linkHeld, elsewhereOk)` steht in `sync-lab-view.ts`.
- Das Passwort wird nur bei Erfolg geleert (B6).

**Angemeldet:** Bei `role === 'admin'` erscheint zusätzlich `syncLab:signedInAdmin`.

**Einstellungen:**
- `settingsSections(vault, sync: SyncStatus | null)` liefert `'team'` zusätzlich nur bei `sync?.beta && sync.available && sync.vault?.mode === 'server' && sync.vault.admin === true`.
- `initialSettingsSection(vault, initialFocus, sync)`. `'team'` steht als letzter Eintrag in `SETTINGS_SECTIONS`.

**TeamSettings** (Props: `serverUrl`, `busy`, `onOpenDialog`, eigene `clientId`). Zustände:
- `connecting`: `app:settings.team.loading`, Ablauf `close` → `connect` → `openSession` → `adminUsers` → `adminTeamLinks`.
- `failed`: Fehlertext aus `syncErrorKeys` und Knopf `openDialog` (K13). Nie Pin, nie Einschreibung.
- `ready`:
  - Hinweis `intro`
  - Liste `usersTitle`: Name, Badges, `usage` mit `count` und `size = formatNumber(bytes / 1048576, { maximumFractionDigits: 1 })`, `since` mit `formatDateTime(createdAt, 'short')`
  - Knöpfe `disable`/`enable` und `remove` (ConfirmDialog destruktiv: `removeTitle`, `removeBody`). Die eigene Zeile hat keine Knöpfe.
  - Block `linkTitle`: Felder `linkDays` (1–30, Standard 7) und `linkMax` (leer oder 1–100), Hinweis `linkLimits`, Knopf `linkCreate`
- `linkShown`: `<code className="sync-lab-code">` mit dem Link, Knopf `copy` → `desktopApi.writeClipboardText`, danach `copied`, dazu `linkOnce`. Der Link verschwindet beim Verlassen.
- Liste `linksTitle`: offen mit `linkUsesMax`/`linkUses`, `joined` (Namen mit `', '` verbunden) oder `joinedNone`, Knopf `revoke`. Geschlossen ausgegraut (`settings-hint`) mit `revokedAt`, `expired` oder `usedUp`. Leer: `noLinks`.
- Während einer Aktion ist alles deaktiviert.
- Nur bestehende Klassen und Tokens, keine Bewegung.

### 5.10 Texte (wörtlich, de-DE / en-US)

**a) T2, Welle 1: `syncLab.json`, nur `errors`**

| Key | de-DE | en-US |
| --- | --- | --- |
| `errors.setupCode` | Der Einrichtungscode ist falsch, abgelaufen oder schon verwendet. Erzeuge auf dem Server mit setup-code einen neuen. | The setup code is wrong, expired or already used. Create a new one on the server with setup-code. |
| `errors.teamLink` | Der Einladungslink ist ungültig, abgelaufen, widerrufen oder aufgebraucht. Bitte den Admin um einen neuen. | The invitation link is invalid, expired, revoked or used up. Ask the admin for a new one. |
| `errors.usernameTaken` | Dieser Benutzername ist auf dem Server schon vergeben. | This user name is already taken on the server. |
| `errors.deviceTaken` | Dieses Gerät gehört auf dem Server schon zu einem anderen Zugang. Entferne es dort oder bitte den Admin, den alten Zugang zu entfernen. | This device already belongs to another account on the server. Remove it there or ask the admin to remove the old account. |
| `errors.accountDisabled` | Dein Zugang auf diesem Server ist gesperrt. Wende dich an den Admin. | Your account on this server is disabled. Contact the admin. |
| `errors.admin` | Diese Aktion ist nur für Admins. | Only admins can do this. |
| `errors.lastAdmin` | Der letzte Admin und der eigene Zugang können nicht gesperrt oder entfernt werden. | The last admin and your own account cannot be disabled or removed. |
| `errors.encoded` | Der Server oder ein Proxy davor liefert komprimierte Antworten (Content-Encoding). Schalte die Kompression für /v1/ aus, in nginx mit „gzip off;“ im Serverblock. | The server or a proxy in front of it sends compressed responses (Content-Encoding). Turn compression off for /v1/, in nginx with “gzip off;” in the server block. |
| `errors.certificateMismatch` | Das Zertifikat des Servers stimmt nicht mit dem Einladungslink überein. Es wurde nichts übertragen. Frage die Person, die den Link erstellt hat. | The server certificate does not match the invitation link. Nothing was sent. Ask the person who created the link. |
| `errors.authentication` (geändert) | Benutzername oder Passwort ist falsch, oder dieses Gerät wurde am Server entfernt. | User name or password is wrong, or this device was removed at the server. |

**b) T7, Welle 3: `syncLab.json`**

| Key | de-DE | en-US |
| --- | --- | --- |
| `serverUrlOrLink` | Server-URL oder Einladungslink | Server URL or invitation link |
| `joinLinkHint` | Einen Einladungslink (shellherd://join?…) fügst du hier unverändert ein. | Paste an invitation link (shellherd://join?…) here unchanged. |
| `joinLinkDetected` | Einladungslink erkannt: Zugang auf {{host}} anlegen. | Invitation link recognized: create an account on {{host}}. |
| `joinLinkInvalid` | Der Einladungslink ist unvollständig oder beschädigt. Kopiere ihn noch einmal vollständig. | The invitation link is incomplete or damaged. Copy it again in full. |
| `enrollCreate` | Neuen Zugang anlegen | Create new account |
| `enrollWithPassword` (geändert) | Mit Benutzername und Passwort | With user name and password |
| `setupCodeLabel` | Einrichtungscode (32 Zeichen) | Setup code (32 characters) |
| `setupCodeHint` | Vom Installer ausgegeben. Gilt 24 Stunden und genau einmal. Der erste Zugang ist Admin. | Printed by the installer. Valid for 24 hours and exactly once. The first account is the admin. |
| `usernameHint` | 1–64 Zeichen: Buchstaben, Ziffern, _ . -; am Anfang ein Buchstabe, eine Ziffer oder _. | 1–64 characters: letters, digits, _ . -; starting with a letter, a digit or _. |
| `newServerPassword` | Passwort | Password |
| `suggestedPasswordHint` | Vorgeschlagen und nur hier sichtbar. Du brauchst es nur, um weitere eigene Geräte anzumelden; notiere es. Nicht dein Vault-Passwort. | Suggested and visible only here. You only need it to sign in more of your own devices; write it down. Not your vault password. |
| `serverPasswordTooShort` | Mindestens 20 Zeichen. | At least 20 characters. |
| `suggestAgain` | Neu vorschlagen | Suggest another |
| `createAccount` | Zugang anlegen | Create account |
| `creatingAccount` | Zugang wird angelegt … | Creating account… |
| `certificate.fromLink` | Der Fingerabdruck stimmt mit dem Einladungslink überein. | The fingerprint matches the invitation link. |
| `signedInAdmin` | Rolle: Admin. Benutzer und Einladungslinks verwaltest du in Einstellungen → Team. | Role: admin. Manage users and invitation links in Settings → Team. |

**c) T7, Welle 3: `app.json`**

| Key | de-DE | en-US |
| --- | --- | --- |
| `settings.sections.team` | Team | Team |
| `settings.team.intro` | Du bist Admin dieses Servers. Der Server speichert nur verschlüsselte Daten; du siehst Benutzer, Geräte und Belegung, keine Inhalte. | You are the admin of this server. The server stores only encrypted data; you see users, devices and usage, no content. |
| `settings.team.loading` | Verbinde mit dem Server … | Connecting to the server… |
| `settings.team.usersTitle` | Benutzer auf {{host}} | Users on {{host}} |
| `settings.team.badgeAdmin` | Admin | Admin |
| `settings.team.badgeSelf` | du | you |
| `settings.team.badgeDisabled` | gesperrt | disabled |
| `settings.team.usage_one` | {{count}} Gerät · {{size}} MiB von 32 MiB | {{count}} device · {{size}} MiB of 32 MiB |
| `settings.team.usage_other` | {{count}} Geräte · {{size}} MiB von 32 MiB | {{count}} devices · {{size}} MiB of 32 MiB |
| `settings.team.since` | seit {{date}} | since {{date}} |
| `settings.team.disable` | Sperren | Disable |
| `settings.team.enable` | Entsperren | Enable |
| `settings.team.remove` | Entfernen | Remove |
| `settings.team.removeTitle` | Zugang „{{name}}“ entfernen? | Remove account “{{name}}”? |
| `settings.team.removeBody` | Alle Serverdaten und Geräte dieses Zugangs werden gelöscht. Lokale Vault-Dateien auf den Geräten bleiben erhalten. | All server data and devices of this account are deleted. Local vault files on the devices are kept. |
| `settings.team.linkTitle` | Einladungslink | Invitation link |
| `settings.team.linkDays` | Gültig (Tage) | Valid (days) |
| `settings.team.linkMax` | Höchstzahl Beitritte (optional) | Maximum joins (optional) |
| `settings.team.linkLimits` | 1–30 Tage, Höchstzahl 1–100. Teile den Link nur intern. | 1–30 days, maximum 1–100. Share the link only internally. |
| `settings.team.linkCreate` | Einladungslink erzeugen | Create invitation link |
| `settings.team.linkOnce` | Der Link wird nur einmal angezeigt. Jede Person legt damit ihren eigenen Zugang an. Verloren? Widerrufen und neu erzeugen. | The link is shown only once. Each person creates their own account with it. Lost it? Revoke it and create a new one. |
| `settings.team.copy` | Kopieren | Copy |
| `settings.team.copied` | Kopiert. | Copied. |
| `settings.team.linksTitle` | Einladungslinks | Invitation links |
| `settings.team.noLinks` | Noch keine Einladungslinks. | No invitation links yet. |
| `settings.team.linkUsesMax` | Gültig bis {{date}} · {{used}} von {{max}} Beitritten | Valid until {{date}} · {{used}} of {{max}} joins |
| `settings.team.linkUses` | Gültig bis {{date}} · {{used}} Beitritte | Valid until {{date}} · {{used}} joins |
| `settings.team.joined` | Beigetreten: {{names}} | Joined: {{names}} |
| `settings.team.joinedNone` | Noch niemand beigetreten | Nobody has joined yet |
| `settings.team.revoke` | Widerrufen | Revoke |
| `settings.team.revokedAt` | Widerrufen am {{date}} | Revoked on {{date}} |
| `settings.team.expired` | Abgelaufen | Expired |
| `settings.team.usedUp` | Aufgebraucht | Used up |
| `settings.team.openDialog` | Im Sync-Dialog öffnen | Open in the sync dialog |

Alle Keys werden im Code als volle Literale verwendet (Map-Objekte wie `sectionTitle`), ohne dynamische Zusammensetzung.

### 5.11 Installer (T6)

- **Usage:** Die Zeile `--user NAME …` entfällt. Die letzte Zeile lautet: `Der Installer fragt nie nach einem Passwort. Beim ersten Lauf gibt er einen einmaligen Einrichtungscode aus.`
- **`--user`:** wird weiter geparst und validiert, dann gilt die Meldung aus K3.
- **`ACCOUNT`** wird in `read_conf` optional gelesen (nicht mehr in der Pflichtliste) und von `write_conf` nicht mehr geschrieben.
- **`setup_account`**, ohne vorhandenes `server.json`:
  ```bash
  out=$("${compose[@]}" run --rm -T server init --setup </dev/null) || fail 'Die Einrichtung des Servers ist fehlgeschlagen.'
  setup_code=$(printf '%s\n' "$out" | tr -d '\r' | grep -E '^[0-9a-f]{4}(-[0-9a-f]{4}){7}$' | tail -n 1) || true
  [[ -n $setup_code ]] || fail 'Die Einrichtung des Servers ist fehlgeschlagen.'
  ```
  Der Code landet in keiner Datei und in keinem argv.
- **Vorhandene Konfiguration:** `Konfiguration vorhanden, init übersprungen.`, und, wenn `c_account` gesetzt war: `Das bestehende Konto „<ACCOUNT>“ wird beim Start zum Admin; Daten und Geräte bleiben erhalten.`
- **Origin-Wechsel:** Die zweite Zeile wird zu `Neu anmelden: Jeder Zugang meldet seine Geräte mit Benutzername und Passwort neu an (bei gesperrter Einschreibung vorher unlock-enrollment, danach wieder lock-enrollment). Vergessene Passwörter setzt rotate-password <benutzer> bei gestopptem Server neu (siehe server/README.md, „Einschreibung sperren“).`
- **`print_summary`:** Die Passwort- und `cat`-Zeilen sowie der Schritt `lock-enrollment` entfallen.
  - Neuinstallation (Code vorhanden):
    ```
    Einrichtungscode (24 Stunden gültig, genau einmal): <setup_code>
    Nächste Schritte:
      [nur proxy: 1. 127.0.0.1:<port> unter <origin> per HTTPS erreichbar machen, … (unverändert)]
      N. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.
      N. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL <origin>/ eingeben[ (nicht localhost) nur local], „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren.
      N. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an.
    Neuer Einrichtungscode, falls abgelaufen:
      <c> stop server && <c> run --rm -T server setup-code && <c> up -d
    ```
  - Vorhandene Installation:
    ```
    Zugänge verwaltest du in Shellherd: Einstellungen → Team.
    Neuer Einrichtungscode (z. B. für den ersten Admin-Zugang):
      <c> stop server && <c> run --rm -T server setup-code && <c> up -d
    ```
  - Danach folgt die Update/Logs-Zeile unverändert, ebenso die Beta-, Zertifikats- und Firewall-Zeilen.

### 5.12 nginx (T3)

Beispiel wie Spec R7(a) mit K15. Zusätzlich gilt: `X-Forwarded-For $remote_addr` passt zu `SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"`, das der Proxy-Modus setzt. Prüfung: `curl -sSI https://host:8443/v1/info` ohne `content-encoding`.

---

## 6. Testfälle je Task

**T1** (Windows-fähig, außer markiert):

`password-suggest.test.ts`:
- 24 Zeichen, nur Alphabet
- Rejection: Ein Byte ≥ 228 wird verworfen
- deterministisch mit festem `random`

`user-registry.test.mjs` (In-Memory-Backend):
- **Secrets:**
  - `matchSecret` trifft Setup und Links
  - abgelaufen, widerrufen oder aufgebraucht ergibt `null`
  - Setup nach Commit ist `null`
- **Reservierung:**
  - zwei Reservierungen auf `maxUses: 1` ergeben bei der zweiten 401
  - Freigabe macht sie wieder möglich
  - Widerruf zwischen `reserve` und `commit` lässt den Commit mit 401 scheitern
  - gleicher Name (auch `Alice`/`alice`) parallel ergibt 409
  - 101. Benutzer ergibt 429
- **Passwortprüfung:**
  - unbekannter Name, falsches Passwort und gesperrter Benutzer antworten identisch 401 und kosten je genau einen scrypt (Spy)
  - nach 10 Fehlern gilt **für einen unbekannten Namen dasselbe** 429 wie für einen bekannten
  - global 60, Quelle 3 plus Backoff
  - ein scrypt gleichzeitig (429)
- **Admin:** letzter aktiver Admin und „selbst“ ergeben 409, Disable/Enable/Remove, `revokeLinksBy`.
- **Links:** 8 offene (429), Laufzeit 1–30, `maxUses` 1–100, Aufräumen > 30 Tage, ≤ 32 insgesamt.

`linuxIt`:
- **Datei:** atomar, 0600, kanonische Prüfung, fremde Änderung ergibt 503, > 256 KiB wird abgelehnt.
- **`object-store.test.mjs`** (`linuxIt`): Verhalten wie heute (Quota 507, `busy` 409, Quarantäne, Temp-Kehrung), `close()` wartet.

**T2** (fake fetch, Windows-fähig):
- `createAccount`: Body-Schlüssel exakt für `setup` und `team`, Antwortprüfung, `vault` gesetzt
- `openSession` mit und ohne `namespace`; Wechsel wirft
- `list`/`put` nutzen `vault`
- Admin-Aufrufe: Signatur über `requestProofV3` mit Server-Namespace, Pfad und Body-SHA, verifiziert im Test
- `#signed` erzeugt für `invite`/`revoke` byte-gleiche Signaturen wie vorher
- `boundedJson` mit `content-encoding` wirft `code: 'encoded'`
- `join-link.test.ts`: gültig mit und ohne `cert`, beide `cert`-Formen; falsches Schema, Host, Pfad, doppelte oder zusätzliche Parameter, Origin mit Pfad oder Großbuchstaben, http öffentlich, kurzer Code → `null`; Rundreise `format`/`parse`
- `sync-lab-view.test.ts`: jeder neue Code hat einen Key

**T3:**
- README nennt Migration, Sicherung `server.json.pre-users`, Rückweg, `setup-code`, `rotate-password <user>`, Limits je Benutzer, Kompatibilität „Clients ab 0.38“, nginx-Abschnitt plus `server/nginx.example.conf`
- `grep -n "init --generated"` außerhalb historischer Abschnitte ist leer
- Threat-Model „Stand H6“ (Admin-Kompromittierung, Link-Leck, E6, SEC-08/K16)

**T4** (`linuxIt` plus CI):

`users.test.mjs`:
- Admin per Setup anlegen; Team beitreten; Objekt von A nicht in B (`list`, `get` mit fremdem Namespace ergibt 404, ohne Token 401)
- `DELETE /v1/devices/<B-Gerät>` mit A-Sitzung ergibt 404
- `GET /v1/devices` nur eigene
- Anmeldecode von B (Speicher-Namespace ≠ Server-Namespace) schreibt ein Gerät in B ein, Antwort `username` B
- Rendezvous A sieht B nicht
- Gerät aktiv in A: `POST /v1/users` mit gültigem Secret ergibt 412, `POST /v1/devices` in B ergibt 409; parallele Einschreibungen derselben ID in zwei Benutzer: genau eine gewinnt
- Idempotenz 200
- Abbruch über `fault` vor Commit: Secret weiter gültig, Verzeichnis weg
- Sperren: Sitzung sofort 401, `POST /v1/session` 403, Passwortform 401, Anmeldecodes widerrufen, Links des Admins widerrufen, laufende Anfrage nach dem Body-Lesen 401
- Entfernen: Verzeichnis weg, Start räumt `.removed-*`, unbekanntes Verzeichnis bleibt und wird gemeldet
- Admin-Routen: Mitglied 403, falsche Signatur 401, Nonce-Replay 401, `..` im Namen 400
- `GET /v1/admin/users` ohne Gerätenamen oder Inhalte

`server-main.test.mjs`:
- Migration in allen Zwischenzuständen (nach Schritt 1, 2, 3): jeweils Neustart, Ergebnis byte-gleich (Objekte, `devices.json`), Altpasswort gilt, Sicherungsdatei
- Doppelzustand ergibt Abbruch; fehlendes `users.json` ohne `account` ergibt Abbruch
- `init` ohne Argumente gibt genau eine Code-Zeile aus
- `init --generated` ergibt Hinweis
- `setup-code`, `list-devices` mit Benutzerspalte, `revoke-device`, `rotate-password` (TTY-Pfad über `setPassword`)
- `legacyPassword`-Warnung

Weitere:
- `account.test.mjs`, `rendezvous.test.mjs` angepasst (Hülle bleibt)
- `server/smoke.mjs`: Alt-`server.json` wird migriert, plus zweiter Benutzer per `newSetupCode`
- `docker build` mit `.dockerignore`

**T5:**
- B1: `syncVault` bekommt den Speicher-Namespace; das Invite-Secret wird mit dem Server-Namespace berechnet (Spy auf `inviteEnrollSecret`)
- `connect` mit `joinLink`: `serverUrl` ≠ Link ergibt `invalid`; Token nie im State; nach `close` und `reset` genullt
- Zertifikat gleich ergibt `fromLink` plus Pending; ungleich ergibt `certificateMismatch` ohne Pending, `trustCertificate` danach `invalid`
- `createAccount`:
  - `setupCode` und Link zugleich ergibt `invalid`, ohne beides `invalid`, mit `enrolled` `invalid`
  - Fehlerzuordnung 401 (je Modus), 409, 412, 429
  - `rememberEnrollment` mit Server-Namespace
  - `samePassword`
- Session 403 ergibt `accountDisabled`, Einschreibung bleibt
- `admin` ohne Rolle ergibt `admin` ohne Netz
- `teamLink` nur in der Antwort, mit Pin-`cert` und ohne
- `encoded` in `connect` und `#failed`
- Koordinator: `admin` aus `openSession` und `manualSynced(url, 'admin')`, gelöscht bei lock, unlink und Beta aus, bleibt bei `preempt`
- lab-ipc: neue Kinds geroutet

**T6:**
- `server-installer.test.mjs`:
  - Stub `init --setup` druckt eine Fixture-Zeile plus Rauschen; Code-Zeile in local, origin und https
  - keine Zeile mit `initial-password`, keine mit `lock-enrollment`
  - `--user` ergibt Warnung, Exit 0
  - zweiter Lauf ohne Code mit `setup-code`-Zeile
  - Konf ohne `ACCOUNT` gültig, alte Konf mit `ACCOUNT` gültig plus Migrationszeile, neue Konf ohne `ACCOUNT`
  - Init-Fehler ergibt Meldung
  - Ausgabe ohne Code-Zeile ergibt Abbruch
- `check-server-installer.mjs`: Code parsen, Admin per `createAccount`, `role === 'admin'`, Team-Link, zweiter Store tritt bei, eigener Namespace, Isolation per `list`, `adminUsers` zeigt beide, `remove` → B-Sitzung 401
- `check-server-container.mjs`: `init` statt `--generated`, `rotate`-Teil über `setPassword`, Backup-Inspektion über `users/*`

**T7:**
- `settings-sections.test.ts`: `team` nur bei admin und server
- Gemerkter `team`-Tab ohne Admin ergibt `general`
- `sync-lab-view.test.ts`: `createReady`, Startmodus, Link-Erkennung
- `SyncLabDialog.test.ts`: Passwort bleibt bei Fehler; vorgeschlagenes Passwort 24 Zeichen; Modus „create“ nur mit `users`
- `TeamSettings.test.ts`: Zustände, keine Knöpfe in der eigenen Zeile, `teamLink` verschwindet beim Unmount, „Im Sync-Dialog öffnen“ schickt erst `close`
- `design-tokens.test.ts` und `i18n-catalog.test.ts` grün

**T8:**
- `ci-sync-scene` und `sync-scene` laufen weiter (Kompatibilitätsmodus, Passwortpfad über den Knopf `enrollWithPassword`, Text geändert)
- Neue Szene `team-scene.mjs` (Windows-fähig mit einem HTTPS-Stub nach dem Muster `sync-beta-scene` **oder** Linux mit `startServer`): Screenshots „Neuen Zugang anlegen“ mit Einrichtungscode, Link-Zertifikat `fromLink`, Tab „Team“
- Handbuch und Manual: Abschnitt „Mehrere Benutzer (Firmennetz)“
- CHANGELOG de/en ohne Backticks, 0.38.0

---

## 7. Finale Wellen (exklusiver Dateibesitz)

| Welle | Task | Dateien (exklusiv) | Abhängigkeit |
| --- | --- | --- | --- |
| 1 | **T1 Server-Module** | `scripts/sync-prototype/object-store.mjs`, `object-store.test.mjs`, `user-registry.mjs`, `user-registry.test.mjs`, `src/shared/password-suggest.ts`, `password-suggest.test.ts` | Vertrag §5.1, §5.4 |
| 1 | **T2 Transport + Shared + Fehlertexte** | `scripts/sync-prototype/http-common.mjs`, `http-common.d.mts`, `account-transport.mjs`, `account-transport.d.mts`, `account-transport.test.mjs`, `src/shared/sync-lab.ts`, `src/shared/sync-status.ts`, `src/shared/join-link.ts`, `join-link.test.ts`, `src/renderer/src/sync-lab-view.ts` (nur `syncErrorKeys`), `sync-lab-view.test.ts`, `src/shared/locales/de-DE/syncLab.json` + `en-US/syncLab.json` (nur `errors.*`) | §5.6, §5.7, §5.10a |
| 1 | **T3 Server-Doku** | `server/README.md`, `server/nginx.example.conf`, `scripts/sync-prototype/README.md`, `docs/plans/selfhosted-threat-model.md`, `docs/plans/selfhosted-protocol.md` | Vertrag |
| 2 | **T4 Server-Verdrahtung** | `scripts/sync-prototype/server.mjs`, `account-auth.mjs`, `account-init.mjs`, `rate-limit.mjs`, `rate-limit.test.mjs`, `device-roster.mjs`, `device-roster.test.mjs`, `server.test.mjs`, `account.test.mjs`, `invites.test.mjs`, `server-vault.test.mjs`, `account-init.test.mjs`, `rendezvous.test.mjs`, `users.test.mjs` (neu), `server-main.test.mjs`, `server/main.mjs`, `server/smoke.mjs`, `server/Dockerfile`, `.dockerignore` | T1 |
| 2 | **T5 Host + Koordinator** | `src/main/sync-prototype/lab-host.ts`, `lab-host.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts`, `coordinator.ts`, `coordinator.test.ts`, `src/main/index.ts` | T2 |
| 2 | **T6 Installer + CI** | `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs`, `scripts/check-server-container.mjs`, `.github/workflows/ci.yml` (nur falls nötig) | T2, Vertrag T4 |
| – | **Gate** | Push, `ci.yml` komplett grün (B8) | T4–T6 |
| 3 | **T7 Renderer + Texte** | `src/renderer/src/components/SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `TeamSettings.tsx`, `TeamSettings.test.ts`, `SettingsDialog.tsx`, `src/renderer/src/settings-sections.ts`, `settings-sections.test.ts`, `sync-lab-view.ts`, `sync-lab-view.test.ts`, `App.tsx`, `sync-lab.css`, `settings-ui.css`, `tokens.css` (nur bei Bedarf, mit Rolle), `src/shared/locales/{de-DE,en-US}/{syncLab,app}.json` | T2, T5 |
| 3 | **T8 Szenen + App-Doku + Version** | `.claude/skills/run-app/sync-scene.mjs`, `ci-sync-scene.mjs`, `sync-beta-scene.mjs`, `rendezvous.mjs`, `team-scene.mjs` (neu), `SKILL.md`, `docs/handbuch.md`, `docs/manual.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | Texte §5.10, DOM von T7 (Ids und Klassen aus §5.9) |
| 4 | **T9 Prüfung** | – | `npm run typecheck`, `npx vitest run`, run-app-Szenen mit angesehenen Screenshots, PR, `ci.yml` und Release-Dry-Run grün. Bericht nennt: lokal kein Docker, kein echter HTTPS-Lauf, Server-Tests nur in Linux-CI. |

Geprüft auf Doppelungen:
- `syncLab.json` und `sync-lab-view.ts` gehören T2 (Welle 1) und T7 (Welle 3), nie in derselben Welle.
- `app.json` gehört nur T7.
- `sync-lab.ts` und `sync-status.ts` gehören nur T2.
- `ipc.ts` und `preload` ändert niemand (generischer Kanal `syncLabAction`, `writeClipboardText` existiert, `ipc.ts:35`).
- `index.ts` gehört nur T5.

Nach jeder Welle müssen Typecheck und vitest grün sein. Möglich ist das durch die optionalen Felder (B3), die Kompatibilitätshülle `accountAuth` und `account` (K11) und die Verschiebung von `rate-limit` zu T4 (B4).
