# Mindestversion von App und Server – Review (ganzer Branch)

Change-ID: 376f60c1-a838-4813-a1b9-ec7d16c610a4 · Batch: 1d91c3b8 · Branch `claude/1d91c3b8/feature/376f60c1-mindestversion` @ `142555e`
Diff: `git diff origin/staging...HEAD` (78 Dateien). Maßstab: Validierung (bindend), Spec, `docs/compatibility.md` (Branch `a597bf35`), Ledger mit Rulings und Berichten T1–T7.

**Urteil: ready after fixes** – 0 Critical, 1 Important, 5 Minor.

Ausgeführt: `npm run typecheck` grün. `npx vitest run`: 285 Testdateien grün, 20 übersprungen, 4819 Tests grün, 360 übersprungen. Die Linux-gegateten Server-Tests (`min-client.test.mjs`, `min-version.test.mjs`, Teile von `server-main.test.mjs`) habe ich statisch geprüft. Den Container-Check habe ich nicht ausgeführt, weil Docker fehlt. Das muss im PR als „nicht geprüft“ stehen (B4).

Bewusst übernommene Rulings habe ich nicht als Befund gezählt: `.dockerignore` in T2, `lab-ipc.test.ts` in T3, `version-define.d.ts` statt `app-version.d.ts`, `newestVaultId` überspringt `tooNew`.

---

## 1. Sicherheit

| Prüfpunkt | Ergebnis | Beleg |
|---|---|---|
| DoS durch ein Objekt mit hoher `minAppVersion` | hält | `vault-sync.ts:103-104`: `tooNew` wird vor `versionSchema.parse` geprüft. `:268-269`: weder `loaded` noch `foreign`. `:273-281`: Fixpunkt über die Kinder. `:298`: `stale` schließt `tooNew` aus. `removeForeignObjects` (`:626-633`) lässt alles stehen, was sich öffnen lässt. Kompaktierung und `prune` sehen nur Graph-Werte. Upload nur aus `graph.wires`. Es wird also nichts gelöscht, und der Abgleich läuft weiter (Test `vault-sync-min-version.test.ts:69-89`). |
| B2 vollständig (Punkte 1–8) | ja | `Graph.tooNew` `:93-94`, `add()` mit `appTooOld` `:115-118`, `acked`→`appTooOld` `:269`, Fixpunkt `:273-281`, Kompaktierungsprüfung `:294-295`, leerer Graph `:297`, `tooNew` im Ergebnis `:298`/`:417`/`:579`. Der Checkpoint geht über `validateState`→`add` (`:176`), Test X3 `:98-102`. |
| B3 Keybox | ja | `openKeyboxes` `:212-217`: Die Prüfung steht vor `keyboxSchema.parse`, und `appTooOld` wird im `catch` weitergeworfen. Tests für Einladung, Wiederherstellung und Adoption `:126-151`. |
| 426 zählt nicht im Backoff | ja | `server.mjs:189-194`: Die Prüfung steht vor `readJson` und jeder Route und ruft weder `failSession` noch `failPassword` auf. Der Koordinator hat keinen Fehler-Backoff (`coordinator.ts:299-307`, nur `syncChanged`). Test `min-client.test.mjs` „costs only the source budget“ (30×426, danach 400 statt 429). |
| Header nur aus dem Main | ja | `#headers` in `account-transport.mjs:33`. `clientVersion` wird nur in `lab-ipc.ts:38` und `remote/lab-ipc.ts:153` gesetzt. `SyncLabRequest` ist unverändert. Der Wert wird mit `isVersion` im Konstruktor geprüft (`:27`), Header-Injection ist damit ausgeschlossen. |
| Server-Version nie anonym | ja | `/v1/info` (`server.mjs:187`) nennt nur `clientVersion` und `minClient`, der 426-Body nur `error` und `minClient`. `serverVersion` steht nur in `POST /v1/session` nach der Signaturprüfung (`:346`). Tests `min-client.test.mjs` und `check-server-container.mjs:71-72`. |
| Unbekannte Nutzlast-Felder nie zitiert | ja | `Graph` speichert nur deklarierte Felder (`vault-sync.ts:113`). `params.version` ist immer `isVersion` (`minAppVersionOf`, `paramsOf` in `lab-host.ts:78-81`). Test `NEVER_QUOTED` `:83-89`. |
| 426-Body begrenzt gelesen | ja, mit Minor M3 | `http-common.mjs:198-207`: höchstens 256 Byte, nur JSON, ohne `content-encoding`, Fehler werden verschluckt. Das Abbruchsignal mit Timeout gilt auch für das Lesen des Bodys. |
| Keybox-Fehler nicht verschluckt | ja | siehe B3 |
| Renderer schreibt kein `minAppVersion` | ja | `crypto.ts:107-111` verwirft das gelieferte Feld nach `VaultSchema.parse`. Ein ungültiger Wert lässt das Speichern scheitern (Schema-Regex), es kommt also nichts in die Datei. Test `crypto.test.ts:126-128`. |
| kubeconfig | unberührt | `required-version.ts` liest nur `kubeconfig.source`. |

Es gibt keine Secrets im Diff und keine Exec ohne Klick. Der Bestätigungspfad ist unverändert.

## 2. Kompatibilität

- **B1-Untergrenze:** `effectiveMinAppVersion` (`required-version.ts:52-54`) wird an allen drei Schreibstellen verwendet: `Graph.create` `:123`, `sealKeybox` `:202` und `encryptVaultWithKey` `crypto.ts:109`. `SYNC_PAYLOAD_SINCE = undefined`, `BUILT_IN_MIN_CLIENT = null`. In 0.46 schreibt damit kein Pfad `minAppVersion`. 0.45 liest alle Stände und Dateien von 0.46 unverändert (strikte Schemas von 0.45 sehen dieselbe Form). Den Nachweis für die Nutzlast liefert `vault-sync.test.ts:1132-1137` mit `inline`-Kubeconfig. Für die Datei fehlt er (I1).
- **Additiv:** Das hält. `/v1/info` und die Sitzungsantwort bekommen nur zusätzliche Felder. `openSession` von 0.45 prüft keine exakten Schlüssel. Ohne `minClient` ignoriert der Server den Header vollständig (Regel 4). Nutzlast und Keybox sind jetzt `loose`, das erweitert nur, was gelesen wird. `stateSchema` bleibt `strict`.
- **Alter Server:** Die Probe liefert `clientVersion: false` und kein `minClient`. `serverTooOldVersion` greift nur bei fehlenden Fähigkeiten, die vorher `unavailable` ergaben. Fehlt `serverVersion`, wird das Feld weggelassen (Test in `account-transport.test.mjs`).
- **Alter Client ohne Header:** Er gilt als `0.45.0`. Ohne `minClient` gibt es keine Änderung (Test `min-version.test.mjs` „without minClient …“).

## 3. Zusammenspiel

- **Server → Transport → Host:** Der 426-Body liefert `error.minClient`. `#tooOld` (`lab-host.ts:149-154`) nimmt ihn, sonst `info.minClient`, sonst `connection`. Aufgerufen wird es in allen sieben Handlern und in `#failed`. `connect` prüft erst `minClient`, dann die Fähigkeiten (`:246-248`), dann die Identität. `params` werden durchgereicht (`:278`).
- **Host → Koordinator → Renderer:** `failureOutcome(code, params)`, `syncOutcome` mit `tooNew` nach `review` (E12). `reasonParams` gibt es nur zusammen mit `reason` und nur bei `attention`. `sync-badge.ts` liefert `titleParams`. `SyncBadge.tsx` und `ErrorLine`/`AppTooOldNotice`/`ServerVersionLine` verwenden nur vorhandene Klassen. `current.sync = summary` (`lab-host.ts:616`) übernimmt `tooNew`.
- **Vault-Datei, Sync und 0.45:** `parseVaultDocument` entfernt das Feld immer (`migrations.ts:56-61`), der Vault im Speicher hat es also nie. `VaultSchema` deklariert es, deshalb holt `preserveUnknownFields`/`knownVaultFields` es nicht zurück. `splitDocument` löscht es ohne Bindung, `validatePortableVault` entfernt es aus einer Kopie (K5). Der Autorenstempel bleibt gültig, weil der Digest aus `raw.portable` vor der Validierung gebildet wird.
- **Define `__SHELLHERD_VERSION__`:** gesetzt für `main`, `preload` und `renderer` (`electron.vite.config.ts`) sowie in `vitest.config.ts`. Die Deklaration in `src/shared/version-define.d.ts` liegt in beiden tsconfigs, der Typecheck ist grün. Kein `.mjs` und kein Server-Modul benutzt das Define. Es gibt keine weiteren Nicht-Vite-Konsumenten von `src/shared/**/*.ts` (`scripts/`, `.claude/skills/` geprüft).
- **Docker:** Das Dockerfile kopiert `version-compare.mjs` und `package.json`, `.dockerignore` gibt beide frei. `readServerVersion` liest `/app/package.json` (`../package.json` relativ zu `/app/server/main.mjs`). Weitere Server-Importe gibt es nicht. `compose.socket.yaml` ist ein Override und erbt die Zeile aus `compose.yaml`. Der Installer ruft `docker compose -f "$dir/compose.yaml"` auf, damit liest Compose die `.env` aus `$dir`. K2 ist erfüllt.

## 4. Abdeckung (Abschnitt 9)

Vorhanden sind: B2 (Kette, Fixpunkt, `acked`, Checkpoint), B3 (drei Wege), K1 (beide Import-Fälle), K4 (ungültig, zu neu, gleich, kleiner, `'99.0.0'` verworfen, v1-Dokument), K5, K7 (sieben Handler plus `connection` ohne Version), Transport (ungültige Option, kein Header ohne Option, alle Aufrufstellen, Probe ohne Header, 426-Body), alte Form (Client ohne Header, `/v1/info` ohne Felder, Sitzung ohne `serverVersion`).

Server, statisch geprüft (Linux-gegatet): `abc` ohne `minClient` wird angenommen. Geprüft wird das mit 401 auf `/v1/devices` statt 200, ein gleichwertiger Nachweis, dass kein 400 kommt. Ein doppelter Header ergibt 400. Der Socket-Zweig ist getestet, ebenso `''` als nicht gesetzt (diese beiden Tests laufen plattformunabhängig). `readServerVersion` ist getestet (plattformunabhängig). `serverVersion` steht nur in der Sitzungsantwort. 426 bringt keinen Backoff. Die Assertions prüfen jeweils das Verlangte.

Lücke: I1.

## 5. Doku

CHANGELOG DE/EN haben `Neu`, `Hinweis` und `Veraltet:` für A/B/C. README, Handbuch, Manual, `server/README.md` (Abschnitt „Mindestversion der App“ mit den Kernsätzen aus Abschnitt 4 im Wortlaut, `.env`, kein `conf`-Schlüssel), Architektur 6.1/6.3/8, Protokoll (Header, 426, M1) und Bedrohungsmodell (Inventarzeile im Wortlaut, Grenzen, M2) passen zum Code. Die Startzeile „Clients older than 0.46.0 are refused (426).“ stimmt mit `server/main.mjs:238` überein. `since` 0.34.0 steht in Code, Test, Szene und Doku. Kleinere Ungenauigkeiten: M4, M5.

---

## Befunde

### Important

**I1 – Der B1-Pflichttest für die Vault-Datei fehlt. Der vorhandene Test belegt nichts.**
- `src/main/vault/crypto.test.ts:115-117`: Der Test „writes no field when only a rule below the floor applies“ speichert `exampleVault`. Das hat keine Kubernetes-Verbindung mit `inline`/`file` (`src/shared/vault/example.ts` ohne `kubeconfig`). Die Regel 0.32.0 greift also gar nicht.
- Außerdem ersetzt der Mock in derselben Datei `requiredAppVersion` mit „echte Regeln + injizierte“. Der Test wäre also auch dann grün, wenn `encryptVaultWithKey` `requiredAppVersion` statt `effectiveMinAppVersion(...)` schreiben würde, solange kein Inline-Vault gespeichert wird.
- **Fehlerszenario:** Eine spätere Änderung entfernt in `crypto.ts:109` `effectiveMinAppVersion` oder senkt `MIN_APP_VERSION_FLOOR`. Dann schreibt 0.46 `minAppVersion: '0.32.0'` in jede Datei mit direktem Kubernetes-Zugang. Keine Test-Suite meldet das. Validierung B1 und Abschnitt 9 verlangen diesen Test ausdrücklich („`inline`-Kubeconfig ergibt kein Feld in Nutzlast **und Datei**“). Die Nutzlast-Seite ist in `vault-sync.test.ts:1132` abgedeckt, die Datei-Seite nicht.
- **Fix-Richtung:** Im `crypto.test.ts`-Block „minAppVersion on save“ einen Vault mit einer Kubernetes-Verbindung `kubeconfig: { source: 'inline', text: … }` speichern (gültig nach `VaultSchema`/`assertConsistent`). Dann `'minAppVersion' in rawPayload(...)` als `false` erwarten und zusätzlich `requiredAppVersion(vault)` als `'0.32.0'`, damit belegt ist, dass die Regel greift und die Untergrenze sie verwirft.

### Minor

**M1 – `graph.validate()` meldet `history` statt `appTooOld`, wenn eine zu neue Kompaktierung einen fehlenden Elternteil abdeckt (neu beitretendes Gerät).**
- `src/main/sync-prototype/vault-sync.ts:296`. Szenario (erst ab einer späteren Version mit Regel über der Untergrenze):
  1. Gerät N (0.47) hat V2 mit Bedarf 0.47, darauf V3…V10 ohne Bedarf (Feature wieder entfernt), dann wieder Stände mit Bedarf.
  2. N kompaktiert. Die Kompaktierung C ist `tooNew`, V2 wird gelöscht, V3 bleibt im Retain-Fenster.
  3. Ein Gerät mit 0.46 tritt per Code bei oder importiert (`acked = []`). V3 wird geladen, sein Elternteil V2 fehlt, steht nicht in `tooNew` und ist nicht in `graph.compacted`, weil C unlesbar ist.
  4. `validate()` wirft `history`. Punkt 6 greift nur für die `acked`-Prüfung, Punkt 7 nur bei leerem Graphen.
- Ergebnis: die Meldung „Verlauf unvollständig“ statt „aktualisiere Shellherd“. Ein Gerät mit Checkpoint ist nicht betroffen (dort greift Punkt 6 vorher).
- **Fix-Richtung:** In `pull` `graph.validate()` umschließen. Ein `SyncFailure('history')` wird bei `graph.tooNew.size > 0` zu `appTooOld` mit `maxVersion(tooNew)`. Test: Kette mit gelöschtem `tooNew`-Elternteil und zu neuer Kompaktierung, Import ergibt `appTooOld`.

**M2 – Ein Schlüsselinhaber kann mit einem einzigen `tooNew`-Objekt die Meldung `history` (Rollback-Hinweis) in `appTooOld` umwandeln. Das Bedrohungsmodell nennt das nicht.**
- `src/main/sync-prototype/vault-sync.ts:295` (verlangt von B2 Punkt 6) und `docs/plans/selfhosted-threat-model.md:285`.
- **Szenario:** Ein bösartiger Server löscht bestätigte Stände, und ein widerrufenes Gerät mit altem Epochenschlüssel legt ein Objekt mit `minAppVersion: '99.0.0'` ab. Der Nutzer sieht „aktualisiere Shellherd“ statt des Hinweises auf manipulierte Historie. Der Lauf bleibt fatal, es geht nichts verloren. Nur das Warnsignal ist verdeckt.
- Außerdem behauptet `:285` „Nur eine zu neue Keybox und ein Import ohne lesbaren Stand brechen ab“. Fatal sind aber auch:
  - ein Abgleich mit fehlenden bestätigten Ständen bei vorhandenem `tooNew`,
  - ein Beitritt ohne lesbaren Stand,
  - ein Checkpoint mit `tooNew` nach einem Downgrade.
- **Fix-Richtung:** Nur Doku. Die Grenze in die Liste unter „Mindestversion (0.46)“ aufnehmen (verdeckt `history` nur zusammen mit Löschmacht und Schlüssel, behoben mit Stempel v3/Bruch B) und die Liste der fatalen Fälle vervollständigen.

**M3 – Der 426-Body-Reader wird bei Abbruch nicht freigegeben.**
- `scripts/sync-prototype/http-common.mjs:202-203`: `readMinClient` holt `response.body.getReader()` und kehrt bei mehr als 256 Byte vorzeitig zurück, ohne `reader.cancel()`.
- Das äußere `finally` (`:32`) ruft `response.body?.cancel()` auf einen gesperrten Stream auf. Das wird abgelehnt und verschluckt. Ein Server, der einen endlosen 426-Body streamt, hält die Verbindung bis zum Timeout (5 s) offen.
- Die Wirkung ist begrenzt (Timeout, `connection: close`).
- **Fix-Richtung:** In `readMinClient` `try { … } finally { await reader?.cancel().catch(() => {}) }`, oder den Reader zurückgeben und im äußeren `finally` abbrechen.

**M4 – Doku: „kostet nur das Budget je Quelle“ ist ungenau.**
- `server/README.md:264` und `docs/plans/selfhosted-protocol.md:234`. Vor der Prüfung zieht der Server auch das globale Budget (`server.mjs:183`, `++requests <= limits.global`). Bei `POST /v1/session` bzw. `POST /v1/devices` kommen außerdem `session:`/`enroll:` je Quelle dazu.
- Viele alte Clients können damit das globale Minutenbudget belasten. Das ist richtig so und war bei 401 schon so, steht aber anders in der Doku.
- **Fix-Richtung:** „kostet nur die bereits genommenen Rate-Limit-Budgets (je Quelle und global), keinen Fehlversuch und keinen Backoff“.

**M5 – Der Kopf des Bedrohungsmodells nennt noch „Stand 2026-12-09 (H6)“.**
- `docs/plans/selfhosted-threat-model.md:3`, offen aus dem T6-Bericht. Der neue Abschnitt „Mindestversion (0.46)“ ist im Kopf nicht genannt (im Protokoll ist er nachgezogen, `selfhosted-protocol.md:3`).
- **Fix-Richtung:** „Stand: 2026-12-18 (0.46: Mindestversion; H6)“.

---

## Für den PR

- Container-Check `scripts/check-server-container.mjs` nicht ausgeführt (kein Docker). Er steht als „nicht geprüft“ im PR und läuft im Release-Workflow (`release.yml` reagiert auf `server/Dockerfile` und `.dockerignore`).
- Linux-gegatete Server-Tests: Laut Ledger liefen sie per Shim lokal grün (10/10 und 4/4). Der Nachweis ist die Linux-CI.

---

## Nachprüfung (Fix-Commit `dac2d0a`)

**Urteil: ready** – 6 von 6 Befunden ADDRESSED, 0 NOT ADDRESSED, 0 ACCEPTED. Keine neuen Fehler im Fix-Diff.

Ausgeführt: `npx vitest run src/main/sync-prototype src/main/vault/crypto.test.ts scripts/sync-prototype/account-transport.test.mjs` ergibt 16 Dateien grün, 525 Tests grün, 2 übersprungen. Den vollen Lauf (4822 Tests) und den Typecheck übernehme ich aus dem Bericht des Umsetzers. Der Fix-Diff berührt keine Typen außerhalb der Tests.

| Befund | Status | Beleg |
|---|---|---|
| I1 | ADDRESSED | `crypto.test.ts:120-127`: Der Vault bekommt eine Kubernetes-Verbindung mit `kubeconfig: { source: 'inline' }`. `requiredAppVersion(vault)` ist `'0.32.0'`, die Regel greift also. Danach gilt `'minAppVersion' in rawPayload(...) === false`. `unlockVaultWithKey` liest die Verbindung zurück, damit ist belegt, dass das Objekt schema-gültig ist (trotz `as`-Cast). Würde `crypto.ts:109` `requiredAppVersion` ohne `effectiveMinAppVersion` schreiben, wäre der Test rot. |
| M1 | ADDRESSED | `vault-sync.ts:297-300`: Nur ein `SyncFailure` mit `code === 'history'` aus `graph.validate()` wird umgewandelt, und nur bei `tooNew` truthy. `tooNew = maxVersion(graph.tooNew.values())` (`:294`), und `maxVersion` liefert bei leerer Menge `undefined` (`version-compare.mjs:19-23`). Ohne zu neue Objekte wird der Fehler unverändert weitergeworfen. `wrongVault` und andere Codes aus `validate()` werden nie umgewandelt. `validateState` (`:176`) ruft `graph.validate()` direkt auf, ein beschädigter Checkpoint meldet also weiter `history`. Test `vault-sync-min-version.test.ts:118-124`: V3 bleibt, Elternteil V1 ist gelöscht, die Kompaktierung braucht 0.47.0, der Import ergibt `appTooOld` mit `0.47.0`. Die bestehenden `history`-Tests ohne zu neue Objekte bleiben grün (`vault-sync.test.ts:162, 233, 716, 774, 777, 785`; `vault-sync-min-version.test.ts:104-107`). |
| M2 | ADDRESSED | `selfhosted-threat-model.md:285-286`: Die Liste der fatalen Fälle ist vollständig (Keybox, Import oder Beitritt ohne lesbaren Stand, fehlende bestätigte Stände mit zu neuen Objekten, Checkpoint nach einem Downgrade). Die Verdeckungsgrenze ist mit Voraussetzungen (Schlüssel plus Löschmacht), Wirkung und Abhilfe (Stempel, Bruch B) genannt. Die Formulierung „`history` in `appTooOld` verwandeln“ deckt auch den neuen `validate()`-Pfad aus M1 ab. |
| M3 | ADDRESSED | `http-common.mjs:6, 14`: `reader` ist außerhalb des `try` deklariert, und `finally { await reader?.cancel().catch(() => {}) }` läuft auf allen Pfaden. Vor `getReader()` ist `reader` `undefined`, der Aufruf entfällt dann. Test `account-transport.test.mjs:444-450` mit einem endlos ziehenden Stream: `cancelled === true`, Status 426, kein `minClient`. |
| M4 | ADDRESSED | `server/README.md:264` und `selfhosted-protocol.md:234` sagen jetzt wörtlich „kostet nur die bereits genommenen Rate-Limit-Budgets (je Quelle und global)“, ohne Fehlversuch und ohne Backoff. Das stimmt mit `server.mjs:183-194` überein. |
| M5 | ADDRESSED | `selfhosted-threat-model.md:3`: „Stand: 2026-12-18 (0.46: Mindestversion; H6)“, wie verlangt. |

### Neue Fehler im Fix-Diff

Keine.

Hinweis, nicht gezählt: Die Bedingung `&& tooNew` in `vault-sync.ts:298` sichert kein eigener Test ab, der `history` genau aus `validate()` ohne zu neue Objekte erwartet. Die bestehenden Tests treffen überwiegend die `acked`-Prüfung in `:295`. Die Bedingung ist durch Lesen eindeutig, deshalb ist das kein Befund. Ein Test mit fehlendem, nicht bestätigtem Elternteil beim Import ohne `minAppVersion` wäre eine billige Absicherung.
