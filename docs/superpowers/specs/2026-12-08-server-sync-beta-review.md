# Review: Vault-Sync mit eigenem Server als Beta (Stufe 5)

Stand 2026-12-08 · Branch `claude/feature/server-sync-beta` (HEAD `1fb5f9f`) gegen `origin/staging` · Prüfer: Opus
Grundlage: `2026-12-08-server-sync-beta-validation.md` (bindend, im Folgenden „Anhang“), `…-design.md`, Ledger und Reports T0–T7 in `.superpowers/sdd/2026-12-08-server-sync-beta/`.

**Urteil: not ready** · 3 Blocker · 2 Major · 10 Minor · 2 Fix-Tasks (F1, F2) mit getrennten Dateien. Nach F1 und F2, einem grünen Linux-CI und einer grünen lokalen `sync-beta-scene.mjs` (ohne Patch) ist der Branch mergebar. Es gibt keine weitere Review-Runde, nur eine Nachprüfung der Befunde.

Neue Rulings: **R-SB-12** (Import verknüpft, ändert E5), **R-SB-13** (Sync-Partition rotiert nach Ablehnung oder Pin, ersetzt den B4-Fix), **R-SB-14** (Chip übernimmt bei offenen Sitzungen nicht ohne zweiten Klick).

## Lokale Belege

- `npm run typecheck`: grün.
- `npx vitest run`: 234 Dateien grün, 18 übersprungen (3937 Tests). Die Sync-Tests laufen unter Windows und werden nicht übersprungen.
- Draft-PR-CI (`gh pr checks`, Stand der Prüfung): `container-check` **rot** (B-2). `check (ubuntu|windows)`, `build-*` waren noch nicht fertig. `version` ist grün.
- Lokal nicht belegbar: Docker, Caddy, ACME, `sync-scene`/`ci-sync-scene` (Linux-Server). Den Electron-Nachweis zu B-1 hat T6 geliefert. Ich habe ihn nicht wiederholt, die Logik aber gegen den Code geprüft (siehe B-1).

## Sicherheitsprüfung (zuerst)

| Punkt | Ergebnis |
| --- | --- |
| Automatik schreibt nie den Vault (B1/R-SB-11) | **Hält.** `vault-sync.ts:438` bricht mit `incoming` vor `state.pending`/`lease.commit` ab. Danach gibt es keinen Commit-Pfad mehr, weil Kompaktierung und `finishSynced` nur laufen, wenn `samePortable(next, snapshot)` gilt. Der zweite Riegel in `lab-host.ts:426` verwirft `snapshot`/`recoveryCode` bei `automatic`. Auto-Läufe setzen `syncing` nie (`session.ts:188` nur in `commit`), deshalb blockieren sie das Speichern nicht. Ein Speichern während des Laufs ergibt `changed` und genau eine Wiederholung. Lokale Änderungen gehen über `projection`/`working` hoch, ein späteres Speichern mit altem Renderer-Stand wird gegen `projection` gemischt und verteilt **keinen** Rückschritt. Der Koordinator ruft `onSynced` nie auf. |
| Kein unsichtbarer Wiederherstellungscode (B2) | **Hält.** `ensure(!automatic, 'interactive')` steht vor `checkpoint.write` (`vault-sync.ts:307`) und vor `remote.remove(old)` (`:352`). Auch die erste Zeile (`:258`) stimmt. |
| Beta-Gate im Main (B3) | **Hält.** `lab-ipc.ts` prüft `isEnabled()` je Anfrage und lässt nur `close` durch. Der Koordinator prüft `#beta()` selbst. `sync:set-beta` ist bewusst eine Renderer-Aktion (Checkbox). Ein kompromittierter Renderer kann die Beta also selbst einschalten. Pinnen bleibt trotzdem an eine echte Ablehnung desselben Dialogs gebunden (K10). Akzeptiert, siehe m-10. |
| TLS nie global geschwächt | **Hält.** Kein `certificate-error`, kein `commandLine`, kein `rejectUnauthorized`, kein `NODE_TLS*` im Diff. Die Proc hängt nur an der Sync-Partition, und `decideCertificate` akzeptiert nur öffentliches Vertrauen oder einen exakten Pin. |
| Kein Sync-Request am Proc vorbei (K12) | **Hält.** Probe und `AccountStore` entstehen nur in `transport.ts` mit `trust.fetch`. |
| Bestätigung vor dem Pin (K10) | **Hält.** Owner, `clientId`, exakter Fingerabdruck, höchstens 10 min, `confirmed: true`. Eine Koordinator-Ablehnung (`owner < 0`) wird gar nicht gemerkt. |
| Secrets | Keine Secrets in `settings.json` (Pfad, Vault-ID, URL), in `sync-trust.json` (Fingerabdrücke) oder in `SyncStatus`. Den `safeStorage`-Ersatz gibt es nur im Szenen-Laufverzeichnis (m-6). |
| „Nur lesen“, kubeconfig, Exec ohne Klick | Der Branch berührt das nicht. Es gibt keine neue Exec- oder kubeconfig-Strecke. |

---

## Blocker

### B-1 – Der B4-Fix wirkt in Electron 44 nicht: Ablehnen, Bestätigen und Pinnen gehen nicht (T6 Befund 1)

`src/main/sync-prototype/transport-trust.ts:42-49`, `src/main/sync-prototype/transport.ts:18-19`

**Fehlerszenario:** Interner Modus, erster Verbindungsversuch: Die Proc lehnt ab, der Dialog zeigt den Zertifikatsschritt. Danach gibt es zwei Fälle.
- Der Nutzer bestätigt. `pin()` speichert den Pin und ruft `setCertificateVerifyProc` + `closeAllConnections` auf. Chromium ruft die Proc für dasselbe Zertifikat aber nie wieder auf und liefert die gecachte Ablehnung (T6-Sonde: 0 Proc-Aufrufe, auch nach `clearCache`/`clearData`/`setSSLConfig`/`null`). Das erneute `connect` endet als `connection`. Der interne Modus ist damit **unbenutzbar**.
- Der Nutzer bricht ab und öffnet erneut, oder ein Auto-Lauf geht voraus. Dann fehlt `rejectionSince` (keine neue Ablehnung), und der Chip zeigt „offline“ statt „Aktion nötig“. Das widerspricht K1, weil ein MITM als „offline“ erscheint.

**Bewertung des T6-Vorschlags (frische Partition):**
- *Sicherheit:* Eine neue In-Memory-Partition (kein `persist:`) hat eigenen Network-Context und eigenen Verifier-Cache, und sie bekommt vor dem ersten `fetch` dieselbe Proc. Die Pins kommen aus demselben `SyncTrustStore` und greifen deshalb sofort. Die alte Session wird nie wieder für `fetch` benutzt. Ihre Keep-Alive-Verbindungen müssen geschlossen werden, sonst überlebt ein alter Pin-Zustand (B4c). Die alte Session behält ihre Proc und wird **nicht** auf `null` gesetzt (die strengere Variante). Die Default-Session und `app.commandLine` bleiben unberührt, TLS wird also nicht global geschwächt. Auf der Platte entsteht nichts (`cache: false`, keine `persist:`-Partition).
- *Speicher:* Electron gibt Sessions aus `fromPartition` bis zum Appende nicht frei. Eine Rotation bei **jedem** `beginAttempt` (jeder Auto-Lauf nach jedem Speichern) wäre ein unbegrenztes Leck. Deshalb rotiert der Fix nur, wenn es nötig ist: nach einer Ablehnung in der aktuellen Generation und bei jedem Pin. Außerdem drosselt der Koordinator Auto-Läufe, solange ein Zertifikatsproblem besteht. Damit ist die Zahl der Partitionen durch Nutzeraktionen (Entsperren, Dialog) begrenzt.
- *Korrektheit von „nur bei Bedarf“:* Chromium cacht nur Ergebnisse, die die Proc geliefert hat. Ohne Ablehnung in der Generation gibt es keine gecachte Ablehnung. Ein gecachtes *Akzeptieren* kann nur durch einen Pin-Wechsel falsch werden, und `pin()` rotiert immer. Auch die Verdrängung des 17. Pins geschieht nur in `pin()`.

**Fix (R-SB-13, F1), Vertrag:**

```ts
// transport-trust.ts
export function createTransportTrust(options: {
  /** Returns a fresh, non-persistent session per generation; never the default session. */
  sessionFor: (generation: number) => Electron.Session;
  store: SyncTrustStore; now?: () => number;
}): TransportTrust;
```

Verhalten (wörtlich umzusetzen):
- `let generation = 0; let current = options.sessionFor(0); current.setCertificateVerifyProc(proc); let dirty = false;`
- Bei `reject` setzt die Proc zusätzlich `dirty = true`. Ablehnungs-Map und Parse-Fehler bleiben wie bisher. Ein Parse-Fehler setzt `dirty = true`, aber keinen Eintrag.
- `async function rotate(): Promise<void> { const old = current; generation += 1; current = options.sessionFor(generation); current.setCertificateVerifyProc(proc); dirty = false; await old.closeAllConnections().catch(() => {}); }`
- `beginAttempt()`: `if (dirty) await rotate(); else await current.closeAllConnections(); return now();`
- `pin(host, fp)`: `store.set(...)` (wirft → kein Rotieren), `rejections.delete(host)`, dann **immer** `await rotate()`.
- `fetch`: `(url, init) => current.fetch(url, init)`, also die jeweils aktuelle Session zum Zeitpunkt des Aufrufs.
- Kommentar am Kopf: „The network service caches the proc result per certificate and never asks again; a rejection or a pin change therefore moves to a fresh in-memory partition (R-SB-13).“

```ts
// transport.ts
export const SYNC_PARTITION = 'shellherd-sync'; // prefix; partitions are `${SYNC_PARTITION}-${generation}`, never `persist:`
export function createSyncTransport(options: { userData: string; sessionFor?: (generation: number) => Electron.Session }): SyncTransport;
// default: g => electronSession.fromPartition(`${SYNC_PARTITION}-${g}`, { cache: false })
```

Koordinator-Drosselung (`src/main/sync-prototype/coordinator.ts:146`): `saved()` plant **keinen** Lauf, solange `#phase === 'attention'` und `#reason` `certificate` oder `certificateChanged` ist. `unlocked()`, `manualSynced()`, `setBeta(true)` und `vaultSwitched()` heben das auf, weil sie die Phase neu setzen. Der Lauf beim Entsperren findet weiter statt.

Tests (F1):
- `transport-trust.test.ts` mit Fake-`sessionFor` (zählt Generationen, jede Fake-Session hat `setCertificateVerifyProc`/`closeAllConnections`/`fetch`):
  - (a) ohne Ablehnung: `beginAttempt` bleibt bei Generation 0 und ruft `closeAllConnections` auf;
  - (b) nach `reject`: `beginAttempt` → Generation 1, die neue Session hat dieselbe Proc, die alte bekommt `closeAllConnections`, und `fetch` geht an Generation 1;
  - (c) `pin` rotiert immer, und zwar erst nach `store.set`;
  - (d) ein Schreibfehler in `store.set` rotiert nicht;
  - (e) Parse-Fehler → `dirty`.
- `transport.test.ts`: Der Standardpfad nutzt die Partitionsnamen `shellherd-sync-0`, `-1` (Spy auf `fromPartition`), nie `persist:`.
- `coordinator.test.ts`: `certificate`-Phase + `saved()` → kein Timer; `unlocked()` → Lauf.
- Echter Beweis: `sync-beta-scene.mjs` **ohne Patch** lokal unter Windows grün (alle 5 Screenshots), danach `ci-sync-scene.mjs` in CI.

### B-2 – CI rot: Die Portprüfung des HTTPS-Laufs scheitert ohne Root an Port 80

`scripts/check-server-installer.mjs:39-41`

**Fehlerszenario:** Der CI-Job `container-check` bricht ab mit `Error: Port 80 is not free (EACCES)`. `createServer().listen(80)` braucht ohne Root `CAP_NET_BIND_SERVICE`. `EACCES` heißt also „nicht erlaubt“, nicht „belegt“. Damit laufen K17, B5, B6, B7 und der Update-Lauf nie, und R-SB-10 bleibt unbelegt.

**Fix (F1):** Belegt heißt: Es nimmt jemand eine Verbindung an. Die Prüfung arbeitet ohne Bind:

```js
// Fails loudly when a port is taken: the HTTPS run is never skipped silently. Probes by connecting (binding 80 needs root).
const requireFreePort = port => new Promise((resolve, reject) => {
  const socket = connect({ host: '127.0.0.1', port });
  socket.setTimeout(2000, () => socket.destroy(new Error('timeout')));
  socket.once('connect', () => { socket.destroy(); reject(new Error('Port ' + port + ' is not free; the HTTPS installer run needs ports 80 and 443.')); });
  socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(new Error('Port ' + port + ' could not be probed (' + error.code + '); the HTTPS installer run needs ports 80 and 443.')));
});
```

`connect` kommt aus `node:net`. Danach müssen in CI die Schritte 9 bis 11 von `check-server-installer.mjs` grün sein, bevor der Branch mergebar ist.

### B-3 – Ein zweites Gerät ohne offenen Vault kommt nicht an „Vault vom Server laden“ (T6 Befund 4)

`src/renderer/src/components/SettingsDialog.tsx:150-161` und `:176`, `src/main/sync-prototype/lab-ipc.ts:87`, `docs/handbuch.md:921,950`, `docs/manual.md:868,897`, `.claude/skills/run-app/sync-scene.mjs:130-137,237`

**Fehlerszenario:** Gerät B (frisch installiert, kein Vault) schaltet die Beta ein. Ohne Vault zeigt der Einstellungsdialog nur „Allgemein“ (`settingsSections`). Der einzige Einstieg in den Sync-Dialog liegt im Vault-Block. Der Import-Pfad des Dialogs (nur ohne `vaultName`) ist damit **unerreichbar**. Handbuch und Manual beschreiben genau diesen Weg („bei geschlossenem Vault … `Vault vom Server laden`“), und `sync-scene` bricht in CI bei Schritt 3 ab. Hat B einen anderen Vault offen, bietet der Vault-Block nur „Mit Server synchronisieren …“ für **diesen** Vault an. Das ist der falsche Weg, er endet mit `syncKey` bzw. `syncWrongVault`.

**UX-Entscheidung:** Der Import gehört in den Beta-Block unter „Allgemein“. Er ist sichtbar, wenn Beta an, `available` und **kein entsperrter Vault** vorliegt (`syncStatus.vault === undefined`, das entscheidet der Main). Nach dem Import ist der Vault sofort verknüpft (R-SB-12), denn er stammt nachweislich von diesem Server. Ohne Verknüpfung stünde direkt nach dem Laden „Dieser Vault ist nur lokal.“, und der Nutzer bräuchte einen zusätzlichen manuellen Abgleich.

**Fix:**
- *F2, `SettingsDialog.tsx`:* Im Abschnitt `settings-beta-sync` steht nach den Hinweisen:
  `{syncStatus.beta && syncStatus.available && syncStatus.vault === undefined && <><p className="settings-hint">{t('app:settings.beta.loadVaultHint')}</p><button type="button" className="secondary-button" disabled={busy} onClick={() => sync.onOpen(false)}>{t('app:settings.beta.loadVault')}</button></>}`.
  Die Bedingung des Vault-Blocks (`:176`) bekommt zusätzlich `&& syncStatus.vault !== undefined`. So steht bei gesperrtem Vault nie „Dieser Vault ist nur lokal.“.
- *F2, Texte (`app.json`):*

  | Key | de-DE | en-US |
  | --- | --- | --- |
  | `app:settings.beta.loadVault` | Vault vom Server laden … | Download vault from server… |
  | `app:settings.beta.loadVaultHint` | Für ein weiteres Gerät: Gerät am Server anmelden und den Vault als neue lokale Datei laden. | For another device: enroll it on the server and download the vault as a new local file. |

- *F1, `lab-ipc.ts:87` (R-SB-12, ändert E5/K19):* `onManualSynced(serverUrl)` feuert zusätzlich bei `kind === 'importVault'`, wenn `reply.ok && reply.vaultChanged && reply.state.sync?.status === 'synced' && serverUrl !== undefined && options.sessions?.isUnlocked()` gilt. Die Reihenfolge bleibt: zuerst `onSynced`, dann `onManualSynced`. Test in `lab-ipc.test.ts`: Import mit `vaultChanged` → `onManualSynced(url)`, Import ohne Ergebnis (Abbruch bei der Pfadwahl) → kein Aufruf.
- *F2, Doku:*
  - `handbuch.md:921`: „… oder lade ihn ohne geöffneten Vault über Einstellungen → Allgemein → „Vault vom Server laden …“. Der geladene Vault ist danach mit dem Server verknüpft.“
  - `handbuch.md:950`: „bei geschlossenem Vault“ wird zu „ohne geöffneten Vault (Einstellungen → Allgemein → „Vault vom Server laden …“)“.
  - `manual.md:868/897` sinngemäß, mit dem UI-Text „Download vault from server…“. Dabei auch den falschen Text „Load vault from server“ in `manual.md:868` korrigieren, die UI sagt „Download vault from server“.
- *F2, Szene:* `sync-scene.mjs` `openDialog` sucht zusätzlich `deApp.settings.beta.loadVault` und liefert dafür `'load'`. Schritt 3 erwartet `'load'` (`:237`). Nach dem Import von B prüft die Szene `syncStatus().vault.mode === 'server'`.

---

## Major

### M-1 – Ein Klick auf den Chip schließt ohne Warnung alle Sitzungen (Doku sagt das Gegenteil)

`src/renderer/src/components/SyncLabDialog.tsx:240-246`, `src/renderer/src/sync-lab-view.ts:36`, `src/renderer/src/App.tsx:913-914,947`, `src/main/index.ts:465-468`, `docs/handbuch.md:901,913`, `docs/manual.md:860`

**Fehlerszenario:** Der Chip zeigt „Sync: Änderungen bereit“ (oder „offline“/„Aktion nötig“), und der Nutzer hat zehn SSH-Sitzungen und eine RDP-Sitzung offen. Er klickt den Chip. `autoSync` sendet ohne weiteren Klick `synchronize`, die Änderung wird übernommen, und `onSynced` → `syncVaultChanged` schließt **alle** SSH-, RDP-, SFTP- und Kube-Sitzungen und Nebenfenster. Laufende Befehle brechen ab. Der Tooltip sagt nur „Klicken, um die Änderungen vom Server zu übernehmen“. Das Handbuch betont „schließt nie Sitzungen“ und beschreibt den Chip-Klick als harmlos. Bisher löste das nur der bewusste Knopf „Synchronisieren“ in einem Dev-Dialog aus.

**Fix (R-SB-14, F2):**
- `nextAutoStep` bekommt das Eingabefeld `holdApply: boolean`. Ist es `true`, liefert die Funktion nie `'synchronize'`. Verbinden und Sitzung öffnen laufen weiter automatisch.
- `SyncLabDialog` bekommt die Prop `holdApply?: boolean`. Ist `holdApply && signedIn && vaultName !== undefined`, steht direkt über dem Knopf „Jetzt synchronisieren“ des Dialogs `<p className="sync-lab-notice">{t('syncLab:applyClosesSessions')}</p>`.
- `App.tsx` übergibt `holdApply={terminals.tabs.some(tab => !isWelcomeTab(tab))}` (dasselbe Prädikat wie `hasTabs` der `WorkspaceControls`).
- Texte (`syncLab.json`):

  | Key | de-DE | en-US |
  | --- | --- | --- |
  | `syncLab:applyClosesSessions` | Übernimmt der Abgleich Änderungen vom Server, schließt Shellherd alle offenen Sitzungen und Nebenfenster. | When the sync applies changes from the server, Shellherd closes all open sessions and secondary windows. |

- Tests: `sync-lab-view.test.ts` mit `holdApply` → kein `synchronize`, ohne `holdApply` wie bisher.
- Doku:
  - `handbuch.md:901`: „Ein Klick darauf öffnet den Dialog und synchronisiert. Sind Sitzungen offen, wartet der Dialog auf „Jetzt synchronisieren“, weil das Übernehmen alle Sitzungen und Nebenfenster schließt.“
  - `:913` ergänzt nach „per Klick auf den Chip oder „Jetzt synchronisieren““: „Das Übernehmen schließt offene Sitzungen und Nebenfenster.“
  - `manual.md` entsprechend.

### M-2 – Der gedruckte Befehl zum Passwortlesen scheitert im HTTPS-Modus

`install-server.sh:799`, `scripts/check-server-installer.mjs` (K17-Lauf), `docs/handbuch.md` (Schritt 1), `docs/manual.md:824`, `server/README.md:30`

**Fehlerszenario:** T4 begründet zwei Abweichungen (Fingerabdruck per `exec`, `stop` vor `run`) damit, dass ein `compose run`-Container die feste `ipv4_address` des Dienstes erbt und mit dem laufenden Server (172.31.87.3) kollidiert. Genau so lautet aber der gedruckte Befehl für den Nutzer: `$c run --rm -T --entrypoint cat server /data/initial-password.txt`. Der Nutzer führt ihn bei laufendem Server aus. Trifft T4s Annahme zu, scheitert er mit „Address already in use“, und das Passwort für die erste Einschreibung ist nicht lesbar. CI prüft den gedruckten Befehl nur im `--local`-Lauf (`check-server-installer.mjs:70`).

**Fix (F1):**
- In `print_summary` steht im HTTPS-Modus `say "  $c exec -T server cat /data/initial-password.txt"`. Das ist unabhängig von der Netzfrage immer korrekt, weil der Server nach der Installation läuft. Proxy- und Local-Modus bleiben unverändert.
- `server-installer.test.mjs` prüft die `exec`-Zeile im HTTPS-Modus und die `run`-Zeile in den anderen Modi.
- `check-server-installer.mjs` führt im K17-Lauf den gedruckten Befehl aus und erwartet Exit 0 und ein nicht leeres Passwort. Das belegt auch die Annahme zu `run`.
- `server/README.md` (F1) nennt beide Formen.
- `handbuch.md`/`manual.md` (F2) schreiben im Schritt 1 „(im HTTPS-Modus `… exec -T server cat /data/initial-password.txt`)“.

---

## Minor

| ID | Datei:Zeile | Befund | Fix | Task |
| --- | --- | --- | --- | --- |
| m-1 | `install-server.sh:686` | T4 Abweichung 2: `compose stop` stoppt im HTTPS-Modus **alle** Dienste, auch Caddy. Bei jedem Update gibt es Downtime bis zum Health-Ende (bis 90 s). Nur der Server hält die feste Adresse .3, die ein `run` braucht. | `"${compose[@]}" stop server </dev/null \|\| true`. Test im Docker-Stub: `stop server`. | F1 |
| m-2 | `install-server.sh:741-744`, `:755` | T4 Abweichungen 1 (`exec` statt `run` für den Fingerabdruck) und 3 (`restart caddy` nach Änderung der Caddyfile, Bind-Mount einer per `mv` ersetzten Datei) sind richtig und sicherer als §4.9. | **ACCEPTED** (Ruling). Beleg durch K17 in CI. Das `sudo ufw`-Textmuster (Abweichung 5) ist ebenfalls akzeptiert, weil nur `say` betroffen ist. | – |
| m-3 | `src/main/sync-prototype/vault-sync-state.ts:22,36-44` | T1: Übernahme eines Windows-Locks nur per PID, ohne `boot_id`. Das ist sicherheitlich gleichwertig zu Linux. Ein fremder Rechner auf einer Freigabe wird dort genauso übernommen (anderer Boot). Eine wiederverwendete PID blockiert höchstens 10 min und endet dann als `recovery` bzw. `syncLocked` → `idle`. | **ACCEPTED** (K27/E7), keine Änderung. | – |
| m-4 | `src/main/sync-prototype/vault-sync.test.ts:971` | T1: „`lease.commit` nicht aufgerufen“ ist nur indirekt belegt (bytegleiche Datei). | Im Test `f.a.captureForSync` wrappen und `commit` mit `vi.fn` umhüllen. Erwartung: 0 Aufrufe im automatischen Lauf, 1 im folgenden manuellen Lauf. | F1 |
| m-5 | `src/main/sync-prototype/coordinator.ts:146,149,155` | T3-Entscheidungen: `vaultSwitched` startet nicht neu, weil das der Unlock-Hook danach tut (`vault/ipc.ts:85-86`, Reihenfolge geprüft). `setBeta(true)` startet einen Lauf. `saved()` stellt den Timer immer, die Zulässigkeit wird beim Ablauf geprüft. Ein Auslöser während eines Laufs führt zu einem Folgelauf. | **ACCEPTED**. Einzige Ergänzung ist die Drosselung aus B-1. | F1 (nur B-1) |
| m-6 | `.claude/skills/run-app/sync-beta-scene.mjs:77-82`, `sync-scene.mjs:100` | T6 Befund 3: Unter Linux (`--password-store=basic`) ersetzen die Szenen `safeStorage` synthetisch. Damit prüft keine Szene mehr K23 (Checkbox gesperrt + `app:settings.beta.unavailable`). Der Ersatz bleibt im Laufverzeichnis mit synthetischen Daten und ist sicherheitlich unkritisch. | Bevor der Ersatz greift, prüft `sync-beta-scene.mjs` unter Linux: Checkbox `disabled`, und der Hinweistext `deApp.settings.beta.unavailable` ist sichtbar (ein Screenshot). Erst danach wird ersetzt. | F2 |
| m-7 | `.claude/skills/run-app/sync-beta-scene.mjs` (HTTPS-Stub) | T6 Befund 5/7: Der Stub beantwortet nur `/v1/info`. POST-Körper über die gepinnte TLS-Verbindung sind nicht belegt (über HTTP-Loopback belegt sie K13a). | Der Stub beantwortet zusätzlich `POST /v1/enroll` (bzw. den ersten POST-Pfad der Einschreibung) mit `401`. Die Szene meldet nach dem Pin ein Gerät an und erwartet `syncLab:errors.authentication`. Der Stub prüft `content-length` gegen den empfangenen Körper. | F2 |
| m-8 | `src/renderer/src/components/SyncLabDialog.tsx:267-268` | Beim Zertifikatsschritt stehen zwei fast gleiche Texte untereinander: `errors.certificate` und `certificate.intro`. | `{errorText && !(certificate && error === 'certificate') && …}`. Bei `certificateChanged` bleibt die Fehlerzeile, weil sie „Es wurde nichts übertragen.“ ergänzt. | F2 |
| m-9 | `src/shared/ipc.ts:224`, `src/renderer/src/sync-badge.css:7` | Der Kommentar „Development-only sync lab, enabled by SHELLHERD_SYNC_LAB=1“ ist veraltet (T6 Befund 6). Der Chip nutzt `--color-danger-strong` statt `--color-danger` (§4.7). | Kommentar: „Dev flag only (`--shellherd-sync-lab`); the server sync itself is switched by beta.serverSync.“ Den Token auf `--color-danger` setzen, wie in §4.7. | F1 (ipc.ts), F2 (css) |
| m-10 | `src/main/sync-prototype/status-ipc.ts:272-279` | B3-Grenze: Der Renderer schaltet die Beta selbst (`sync:set-beta`). Ein kompromittierter Renderer kann das Gate also öffnen. | **ACCEPTED**. Der Schalter ist eine Nutzeraktion im Renderer. Kritische Schritte (Pin, Code, Import) bleiben an Bestätigung und Main-Zustand gebunden. Die Grenze kommt als ein Satz in `docs/plans/selfhosted-threat-model.md`. | F2 |

---

## Abdeckung der Spec (Kurzbefund)

Umgesetzt und geprüft: B1, B2, B3, B5–B8, K1–K12, K14–K16, K18–K35 (K17 erst mit B-2), E1–E12, Vertrag §4.1–§4.8. Die Texte in §5 stimmen wörtlich mit den Katalogen überein. Der Chip steht direkt nach `.header-vault`. Die Design-Tokens und den i18n-Katalog prüft `vitest` (grün). Abweichungen:
- B4 (→ B-1);
- E5 (→ R-SB-12);
- §4.9 Fingerabdruck/`stop`/`restart` (→ m-1, m-2);
- K13b/c sind erst nach B-1 belegbar (302 belegt T6 lokal).

Die Doku entspricht den UI-Texten, abgesehen von `manual.md:868` (B-3) und den Aussagen zu Chip-Klick und Import (M-1, B-3).

---

## Fix-Tasks (parallel, Dateien exklusiv)

Nach jedem Task müssen `npm run typecheck` und `npx vitest run` grün sein. F1 und F2 teilen keine Datei. F2 programmiert gegen R-SB-12 (Import verknüpft) als Vertrag, ohne Code von F1 zu brauchen.

| Task | Befunde | Dateien (exklusiv) |
| --- | --- | --- |
| **F1 Main, Installer, CI** | B-1, B-2, B-3 (Main-Teil R-SB-12), M-2 (ohne Handbuch/Manual), m-1, m-4, m-9 (ipc.ts) | `src/main/sync-prototype/transport-trust.ts`, `transport-trust.test.ts`, `transport.ts`, `transport.test.ts`, `coordinator.ts`, `coordinator.test.ts`, `lab-ipc.ts`, `lab-ipc.test.ts`, `vault-sync.test.ts`, `src/shared/ipc.ts` (nur Kommentar), `install-server.sh`, `scripts/server-installer.test.mjs`, `scripts/check-server-installer.mjs`, `server/README.md` |
| **F2 Renderer, Texte, Doku, Szenen** | B-3 (UI, Doku, Szene), M-1, M-2 (Handbuch/Manual), m-6, m-7, m-8, m-9 (css), m-10 | `src/renderer/src/components/SettingsDialog.tsx`, `SyncLabDialog.tsx`, `src/renderer/src/App.tsx`, `sync-lab-view.ts`, `sync-lab-view.test.ts`, `sync-badge.css`, `src/shared/locales/de-DE/app.json`, `en-US/app.json`, `de-DE/syncLab.json`, `en-US/syncLab.json`, `docs/handbuch.md`, `docs/manual.md`, `docs/plans/selfhosted-threat-model.md`, `.claude/skills/run-app/sync-scene.mjs`, `sync-beta-scene.mjs`, `SKILL.md` |

Abschluss (nach F1+F2, kein eigener Task): lokal `sync-beta-scene.mjs` unter Windows ohne Patch grün (5 Screenshots + m-6/m-7). Danach muss die PR-CI grün sein: `container-check` mit K17, `check (ubuntu-latest)` mit `ci-sync-scene` inklusive HTTPS-, 302- und B-Import-Schritt, `smoke-linux`, Windows-Vitest. Der Bericht nennt R-SB-12 bis R-SB-14.
