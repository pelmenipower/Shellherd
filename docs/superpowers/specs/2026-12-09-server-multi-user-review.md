# Review: Mehrere Benutzer pro Sync-Server

Stand 2026-12-16 · Branch `claude/feature/multi-user-server` · Prüf-Agent (Stufe 4, Review) · geprüft: `git diff 0158f93 d895a51` (76 Dateien)

Maßstab: Spec `2026-12-09-server-multi-user-design.md`, **bindend** `2026-12-09-server-multi-user-validation.md` (B1–B8, K1–K16, E1–E12, Vertrag §5), `CLAUDE.md`, `docs/design-system.md`, Ledger `.superpowers/sdd/2026-12-09-server-multi-user/progress.md`.

## 0. Urteil

**ready after fixes**: 0 Critical, 2 Important, 10 Minor.

Das Sicherheitsmodell ist sauber umgesetzt. Ich habe keinen Weg gefunden, über den ein Benutzer Objekte, Geräte, Sitzungen, Anmeldecodes oder den Rendezvous eines anderen erreicht. Einrichtungscode und Team-Link liegen nur als SHA-256-Digest, werden ohne frühes Ende verglichen und erst beim Commit verbraucht. Die Admin-Rechte prüft der Server bei jeder Anfrage aus dem Register. Die Migration bricht bei Doppelzustand ab. Die beiden Important-Befunde betreffen Robustheit und Wiederholbarkeit, keine Isolation:

- Ein Link-Nutzer landet nach einem Teilfehler in einer Sackgasse.
- Ein fehlgeschlagenes Entfernen kann die Admin-Liste bis zum Neustart lahmlegen.

Lokal nachgeprüft: `npm run typecheck` grün. `npx vitest run` auf `src/main/sync-prototype`, `TeamSettings.test.ts`, `join-link.test.ts`, `user-registry.test.mjs`, `src/shared/locales` und `design-tokens.test.ts`: 17 Dateien, 559 bestanden, 6 übersprungen. Server-Dateitests laufen nur in Linux-CI (B8). Den CI-Lauf von Welle 3 habe ich nicht abgewartet.

---

## 1. Sicherheit (zuerst)

| Prüfpunkt | Ergebnis | Beleg |
| --- | --- | --- |
| Isolation Objekte | ok | `server.mjs:421-424`: Jeder `/v1/vaults/…/objects`-Pfad wird zuerst autorisiert (401). Die Collection wird nur aus `state.namespace` der Sitzung gebaut, danach 404 (K10). |
| Isolation Geräte/Roster | ok | `GET /v1/devices` liefert nur das eigene Roster (`:305`). Widerruf nur im eigenen Roster (`:340-342`, K9). |
| Isolation Sitzungen | ok | Die Sitzung trägt `{username, device}` (`account-auth.mjs:58`). `authorize` prüft bei jedem Aufruf `isEnabled` und `roster.isActive` (`:63`, `server.mjs:71`, K8). |
| Isolation Rendezvous | ok | Broker je Benutzer (`server.mjs:79`). Die Auswahl läuft über `stateOf(key)` (`:414`). |
| Anmeldecodes über Benutzer | ok | Vergleich über alle Benutzer ohne frühes Ende (`:236`). Globale Digest-Eindeutigkeit (`:363`). B1: Secret an den Server-Namespace gebunden (`lab-host.ts` Zweig `invite`). |
| Geräte-Invariante B2 | ok | `enrollChain` mit `deviceAvailableFor(allRosters())` (`:246`, `:289`). `pendingRosters` wird mitgezählt. Session-Lookup über `activeDeviceOwner(stateRosters())` (`:317`). |
| Einrichtungscode/Team-Link | ok | 128 Bit, nur Digest in `users.json` (`user-registry.mjs:284`, `main.mjs:108`). `timingSafeEqual` über alle Kandidaten (`:219-227`). Synchrone Reservierung, Commit prüft Link, Digest, Ablauf und Kapazität erneut (`:251-253`). Widerruf durch K7 (`:268`, `:275`). Weder in argv noch in einer Datei noch im Log: Der Installer parst stdout (`install-server.sh:693-695`), `init` gibt den Code nur auf stdout aus. |
| Admin-Rechte | ok, Rand-Race siehe M-2 | Rolle bei jeder Anfrage aus dem Register (`server.mjs:391`). v4-Signatur mit Nonce zuerst (`:380-388`). Letzter Admin und „selbst“ in der Registry (`user-registry.mjs:266`, `:274`). |
| Enumeration B5 | ok | Fenster je übergebenem Namen, auch für unbekannte (`user-registry.mjs:198-200`). Immer genau ein scrypt gegen Dummy-Salt oder echten Hash (`:205-208`). Gesperrt antwortet 401 wie falsch. 409/412 erst nach gültigem Secret (`server.mjs:274-280`). |
| Atomarität B6 | ok, Randfall M-3 | Reservierung vor dem ersten `await` (`server.mjs:277`). Commit-Punkt `users.json`. Idempotenz 200 vor der Secret-Prüfung (`:269-272`). |
| Migration fail-closed | ok | `main.mjs:63-88`: Jeder Schritt prüft seinen Vorzustand. Abbruch bei `objects/` + `users/<ns>/` und bei fehlendem `users.json` ohne `account`. Die Sicherung `.pre-users` wird mit `wx` geschrieben. |
| Join-Token/Fingerabdruck nur im Main | ok, Haltedauer M-5 | `Connection.joinToken: Buffer`, wird in `#wipe`, `#close`, `reset` und bei Connect-Fehlern genullt (`lab-host.ts:596-604`). Im State nur `{host, certificate}`. |
| Nichts Geheimes im Renderer-State | ok (spec-gemäß), Rest M-6 | Der Team-Link steht nur in der einen Antwort und im Komponenten-State von `TeamSettings` (§5.9). Der eingefügte Link bleibt im Eingabefeld (M-6). |
| Pinning mit Link-Fingerabdruck | ok | E11: `fromLink` nur ohne bestehenden Pin. Bei Abweichung `certificateMismatch` ohne `#pendingCertificate`. Der Klick „Zertifikat vertrauen“ bleibt Pflicht. Das Fingerabdruck-Format (Großbuchstaben mit Doppelpunkten) passt zu `rejection.fingerprint`. |
| Bestätigungspfad / „Nur lesen“ / Exec ohne Klick / kubeconfig | nicht berührt | Der Branch ändert keine Kubernetes-, SSH- oder Exec-Dateien. Das Pinnen bleibt an `trustCertificate` mit `confirmed: true` gebunden. |
| Keine Secrets im Code/Log | ok | Kein `console.*` in `lab-host`/`lab-ipc`. Die Server-Logs nennen nur Verzeichnisnamen. Die Szene prüft die Konsole beider Seiten auf Code, Link und Passwort. |

---

## 2. Befunde

### Important

**I-1: Join-Token wird vor dem Sitzungsaufbau genullt; Link-Nutzer hängen nach einem Teilfehler fest**
- Ort: `src/main/sync-prototype/lab-host.ts:347` (`this.#wipeJoin(current)` direkt nach `account.createAccount`)
- Szenario:
  1. `POST /v1/users` gelingt, danach schlägt `openSession` fehl (Netz, 429 „16 Sitzungen“, Proxy-Timeout).
  2. Im `catch` ist `remembered` noch `false`, also wird nichts gemerkt. Der Token ist aber schon weg, und `c.joinLink` bleibt im State.
  3. Die UI zeigt weiter „Einladungslink erkannt“ und schickt beim Wiederholen keinen `setupCode` (`createReady(linkHeld = true)`).
  4. Der Main antwortet `invalid` (`if (current.joinToken ? … : setup == null)`).
- Der Wiederholungsweg aus B6 ist damit für Link-Nutzer tot, obwohl der Server genau dafür idempotent antwortet. Auswege gibt es nur über „Trennen“ und neues Einfügen oder über den Passwortmodus. Beides ist nicht erklärt.
- Fix:
  - `#wipeJoin(current)` erst nach `rememberEnrollment` aufrufen, also zusammen mit `remembered = true`.
  - Scheitert ein Schritt davor, bleibt der Token. Der nächste `createAccount` läuft serverseitig über den Idempotenz-Zweig (200 ohne Secret-Prüfung), und der Token wird danach genullt.
- Test (`lab-host.test.ts`):
  1. Treiber `createAccount` ok, `openSession` wirft einmal `{status: 503}`. Erwartung: Antwort `connection`.
  2. Zweiter `createAccount` ohne `setupCode` gelingt, und `driver.createAccount` wurde zweimal mit `kind: 'team'` und demselben Secret aufgerufen.
  3. Danach ist der Token genullt (ein dritter Aufruf ohne Code ergibt `invalid`).

**I-2: Fehlerpfade beim Entfernen lassen Laufzeit und Register auseinanderlaufen; die Admin-Liste wirft dann bis zum Neustart**
- Ort: `scripts/sync-prototype/server.mjs:496-501` (`adminAction`) und `:393` (`GET /v1/admin/users`)
- Szenario a: `rename(state.directory, removed)` wirft (EBUSY, EACCES, volles Volume bei Metadaten). Der Laufzeitzustand ist dann schon weg (`states.delete`, `store.close()`), der Benutzer steht aber weiter im Register. Seine Sitzungen sind tot, und `GET /v1/admin/users` wirft bei `states.get(name).store` einen TypeError. Das ergibt 400 für **jeden** Admin, und der Team-Tab zeigt dauerhaft „failed“.
- Szenario b: `registry.remove` scheitert (409-Race zweier Admins, 503 `uncertain`), und das anschließende `loadUser(target)` wirft. Ergebnis wie bei a.
- Szenario c (vorübergehend): Ein `GET /v1/admin/users` während eines laufenden Entfernens (zwischen `states.delete` und `registry.remove`) ergibt 400.
- Fix:
  - (1) `GET /v1/admin/users` robust machen: `const state = states.get(user.username); const usage = state?.store.usage() ?? { objects: 0, bytes: 0 }; devices: state ? state.roster.list().filter(…).length : 0`.
  - (2) In `adminAction` `store.close()` und `rename` in ein `try` legen, das bei einem Fehler `states.set(username, await loadUser(target))` wiederherstellt und den Fehler weiterwirft.
  - (3) Wirft `loadUser` in einem Wiederherstellungspfad, dann `console.error(\`Could not reload user directory ${target.namespace}; restart the server\`)` ausgeben und den ursprünglichen Fehler werfen (kein TypeError).
- Test (`users.test.mjs`, linuxIt):
  - Registry mit `fault`, die bei `beforeUsersRename` einmal wirft.
  - `remove` ergibt 503 oder 500. Danach ist das Verzeichnis wieder da, `GET /v1/admin/users` antwortet 200 mit beiden Benutzern, und die Sitzung des Ziels lässt sich neu öffnen.

### Minor

**M-1: Zwei scrypt gleichzeitig möglich (B5: „ein scrypt gleichzeitig serverweit“)**
- Ort: `server.mjs:281-282` (`createBusy`) neben `user-registry.mjs:203` (`scryptBusy`)
- Szenario: Eine Passwortanmeldung und `POST /v1/users` rechnen parallel. Das sind 2 × 128 MiB in einem Container mit `mem_limit: 512m`. Es kommt nicht zum OOM, weicht aber vom Vertrag ab.
- Fix:
  - Die Registry bekommt `hashPassword(username, password): Promise<{algorithm,salt,hash}>` unter demselben `scryptBusy`-Flag (429, `retryAfter` 1).
  - `server.mjs` nutzt sie statt `createAccount` und `createBusy`.
  - Test in `user-registry.test.mjs`: Während `verifyPassword` mit langsamem `derive` hängt, ergibt `hashPassword` 429.

**M-2: Admin-Mutationen prüfen den Akteur nicht im Schreib-Takt**
- Ort: `user-registry.mjs:262-277`, `:292-297`
- Szenario: Admin B schickt `enable` für sich selbst, während A ihn sperrt. Die Rollenprüfung (`server.mjs:391`) läuft vor der seriellen `mutate`, und B ist danach wieder entsperrt. Ein gerade gesperrter Admin kann außerdem noch Links widerrufen.
- Fix:
  - In `setDisabled`, `remove` und `revokeTeamLink` innerhalb von `mutate` prüfen: `const a = next.users.find(u => u.username === actor); check(a && a.role === 'admin' && a.disabledAt === null, 403)`.
  - `check(username !== actor, 409)` gilt auch für `enable`.
  - `revokeTeamLink(actor, id)` bekommt den Akteur, `server.mjs:400` reicht ihn durch.
  - Tests in `user-registry.test.mjs`.

**M-3: Ein unsicherer Commit löscht das Verzeichnis, das `users.json` schon referenziert**
- Ort: `server.mjs:296-300` mit `user-registry.mjs:115-117`
- Szenario:
  1. `rename(users-tmp → users.json)` gelingt, das fsync des Verzeichnisses wirft.
  2. Die Registry wird `uncertain`, der RAM-Stand ohne den neuen Benutzer bleibt, und der `catch` löscht `users/<ns>/` samt Roster.
  3. Nach dem Neustart existiert das Konto (Setup-Code verbraucht), aber ohne Gerät und mit leerem Verzeichnis.
- Mit dem Passwort ist das rettbar, aber unnötig.
- Fix: Im `catch` vor dem Löschen `registry.assertHealthy()` prüfen. Ist die Registry unsicher, das Verzeichnis behalten und `console.error('Keeping a user directory after an uncertain commit; restart the server')` ausgeben.
- Test: `fault('afterUsersRename')` wirft. Das Verzeichnis bleibt, und nach dem Neustart lädt der Benutzer mit seinem Gerät.

**M-4: `#admin` im Koordinator überlebt eine fehlgeschlagene Sitzung**
- Ort: `src/main/sync-prototype/coordinator.ts:281-282`
- Szenario: Ein Admin wird gesperrt oder entfernt. Der automatische Lauf endet mit `accountDisabled` bzw. `authentication`, `#admin` bleibt aber `true`, und der Tab „Team“ bleibt sichtbar (er zeigt dann nur „failed“).
- Fix: `if (!opened.ok) { if (opened.code === 'accountDisabled' || opened.code === 'authentication') this.#admin = false; return failureOutcome(opened.code); }`. Dazu ein Test in `coordinator.test.ts`.

**M-5: Join-Token wird länger als nötig gehalten**
- Ort: `lab-host.ts:220` (Connect ok), `signIn`/`signInWithInvite` (Erfolg)
- Szenario: Der Nutzer fügt einen Link ein, wählt dann aber „Mit Benutzername und Passwort“ oder verbindet sich mit einem Server ohne `users`. Der 32-Byte-Token bleibt bis `close` im Main.
- Fix:
  - `#wipeJoin` im Connect-Erfolg, wenn `info.users !== true`.
  - `#wipeJoin` nach erfolgreichem `signIn`/`signInWithInvite`, zusammen mit `remembered`.
  - Test: Token nach `signIn` genullt (ein folgender `createAccount` ergibt `invalid` wegen `enrolled`; Spy auf `Buffer.fill` oder Prüfung über `createAccount` ohne Code).

**M-6: Der eingefügte Link bleibt nach dem Anlegen im Eingabe-State des Dialogs**
- Ort: `src/renderer/src/components/SyncLabDialog.tsx:273`
- Szenario: Nach dem Erfolg steht `serverUrl` weiter auf `shellherd://join?…&code=…` bis zum Schließen. Der Link wird für den Neuaufbau nach „Zertifikat vertrauen“ gebraucht, nach dem Erfolg nicht mehr.
- Fix: Im Erfolgs-Callback von `submitCreate` zusätzlich `if (link) setServerUrl(\`${link.server}/\`)` aufrufen.

**M-7: Veraltete Prototyp-Doku**
- Ort: `scripts/sync-prototype/README.md:43`
- Problem: Der Text beschreibt weiter die „interaktive Einrichtung“, die eine neue `server.json` mit `passwordPolicy` und `account` anlegt. `account-init.mjs` macht heute nur noch den Passwortwechsel (`--password <tmpfile> <user>`, schreibt `{ account }`).
- Fix: Den Absatz auf `rotate-password` und `--password` umschreiben. Die scrypt-Parameter bleiben.

**M-8: Falscher Plural „1 Beitritte“**
- Ort: `src/shared/locales/de-DE/app.json:377`, `en-US/app.json:377`. Der Screenshot `team-users.png` zeigt „· 1 Beitritte“.
- Fix (Ruling R-REV-1, Abweichung vom wörtlichen Text §5.10c):
  - `linkUses` wird zu `linkUses_one` „Gültig bis {{date}} · {{count}} Beitritt“ / „Valid until {{date}} · {{count}} join“ und `linkUses_other` „Gültig bis {{date}} · {{count}} Beitritte“ / „Valid until {{date}} · {{count}} joins“.
  - `TeamSettings.tsx` ruft `t('app:settings.team.linkUses', { date, count: link.joined.length })` auf.
  - `linkUsesMax` bleibt („1 von 5 Beitritten“ ist korrekt).

**M-9: Die Startwarnung empfiehlt `lock-enrollment` gegen den Mehrbenutzer-Ablauf**
- Ort: `server/main.mjs:194`
- Problem: Jeder Mehrbenutzer-Server mit Geräten warnt bei jedem Start. Die Passwortform ist aber der vorgesehene Weg, ein zweites eigenes Gerät anzumelden (`suggestedPasswordHint`).
- Status: Spec §5.2 schreibt „unverändert“ vor. **ACCEPTED** für diesen Branch, als Folge-Ticket notiert (Text auf „…if every account uses enrollment codes“ ändern oder die Warnung im Mehrbenutzer-Modus weglassen).

**M-10: Abnahme der Link-Seite (B) nicht belegt**
- Ort: `.claude/skills/run-app/team-scene.mjs:248-251`
- Problem:
  - `D:\claude-tmp\shellherd-run-b\shots\` ist leer: Das Verzeichnis wurde um 09:07 nach dem Lauf neu angelegt. Es gibt deshalb keine Screenshots von `team-link-cert` („Der Fingerabdruck stimmt mit dem Einladungslink überein“) und `team-join`.
  - `team-failed-a.png` (09:05:00, `certificateChanged`) stammt von einem früheren, gescheiterten Lauf (Pin-Rest, siehe Kopf der Szene).
  - `team-scene` ist nicht Teil von `ci-sync-scene.mjs`.
- Die A-Seite (`team-create`, `team-tab`, `team-link`, `team-users`, `team-remove`) habe ich angesehen: tokenkonform, keine harten Werte, keine Bewegung, Texte gemäß §5.10.
- Fix (Orchestrator, kein Umsetzer): Szene nach der Fix-Welle mit frischem B-Verzeichnis erneut laufen lassen, `team-link-cert.png` und `team-join.png` ansehen und den Pfad im Bericht nennen. Die CI-Einbindung bleibt Folge-Ticket.

### Minors der Umsetzer (Ledger), bewertet
- T2 `SyncLabState.server.users` als `boolean` statt `true`: **ACCEPTED** (B3-kompatibel, die Probe liefert `false`).
- T5 Konstruktorfeld `createAccount` → `accountFactory`: **ACCEPTED** (Namenskonflikt mit der Methode).
- T5 `adminUser.username` mit der alten Namensregel: **ACCEPTED**. Migrierte Namen müssen adressierbar bleiben, der Server lehnt `.`/`..` ab (`server.mjs:402`), und der Name steht im signierten Body (B7).
- T4 „K7 nur in T1-Tests“: erledigt, `users.test.mjs:286` deckt K7 auf Server-Ebene ab.

---

## 3. Zusammenspiel und Spec-Abdeckung

- **B1–B8:** umgesetzt. B8 (Gate nach Welle 2) ist laut Ledger erfüllt (PR #75). Das Gate nach Welle 3 und der Release-Dry-Run stehen noch aus (E12).
- **K1–K16:** umgesetzt.
  - K12: `lab-ipc.ts` gibt `role` an `manualSynced` weiter.
  - K13: `openInDialog` schließt zuerst die eigene Verbindung.
  - K14: `compact` in der Registry.
  - K15: `nginx.example.conf` ohne `http2`, `brotli` als Kommentar, `2m`.
- **Vertrag §5.4–§5.8:**
  - Schnittstellen wie spezifiziert.
  - Abweichung: Die Registry hat zusätzlich `serializeUsers`, `parseUsers`, `filePersist` und `memoryPersist` als Exporte (harmlos).
  - Fehlerzuordnung im Host wie §5.8.
- **§5.9 UI:** Team-Tab nur bei `beta && available && server && admin`. Die eigene Zeile hat keine Knöpfe, Entfernen läuft über `ConfirmDialog`. Der Link wird einmal angezeigt und verschwindet beim Unmount. Das vorgeschlagene Passwort hat 24 Zeichen und wird nur bei Erfolg geleert.
- **Design/i18n:** Neue Klassen in `settings-ui.css` nur mit Tokens. `1px solid` und `font-weight: 600` folgen dem bestehenden Muster der Datei. Keine Literale, `design-tokens.test.ts` und `i18n-catalog.test.ts` grün.
- **Version:** 0.41.0 statt 0.38.0 (Spec-Stand vor dem Rebase): **ACCEPTED**.

---

## 4. Fix-Welle (eine Welle, 2 Umsetzer, Dateien exklusiv)

| Umsetzer | Befunde | Dateien (exklusiv) |
| --- | --- | --- |
| **F1 Server** | I-2, M-1, M-2, M-3, M-7 | `scripts/sync-prototype/server.mjs`, `scripts/sync-prototype/user-registry.mjs`, `scripts/sync-prototype/user-registry.test.mjs`, `scripts/sync-prototype/users.test.mjs`, `scripts/sync-prototype/README.md` |
| **F2 App** | I-1, M-4, M-5, M-6, M-8 | `src/main/sync-prototype/lab-host.ts`, `src/main/sync-prototype/lab-host.test.ts`, `src/main/sync-prototype/coordinator.ts`, `src/main/sync-prototype/coordinator.test.ts`, `src/renderer/src/components/SyncLabDialog.tsx`, `src/renderer/src/components/TeamSettings.tsx`, `src/renderer/src/components/TeamSettings.test.ts`, `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` |
| Orchestrator | M-10 | Szene erneut ausführen, Screenshots ansehen, CI und Release-Dry-Run abwarten |

Regeln:
- Kein Umsetzer berührt die Dateien des anderen. M-9 bleibt offen (ACCEPTED).
- Danach müssen `npm run typecheck`, `npx vitest run` und Linux-CI (`check (ubuntu-latest)`) grün sein. Die F1-Tests in `users.test.mjs` laufen nur dort.
- F1 `hashPassword` (M-1) erweitert das Registry-Interface aus §5.4 um eine Methode. `memoryRegistry` erbt sie über `buildRegistry`, deshalb gibt es keinen Vertragsbruch für `accountAuth`.

## 5. Rulings dieses Reviews
- **R-REV-1:** `settings.team.linkUses` bekommt Pluralformen (M-8). Abweichung vom wörtlichen Text in §5.10c, weil „1 Beitritte“ falsch ist.
- **R-REV-2:** Der Join-Token wird erst verworfen, wenn das Konto lokal gemerkt ist (I-1). Das präzisiert „nach erfolgreichem `createAccount`“ aus §5.8 als „nach erfolgreicher Host-Aktion bis `rememberEnrollment`“.
- **R-REV-3:** M-9 (Startwarnung) wird in diesem Branch nicht geändert, weil §5.2 bindend ist. Es gibt ein Folge-Ticket.

---

## Nachprüfung

Stand 2026-12-16 · geprüft: `git diff 7eab70d HEAD` (`666cabb` F1 Server, `4b7adf9` F2 App, 13 Dateien) · Prüf-Agent.

**Urteil: not ready.** Linux-CI auf HEAD `4b7adf9` ist rot (N-1, Folge von M-1). Sonst: 11 ADDRESSED, 1 ACCEPTED (M-9), 2 neue Befunde (1 Important, 1 Minor).

Lokal nachgeprüft: `npx vitest run` auf `lab-host.test.ts`, `coordinator.test.ts`, `user-registry.test.mjs`, `src/shared/locales`, `TeamSettings.test.ts`: 5 Dateien, 288 bestanden, 4 übersprungen. CI PR #75, Lauf `49754896634` (HeadSha `4b7adf9`): `check (windows-latest)` pass, `check (ubuntu-latest)` **fail** (1 von 4846, `users.test.mjs:172`).

### Befunde

| Befund | Status | Beleg |
| --- | --- | --- |
| I-1 | ADDRESSED | `lab-host.ts:351`: `#wipeJoin` steht jetzt nach `rememberEnrollment`. Der frühe Aufruf nach `account.createAccount` ist weg. Der Test `lab-host.test.ts:1109` deckt den Ablauf ab: 503 bei `openSession` ergibt `connection`, der Token bleibt, der zweite Aufruf ohne Code sendet `kind: 'team'` mit demselben Secret und gelingt, danach ist der Token genullt. |
| I-2 | ADDRESSED (Rest: N-2) | `server.mjs:397`: `state?.…`, Fallback `{objects:0, bytes:0}` und `devices: 0`. `server.mjs:502-508`: `close`+`rename` liegen im `try` und werden über `restore()` wiederhergestellt. Scheitert `registry.remove`, wird zurückbenannt und neu geladen. Wirft `loadUser`, wird der Fehler geloggt und der ursprüngliche Fehler gewinnt. Der Test `users.test.mjs:275` (`beforeUsersRename`) prüft Verzeichnis, Admin-Liste und Sitzung. Er läuft nur unter Linux und war im CI-Lauf grün (nur Z. 172 rot). |
| M-1 | ADDRESSED (Folgefehler: N-1) | `user-registry.mjs:264-271`: `hashPassword` läuft unter `scryptBusy` und nullt den Hash im `finally`. `server.mjs:281` nutzt die Methode, `createBusy` und der `createAccount`-Import sind entfernt. Der Test liegt in `user-registry.test.mjs:201`. |
| M-2 | ADDRESSED | `user-registry.mjs:168` `checkActor` (403) wird in `setDisabled`, `remove` und `revokeTeamLink` innerhalb von `mutate` aufgerufen. `check(username !== actor, 409)` gilt jetzt auch für `enable`. `server.mjs:405` reicht `actor` durch. Der Test (Warteschlange und Akteur `ghost`) liegt in `user-registry.test.mjs:227`. |
| M-3 | ADDRESSED | `server.mjs:298-304`: Bei unsicherer Registry bleibt das Verzeichnis, und die vorgegebene Meldung wird geloggt. Der Test `users.test.mjs:263` prüft Verzeichnis, Neustart und Sitzung. |
| M-4 | ADDRESSED | `coordinator.ts:281-284`. Der Test für beide Codes liegt in `coordinator.test.ts:586`. |
| M-5 | ADDRESSED | Die Token-Löschung steht an drei Stellen: `lab-host.ts:220` (Server ohne `users`), `:272` (`signIn`) und `:309` (`signInWithInvite`), jeweils nach `remembered`. Getestet in `lab-host.test.ts:1125`. |
| M-6 | ADDRESSED | `SyncLabDialog.tsx:273`: `setServerUrl(`${link.server}/`)` im Erfolgs-Callback. `link` stammt aus dem Render-Abschluss (`:203`). Kein Effekt hängt an `serverUrl`, und `nextAutoStep` sieht weiter `hasUrl: true`. |
| M-7 | ADDRESSED | `scripts/sync-prototype/README.md:36-42`: Der Absatz beschreibt jetzt `rotate-password`/`--password`, die Zeile `account-init` vor dem Serverstart ist entfernt. Die scrypt-Parameter sind geblieben. |
| M-8 | ADDRESSED | `linkUses_one`/`_other` stehen in beiden Locales, `TeamSettings.tsx:129` übergibt `count`, `linkUsesMax` ist unverändert. Die Katalogtests sind grün. Der Screenshot `team-users.png` zeigt „Gültig bis 23.12.26, 09:40 · 1 Beitritt“. |
| M-9 | ACCEPTED | R-REV-3, unverändert. |
| M-10 | ADDRESSED | Angesehen: `D:\claude-tmp\shellherd-run-b\shots\team-link-cert.png` zeigt den Hinweis „Der Fingerabdruck stimmt mit dem Einladungslink überein.“. Der Haken ist gesetzt, „Zertifikat vertrauen“ muss trotzdem geklickt werden. `team-join.png` zeigt „Einladungslink erkannt: Zugang auf 127.0.0.1 anlegen.“, ohne Einrichtungscode-Feld, mit 24-Zeichen-Vorschlag. A: `team-users.png` zeigt die Sperre, den eigenen Eintrag ohne Knöpfe und die Tokenoptik. Hinweis: `D:\claude-tmp\shellherd-run\shots\team-failed-a.png` (09:39, „Sync: offline – lokale Kopie“) ist das Fehlerbild eines gescheiterten Laufs kurz vor dem grünen Lauf (09:40). Der Fehlerzweig in `team-scene.mjs:356` erzeugt es, und das A-Verzeichnis war nicht frisch. Für den Bericht als Altlast kennzeichnen oder löschen, kein Befund. |

### Seiteneffekte von F1 (403 statt 409, `revokeTeamLink(actor, id)`)

- Der Server prüft die Admin-Rolle schon in `server.mjs:396` (403). Die neue 403 aus `checkActor` tritt deshalb nur im Wettlauf auf (Akteur gerade gesperrt oder herabgestuft) oder wenn ein Admin sich selbst entsperren will (409). Ein gesperrter Akteur scheitert vorher schon bei `authorize` mit 401.
- App-Zuordnung `lab-host.ts:409-411`:
  - 403 → `admin` „Diese Aktion ist nur für Admins.“ Das passt für einen Akteur, der seine Rechte gerade verloren hat.
  - 409 → `lastAdmin` „Der letzte Admin und der eigene Zugang können nicht gesperrt oder entfernt werden.“ Das deckt die eigene Zeile ab, und die UI zeigt dort ohnehin keine Knöpfe.
  - 404 → `invalid` bleibt für einen unbekannten Ziel-Benutzer bzw. Link.
- Fazit: keine Textlücke und kein neuer Fehlercode nötig. `revokeTeamLink` hat außerhalb von `server.mjs:405` und den Tests keine weiteren Aufrufer, alle sind angepasst.

### Neue Befunde (nur im Fix-Diff)

**N-1 (Important): Linux-CI rot. Der B2-Wettlauf in `users.test.mjs:171-172` verliert gegen den gemeinsamen scrypt-Flag aus M-1**
- Ort: `scripts/sync-prototype/users.test.mjs:171-172`. Ursache: `user-registry.mjs:205` (`verifyPassword`) und `:267` (`hashPassword`) teilen sich `scryptBusy`, `server.mjs:281`.
- Befund aus dem CI-Log:
  - Gemeldet wird `users.test.mjs:172:160`, also die **zweite** Erwartung der Zeile (Verlierer 412/409, erhalten 0). Die erste (genau ein 201) ist bestanden. Die Annahme „0× 201“ stimmt also nicht.
  - Ablauf: `createRaw` und `passwordRaw` für dasselbe Gerät laufen parallel. Wer zuerst scrypt startet, gewinnt mit 201, der andere bekommt vor jeder Gerätprüfung 429 (`retryAfter` 1) statt 409/412.
- Einordnung: **kein Produktfehler, nur die Testerwartung.**
  - 0 Gewinner sind nicht möglich: Das Flag wird synchron gesetzt (vor dem ersten `await`), und der Halter läuft immer bis 201 oder bis zu einem fachlichen Fehler durch.
  - Beide 429 ginge nur mit einem dritten gleichzeitigen scrypt, und den gibt es im Test nicht.
  - 429 für den zweiten parallelen scrypt verlangt B5 ausdrücklich. Eine echte zweite Geräte-Belegung entsteht nicht.
  - Die Wettlauf-Garantie B2 (`enrollChain`) bleibt durch den Code-Wettlauf direkt davor (`:161-165`) abgedeckt.
- Fix (nur Test, F1-Datei), in `users.test.mjs:171-172` den Verlierer nach 429 einmal wiederholen und dann B2 prüfen:
  ```js
  const second = createDeviceIdentity();
  const attempts = [() => createRaw(ctx, second, { secret: link.secret, username: 'frank' }), () => passwordRaw(ctx, second, 'bob')];
  // Only one scrypt runs at a time (B5): the loser may get 429 first; after the winner is done it must hit B2.
  const mixed = await Promise.all((await Promise.all(attempts.map(run => run()))).map((r, i) => r.status === 429 ? attempts[i]() : r));
  expect(mixed.map(r => r.status).filter(code => code === 201)).toHaveLength(1); expect(mixed.map(r => r.status).filter(code => code === 412 || code === 409)).toHaveLength(1);
  ```
  - Die Wiederholung ist sicher. Die 429 aus dem scrypt-Flag zählt nicht in den Passwort-Backoff (`user-registry.mjs:205` liegt vor `failSource`). Beim Wiederholen ist das Flag frei, weil `Promise.all` den Gewinner abgewartet hat.
  - Abnahme: `check (ubuntu-latest)` grün auf dem Fix-Commit.

**N-2 (Minor): Doppelfehler beim Entfernen kann die Daten eines weiterhin registrierten Benutzers beim nächsten Start löschen**
- Ort: `scripts/sync-prototype/server.mjs:507` (catch nach `registry.remove`) mit `:87` (Startbereinigung `*.removed-*`)
- Szenario:
  1. `registry.remove` scheitert (409-Race, 503), und das Zurückbenennen scheitert ebenfalls.
  2. Der Kommentar sagt „the directory stays under its removed name“, aber `restore()` ruft `loadUser(target)` auf. `createObjectStore` legt dabei per `mkdir` (`object-store.mjs:16`) ein **leeres** Verzeichnis unter dem alten Namen an. Der Benutzer bleibt registriert und sieht ab sofort ein leeres Konto ohne Geräte.
  3. Beim nächsten Start löscht `:87` das `.removed-…`-Verzeichnis mit den echten Daten.
- Vor dem Fix führte derselbe Doppelfehler beim Neustart zum gleichen Ergebnis. Der Fehler ist also nicht neu, der Fix macht ihn aber sofort wirksam und verschleiert ihn durch den Kommentar.
- Fix-Richtung: Scheitert das Zurückbenennen, `restore()` **nicht** aufrufen. Stattdessen `console.error(`Could not restore ${removed} for a registered user; move it back to ${state.directory} and restart the server`)` ausgeben und den ursprünglichen Fehler werfen. Die Admin-Liste bleibt dank des `state?.`-Fallbacks benutzbar. Optional in `:87` nur `.removed-*`-Verzeichnisse löschen, deren Präfix keiner registrierten `namespace` gehört (sonst behalten und melden).
- Test (linuxIt): `beforeUsersRename` wirft, und `rename` zurück scheitert, z. B. weil der Test vorher ein Verzeichnis am Zielpfad anlegt. Erwartung: Es gibt kein leeres Ersatzverzeichnis, und `.removed-*` überlebt einen Neustart.

### Nächste Schritte
- **Pflicht:** N-1 beheben (F1, nur `users.test.mjs`) und Linux-CI grün abwarten.
- **Empfohlen:** N-2 in derselben Welle (F1, `server.mjs`), sonst als Folge-Ticket.
- Danach bleiben laut §3 Release-Dry-Run und Gate nach Welle 3 (E12).
