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
