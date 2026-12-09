# Validierung: Vault-Sync mit eigenem Server als Beta

Stand 2026-12-08 · Branch `claude/feature/server-sync-beta` (Basis `45ee959`) · Prüfer: Opus (Stufe 3)
Geprüft gegen: `docs/superpowers/specs/2026-12-08-server-sync-beta-design.md` (im Folgenden „Spec“) und den Code auf `45ee959`.

**Urteil: ready after corrections** · 8 Blocker (alle mit Fix) · 35 Korrekturen (27 Important, 8 Minor) · 12 Entscheidungen · 3 Umsetzungswellen (Welle 0 bis 2) mit 8 Tasks und 1 Prüfschritt

> **Vermerk (2026-12-09, Branch `claude/fix/sync-keep-sessions`):** R-SB-11 (Automatik übernimmt nichts) und R-SB-14 sind durch R-KS-1 bis R-KS-8 in `2026-12-09-sync-keep-sessions-design.md` und `…-validation.md` ersetzt. Seit 0.38.0 übernehmen automatische Läufe eingehende Änderungen, ohne Sitzungen zu schließen. B2 und R-SB-13 gelten weiter.

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo Spec und Anhang sich widersprechen, gilt der Anhang. Neue Ruling: **R-SB-11** (E1). R-SB-4, R-SB-5 und R-SB-7 werden durch E1, E5 und E3 präzisiert.

Lokale Grenzen: Windows, kein Docker, `gh` ist vorhanden (die Zeile „kein `gh`“ in Spec Z. 25 ist falsch, K22). `npm run typecheck` ist auf `45ee959` grün (lokal geprüft). Lokal **nicht** lauffähig: `scripts/server-installer.test.mjs` (Linux-only, `describe.runIf`), `sync-scene.mjs` und `ci-sync-scene.mjs` (der Prototyp-Server verlangt ein 0700-Verzeichnis), jeder Container- und Caddy-Lauf. Diese Zusagen gelten erst mit grünem Linux-CI (R-SB-10). Lokal belegbar sind Typecheck, Vitest (ab T1 auch die Sync-Tests unter Windows) und die neue Windows-fähige Szene `sync-beta-scene.mjs` (T6) für alle vier Screenshots.

---

## 1. Blocker (mit Fix)

**B1 – Auto-Sync schreibt den Vault, während der Renderer eine alte Kopie hält (Datenverlust).**
Der Renderer speichert immer den **ganzen** Vault aus seinem Zustand (`vault/ipc.ts` `saveCurrentVault` → `session.save(request.vault)`, `session.ts:129-166`), ohne Basisrevision. Das Hauptfenster übernimmt einen neuen Vault nur über den Dialog-Rücklauf (`App.tsx:902` → `openFresh`). Committet ein automatischer Lauf Serveränderungen (`vault-sync.ts:433-436` `lease.commit`), hält der Renderer weiter den alten Stand. Sein nächstes Speichern überschreibt die übernommenen Änderungen. Der darauffolgende Auto-Lauf sieht das als lokale Änderung gegenüber der Projektion und **verteilt den Rückschritt an alle Geräte**. Zusätzlich ruft der Spec-Pfad „`vaultChanged` → `onSynced`“ `syncVaultChanged` (`index.ts:428-435`) auf. Das schließt ohne Klick alle SSH-, RDP- und SFTP-Sitzungen und alle Nebenfenster. Und solange `syncing` gesetzt ist, scheitert ein normales Speichern des Nutzers mit `changed` (`session.ts:131`).
*Fix (E1, R-SB-11):* Automatische Läufe schreiben **nie** in die lokale Vault-Datei. Sie übertragen lokale Änderungen, gleichen ab und melden eingehende Änderungen als Phase `incoming`. Übernommen wird nur per Klick (Chip oder „Jetzt synchronisieren“) über den bestehenden Dialogpfad mit `openFresh`. Technisch: `SyncOptions.automatic` (Vertrag §4.4). Vor dem Commit (`vault-sync.ts:433`) gilt: Ist `automatic` gesetzt und `!samePortable(next, lease.snapshot.vault)`, endet der Lauf ohne `state.pending`, ohne `lease.commit`, ohne `finishSynced` und ohne Kompaktierung mit `{ ...outcome('synced', graph, 0, false, materialized.needsApproval.length), incoming: true }`. Der gespeicherte Zustand entspricht dann einem Absturz vor Z. 434, den der Code ohnehin tolerieren muss. Der Koordinator ruft `onSynced` nie auf. Weil Auto-Läufe nie committen, setzen sie `syncing` nie, und das Speichern des Nutzers wird nie blockiert.

**B2 – Auto-Sync kann einen Wiederherstellungscode erzeugen, den niemand sieht.**
`synchronizeVault` erzeugt in zwei Zweigen ohne Code-Eingabe einen neuen Wiederherstellungscode: wenn `.sync-state` fehlt und das Konto leer ist (`vault-sync.ts:304-313`), und bei einem offenen Keybox-Marker (`:346-358`). `settle()` löscht den Marker, sobald das Ergebnis zurückkommt (`:374`). Ein automatischer Lauf würfe den Code weg, und der Marker wäre trotzdem gelöscht. Auslöser sind realistisch: `.sync-state` gelöscht oder aus einer Sicherung zurückgespielt, Server neu aufgesetzt, Absturz nach einem Bootstrap.
*Fix:* Mit `automatic` wirft `synchronizeVault` `new SyncFailure('interactive')` (neuer Code in `sync-core.ts`), und zwar **vor jedem Schreiben**: im `!stateIn`-Zweig, wenn `secret === undefined` ist (vor `checkpoint.write`), und im `stateIn.keybox`-Zweig (vor `remote.remove(old)`). Der Host bildet das auf `syncInteractive` ab, der Koordinator auf `attention`. Als zweite Sicherung prüft der Host: Trägt eine automatische Antwort trotzdem `recoveryCode`, wird das als Programmierfehler-Test abgedeckt (§6, T1/T2).

**B3 – Mit Beta aus ist der Sync-IPC im Release offen.**
Laut Spec wird `registerSyncLabIpc` „immer verdrahtet“, und `SyncLabHost.enabled` ist dann im Release `true`. Den Beta-Schalter beachtet nur der Renderer (`beta && available`). Ein manipulierter oder fehlerhafter Renderer könnte mit Beta aus Server verbinden, Geräte einschreiben und Zertifikate pinnen. Das widerspricht „Standard aus“ (R-SB-1) und dem Grundsatz, dass der Main nichts dem Renderer glaubt.
*Fix:* `registerSyncLabIpc` bekommt die Pflichtoption `isEnabled: () => boolean`. Bei `false` antwortet der Handler auf **jede** Art außer `close` mit `{ ok: false, code: 'unavailable' }`, ohne den Host aufzurufen. `close` bleibt erlaubt (Aufräumen). Schaltet der Nutzer die Beta aus, folgen `host.reset()`, das Verwerfen einer gemerkten Zertifikatsablehnung und `coordinator.setBeta(false)`. `smoke-linux.mjs` belegt im gepackten Build: `syncStatus().beta === false`, und `syncLabAction({ kind: 'status', … })` liefert `unavailable` (T6).

**B4 – Der Zertifikats-Cache des Network Service hebelt den Ablauf „ablehnen → bestätigen → neu verbinden“ aus.**
`electron.d.ts:13424`: „The result of this procedure is cached by the network service.“ Folgen: (a) Ein zweiter Verbindungsversuch mit demselben Zertifikat bekommt die gecachte Ablehnung, **ohne** dass die Proc läuft. `lastRejected` wird dann nicht neu gesetzt, und der Dialog zeigt nur `connection` statt des Zertifikatsschritts (zum Beispiel nach Abbrechen und erneutem Öffnen oder nach einem Auto-Lauf). (b) Nach dem Pinnen liefert der Cache weiter `-2`, und das Vertrauen wirkt nicht. (c) Offene oder wiederverwendete Verbindungen (Keep-Alive, HTTP/2) überleben einen Pin-Wechsel ohne neue Prüfung.
*Fix:* `TransportTrust.beginAttempt()` (Vertrag §4.3) ruft `ses.setCertificateVerifyProc(proc)` mit derselben Proc erneut auf, `await ses.closeAllConnections()` und gibt `Date.now()` zurück. Electron leert beim Setzen der Proc den Verifier-Cache (`OnCertDBChanged`). `SyncLabHost.connect` ruft `beginAttempt()` vor der Probe auf. Eine Ablehnung zählt nur, wenn sie für den Hostnamen der Ziel-URL **ab diesem Zeitpunkt** aufgezeichnet wurde. `pin()` schreibt die Datei, aktualisiert den Speicher und macht danach dasselbe wie `beginAttempt()`. Unit-Test mit einer Fake-Session prüft Reihenfolge und Aufrufe. Den echten Beweis liefert der HTTPS-Schritt in `ci-sync-scene.mjs` (T6): Ablehnung, Zertifikatsschritt, Bestätigen, erfolgreiches Verbinden, Schließen und erneutes Öffnen ohne Rückfrage.

**B5 – Caddy kürzt die Laufzeit des internen Leaf-Zertifikats auf die des Intermediate (Standard 7 Tage).**
Der interne Issuer von Caddy begrenzt die Laufzeit des Leaf auf das `NotAfter` des ausstellenden Zertifikats. Er warnt dabei nur im Log. Das Standard-Intermediate lebt 7 Tage. `lifetime 26280h` ergäbe also ein Leaf von höchstens 7 Tagen, das nach etwa 5 Tagen erneuert wird. Damit erschiene praktisch jede Woche `certificateChanged`, und die Nutzer lernten, die Warnung wegzuklicken. Das untergräbt R-SB-3. `caddy validate` stellt keine Zertifikate aus und kann den Fehler deshalb **nicht** finden. Der Spec-Rückfall („benannter Fehler, wenn validate scheitert“) greift ins Leere.
*Fix (E3):* `tls { issuer internal { lifetime 26280h sign_with_root } }` (wörtlich in §4.9). Die Wurzel lebt 10 Jahre, also wird nichts gekürzt. Pflicht ist ein echter HTTPS-Lauf im internen Modus in `scripts/check-server-installer.mjs` (K17). Er prüft `validTo − validFrom ≥ 26000 h` am tatsächlich ausgelieferten Leaf und den Abgleich mit dem gedruckten Fingerabdruck. Ist die Laufzeit kürzer, schlägt CI fehl. Der Installer prüft dasselbe nach der Sonde und bricht sonst mit `Das interne Zertifikat hat eine zu kurze Laufzeit; bitte einen DNS-Namen mit Let's Encrypt nutzen.` ab.

**B6 – Der Fingerabdruck-Befehl liest das falsche Volume.**
`docker compose run … -v caddy-data:/caddy:ro` (Spec §3.1) verweist auf ein Volume namens `caddy-data`. Das Projektvolume heißt aber `<projekt>_caddy-data`, und der Projektname hängt von `--dir` ab. Ob Compose den Kurznamen bei `run -v` auf das Projektvolume abbildet, ist nicht belegt. Im schlechtesten Fall entsteht ein leeres globales Volume, und der Befehl findet keine Datei.
*Fix:* Das Zertifikat liest der laufende Caddy-Container selbst. Node im Server-Image berechnet den Fingerabdruck über die Standardeingabe (wörtlich in §4.9, Abschnitt „Fingerabdruck“). Ergebnis gegen `^[0-9A-F]{2}(:[0-9A-F]{2}){31}$` prüfen, sonst Abbruch.

**B7 – Die feste Caddy-Adresse 172.31.87.2 kann mit einer dynamischen Adresse kollidieren.**
Docker vergibt dynamische Adressen ab der kleinsten freien. Der `server` (ohne feste Adresse) oder ein `compose run`-Container kann `.2` belegen, bevor `caddy` startet. Dann scheitert `up` mit „Address already in use“, und nach einem Neustart des Hosts ist das Verhalten vom Zufall abhängig.
*Fix:* Auch `server` bekommt eine feste Adresse (`ipv4_address: 172.31.87.3`). IPAM bleibt wörtlich wie im Proxy-Modus (`subnet`/`gateway`, kein `ip_range`), damit sich die Netzkonfiguration beim Moduswechsel nicht ändert. Die Installerschritte laufen nacheinander, also nutzen `run`-Container nur Adressen ab `.4` oder eine gerade frei gewordene. Compose wörtlich in §4.9.

**B8 – Die Wellen aus R6 lassen Typecheck und Katalogtest nach Welle 1 rot.**
(a) T2 erweitert `SyncLabErrorCode` (Welle 1). `SyncLabDialog.tsx:213-222` hat aber `satisfies Record<SyncLabErrorCode, string>`, und die Datei gehört T5 (Welle 2). (b) T2 ändert die Signatur von `registerSyncLabIpc`, der Aufrufer `labs.ts:15` gehört T6 (Welle 2). (c) `i18n-catalog.test.ts` (d) lehnt Keys ab, die im Code nicht vorkommen. Locale-Keys „vorab“ anzulegen geht also nicht. (d) `ipc.ts`/`preload` (T3) und `sync-lab.ts` (T2) sind gemeinsamer Vertrag aller Wellen.
*Fix:* Neue **Welle 0 mit Task T0 „Vertrag“** (allein, klein). T0 besitzt die gemeinsamen Typen, IPC-Konstanten, Preload, den Code `interactive` in `sync-core.ts`, die drei neuen Fehlertexte samt Einträgen in der Fehlertabelle von `SyncLabDialog.tsx`. T2 passt in Welle 1 `labs.ts` minimal an (`isEnabled: () => true`, nur Dev-Build, T6 ersetzt das). Neue Locale-Keys legt immer der Task an, der sie im Code verwendet. Wellentabelle §7.

---

## 2. Korrekturen

### Important

**K1 – Zertifikatsfehler sind kein „offline“.** Die Spec bildet `certificate*` im Koordinator auf `offline` ab. Ein geänderter Fingerabdruck kann aber ein MITM sein und darf nicht als „offline – lokale Kopie“ erscheinen. *Fix:* `certificate` und `certificateChanged` → `attention` (rot). Der Koordinator pinnt nie, nur der Dialog nach Klick (Mapping §4.6).

**K2 – Moduswechsel hinterlässt einen verwaisten Caddy oder ein unpassendes Netz.** Nach `https` → `--local`/`--origin` liefe `caddy` als Waise weiter und hielte die Ports 80/443. Nach `--local` → `https` fehlt dem bestehenden Standardnetz das IPAM. *Fix:* Wenn eine Konfiguration existiert und `mode != c_mode`, führt der Installer vor `write_files` `docker compose -f "$dir/compose.yaml" down --remove-orphans </dev/null` aus, mit der **alten** Datei und ohne `-v`, damit die Daten erhalten bleiben. Jedes `up` (in `setup_account` und `start_server`) bekommt zusätzlich `--remove-orphans`. Ausgabe vorher: `Der Betriebsmodus ändert sich; die bisherigen Container werden ersetzt (Daten bleiben erhalten).`

**K3 – Auf Healthy warten ohne `ps --format json`.** Das Format von `docker compose ps --format json` unterscheidet sich zwischen Compose-Versionen (JSON-Zeilen gegenüber Array), und `python3` fehlt bei `--version`/`--image`. Der Healthcheck (`Dockerfile:14`, `--interval=30s`) meldet „healthy“ frühestens nach etwa 30 s. *Fix:* `docker inspect --format '{{.State.Health.Status}}' "$(docker compose -f … ps -q server)"`, bis zu **90 s** in Schritten zu 1 s. Danach folgt die HTTPS-Sonde (bis 120 s bei ACME, 30 s im internen Modus). Die Sonde verlangt wie heute `"rendezvous":true` und `"origin":"https://<host>"` im Körper.

**K4 – Auslöser des Koordinators ohne Doppel-Lauf.** `finishUnlock` ruft `onUnlock` und danach `onVaultChange` auf (`vault/ipc.ts:84-85`). Wer „Speichern“ an `onVaultChange` hängt, löst also beim Entsperren einen zweiten Lauf nach 20 s aus. *Fix:* T6 ergänzt `VaultIpcOptions.onSaved?: () => void`. Aufgerufen wird es nur in `saveCurrentVault` nach `onVaultChange()`. In `index.ts` gilt dann: `onUnlock` → `coordinator.unlocked()`, `onSaved` → `coordinator.saved()`, `onLock` und AutoLock → `coordinator.locked()`, `onSessionChange` → `coordinator.vaultSwitched()`.

**K5 – Der Dialog hat Vorrang vor dem Koordinator, statt bis zu 30 s zu warten.** Ein Auto-Lauf kann wegen der Objekt-Timeouts (bis 21 s je `get`, `account-transport.mjs:96`) deutlich länger als 30 s dauern. *Fix (E6):* `registerSyncLabIpc` bekommt `beforeConnect?: () => Promise<void>`. Vor `host.connect` ruft der Handler es auf. `index.ts` setzt es auf `coordinator.preempt()`: Das bricht einen laufenden Auto-Lauf ab (`host.closeOwner(OWNER_MAIN)`) und wartet auf sein Ende. Danach ist die Phase `idle`. Abbrechen ist sicher, weil Auto-Läufe nie committen (B1) und der Zustand nach jedem `put` persistiert wird (`vault-sync.ts:400`).

**K6 – Die Verknüpfung bindet auch die Vault-ID.** Wird an derselben Stelle eine andere Datei abgelegt, liefe sonst die Automatik für einen fremden Vault an. *Fix:* `SyncVaultLink = { filePath, vaultId, serverUrl }`. Der Koordinator läuft nur, wenn `recentKey(link.filePath) === recentKey(snapshot.filePath)` **und** `link.vaultId === snapshot.vault.id`. Sonst gilt die Phase `local`.

**K7 – Gründe für „Aktion nötig“ sind keine `SyncLabErrorCode`.** `attention('notEnrolled')` passt nicht in den Spec-Typ. *Fix:* `SyncAttentionReason = SyncLabErrorCode | 'notEnrolled' | 'review'` und die Phasen `idle` und `incoming` (Vertrag §4.2, Texte §5).

**K8 – Release-Marker nicht abschwächen.** Die Spec streicht `SHELLHERD_SYNC_LAB` aus beiden Markerlisten. Nach T2 darf die Zeichenkette im Main-Bundle aber gar nicht mehr vorkommen, und der Marker sichert R-SB-1 ab. *Fix:* Nur `SyncLabHost` fällt aus `LAB_MARKERS` (`check-win-package.mjs:11`) und aus der Liste in `smoke-linux.mjs:18`. `SHELLHERD_SYNC_LAB` bleibt verboten. `scripts/check-win-package.test.mjs` passt T6 mit an (in R6 vergessen). `smoke-linux.mjs` erwartet `{ sync: true, remote: false }` und zusätzlich B3.

**K9 – Der Wortlaut aus R-SB-8 fehlt in der Installer-Ausgabe.** Die Beispielausgabe in Spec §3.1 enthält den Satz nicht. *Fix:* In allen drei Modi steht direkt nach der „läuft“-Zeile `Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.`

**K10 – `trustCertificate` ist an Besitzer, Dialog und Bestätigung gebunden.** *Fix:* Der Host merkt sich höchstens **eine** `#pendingCertificate = { owner, clientId, hostname, fingerprint, validTo, previous?, at }`, nur aus einem `connect` mit Zertifikatsablehnung. `trustCertificate` verlangt `confirmed: true` (Literal) und dasselbe `owner` und `clientId`. Der `fingerprint` muss exakt übereinstimmen, und die Ablehnung darf höchstens 10 min alt sein. Sonst kommt `invalid`. Die Ablehnung eines Koordinator-Laufs (`OWNER_MAIN`) ist vom Renderer nie pinnbar. Nach Erfolg wird `#pendingCertificate` gelöscht. `host.reset()` und `closeOwner(owner)` löschen sie ebenfalls.

**K11 – Format und Quelle des Fingerabdrucks.** Electrons `Certificate.fingerprint` ist `sha256/<base64>` und passt nicht zur Installer-Ausgabe. *Fix:* Der Fingerabdruck ist immer `new X509Certificate(request.certificate.data).fingerprint256`: Großbuchstaben-Hex mit Doppelpunkten, 95 Zeichen, gleich `FINGERPRINT_RE`. Electrons `fingerprint` wird nie verwendet. `validTo = request.certificate.validExpiry * 1000`. Der Pin-Schlüssel ist `request.hostname` in Kleinbuchstaben. Das muss `new URL(serverUrl).hostname` entsprechen. Ein Pin gilt also für einen Hostnamen ohne Port (Grenze, K25).

**K12 – Nie ein Sync-Request am Verify-Proc vorbei.** `globalThis.fetch` (undici) und `net.fetch` (Standard-Session) umgehen die Proc. *Fix:* Im Main entstehen `probeSyncServer` und `AccountStore` ausschließlich in `transport.ts`, immer mit `fetch: trust.fetch`. Der Test in `transport.test.ts` prüft, dass jeder Aufruf über die injizierte Funktion läuft (Fake-Fetch zählt Aufrufe). Der Standardwert `globalThis.fetch` in den `.mjs` bleibt nur für Server-Skripte und CI.

**K13 – `ses.fetch` im echten Electron belegen, nicht in Vitest.** Vitest hat keine Electron-Laufzeit. Der „Pflicht-Test gegen lokalen `http.Server`“ der Spec ist dort nicht möglich. *Fix:* `ci-sync-scene.mjs` (T6, Linux-CI) prüft über die echte Session: (a) den kompletten Sync-Ablauf über HTTP-Loopback (POST-Körper kommen beim strengen Server mit `content-length`, ohne `transfer-encoding` und ohne `Origin` an, `server.mjs:170-181`), (b) einen HTTPS-Schritt mit einem zur Laufzeit per `openssl` erzeugten selbstsignierten Zertifikat (B4), (c) einen Server, der auf `/v1/info` mit `302` antwortet. Das muss als `connection` enden. Scheitert (a) oder (c), wechselt T8 **nur** `transport.ts` auf einen Adapter über `net.request({ session, redirect: 'error', credentials: 'omit', cache: 'no-store' })` mit derselben `SyncFetch`-Signatur.

**K14 – Beta aus beendet alles.** *Fix:* `coordinator.setBeta(false)` stoppt Timer, bricht einen laufenden Lauf ab, setzt den Status auf `{ beta: false, available }` und sendet ihn. `index.ts` ruft danach `syncLabHost.reset()` auf. Ist der Sync-Dialog offen, schließt der Renderer ihn, wenn `status.beta === false` eintrifft. Die Verknüpfungen bleiben erhalten (Spec 3.6).

**K15 – Gründe der Spec-Zuordnung „alles andere → attention“ schärfen.** `approvals` und `skipped` sind Dauerzustände (Freigaben in der Verbindungsoberfläche, fremde Objekte bei mehreren Vaults auf einem Konto). Als Grund für Rot würden sie den Chip dauerhaft rot halten. *Fix:* Zuordnung wörtlich in §4.6. `review` gilt nur für sicherheitsrelevante Hinweise (`newDevices`, `revived`, `quarantined > 0`, `unknownAuthors > 0`, `rotationAdvised`).

**K16 – Konfigurationsdatei abwärtskompatibel.** `read_conf` (`install-server.sh:151-183`) verlangt **alle** Keys. Neue Pflicht-Keys würden jede bestehende Installation zu „beschädigt“ machen. *Fix:* `MODE` erlaubt `local|proxy|https`. `TLS` (`acme|internal`) ist **genau bei** `MODE=https` Pflicht und sonst verboten. `EMAIL` ist optional, nur bei `TLS=acme` erlaubt und darf leer sein. Es gibt keinen Key `HOST`, der Host ergibt sich aus `ORIGIN` (`https://<host>`). `PORT` wird im HTTPS-Modus als `8787` geschrieben und nicht benutzt. Erlaubte Key-Liste im Regex: `MODE|ORIGIN|PORT|ACCOUNT|IMAGE|VERSION|TLS|EMAIL`.

**K17 – Echter HTTPS-Lauf im internen Modus in CI.** Ohne ihn bleiben B5 und B6 unbelegt. *Fix:* `check-server-installer.mjs` bekommt einen dritten Lauf: `--https <erste IPv4 aus hostname -I> --image <lokal> --dir <tmp>`. Das ist eine IP und damit automatisch der interne Modus, gewählt, damit auch der Zertifikatspfad für IPs belegt ist. Vorher prüft der Lauf, ob die Ports 80 und 443 frei sind (`net.createServer().listen`). Ist ein Port belegt, **schlägt der Lauf fehl** mit einer klaren Meldung. Er überspringt nie still. Geprüft werden: Exit 0, die Fingerabdruck-Zeile, `caddy validate` gegen die erzeugte Caddyfile, `compose config` (kein `ports` bei `server`, `ipv4_address` .2/.3, `TRUSTED_PROXY` `172.31.87.2`), dazu ein TLS-Handshake auf `<ip>:443` mit `ca` = Caddy-Wurzel aus `docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt`. Das Leaf muss dem gedruckten Fingerabdruck entsprechen, `validTo − validFrom ≥ 26000 h` gelten und `GET /v1/info` den passenden `origin` liefern. Am Ende `down -v`. ACME wird nicht geprüft.

**K18 – Dateibesitz in R6 unvollständig.** T6 braucht zusätzlich `src/main/vault/ipc.ts` (K4), `scripts/check-win-package.test.mjs` (K8) und `.claude/skills/run-app/sync-beta-scene.mjs` (neu, K20). T5 braucht `src/shared/locales/*/app.json` und `src/renderer/src/sync-badge.css` (neu). T7 braucht `docs/plans/selfhosted-threat-model.md` und `scripts/sync-prototype/README.md` (beide nennen `SHELLHERD_SYNC_LAB`). `src/shared/sync-lab.ts`, `ipc.ts` und `preload` gehen an T0. Endgültige Tabelle §7.

**K19 – Die Verknüpfung entsteht auch bei `keepLocal`.** R-SB-5 nennt einen „erfolgreichen manuellen Abgleich“. *Fix (E5):* `onManualSynced(serverUrl)` feuert in `lab-ipc.ts`, wenn `kind` `synchronize` oder `keepLocal` ist, `reply.ok` gilt, `reply.state.sync?.status === 'synced'` und ein Vault entsperrt ist. `serverUrl` stammt aus `reply.state.server.serverUrl` (vom Main normalisiert), nie aus der Renderer-Eingabe. Import verknüpft nicht.

**K20 – Lokaler Sichtnachweis unter Windows.** T8 verlangt Screenshots, aber die Sync-Szenen laufen nur unter Linux. *Fix:* T6 legt `sync-beta-scene.mjs` an (Windows und Linux, kein Docker, kein Sync-Server). Sie setzt im isolierten Profil `settings.json` mit `beta.serverSync: true` und einer Verknüpfung des Demo-Vaults auf `https://127.0.0.1:<port>/` und startet einen Node-`https`-Server mit Zertifikat aus `openssl` (zur Laufzeit erzeugt, Git-Bash bzw. Runner bringen es mit, kein Schlüssel im Repo). Screenshots: (1) Einstellungen → Allgemein mit dem Beta-Block, (2) Einstellungen → Vault mit dem verknüpften Zustand, (3) Chip `attention` nach dem Auto-Lauf beim Entsperren, (4) Klick auf den Chip → Dialog mit dem Zertifikatsschritt. Zusätzlich (5) Chip `offline`: Verknüpfung auf einen geschlossenen Port.

**K21 – Einzel-Lauf und Wiederholung im Koordinator.** *Fix:* Es läuft immer höchstens ein Lauf. Ein Auslöser während eines Laufs setzt `again = true`, danach folgt ein weiterer Lauf nach der Entprellzeit. `syncChanged` wird genau einmal nach 20 s wiederholt. Ein zweites `syncChanged` in Folge → Phase `idle`, bis der nächste Auslöser kommt. Ist `host.active` (Dialog verbunden), überspringt der Koordinator still. Gesperrt oder kein passender Link: kein Lauf.

**K22 – Fehler und Widersprüche in der Spec.** Kopf und Nutzerauftrag stehen doppelt (Z. 1-7 und 19-23). Z. 25 „kein `gh`“ stimmt nicht mehr. Z. 92 „Rückfall bei validate“ ist durch B5 ersetzt. §3.3 „`lastRejected` überschreibend, eine Instanz“ ist durch B4 und K10 ersetzt. *Fix:* Dieser Anhang gilt. Die Spec wird nicht nachgezogen.

**K23 – Umfang von `available`.** *Fix:* `available = host.enabled && safeStorageCipher().available()`. Ohne sicheren Schlüsselspeicher (Linux `basic_text`) wäre die Identität flüchtig, und jede Einschreibung ginge beim Neustart verloren. Die Checkbox bleibt dann sichtbar, ist aber deaktiviert und zeigt den Hinweis `app:settings.beta.unavailable`.

**K24 – Einträge aus Spec 3.5 präzisieren.** `sync:unlink` braucht einen entsperrten Vault (sonst `AppError('core.vaultLocked')`). Bei `sync:set-beta` gilt: nur `z.boolean()`, Schreibfehler → `AppError('core.settingsWriteFailed')`. Alle drei Kanäle prüfen `windowRegistry.requireMain(event)`. `sync:status-changed` geht nur an das Hauptfenster.

**K25 – Pins: Grenzen und Überlauf.** *Fix:* Ein Pin gilt pro Hostname. Zwei Server mit unterschiedlichen Zertifikaten auf derselben IP und verschiedenen Ports ersetzen sich gegenseitig (mit Warnung), das dokumentiert T7. Bei mehr als 16 Pins fällt der älteste (`confirmedAt`) weg. Das ist die sichere Richtung: Es kommt nur eine erneute Rückfrage.

**K26 – Abbruch beim Sperren.** `onLock` und AutoLock rufen schon heute `syncLabHost.reset()` (`index.ts:438,445`). Das bricht auch Auto-Läufe ab. Die Lease-Kopie des Schlüssels lebt bis zum nächsten `check()` im Lauf (`vault-sync.ts:259`, `finally` nullt sie bei `:475`). Netzwerkaufrufe enden sofort per Signal. *Fix:* Keine Codeänderung. Der Koordinator setzt bei `locked()` die Phase auf `idle` und sendet **keinen** Fehlerstatus für das daraus folgende `syncLocked`/`stale`. Test in `coordinator.test.ts`.

**K27 – Windows-Lock ohne boot_id: keine Ersatz-ID.** Der Spec-Weg (`bootId()` → `''`, Übernahme nur über PID und Alter) ist sicherheitlich gleichwertig zu Linux. Bei einem Lock eines anderen Rechners auf einer Freigabe entscheiden PID-Prüfung bzw. boot_id unter Linux genauso. Windows vergibt PIDs schnell neu, deshalb kann ein verwaister Lock bis zu `LOCK_STALE_MS` (10 min) blockieren (`recovery`), das ist harmlos. *Fix:* **Keine** Ersatz-ID aus `os.uptime()`: Ein Uhrensprung ließe einen lebenden Lock als „anderer Boot“ und damit als verwaist gelten (`vault-sync-state.ts:36`). Unter `win32` gibt `bootId()` ohne Dateizugriff `''` zurück. Ein Kommentar erklärt das.

### Minor

**K28 – Caddy-Feinheiten.** `skip_install_trust` (der Container kann die Wurzel nicht installieren, sonst gibt es Warnungen). `servers { protocols h1 h2 }` und **kein** UDP 443 (E9). Kein `encode` (sonst greift `content-encoding` → Ablehnung in `http-common.mjs:9`). `tmpfs /tmp`, `pids_limit: 128`. Port 80 nur im ACME-Modus veröffentlichen.

**K29 – Host-Prüfung des Installers.** `localhost`, `*.localhost`, `127.0.0.0/8` und `0.0.0.0` ablehnen. Numerische Namen, die kein gültiges IPv4 sind (`1.2.3`), ablehnen. IPv4 ohne führende Nullen. Gesamtlänge ≤ 253. `--tls acme` mit IPv4 → Abbruch. `--tls`/`--email` ohne `--https` → Abbruch. `--email` nur mit ACME und nach Regex (§4.9). Texte §5.4.

**K30 – Texte des Abbruchs bei `up` im HTTPS-Modus.** `up_failed` nennt im HTTPS-Modus `Port 80 oder 443 belegt?` statt `127.0.0.1:$port`. `--port` zusammen mit `--https` → Abbruch (§5.4).

**K31 – Veraltete Lab-Texte.** `syncLab:errors.unavailable` erwähnt den „Entwicklungs-Prototyp“, `syncLab:entry` wird verwaist. *Fix:* T5 ändert den Text (§5.2) und entfernt `entry` aus beiden Katalogen. Szenen lesen den Knopftext nicht mehr aus `entry`.

**K32 – IPv6-Clients teilen sich ein Limit.** Ohne ip6tables in Docker kommen IPv6-Clients über den Userland-Proxy mit der Gateway-Adresse bei Caddy an, und alle teilen dann einen Rate-Limit-Topf. *Fix:* Nur ein Satz in `server/README.md` „Firewall und Netz“ (T4).

**K33 – `errors.syncPlatform`-Text.** Der Code bleibt (Spec 3.4), wird aber nicht mehr ausgelöst. Der Text bleibt unverändert, keine Arbeit.

**K34 – CSS des Chips.** Eigene Datei `sync-badge.css`, die `SyncBadge.tsx` importiert. Die Klassen stehen in §4.7. Keine Transition, kein Spinner. `:focus-visible` wie bei den übrigen Knöpfen der Kopfzeile.

**K35 – Fingerabdruck-Zeile bei jedem Lauf.** Im internen Modus druckt der Installer den Fingerabdruck bei **jedem** Lauf, auch bei Updates. Nach einer Caddy-Erneuerung ist der neue Wert so ohne Suche verfügbar.

---

## 3. Entscheidungen

- **E1 (R-SB-11, neu) – Automatik schiebt hoch und prüft, übernimmt aber nichts.** Ein automatischer Lauf überträgt lokale Änderungen, gleicht ab und meldet eingehende Änderungen als `incoming`. Übernommen wird nur per Klick im Dialog. Ein automatischer Lauf erzeugt nie einen Code, schreibt nie die lokale Vault-Datei und schließt nie Sitzungen.
- **E2 – Transport `ses.fetch`** auf `session.fromPartition('shellherd-sync', { cache: false })`. Ausweichweg `net.request` nur nach K13. Die Partition bekommt nie ein `webContents`.
- **E3 – Leaf-Pin mit `sign_with_root` und `lifetime 26280h`.** Kein Pin auf Root oder Intermediate.
- **E4 – Erst der Vertrag:** Welle 0 (T0) vor allen parallelen Tasks.
- **E5 – Verknüpfung** nach manuellem `synchronize` oder `keepLocal` mit `synced` (K19). „Nur lokal verwenden“ entfernt sie. `.sync-state`, Serverkopie, Einschreibung und Pins bleiben.
- **E6 – Der Dialog bricht den Auto-Lauf ab** (K5). Es gibt keine Warteschleife.
- **E7 – Unter Windows keine Ersatz-boot_id** (K27).
- **E8 – Pins** je Hostname. Bestätigen ersetzt den alten Pin. Höchstens 16, der älteste fällt weg.
- **E9 – Kein HTTP/3.** Nur TCP 443 (+80 bei ACME). Die Firewall-Anleitung nennt kein UDP.
- **E10 – Chip-Phasen** `idle`, `syncing`, `synced`, `incoming`, `offline`, `conflict`, `attention` mit festen Texten und Farben (§5.3).
- **E11 – Status-IPC in eigener Datei** `src/main/sync-prototype/status-ipc.ts` (T3), damit `index.ts` (T6) nur verdrahtet.
- **E12 – Version 0.35.0** über `npm run version:minor` (T7). CHANGELOG-Wortlaut §5.5.

---

## 4. Verbindlicher Vertrag

### 4.1 `src/shared/sync-lab.ts` (T0)

```ts
export type SyncLabRequest = { clientId: string } & (
  /* … alle bisherigen Arten unverändert … */
  | { kind: 'trustCertificate'; fingerprint: string; confirmed: true });

export interface SyncLabState { /* … unverändert … */
  sync?: { status: 'synced' | 'conflict' | 'bindings'; /* … unverändert … */; incoming?: true };
}

/** Uppercase hex with colons (Node X509Certificate.fingerprint256), 95 chars. */
export const FINGERPRINT_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;
export interface SyncLabCertificate { hostname: string; fingerprint: string; /** ms since epoch */ validTo: number; /** pinned fingerprint before, only with certificateChanged */ previous?: string }

export type SyncLabErrorCode = /* … alle bisherigen … */ | 'certificate' | 'certificateChanged' | 'syncInteractive';

export type SyncLabReply = { ok: true; state: SyncLabState; vaultChanged?: { filePath: string; vault: Vault }; recoveryCode?: string; inviteCode?: string }
  | { ok: false; code: SyncLabErrorCode; state?: SyncLabState; certificate?: SyncLabCertificate };
```

Der Kommentar „Development-only main-frame UI“ (`sync-lab.ts:2`) wird zu „Main-frame UI for the server sync (beta).“

### 4.2 `src/shared/sync-status.ts` (neu, T0)

```ts
import type { SyncLabErrorCode } from './sync-lab';
export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'incoming' | 'offline' | 'conflict' | 'attention';
export type SyncAttentionReason = SyncLabErrorCode | 'notEnrolled' | 'review';
export type SyncVaultStatus =
  | { mode: 'local' }
  | { mode: 'server'; serverUrl: string; phase: SyncPhase; /** ms since epoch, last automatic or manual success */ syncedAt?: number; /** only with phase 'attention' */ reason?: SyncAttentionReason };
/** `vault` is absent while locked or with beta off. */
export interface SyncStatus { beta: boolean; available: boolean; vault?: SyncVaultStatus }
```

### 4.3 IPC und Preload (T0)

`src/shared/ipc.ts`, `IPC_CHANNELS`:

| Key | Kanal | Art | Nutzlast → Antwort |
| --- | --- | --- | --- |
| `syncStatus` | `sync:status` | invoke | – → `SyncStatus` |
| `syncSetBeta` | `sync:set-beta` | invoke | `boolean` → `SyncStatus` |
| `syncUnlink` | `sync:unlink` | invoke | – → `SyncStatus` |
| `syncStatusChanged` | `sync:status-changed` | push Main → Hauptfenster | `SyncStatus` |

`DesktopApi` (zusätzlich, `syncLabEnabled`/`syncLabAction` bleiben):

```ts
syncStatus: () => Promise<import('./sync-status').SyncStatus>;
syncSetBeta: (enabled: boolean) => Promise<import('./sync-status').SyncStatus>;
syncUnlink: () => Promise<import('./sync-status').SyncStatus>;
onSyncStatus: (listener: (status: import('./sync-status').SyncStatus) => void) => () => void;
```

`src/preload/index.ts`: `ipcRenderer.invoke(IPC_CHANNELS.…)` bzw. `subscribe(IPC_CHANNELS.syncStatusChanged, listener)`. `syncLabEnabled` bleibt `process.argv.includes('--shellherd-sync-lab=1')`.

### 4.4 Sync-Kern (T0: `sync-core.ts`, T1: `vault-sync.ts`)

```ts
// sync-core.ts: SyncFailure code union += 'interactive'
// vault-sync.ts
export interface SyncOptions { keepLocalRevision?: string; recoveryCode?: string; inviteCode?: string; /** Automatic run: never bootstraps, never replaces a keybox, never commits the local vault (R-SB-11). */ automatic?: boolean }
export interface VaultSyncResult { /* … unverändert … */; /** Automatic run stopped before applying remote changes to the local vault. */ incoming?: true }
```

Regeln für `automatic` (T1): `ensure(options.automatic !== true || (options.recoveryCode === undefined && options.inviteCode === undefined && options.keepLocalRevision === undefined), 'interactive')` als erste Zeile. `interactive` in den beiden Zweigen aus B2, und zwar vor jedem Schreiben. Abbruch vor dem Commit nach B1. Sonst läuft alles wie bisher, einschließlich `finishSynced` und Kompaktierung, wenn nichts eingeht. Die fünf `ensure(process.platform === 'linux', 'platform')` entfallen.

### 4.5 Transport und Vertrauen (T2)

`scripts/sync-prototype/http-common.d.mts`:

```ts
export interface SyncFetchInit { method?: string; headers?: Record<string, string>; body?: string; signal: AbortSignal; redirect: 'error'; credentials: 'omit' }
export interface SyncFetchResponse { ok: boolean; status: number; headers: { get(name: string): string | null; has(name: string): boolean }; body: ReadableStream<Uint8Array> | null }
export type SyncFetch = (url: string, init: SyncFetchInit) => Promise<SyncFetchResponse>;
export interface SyncServerInfo { serverUrl: string; serverId: string; namespace: string; enrollmentAvailable: boolean; authentication: 'password' | 'device' | 'enrolled-device'; deviceSessions: boolean; rendezvous: boolean; rendezvousProof: boolean; rendezvousNoise: boolean; invites: boolean; objectEpochs: boolean; enrollment: 'password' | 'invite-only' }
export function boundedJson(url: string | URL, options?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }, maxBytes?: number, timeoutMs?: number, fetchImpl?: SyncFetch): Promise<any>;
export function probeSyncServer(serverUrl: string, options?: { allowLoopbackHttp?: boolean; allowPrivateHttp?: boolean; signal?: AbortSignal; fetch?: SyncFetch }): Promise<SyncServerInfo>;
```

`http-common.mjs`: `boundedJson(url, options = {}, maxBytes = …, timeoutMs = 5000, fetchImpl = globalThis.fetch)` ruft `fetchImpl(String(url), { ...options, redirect: 'error', signal, credentials: 'omit' })` auf. `probeSyncServer` reicht `fetch` an `boundedJson` weiter.

`scripts/sync-prototype/account-transport.d.mts`: `export class AccountStore`, Konstruktor `(info: SyncServerInfo, options?: { signal?: AbortSignal; fetch?: SyncFetch })`. Die Methoden sind strukturell gleich `AccountDriver` (`lab-host.ts:32-39`). Die Identität ist als `{ id: string; publicKey: string; signingPublicKey: string; signingKey: import('node:crypto').KeyObject }` typisiert. `account-transport.mjs` speichert `this.fetch = options.fetch` und reicht es an **jeden** `boundedJson`-Aufruf weiter (8 Stellen).

`src/main/sync-prototype/sync-trust-store.ts`:

```ts
export interface SyncTrustPin { host: string; fingerprint: string; confirmedAt: number }
export const MAX_SYNC_PINS = 16;
export class SyncTrustStore {
  constructor(file: string);               // userData/sync-trust.json
  get(host: string): string | undefined;   // host lowercase
  set(host: string, fingerprint: string, confirmedAt: number): void; // throws on write failure; evicts oldest beyond 16
}
```

Datei `{ "version": 1, "servers": [{ "host", "fingerprint", "confirmedAt" }] }`. Strikt per Zod gelesen (`host` `^[a-z0-9.-]{1,253}$`, `fingerprint` `FINGERPRINT_RE`, `confirmedAt` int ≥ 0). Ist die Datei kaputt, gibt es keine Pins. Geschrieben wird atomar (tmp + `fsync` + `rename`, Modus 0o600, Muster `identity.ts`).

`src/main/sync-prototype/transport-trust.ts`:

```ts
export interface CertificateRejection { hostname: string; fingerprint: string; validTo: number; at: number }
export interface HostTrust {
  beginAttempt(): Promise<number>;                          // re-installs the proc (cache flush), closeAllConnections, returns Date.now()
  rejectionSince(hostname: string, since: number): CertificateRejection | undefined;
  pinned(hostname: string): string | undefined;
  pin(hostname: string, fingerprint: string): Promise<void>; // store.set, then same flush as beginAttempt
}
export interface TransportTrust extends HostTrust { fetch: SyncFetch }
export function fingerprintOf(pem: string): string; // new X509Certificate(pem).fingerprint256
/** Pure decision, unit-tested. */
export function decideCertificate(input: { errorCode: number; isIssuedByKnownRoot: boolean; fingerprint: string }, pinned: string | undefined): 'accept' | 'reject';
export function createTransportTrust(options: { session: Electron.Session; store: SyncTrustStore; now?: () => number }): TransportTrust;
```

`decideCertificate`: Ist `errorCode === 0 && isIssuedByKnownRoot`, gilt `accept`. Andernfalls gilt `accept` genau dann, wenn `pinned === fingerprint`. Alles andere ist `reject`. Die Proc ruft `callback(0)` bzw. `callback(-2)` auf. Bei `reject` speichert sie `{ hostname: request.hostname.toLowerCase(), fingerprint, validTo, at: now() }` in einer Map (höchstens 16 Einträge, je Hostname überschrieben). Parse-Fehler des Zertifikats führen zu `reject` ohne Eintrag. `fetch` = `(url, init) => session.fetch(url, init)`. `app.commandLine`, `certificate-error` und `rejectUnauthorized` bleiben unberührt (R4).

`src/main/sync-prototype/transport.ts`:

```ts
export const SYNC_PARTITION = 'shellherd-sync';
export interface SyncTransport { probe: TransportModule; account: AccountModule; trust: TransportTrust }
/** Call only after app ready. */
export function createSyncTransport(options: { userData: string; session?: Electron.Session }): SyncTransport;
```

`lab-ipc.ts`-Typen werden zu: `TransportModule.probeSyncServer(url, { allowLoopbackHttp, allowPrivateHttp, signal, fetch? })`, `AccountModule.AccountStore: new (info, { signal, fetch? }) => AccountDriver`.

`lab-host.ts`:

```ts
// constructor: 6th optional parameter
private readonly trust?: HostTrust
get active(): boolean // this.#connection !== undefined
connect(owner, raw)        // calls `const since = await this.trust?.beginAttempt()` before probe; on failure with
                           // rejectionSince(hostname, since): sets #pendingCertificate (K10) and returns
                           // { ok: false, code: pinned ? 'certificateChanged' : 'certificate', certificate: { hostname, fingerprint, validTo, ...(pinned ? { previous: pinned } : {}) } }
trustCertificate(owner: number, raw: unknown): Promise<SyncLabReply> // zod strict { kind: 'trustCertificate', clientId: uuid, fingerprint: FINGERPRINT_RE, confirmed: literal(true) }
                           // success → { ok: true, state: { phase: 'idle' } }; store failure → 'unavailable'; mismatch/age/owner → 'invalid'
performSync(owner: number, raw: unknown, internal?: { automatic: true }): Promise<SyncLabReply>
                           // automatic only with kind 'synchronize' (else 'invalid'); SyncVaultRequest synchronize += automatic?: true
// syncCodes += interactive: 'syncInteractive'
```

`lab-ipc.ts`:

```ts
export interface SyncLabIpcOptions {
  sessions?: VaultSessionManager; identity?: RemoteIdentityStore;
  isEnabled: () => boolean;                        // B3
  transport?: SyncTransport;                       // default: createSyncTransport({ userData: app.getPath('userData') })
  onSynced?: (snapshot: VaultSessionSnapshot) => void;
  onManualSynced?: (serverUrl: string) => void;    // K19
  beforeConnect?: () => Promise<void>;             // K5
}
export function registerSyncLabIpc(options: SyncLabIpcOptions): SyncLabHost; // synchronous now
```

`kindSchema` bekommt `'trustCertificate'` → `host.trustCertificate(owner, request)`. `buildSyncLabHost(transport, account, options, trust?)` reicht `fetch: trust.fetch` an beide Module und `automatic` an `synchronizeVault` weiter. Env-Prüfung und dynamischer Import entfallen ersatzlos. Im Main bleiben keine `SHELLHERD_SYNC_LAB`, `pathToFileURL` und `@vite-ignore`.

### 4.6 Einstellungen und Koordinator (T3)

`src/main/app-settings.ts`:

```ts
export interface BetaSettings { serverSync: boolean }
export interface SyncVaultLink { filePath: string; vaultId: string; serverUrl: string }
export const MAX_SYNC_LINKS = MAX_RECENT_VAULTS;
export interface AppSettings { /* … */; beta?: BetaSettings; vaultSync?: SyncVaultLink[] }
```

Gelesen wird Feld für Feld. `beta` erscheint nur, wenn ein Objekt vorliegt, und `serverSync` ist nur bei explizitem `true` wahr. `vaultSync` gilt nur als Array, kaputte Einträge fallen weg, höchstens 8. `filePath` ist absolut, `vaultId` `z.string().min(1).max(200)`, und `serverUrl === normalizeSyncServerUrl(serverUrl, { loopback: true, private: true })`. `DEFAULT_APP_SETTINGS` bleibt unverändert.

`src/main/sync-prototype/coordinator.ts`:

```ts
export const OWNER_MAIN = -1;
export const SAVE_DEBOUNCE_MS = 20_000;
export interface SyncCoordinatorHost {
  readonly active: boolean;
  connect(owner: number, raw: unknown): Promise<SyncLabReply>;
  openSession(owner: number, raw: unknown): Promise<SyncLabReply>;
  performSync(owner: number, raw: unknown, internal?: { automatic: true }): Promise<SyncLabReply>;
  request(owner: number, raw: unknown): SyncLabReply;
  closeOwner(owner: number): void;
}
export interface SyncSettingsPort { read(): Pick<AppSettings, 'beta' | 'vaultSync'>; write(patch: Partial<Pick<AppSettings, 'beta' | 'vaultSync'>>): boolean }
export interface SyncCoordinatorOptions {
  host: SyncCoordinatorHost; settings: SyncSettingsPort; available: () => boolean;
  vault: () => { filePath: string; vaultId: string } | undefined; // undefined while locked
  send: (status: SyncStatus) => void;
  now?: () => number; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (handle: unknown) => void; uuid?: () => string;
}
export class SyncCoordinator {
  constructor(options: SyncCoordinatorOptions);
  status(): SyncStatus;
  unlocked(): void; saved(): void; locked(): void; vaultSwitched(): void;
  setBeta(on: boolean): SyncStatus;          // throws AppError('core.settingsWriteFailed')
  manualSynced(serverUrl: string): void;     // upsert link by recentKey, phase synced, syncedAt = now
  unlink(): SyncStatus;                      // throws AppError('core.vaultLocked') when locked
  preempt(): Promise<void>;                  // K5
}
```

Ein Lauf: `connect(OWNER_MAIN, { kind: 'connect', clientId, serverUrl, ...(needsPrivateNetwork(serverUrl) ? { privateNetwork: true } : {}) })` → `openSession` → `performSync(OWNER_MAIN, { kind: 'synchronize', clientId }, { automatic: true })`. Im `finally` folgt `request(OWNER_MAIN, { kind: 'close', clientId })`. `clientId` = `randomUUID()` je Lauf. Während des Laufs gilt die Phase `syncing`. Jede Statusänderung geht über `send`.

Zuordnung (bindend):

| Ergebnis | Phase | `reason` |
| --- | --- | --- |
| `connect` ok, `state.enrolledElsewhere` | `attention` | `enrolledElsewhere` |
| `connect` ok, kein `state.enrolled` | `attention` | `notEnrolled` |
| ok, `sync.status === 'conflict'` | `conflict` | – |
| ok, `sync.status === 'bindings'` | `attention` | `syncBindings` |
| ok, `synced` mit `incoming` | `incoming` | – |
| ok, `synced` und (`newDevices` oder `revived` oder `rotationAdvised` oder `quarantined > 0` oder `unknownAuthors > 0`) | `attention` | `review` |
| ok, `synced` sonst | `synced`, `syncedAt = now` | – |
| Fehler `connection`, `limit`, `syncLimit` | `offline` | – |
| Fehler `syncChanged` | Wiederholung (K21), beim zweiten Mal `idle` | – |
| Fehler `syncLocked`, `stale` | `idle`, kein Fehlerstatus | – |
| Fehler `syncConflict` | `conflict` | – |
| jeder andere Code (u. a. `certificate`, `certificateChanged`, `authentication`, `syncInteractive`, `syncRotated`, `syncKey`, `syncOtherServer`, `syncRoster`, `unavailable`, `identity`) | `attention` | der Code |

Nie automatisch: `trustCertificate`, `signIn*`, `importVault`, `keepLocal`, `removeForeign`, `invite`, `rotateKey`, `onSynced`.

`src/main/sync-prototype/status-ipc.ts`:

```ts
export function registerSyncStatusIpc(options: { coordinator: SyncCoordinator; requireMain: (event: IpcMainInvokeEvent) => void; onBetaChanged?: (on: boolean) => void }): void;
```

Die Handler für die drei Invoke-Kanäle aus §4.3 folgen K24. `onBetaChanged(false)` → `index.ts` ruft `syncLabHost.reset()` auf.

### 4.7 Renderer (T5)

- `SyncBadge.tsx`: `<button type="button" className="sync-badge" data-phase={phase} title={…} onClick={onOpen}><span className="sync-badge-dot" aria-hidden="true" />{text}</button>`. Der Chip wird nur gerendert, wenn `status.beta && status.available && status.vault?.mode === 'server'`. Er steht in `App.tsx` direkt nach `.header-vault`. Die reine Hilfsfunktion `syncBadgeView(vault: SyncVaultStatus)` in `src/renderer/src/sync-badge.ts` liefert `{ textKey, titleKey?, tone: 'ok' | 'warn' | 'danger' | 'muted' }` mit vollen Literal-Keys (§5.3).
- `sync-badge.css`: Pille `--radius-pill`, Fläche `--color-bg-active`, Punkt `--size-dot` mit `--color-ok` / `--color-warn` / `--color-danger` / `--color-text-muted`, Hover `--color-bg-hover` + `--color-border-strong` ohne Transition. Keine Animation.
- Einstellungen → Allgemein: Block `<section className="settings-beta-sync">` mit Überschrift, Checkbox und Hinweis (§5.1). Der Lab-Knopf `syncLab:entry` entfällt. Der Remote-Lab-Knopf bleibt.
- Einstellungen → Vault (entsperrt **und** `beta && available`): `<section className="settings-vault-sync">`. Im lokalen Zustand: Satz + Knopf „Mit Server synchronisieren …“. Im Serverzustand: `Server: {{url}}`, die Chip-Textzeile, „Jetzt synchronisieren“ und „Nur lokal verwenden“ (`ConfirmDialog`, `destructive={false}`).
- `SyncLabDialog` bekommt die Props `initialServerUrl?: string` und `autoSync?: boolean`. `autoSync` ist nur `true` beim Öffnen über den Chip oder „Jetzt synchronisieren“. Dann läuft `connect` → `openSession` (wenn `enrolled`) → `synchronize` ohne weiteren Klick. Bei `certificate`/`certificateChanged` erscheint `<section className="sync-cert">` mit `<code className="sync-cert-fingerprint">` (bei Änderung zusätzlich `previous`), der Checkbox und `<button className="primary-button">`. Der Knopf ist erst nach dem Haken aktiv (reine Hilfsfunktion `certificateReady(checked: boolean, busy: boolean)` in `sync-lab-view.ts`). Es gibt keinen Kopieren-Knopf. Nach dem Vertrauen verbindet der Dialog erneut mit derselben URL.
- `App.tsx` abonniert `onSyncStatus`. Beim Start und bei `onVaultUnlocked` lädt es `syncStatus()`. Bei `beta === false` schließt es den Sync-Dialog.

### 4.8 Verdrahtung (T6)

`index.ts`: `registerLabs` liefert nur noch Remote und Media und bekommt den Identitätsspeicher übergeben. Die folgende Reihenfolge gilt in `whenReady` **vor** der Fenstererstellung:

1. Identitätsspeicher anlegen.
2. `createSyncTransport`.
3. `registerSyncLabIpc({ sessions, identity, isEnabled: () => readAppSettings(settingsFile).beta?.serverSync === true, transport, onSynced, onManualSynced: url => coordinator.manualSynced(url), beforeConnect: () => coordinator.preempt() })`.
4. Den Koordinator anlegen.
5. `registerSyncStatusIpc`.

`send` sendet an `windowRegistry.main()` auf `IPC_CHANNELS.syncStatusChanged`. Die Hooks folgen K4. `--shellherd-sync-lab` bleibt (`syncLabHost.enabled`).

### 4.9 Installer (T4)

**Argumente:** `--https <host>`, `--tls acme|internal`, `--email <adresse>` (jeweils höchstens einmal, `take_once`).

- `HTTPS_HOST_RE='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$'` mit Länge ≤ 253.
- Besteht ein Host nur aus Ziffern und Punkten, muss er gültiges IPv4 ohne führende Nullen sein.
- Abgelehnt werden `localhost`, `*.localhost`, `127.*` und `0.0.0.0`.
- `EMAIL_RE='^[A-Za-z0-9._%+-]{1,64}@[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?\.[a-z]{2,63}$'`.
- Automatik für `--tls`: `internal` bei IPv4, bei Namen ohne Punkt und bei den Endungen `.local`, `.lan`, `.internal`, `.home.arpa`. Sonst `acme`.
- Ausschlüsse: `--https` mit `--origin`, `--local` oder `--port`. `--tls`/`--email` ohne `--https`. `--tls acme` mit IPv4. `--email` mit `internal`.
- Konfigurationsdatei: K16.
- Caddy-Image: `CADDY_IMAGE='caddy:2.<x>.<y>-alpine@sha256:<64 hex>'` als Konstante. Das ist der **Index-Digest** (Multi-Arch, amd64 und arm64), ermittelt über die Docker-Hub-API oder `gh`, nicht der Plattform-Digest. Mindestens 2.8. `resolve_image` zieht es im HTTPS-Modus vor jedem Schreiben mit `docker pull "$CADDY_IMAGE"`.

**compose.yaml (HTTPS-Modus), wörtlich** (`$image`, `$host`, `$CADDY_IMAGE` sind geprüft):

```yaml
# Generated by install-server.sh. Re-run the installer instead of editing this file.
services:
  server:
    image: $image
    restart: unless-stopped
    init: true
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
    mem_limit: 512m
    cpus: 1.0
    environment:
      # Public origin as clients reach it. Proofs are bound to it.
      SHELLHERD_SERVER_ORIGIN: "https://$host"
      # Only the Caddy container (fixed address below) may set X-Forwarded-For.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.2"
    # No published port: Caddy reaches server:8787 inside the project network.
    volumes:
      - server-data:/data
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 20s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
    networks:
      default:
        ipv4_address: 172.31.87.3
  caddy:
    image: $CADDY_IMAGE
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    cap_add: [NET_BIND_SERVICE]
    security_opt:
      - no-new-privileges:true
    pids_limit: 128
    mem_limit: 256m
    cpus: 1.0
    ports:
      - "80:80"        # only with TLS=acme
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 10s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
    networks:
      default:
        ipv4_address: 172.31.87.2
networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
volumes:
  server-data:
  caddy-data:
  caddy-config:
```

Die Zeile `"80:80"` steht nur bei ACME, ihr Kommentar nicht in der Datei.

**Caddyfile, wörtlich** (`store Caddyfile write_caddyfile`, Modus 644):

```
# Generated by install-server.sh. Re-run the installer instead of editing this file.
{
	admin off
	skip_install_trust
	email <email>
	servers {
		protocols h1 h2
		timeouts {
			read_header 5s
			read_body 10s
			write 30s
			idle 60s
		}
	}
}

<host> {
	tls {
		issuer internal {
			lifetime 26280h
			sign_with_root
		}
	}
	request_body {
		max_size 1MiB
	}
	@api path /v1/*
	handle @api {
		reverse_proxy server:8787 {
			transport http {
				dial_timeout 2s
				response_header_timeout 20s
			}
		}
	}
	handle {
		respond 404
	}
	header -Server
}
```

`email` steht nur bei ACME mit `--email`. Der `tls`-Block steht genau bei `TLS=internal`. Kein `encode`, keine Zugriffslogs. `server/Caddyfile.example` übernimmt `admin off` und `skip_install_trust` nicht. Es bekommt nur einen Kommentar, der auf `install-server.sh --https` verweist.

**Ablauf im HTTPS-Modus:**

1. Bei einem Moduswechsel `down --remove-orphans` (K2).
2. Dateien schreiben.
3. `up --no-start --remove-orphans`, dann Init wie heute.
4. `up -d --remove-orphans`.
5. Auf Healthy warten (K3).
6. HTTPS-Sonde: `curl --fail --silent --show-error --max-time 5 --proto '=https' --resolve "$host:443:127.0.0.1" "https://$host/v1/info"`. Im internen Modus zusätzlich `--insecure`, und nur für diese Sonde.
7. Nur im internen Modus den Fingerabdruck lesen:

```sh
fingerprint=$(docker compose -f "$dir/compose.yaml" exec -T caddy cat "/data/caddy/certificates/local/$host/$host.crt" </dev/null |
  docker compose -f "$dir/compose.yaml" run --rm -T --no-deps --entrypoint node server -e \
  'let d="";process.stdin.setEncoding("utf8").on("data",c=>d+=c).on("end",()=>{const x=new (require("node:crypto").X509Certificate)(d);const h=(Date.parse(x.validTo)-Date.parse(x.validFrom))/3600000;console.log(h>=26000?x.fingerprint256:"short")})') || fingerprint=''
```

Ist das Ergebnis `short`, folgt der Abbruch aus B5. Passt es nicht zu `^[0-9A-F]{2}(:[0-9A-F]{2}){31}$`, lautet der Abbruch `Der Fingerabdruck des Zertifikats konnte nicht gelesen werden.`

8. Scheitert die Sonde: `docker compose … logs --tail 40 caddy`, dann Abbruch (§5.4).

---

## 5. Texte (wörtlich)

### 5.1 `app.json` (T5)

| Key | de-DE | en-US |
| --- | --- | --- |
| `app:settings.beta.title` | Beta | Beta |
| `app:settings.beta.serverSync` | Vault-Sync mit eigenem Server (Beta) | Vault sync with your own server (beta) |
| `app:settings.beta.hint` | Ohne unabhängigen Sicherheitsreview. Ein Server-Vault behält immer eine lokale Kopie; ohne Server arbeitest du offline weiter. Standard ist „nur lokal“. | No independent security review. A server vault always keeps a local copy; without the server you keep working offline. The default is "local only". |
| `app:settings.beta.unavailable` | Auf diesem System fehlt ein sicherer Schlüsselspeicher; der Sync kann hier nicht genutzt werden. | This system has no secure key storage; sync cannot be used here. |
| `app:settings.vaultSync.title` | Synchronisierung | Synchronization |
| `app:settings.vaultSync.local` | Dieser Vault ist nur lokal. | This vault is local only. |
| `app:settings.vaultSync.link` | Mit Server synchronisieren … | Sync with server… |
| `app:settings.vaultSync.server` | Server: {{url}} | Server: {{url}} |
| `app:settings.vaultSync.syncNow` | Jetzt synchronisieren | Sync now |
| `app:settings.vaultSync.unlink` | Nur lokal verwenden | Use local only |
| `app:settings.vaultSync.unlinkTitle` | Nur lokal verwenden? | Use local only? |
| `app:settings.vaultSync.unlinkBody` | Der Vault bleibt als lokale Datei erhalten. Die Serverkopie und die Anmeldung dieses Geräts bleiben bestehen; andere Geräte synchronisieren weiter. Du kannst den Vault jederzeit wieder verbinden. | The vault stays a local file. The server copy and this device's enrollment remain; other devices keep syncing. You can connect the vault again at any time. |

### 5.2 `syncLab.json`

T0 (Welle 0):

| Key | de-DE | en-US |
| --- | --- | --- |
| `syncLab:errors.certificate` | Das Zertifikat des Servers ist nicht öffentlich beglaubigt. Vergleiche den Fingerabdruck und bestätige ihn nur, wenn er mit der Ausgabe des Installers übereinstimmt. | The server certificate is not publicly trusted. Compare the fingerprint and confirm it only if it matches the installer output. |
| `syncLab:errors.certificateChanged` | Das Zertifikat des Servers hat sich geändert. Es wurde nichts übertragen. | The server certificate has changed. Nothing was transferred. |
| `syncLab:errors.syncInteractive` | Dieser Abgleich braucht eine Bestätigung im Sync-Dialog, zum Beispiel für einen neuen Wiederherstellungscode. Öffne den Dialog und synchronisiere dort. | This sync needs a confirmation in the sync dialog, for example for a new recovery code. Open the dialog and sync there. |

T5 (Welle 2):

| Key | de-DE | en-US |
| --- | --- | --- |
| `syncLab:title` (neuer Wert) | Vault mit deinem Server synchronisieren | Sync your vault with your server |
| `syncLab:badge` (neuer Wert) | Beta · ohne unabhängigen Sicherheitsreview | Beta · no independent security review |
| `syncLab:errors.unavailable` (neuer Wert) | Dieser Server unterstützt die Geräteanmeldung nicht, oder der Sync ist ausgeschaltet. | This server does not support device enrollment, or sync is turned off. |
| `syncLab:certificate.intro` | Das Zertifikat von {{host}} ist nicht öffentlich beglaubigt. Vergleiche den Fingerabdruck mit der Ausgabe des Installers: | The certificate of {{host}} is not publicly trusted. Compare the fingerprint with the installer output: |
| `syncLab:certificate.changed` | Achtung: Der Fingerabdruck hat sich geändert. Bestätige nur, wenn du den Server selbst erneuert hast. | Warning: the fingerprint has changed. Confirm only if you renewed the server yourself. |
| `syncLab:certificate.previous` | Bisher bestätigt: | Previously confirmed: |
| `syncLab:certificate.validTo` | Gültig bis {{date}} | Valid until {{date}} |
| `syncLab:certificate.confirm` | Der Fingerabdruck stimmt überein | The fingerprint matches |
| `syncLab:certificate.trust` | Zertifikat vertrauen | Trust certificate |

`syncLab:entry` wird entfernt (K31).

### 5.3 Chip (T5, `syncLab.json`)

| Phase | Key Text | de-DE | en-US | Ton | Titel-Key → de / en |
| --- | --- | --- | --- | --- | --- |
| `idle` | `syncLab:chip.idle` | Sync: ausstehend | Sync: pending | muted | – |
| `syncing` | `syncLab:chip.syncing` | Sync läuft … | Syncing… | warn | – |
| `synced` | `syncLab:chip.synced` | Sync: aktuell | Sync: up to date | ok | `syncLab:chip.syncedTitle` → Zuletzt {{time}} / Last synced {{time}} (`formatDateTime`) |
| `incoming` | `syncLab:chip.incoming` | Sync: Änderungen bereit | Sync: changes ready | warn | `syncLab:chip.incomingTitle` → Klicken, um die Änderungen vom Server zu übernehmen / Click to apply the changes from the server |
| `offline` | `syncLab:chip.offline` | Sync: offline – lokale Kopie | Sync: offline – local copy | warn | – |
| `conflict` | `syncLab:chip.conflict` | Sync: Konflikt | Sync: conflict | danger | – |
| `attention` | `syncLab:chip.attention` | Sync: Aktion nötig | Sync: action needed | danger | Titel = Grund: `notEnrolled` → `syncLab:chip.reasonNotEnrolled` „Dieses Gerät ist am Server nicht angemeldet.“ / "This device is not enrolled on the server."; `review` → `syncLab:chip.reasonReview` „Neue Geräte oder Hinweise im Sync-Dialog prüfen.“ / "Review new devices or notices in the sync dialog."; sonst `syncLab:errors.<code>` aus derselben Literal-Map wie im Dialog |

### 5.4 Installer-Ausgaben (T4, Deutsch, `say`/`fail`)

- `Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.` (in allen Modi, K9).
- HTTPS-Kopf: `Shellherd-Server läuft: https://<host> (Ordner <dir>, Caddy auf Port 443)` bzw. `… auf Port 80 und 443` bei ACME.
- `Zertifikat: Let's Encrypt, automatisch erneuert.` / `Zertifikat: intern, Fingerabdruck SHA-256: <fp>` + `  Shellherd zeigt diesen Fingerabdruck beim ersten Verbinden. Bestätige ihn nur, wenn er genau übereinstimmt.`
- Firewall: ACME `Firewall: eingehend TCP 80 und 443 öffnen (80 nur für die Zertifikatsausstellung), z. B.` + `  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp        (Details: server/README.md, Abschnitt „Firewall und Netz“)`. Intern `Firewall: eingehend TCP 443 öffnen, z. B.` + `  sudo ufw allow 443/tcp        (Details: server/README.md, Abschnitt „Firewall und Netz“)`.
- Nächste Schritte in allen Modi:
  - `  1. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.`
  - `  2. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL <origin>/ eingeben, Gerät anmelden und synchronisieren. Den Wiederherstellungscode notieren.`
  - Im Proxy-Modus steht davor der bisherige Schritt „127.0.0.1:$port unter $origin per HTTPS erreichbar machen …“, und die Nummern verschieben sich.
  - `--local` behält „(nicht localhost)“.
  - Die Sätze „nur Entwicklungs-Build“ und „nur unter Linux“ entfallen.
- Logs-Zeile im HTTPS-Modus: `Update: den Installationsbefehl erneut ausführen. Logs: <c> logs server caddy`.
- Abbrüche:
  - `--https braucht einen Hostnamen in Kleinbuchstaben oder eine IPv4-Adresse, ohne Port und ohne Pfad.`
  - `--https kann nicht mit --origin, --local oder --port kombiniert werden.`
  - `--tls und --email gibt es nur zusammen mit --https.`
  - `Let's Encrypt braucht einen DNS-Namen; für eine IP-Adresse --tls internal verwenden.`
  - `--email gibt es nur mit Let's Encrypt (--tls acme).`
  - `Ungültige E-Mail-Adresse.`
  - `Der Server meldet sich nicht als gesund (docker compose ps).`
  - `HTTPS antwortet nicht. Prüfe: zeigt der DNS-Name auf diesen Rechner, sind Port 80 und 443 von außen erreichbar, lässt die Firewall sie durch?`
  - `docker compose up ist fehlgeschlagen (Port 80 oder 443 belegt? Der HTTPS-Modus braucht zusätzlich das Netz 172.31.87.0/24).`
  - plus die Texte aus B5, B6 und K2.

### 5.5 CHANGELOG 0.35.0 (T7, keine Backticks)

- de: `Vault-Sync mit eigenem Server als Beta in der Release-App: in den Einstellungen einschaltbar, pro Vault nur lokal oder mit Server, Zustand in der Kopfzeile, ohne unabhängigen Sicherheitsreview.` / `Server-Installer mit HTTPS über Caddy (Let's Encrypt oder internes Zertifikat mit Fingerabdruck) und Firewall-Anleitung.` / `Der Abgleich läuft jetzt auch unter Windows.`
- en: `Vault sync with your own server as a beta in the release app: switch it on in the settings, keep each vault local or sync it with a server, see the state in the header; no independent security review.` / `Server installer with HTTPS through Caddy (Let's Encrypt or an internal certificate with fingerprint) and a firewall guide.` / `Sync now also runs on Windows.`

---

## 6. Testfälle je Task

- **T0:** Typecheck grün. `i18n-catalog.test.ts` grün (drei neue Keys de/en, benutzt in der Fehlertabelle). Keine Verhaltensänderung.
- **T1:** Die Sync-Tests laufen unter Windows. `runIf(linux)` bleibt nur für Modus-Bits, Verzeichnis-fsync und Symlink-Lock (`it.runIf(process.platform !== 'win32')`). Der A2-Test entfällt. Neu:
  - `automatic` ohne `.sync-state` und mit leerem Konto → `interactive`, und auf dem Remote liegt kein Objekt, kein Checkpoint.
  - `automatic` mit Keybox-Marker → `interactive`, und der Marker bleibt.
  - `automatic` mit eingehender Änderung → `incoming: true`. Die Datei ist bytegleich, `lease.commit` wurde nicht aufgerufen, lokale Versionen wurden hochgeladen. Der folgende manuelle Lauf übernimmt und committet (Absturzäquivalenz).
  - `automatic` ohne eingehende Änderung → `synced` ohne `incoming`.
  - `automatic` mit `recoveryCode` → `interactive`.
  - Unter `win32` wird `bootId()` nicht gelesen. Ein Lock mit toter PID wird übernommen, einer mit lebender PID nicht.
  - `storage.ts` mit `durable` unter `win32` öffnet kein Verzeichnis (Spy).
- **T2:**
  - `decideCertificate`, Tabelle: OK+known → accept; OK+unknown root ohne Pin → reject; Fehler mit passendem Pin → accept; anderer Pin → reject.
  - `fingerprintOf` gegen ein festes öffentliches Test-Zertifikat (nur PEM-Zertifikat als Fixture, **kein privater Schlüssel im Repo**), erwarteter Wert per `openssl x509 -fingerprint -sha256` ermittelt.
  - Fake-Session: `beginAttempt` setzt die Proc erneut, ruft `closeAllConnections` und liefert die Zeit. `pin` schreibt erst die Datei, dann folgt der Flush.
  - Trust-Store: Zod-Ablehnung kaputter Dateien, 16er-Grenze mit Verdrängung, atomarer Schreibweg.
  - Host:
    - `certificate` gegenüber `certificateChanged` inkl. `previous`.
    - `trustCertificate` lehnt fremden Owner, fremde `clientId`, abweichenden Fingerabdruck, fehlendes `confirmed` und Alter > 10 min ab.
    - Die Koordinator-Ablehnung ist vom Renderer nicht pinnbar.
    - `active`.
    - `performSync` mit `automatic` nur bei `synchronize`.
    - `syncInteractive`-Mapping.
  - lab-ipc:
    - Mit `isEnabled` false liefert jede Art außer `close` `unavailable`, ohne Host-Aufruf.
    - `beforeConnect` läuft vor `connect`.
    - `onManualSynced` nur für `synchronize`/`keepLocal` mit `synced`.
    - `trustCertificate` wird geroutet.
    - Die Env-Fälle sind entfernt.
  - transport: Jeder Request geht über die injizierte `fetch` (K12). `http-common`: `fetchImpl` bekommt `String(url)`, `redirect: 'error'`, `credentials: 'omit'`. Die Server- und Skript-Tests bleiben unverändert grün.
- **T3:**
  - app-settings:
    - `beta` nur bei explizitem `true`.
    - Kaputte `vaultSync`-Einträge (relativer Pfad, `http://example.org/`, fehlende `vaultId`) fallen weg.
    - Grenze 8.
    - Unbekannte Keys bleiben erhalten.
  - Koordinator (Fake-Host, Fake-Timer):
    - Die komplette Zuordnungstabelle §4.6.
    - Kein Lauf bei Beta aus, gesperrt, ohne Link oder bei abweichender `vaultId`.
    - Entsperren → sofortiger Lauf. Speichern → genau ein Lauf nach 20 s, entprellt.
    - Auslöser während eines Laufs → ein Folgelauf.
    - `syncChanged` → einmal wiederholt.
    - `host.active` → übersprungen.
    - `preempt` bricht ab und wartet.
    - `locked()` → `idle` ohne Fehlerstatus.
    - `performSync` immer mit `{ automatic: true }`. Nie `onSynced`, `trustCertificate` oder `signIn`.
    - `close` im `finally`.
    - `manualSynced` legt den Link an bzw. aktualisiert ihn (recentKey).
    - `unlink` entfernt ihn.
    - `setBeta` schreibt und sendet. Schreibfehler → `core.settingsWriteFailed`.
  - status-ipc: `requireMain`, Prüfung auf `boolean`, `unlink` gesperrt → `core.vaultLocked`.
- **T4 (Linux-CI):**
  - Alle Fälle aus Spec §3.1 „Tests“ plus K2 (Moduswechsel ruft `down --remove-orphans` mit alter Datei), K16 (alte Konfigurationsdatei ohne `TLS` bleibt gültig; `MODE=https` ohne `TLS` → beschädigt), K29-Abbrüche, `80:80` nur bei ACME, `ipv4_address` .2/.3, `email`-Zeile nur bei ACME mit `--email`, `tls`-Block genau intern, `sign_with_root`, `skip_install_trust`, `protocols h1 h2`, B5-Abbruch bei `short`, K9-Zeile in allen Modi.
  - Docker-Stub: `inspect --format` liefert `Health` aus der Env. `exec … cat` liefert ein Fixture-PEM ohne Schlüssel. `run … --entrypoint node` gibt `FP` oder `short` aus der Env aus.
  - Der curl-Stub beantwortet `https://*/v1/info`.
  - `check-server-installer.mjs`: K17.
- **T5:**
  - `syncBadgeView` für alle Phasen und Gründe (Literal-Keys, Ton).
  - `certificateReady`.
  - Die Dialog-Hilfen für `autoSync` (wann `connect`, `openSession`, `synchronize` automatisch).
  - `design-tokens.test.ts` und `i18n-catalog.test.ts` grün, `entry` entfernt, keine Literale.
- **T6:**
  - `check-win-package.test.mjs` (Marker ohne `SyncLabHost`, mit `SHELLHERD_SYNC_LAB`).
  - `smoke-linux.mjs`: `{ sync: true, remote: false }`, `syncStatus().beta === false`, `syncLabAction` status → `unavailable`.
  - `ci-sync-scene.mjs`: Beta über die Checkbox einschalten, kompletter Ablauf, HTTPS-Schritt (B4) und 302-Schritt (K13).
  - `sync-beta-scene.mjs` (K20) lokal unter Windows mit 5 Screenshots.
  - `vault/ipc.ts`: `onSaved` nur nach dem Speichern, nicht beim Entsperren.
- **T7:**
  - `version.test.ts` (0.35.0, gleiche Punktzahl, keine Backticks).
  - Handbuch und Manual enthalten den Beta-Wortlaut (R-SB-8) und keine „Entwicklungs-Build“- oder „nur unter Linux“-Sätze zum Sync mehr. `grep SHELLHERD_SYNC_LAB` in `docs/` außerhalb von `superpowers/` ist leer.

---

## 7. Wellen und Dateibesitz (bindend, ersetzt R6)

In einer Welle gehört jede Datei genau einem Task. Nach **jeder** Welle müssen `npm run typecheck` und `npx vitest run` grün sein.

| Welle | Task | Dateien (exklusiv) | Abhängigkeit |
| --- | --- | --- | --- |
| 0 | **T0 Vertrag** | `src/shared/sync-lab.ts`, `src/shared/sync-status.ts` (neu), `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/sync-prototype/sync-core.ts`, `src/renderer/src/components/SyncLabDialog.tsx` (nur drei Einträge in der Fehlertabelle), `src/shared/locales/de-DE/syncLab.json`, `src/shared/locales/en-US/syncLab.json` (nur §5.2 T0) | – |
| 1 | **T1 Windows-Sync + Automatik-Kern** | `src/main/sync-prototype/vault-sync-state.ts`, `vault-sync-state.test.ts`, `vault-sync.ts`, `vault-sync.test.ts`, `src/main/vault/storage.ts`, `storage.test.ts` | T0 |
| 1 | **T2 Transport + Vertrauen + Host** | `scripts/sync-prototype/http-common.mjs`, `http-common.d.mts` (neu), `account-transport.mjs`, `account-transport.d.mts` (neu), `src/main/sync-prototype/transport.ts` (neu), `transport.test.ts` (neu), `transport-trust.ts` (neu), `transport-trust.test.ts` (neu), `sync-trust-store.ts` (neu), `sync-trust-store.test.ts` (neu), `lab-host.ts`, `lab-host.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts`, `src/main/labs.ts` (nur Aufruf anpassen) | T0; programmiert gegen `SyncOptions.automatic` aus §4.4 |
| 1 | **T3 Einstellungen + Koordinator** | `src/main/app-settings.ts`, `app-settings.test.ts`, `src/main/sync-prototype/coordinator.ts` (neu), `coordinator.test.ts` (neu), `status-ipc.ts` (neu), `status-ipc.test.ts` (neu) | T0; gegen das Interface `SyncCoordinatorHost` |
| 1 | **T4 Installer + Server-Doku** | `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs`, `.github/workflows/ci.yml`, `server/README.md`, `server/Caddyfile.example` | – |
| 2 | **T5 Renderer** | `src/renderer/src/components/SettingsDialog.tsx`, `SyncLabDialog.tsx`, `SyncLabDialog.test.ts`, `SyncBadge.tsx` (neu), `src/renderer/src/sync-badge.ts` (neu), `sync-badge.test.ts` (neu), `sync-badge.css` (neu), `sync-lab-view.ts`, `sync-lab-view.test.ts` (falls vorhanden, sonst neu), `src/renderer/src/App.tsx`, `sync-lab.css`, `settings-ui.css`, `src/shared/locales/de-DE/app.json`, `en-US/app.json`, `de-DE/syncLab.json`, `en-US/syncLab.json` | T0–T3 |
| 2 | **T6 Main-Verdrahtung + Paket + Szenen** | `src/main/index.ts`, `src/main/labs.ts`, `src/main/vault/ipc.ts`, `scripts/check-win-package.mjs`, `scripts/check-win-package.test.mjs`, `scripts/smoke-linux.mjs`, `.claude/skills/run-app/sync-scene.mjs`, `ci-sync-scene.mjs`, `sync-beta-scene.mjs` (neu), `SKILL.md` | T1–T3; Selektoren und Texte aus §4.7 und §5 |
| 2 | **T7 Doku + Version** | `docs/handbuch.md`, `docs/manual.md`, `README.md`, `docs/plans/selfhosted-threat-model.md`, `scripts/sync-prototype/README.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `package.json`, `package-lock.json` | Texte §5 |
| 3 | **T8 Prüfung** | – | T0–T7 |

Doppelungen gibt es nur zwischen Wellen: `SyncLabDialog.tsx` und `syncLab.json` (T0/T5), `labs.ts` (T2/T6). Die Spec-Tabelle R6 hatte in einer Welle keine Doppelung, aber die Lücken aus B8 und K18.

**T8 (Prüfschritt):**
- Lokal:
  - `npm run typecheck` und `npx vitest run` (Sync-Tests unter Windows sichtbar ausgeführt, nicht übersprungen).
  - `sync-beta-scene.mjs` mit 5 Screenshots (K20).
- PR mit Linux-CI:
  - Installer-Tests.
  - `check-server-installer.mjs` inkl. internem HTTPS-Lauf (K17).
  - `ci-sync-scene.mjs` inkl. HTTPS- und 302-Schritt.
  - `smoke-linux.mjs` (B3, K8).
  - Windows-Vitest.
- Release-Dry-Run mit `check-win-package`.
- Der Bericht nennt:
  - lokal kein Docker, kein ACME-Lauf;
  - Belege für B4 und B5 nur aus CI;
  - den Ausweichweg aus K13, falls er gebraucht wurde.
