# Mindestversion von App und Server – Validierung (bindend)

Change-ID: 376f60c1-a838-4813-a1b9-ec7d16c610a4 · Batch: 1d91c3b8 · Zielversion 0.46.0
Geprüft: `376f60c1-mindestversion-design.md`, Recherche `.superpowers/sdd/1d91c3b8/376f60c1-mindestversion/research.md`, Code von `origin/staging` @ `6b6dcd4` (PR #87 ist dort bereits gemergt), Regeln `docs/compatibility.md` (Branch `a597bf35`).

**Dieser Anhang ist bindend und geht Spec und Recherche vor.** Wo er schweigt, gilt die Recherche.

**Urteil: ready after corrections** – 7 Blocker, 9 Korrekturen, 12 Entscheidungen, 5 Minor.

Die Einstufung „additiv, kein Bruch“ hält nur mit B1. Ohne B1 schreibt 0.46 für jeden Vault mit direktem Kubernetes-Zugang ein `minAppVersion` in die Nutzlast, und 0.45 kann diese Stände nicht mehr lesen. Das wäre ein Sync-Bruch nach Regel 6.

---

## 0. Ausgangslage

- PR #87 ist auf `origin/staging` gemergt (`6b6dcd4`, 0.45.0). Der lokale Ref `staging` steht noch auf `b0897ce`. Der Feature-Branch basiert auf dem alten Stand (B6).
- `docs/compatibility.md` (#86) ist noch nicht auf `staging`. X1 bleibt ein Folge-Commit.
- Die Version wird heute im Main über `app.getVersion()` gelesen (`src/main/index.ts:369`, `:563`), im Renderer über die Preload-Brücke `getVersion` (`App.tsx:416`). In `src/shared` gibt es keine Version. Ein Define existiert bisher nur für `__SHELLHERD_LABS__`: in `electron.vite.config.ts` **nur für `main`**, in `vitest.config.ts` global, deklariert in `src/main/labs-flag.d.ts`. Diese Datei liegt nur im Node-tsconfig, nicht im Web-tsconfig.
- Der Server läuft im Container ohne Vite. `server.mjs`, `main.mjs` und alles, was sie importieren, dürfen das Define nie benutzen.

---

## 1. Blocker (vor bzw. in Welle 1 zu lösen)

### B1 Die Vorlage-Regel 0.32.0 bricht 0.45 (Sync) – Untergrenze einführen
- **Befund:** `requiredAppVersion` liefert `'0.32.0'` für jeden Vault mit `kubeconfig.source` `inline`/`file`. Nach E3/E4 steht dann `minAppVersion: '0.32.0'` in jeder `version`-Nutzlast solcher Vaults. Das `versionSchema` von 0.45 ist `.strict()` (`vault-sync.ts:65`). Für 0.45 sind diese Stände deshalb „nicht lesbar“ (`tryAdd` → `null` → `foreign`, bei bestätigten IDs `history`). Das ist ein Bruch, keine Ergänzung. Dasselbe gilt sinngemäß für die Vault-Datei: Der Wert wäre wirkungslos, weil jeder Leser des Felds mindestens 0.46 ist.
- **Fix:**
  - In `required-version.ts` gibt es `MIN_APP_VERSION_FLOOR = '0.46.0'` und `effectiveMinAppVersion(required)`. Die Funktion liefert den Wert nur, wenn er **echt größer** als die Untergrenze ist, sonst `undefined`.
  - Beide Schreiber (Nutzlast und Vault-Datei) schreiben ausschließlich `effectiveMinAppVersion(...)`.
  - Die Regel 0.32.0 bleibt als Vorlage und wird in `requiredAppVersion` getestet. In 0.46 schreibt sie nie etwas.
- **Pflichttest (Regel 8):**
  - Ein Vault mit `inline`-Kubeconfig ergibt eine Nutzlast **ohne** `minAppVersion` und eine Vault-Datei **ohne** `minAppVersion`.
  - Mit einer injizierten Regel `since: '0.47.0'` steht das Feld in beiden.

### B2 „Nicht fatal“ hält nur mit transitivem `tooNew` und ohne `history`-Falle
- **Befund 1:** Ein normaler Stand V3 (ohne Bedarf) mit dem Elternteil V2 (`tooNew`) landet im Graphen. `Graph.validate()` findet V2 nicht und ist nicht kompaktiert. Ergebnis: `ensure(..., 'history')`, der Lauf ist fatal (`vault-sync.ts:129`).
- **Befund 2:** Ein neueres Gerät kompaktiert und löscht Stände, die das alte Gerät bestätigt hat. Die Kompaktierungsversion ist `tooNew`, also kennt `graph.compacted` sie nicht. Ergebnis: `ensure(acked … compacted, 'history')` (`:260`), ebenfalls fatal. Das ist der Normalfall, sobald das neue Gerät mehr als 32 Stände hat.
- **Fix (verbindlich, T4):**
  1. `Graph` bekommt `readonly tooNew = new Map<string, string>()` (ID → nötige Version).
  2. `tryAdd`: nach `openSyncObject` und **vor** `versionSchema.parse` steht `const need = minAppVersionOf(opened)`. Ist `need && this.context.appVersion && compareVersions(need, this.context.appVersion) > 0`, dann `this.tooNew.set(id, need); return null`.
  3. `add()`: Liefert `tryAdd` `null` und ist die ID in `tooNew`, folgt `throw new SyncFailure('appTooOld', { version })`, sonst wie bisher `wrongVault`. Damit wird ein Checkpoint nach einem Downgrade (X3) richtig gemeldet.
  4. `pull()`: Eine ID in `graph.tooNew` wird weder `loaded` noch `foreign`. Ist sie in `acked`, folgt `appTooOld` statt `history`.
  5. `pull()`: Nach der Leseschleife und **vor** der Quarantäne läuft ein Fixpunkt. Jeder neu geladene Stand, von dem ein Elternteil in `graph.tooNew` steht, wird mit `drop` aus dem Graphen genommen und mit dem Maximum der Versionen seiner Eltern in `tooNew` eingetragen. Das wird wiederholt, bis sich nichts mehr ändert.
  6. `pull()`: Schlägt die Prüfung `acked … compacted` fehl und ist `graph.tooNew.size > 0`, folgt `SyncFailure('appTooOld', { version: maxVersion(graph.tooNew.values()) })` statt `history`.
  7. Nach jedem `pull` gilt: Hat der Graph keinen Stand (`values.size === 0`), aber `tooNew.size > 0`, folgt `appTooOld`. Das betrifft den ersten Beitritt per Code, die Übernahme einer neuen Epoche und den Import (siehe K1).
  8. `pull` liefert zusätzlich `tooNew?: string` (Maximum). `outcome` übernimmt es als `...(tooNew ? { tooNew } : {})`.
- **Pflichttests:**
  - Kette V1 → V2(`tooNew`) → V3(ohne Feld): Ergebnis `tooNew: '0.47.0'`, V3 nicht im Graph, kein `history`, die eigene Änderung wird hochgeladen.
  - Fehlende bestätigte ID mit vorhandenem `tooNew`: `appTooOld`.
  - Checkpoint enthält ein `tooNew`-Objekt: `appTooOld`.

### B3 Keybox-Prüfung wird heute verschluckt
- **Befund:** `openKeyboxes` (`vault-sync.ts:192-195`) fängt **jeden** Fehler mit „not this code“ ab. Ein `SyncFailure('appTooOld')` darin verschwindet. Ergebnis wäre `recoveryCode`/`inviteKey` statt `syncAppTooOld`.
- **Fix:**
  - Im `try`: `const opened = openSyncObject(...); const need = minAppVersionOf(opened);`. Ist `need` zu neu, folgt `throw new SyncFailure('appTooOld', { version: need })`.
  - Im `catch`: `if (error instanceof SyncFailure && error.code === 'appTooOld') throw error;`.
  - Danach kommt `keyboxSchema.parse(opened)`.
  - Der Schlüssel wurde mit dem Code geöffnet, das Objekt gehört also zu diesem Code. Abbrechen ist richtig.
- **Pflichttest:** Adoption, Import und Einladungsschlüssel mit einer zu neuen Keybox ergeben jeweils `appTooOld` mit `params.version`.

### B4 Server-Image: `version-compare.mjs` fehlt im Dockerfile
- **Befund:** `server/Dockerfile:9-10` kopiert jede Server-Datei einzeln. Importiert `server.mjs` bzw. `main.mjs` `src/shared/version-compare.mjs`, startet das Image nicht.
- **Fix (T2):** `COPY src/shared/version-compare.mjs ./src/shared/version-compare.mjs` und `COPY package.json ./package.json`.
- **Prüfung:** `scripts/check-server-container.mjs` prüft nach der Sitzung `serverVersion === <package.json>.version`. Ist Docker nicht verfügbar, gilt das in T10 als „nicht geprüft“ und steht so im PR.

### B5 Welle 1 muss allein grün sein (Typecheck, Katalogtest)
- **Befund:**
  - `syncErrorKeys` ist `satisfies Record<SyncLabErrorCode, string>` (`sync-lab-view.ts:97`). Neue Codes in T1 ohne Einträge machen den Typecheck rot.
  - `i18n-catalog.test.ts (d)` meldet Keys ohne Literal im Nicht-Test-Code als verwaist. Das betrifft `syncLab:serverVersion` und `core.vaultNeedsNewerApp`, deren Nutzer erst in T7 bzw. T5 kommen.
  - Der Koordinator (T3) liest `tooNew` aus einem Ergebnis, dessen Typ T4 erst ändern würde.
- **Fix:** T1 legt in Welle 1 an:
  - die drei Einträge in `syncErrorKeys`,
  - `export const SERVER_VERSION_KEY = 'syncLab:serverVersion' as const` in `sync-lab-view.ts`,
  - `export const VAULT_NEEDS_NEWER_APP = 'core.vaultNeedsNewerApp' as const satisfies ErrorCode` in `required-version.ts`,
  - `VaultSyncResult.tooNew?: string` in `vault-sync.ts` (nur das Interface).
  - T5 und T7 benutzen diese Konstanten statt eigener Literale.

### B6 Branch-Basis
- Vor Welle 1: `git fetch` und den Branch auf `origin/staging` (`6b6dcd4`) rebasen. Er enthält bisher nur den Spec-Commit.
- Die Baseline auf dem neuen Stand muss grün sein (`npm run typecheck`, `npx vitest run`). Nicht grün heißt: anhalten und den Befund ins Ledger schreiben.
- Die Validierung wurde gegen `origin/staging` gelesen, nicht ausgeführt (nur lesend, kein Checkout).

### B7 Version bei 426: Der Body wird heute nie gelesen
- **Befund:**
  - `boundedJson` wirft bei `!response.ok` nur `{ status }` (`http-common.mjs:8`).
  - `info.minClient` fehlt, wenn der Server nach der Probe mit neuer Variable gestartet wurde oder die Probe nichts gemeldet hat.
  - Der Text `syncClientTooOld` braucht aber `{{version}}`.
- **Fix (T3):**
  - `boundedJson` liest bei `response.status === 426` den Body begrenzt. Bedingungen: höchstens 256 Byte, `content-type` `application/json`, Fehler werden verschluckt.
  - Ist `isVersion(body.minClient)`, setzt es `error.minClient`.
  - Der Host verwendet `error.minClient ?? c.info?.minClient`.
  - Ist beides `undefined`, wird der Fehler als `connection` gemeldet. `syncClientTooOld` gibt es also nie ohne gültige `params.version`.

---

## 2. Korrekturen

### K1 Import nur fatal, wenn nichts Lesbares da ist (Sicherheit)
- **Befund:** Der Plan „Import fatal bei jedem zu neuen Objekt der Zielepoche“ schafft eine neue DoS-Fläche.
  - Ein widerrufenes Gerät behält den Epochenschlüssel bis zur Rotation (die nur empfohlen wird, `rotationAdvised`).
  - Mit einem einzigen Objekt `minAppVersion: '99.0.0'` könnte es das Einrichten jedes neuen Geräts blockieren.
  - Heute zählt ein solches Objekt beim Import nur als `skipped`.
  - Das widerspricht der Begründung von R5.
- **Fix:**
  - Der Import folgt derselben Regel wie der Abgleich (B2 Punkt 7): Fatal ist er nur, wenn nach `pull` kein Stand lesbar ist.
  - Sonst importiert er den lesbaren Kopf, und das Ergebnis trägt `tooNew`. Der Dialog zeigt den Hinweis (E9).
  - Die Keybox bleibt fatal (B3).
  - Spec E3 und R5 gelten mit dieser Änderung.
- **Tests:**
  - Import mit lesbarem Kopf und einem `tooNew`-Objekt: `synced` und `tooNew`.
  - Import nur mit `tooNew`-Objekten: `appTooOld`.

### K2 Serverbetrieb: Die Variable gehört nicht in `shellherd-server.conf`
- **Befund:**
  - `install-server.sh` `read_conf` (`:222-245`) akzeptiert nur `MODE|ORIGIN|PORT|ACCOUNT|IMAGE|VERSION|TLS|EMAIL`. Jede weitere Zeile ergibt „ist beschädigt“, der Installer bricht ab. Der Doku-Vorschlag in Recherche 11 („in `shellherd-server.conf`“) würde Installationen kaputt machen.
  - Die Compose-Dateien führen `environment:` explizit auf.
  - Der Installer schreibt `compose.yaml` bei jedem Lauf neu. Das ist genau der dokumentierte Upgrade-Weg.
- **Fix (T2):**
  - `server/compose.yaml`, `server/compose.wireguard.yaml` und beide Compose-Vorlagen in `install-server.sh` (`write_compose`, `write_compose_https`) bekommen unter `environment:` die Zeile `SHELLHERD_SERVER_MIN_CLIENT: ${SHELLHERD_SERVER_MIN_CLIENT:-}`.
  - Gesetzt wird der Wert in einer Datei `.env` neben `compose.yaml`. Compose liest sie automatisch, auch bei `docker compose -f "$dir/compose.yaml"`. So übersteht er einen erneuten Installer-Lauf.
  - `serveConfig` behandelt `''` wie „nicht gesetzt“.
  - Es gibt keinen neuen Schlüssel in `shellherd-server.conf` und keine neue Installer-Option.
  - `scripts/server-installer.test.mjs` wird angepasst, falls es den Compose-Text vergleicht.
- **Doku (T6, `server/README.md`):** Wortlaut in Abschnitt 4.

### K3 Define für alle Bundles und Tests
- **Fix (T1):**
  - `electron.vite.config.ts` liest `const appVersion = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version` und setzt `__SHELLHERD_VERSION__: JSON.stringify(appVersion)` in **`main`, `preload` und `renderer`** (jeweils `define`). `__SHELLHERD_LABS__` bleibt nur bei `main`.
  - `vitest.config.ts` setzt dasselbe neben `__SHELLHERD_LABS__`.
  - Die Deklaration steht in `src/shared/app-version.d.ts`. Sie muss in beiden tsconfigs liegen; `src/shared/**/*.ts` ist in beiden enthalten.
- **Begründung:** `src/shared` wird auch in den Renderer gebündelt (`version.ts` z. B. von `ReleaseNotes.tsx`). Ohne Define im Renderer entsteht ein `ReferenceError` erst zur Laufzeit, und der Typecheck merkt ihn nicht.
- **Verbot:** `version-compare.mjs`, `server.mjs`, `main.mjs`, `account-transport.mjs`, `http-common.mjs` und alle `scripts/**/*.mjs` benutzen das Define nie. Die Version des Clients kommt als Option (E3).
- `app.getVersion()` bleibt an den bestehenden Stellen unverändert. `APP_VERSION` ist dieselbe Zahl aus `package.json`.

### K4 Vault-Datei: Feld beim Lesen entfernen, beim Schreiben neu berechnen
- **Befund:** Ein deklariertes `minAppVersion: z.string().regex(VERSION_RE).optional()` würde einen Vault mit ungültigem Wert (z. B. `"abc"` oder eine Zahl) unöffenbar machen. Laut Spec gilt ein ungültiger Wert aber als „nicht gesetzt“.
- **Fix (T5):**
  - `parseVaultDocument(input, appVersion = APP_VERSION)`:
    1. `const need = minAppVersionOf(input)`. Ist `need` gültig und größer als `appVersion`, folgt `throw new AppError(VAULT_NEEDS_NEWER_APP, { version: need })`. Das geschieht **vor** der `version`-Weiche.
    2. Danach wird `minAppVersion` aus einer flachen Kopie von `input` **immer** entfernt (gültig oder nicht), dann geht es weiter wie bisher.
  - Der Vault im Speicher hat das Feld damit nie. Renderer, `preserveUnknownFields`, `knownVaultFields`, Sitzung und `documentHash` sehen es nicht.
  - `encryptVaultWithKey`: `const validated = VaultSchema.parse(vault)`, danach `minAppVersion` entfernen (ein vom Renderer geliefertes Feld wird nie übernommen), dann `const need = effectiveMinAppVersion(requiredAppVersion(validated))`. Verschlüsselt wird `need ? { ...rest, minAppVersion: need } : rest`.
  - Schema und Typ deklarieren das Feld trotzdem (`minAppVersion?: string`, Regex `VERSION_RE`). Damit holt `preserveUnknownFields` es nie zurück (#87, R5).
- **Tests:** Ein Wert ungültig, zu neu, gleich, kleiner oder fehlend; Rundlauf; ein gelieferter Wert `'99.0.0'` wird beim Speichern verworfen.

### K5 Portable Form von 0.45 mit `minAppVersion` an der Wurzel
- **Befund:**
  - 0.45 bewahrt ein unbekanntes Wurzelfeld und schickt es in der portablen Form mit (#87). Das passiert z. B., wenn dieselbe Datei auf 0.46 und 0.45 geöffnet wird oder bei einem Downgrade.
  - 0.46 trennt `minAppVersion` in `splitDocument` ab. `validatePortableVault` vergleicht dann `expected.document` mit `document` (`vault-merge.ts:212`) und lehnt ab („Device fields refused“).
  - Ergebnis: Stände von 0.45 wären für 0.46 fremd.
- **Fix (T5):**
  - `validatePortableVault` entfernt ein `minAppVersion` an der Wurzel der **eingehenden** `document`-Kopie vor dem Vergleich und gibt die Form ohne das Feld zurück.
  - `splitDocument` löscht das Feld und legt **keine** Bindung dafür an. `materializeVault` setzt es nicht wieder ein.
  - Der Autorenstempel bleibt gültig, weil `tryAdd` den Digest aus `raw.portable` vor der Validierung bildet (`vault-sync.ts:95`).
- **Test:** Eine portable Form mit Wurzel `minAppVersion: '0.32.0'` wird angenommen, die zurückgegebene Form hat das Feld nicht.

### K6 `since` ist 0.34.0, nicht 0.33.0
- **Befund:** 0.33.0 war nur Lab. Das erste veröffentlichte und signierte Server-Image gibt es seit 0.34.0 (CHANGELOG 0.34.0). Der `/v1/info` von `v0.34.0` meldet alle vier Flags.
- **Fix:** In `REQUIRED_SERVER_FEATURES` gilt überall `since: '0.34.0'`. Tests und Szene erwarten `0.34.0`.

### K7 426 an jeder Stelle des Hosts abbilden
- **Befund:** Die Recherche nennt nur `openSession`, `signIn` und `performSync`. 426 kommt aber auch aus `signInWithInvite`, `createAccount`, `admin` und `devices` (alle über `AccountStore`) und würde dort als `connection` enden.
- **Fix (T3):**
  - Die private Methode `#tooOld(c: Connection, error: unknown): SyncLabReply | undefined` wird **als erste Anweisung** jedes `catch` aufgerufen: `signIn`, `signInWithInvite`, `createAccount`, `admin`, `openSession`, `devices`, `performSync`, außerdem in `#failed`.
  - Bedingung: `this.#connection === c && !isFailure(error) && statusOf(error) === 426`.
  - Die Methode wirft keinen Zustand weg. Sitzung und Einschreibung bleiben.
- **Tests:** Je eine Aktion pro Handler mit 426 ergibt `syncClientTooOld` und `params.version`. Ein 426 ohne Version ergibt `connection`.

### K8 Texte zur App-Version: Semantik „braucht“, nicht „gespeichert mit“
- **Befund:** `minAppVersion` ist die nötige Version, nicht die Version des Schreibers. Ein Gerät mit 0.52 schreibt `0.47.0`, wenn der Inhalt nur das verlangt. Die Texte in Recherche 6 für `syncAppTooOld` und `vaultNeedsNewerApp` würden dann eine falsche Zahl als Schreiberversion nennen.
- **Fix:** Wortlaut in Abschnitt 4.

### K9 Integrationstest Client und Server in eigener Welle
- **Befund:** Ein Ende-zu-Ende-Test (`AccountStore` mit `clientVersion` gegen `createSyncServer({ minClient })`) braucht T2 und T3 zugleich. In Welle 2 wäre er zwischen den Tasks rot.
- **Fix:**
  - Der neue Task T9 in Welle 3 besitzt `scripts/sync-prototype/min-version.test.mjs`.
  - T2 und T3 testen in Welle 2 nur ihre Seite: T2 mit rohem `fetch` und Headern, T3 mit gefälschtem `fetch`.

---

## 3. Vertrag (exakt)

### 3.1 `src/shared/version-compare.mjs` und `.d.mts` (T1)

```js
// Plain JS, no build-time defines: imported by the server image, scripts and the app.
/** x.y.z, each part 0 or 1-9999 without leading zeros. */
export const VERSION_RE = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
export function isVersion(value) { return typeof value === 'string' && VERSION_RE.test(value); }
/** Negative, zero or positive like a sort comparator; same algorithm as before (missing parts = 0). */
export function compareVersions(a, b) { /* unchanged body from version.ts:34-42 */ }
/** Largest valid version of the iterable; invalid entries and undefined are skipped. */
export function maxVersion(values) { /* … */ }
```

```ts
// src/shared/version-compare.d.mts
export const VERSION_RE: RegExp;
export function isVersion(value: unknown): value is string;
export function compareVersions(a: string, b: string): number;
export function maxVersion(values: Iterable<string | undefined>): string | undefined;
```

- `src/shared/version.ts` entfernt die eigene `compareVersions`. Es gilt `export { compareVersions, isVersion, maxVersion, VERSION_RE } from './version-compare.mjs';` sowie ein Import für `notesSince`.
- `version.test.ts` bleibt grün. Neu sind Tests für `isVersion` (`'1.2'`, `'01.0.0'`, `'10000.0.0'` und `' 0.46.0'` sind ungültig) und für `maxVersion`.

### 3.2 `src/shared/app-version.ts`, `app-version.d.ts` (T1)

```ts
// app-version.d.ts
/** Build-time app version from package.json (electron.vite.config.ts for main, preload and renderer; vitest.config.ts). */
declare const __SHELLHERD_VERSION__: string;
```

```ts
// app-version.ts
/** Version of this app build; the server and scripts never import this (they get the version as an option). */
export const APP_VERSION: string = __SHELLHERD_VERSION__;
```

- **Test `app-version.test.ts`:** `APP_VERSION` ist gleich der `version` aus `package.json` und `isVersion(APP_VERSION)` gilt.
- **Testbarkeit:** Jede Prüfung nimmt die App-Version als Parameter mit Standard `APP_VERSION`. Tests übergeben sie immer ausdrücklich (z. B. `'0.46.0'`) und hängen nie an `APP_VERSION`. Sonst brechen sie beim nächsten Release.

### 3.3 `src/shared/vault/required-version.ts` (T1)

```ts
import type { ErrorCode } from '../errors';
import { compareVersions, isVersion, maxVersion } from '../version-compare.mjs';

export interface RequiredVersionRule { readonly since: string; uses(document: Readonly<Record<string, unknown>>): boolean }
/** First version that reads `minAppVersion`; values at or below it mean nothing to any reader and are never written (B1). */
export const MIN_APP_VERSION_FLOOR = '0.46.0';
/**
 * Whoever writes a new discriminant or enum value into the vault adds a rule here with the version that first reads it.
 * The 0.32.0 rule is the template; because of the floor it never writes anything.
 */
export const REQUIRED_VERSION_RULES: readonly RequiredVersionRule[];
/** Visits every connection node (folders recursively); tolerant of malformed input. */
export function eachConnection(document: unknown, visit: (node: Readonly<Record<string, unknown>>) => void): void;
/** Largest `since` of a matching rule; undefined for no match or a non-object document. */
export function requiredAppVersion(document: unknown, rules?: readonly RequiredVersionRule[]): string | undefined;
/** `required` only when it is greater than MIN_APP_VERSION_FLOOR, else undefined. */
export function effectiveMinAppVersion(required: string | undefined): string | undefined;
/** Own property `minAppVersion` of a plain object when isVersion, else undefined (an invalid value counts as absent). */
export function minAppVersionOf(value: unknown): string | undefined;
/** True when `need` is set and greater than `appVersion`. */
export function needsNewerApp(need: string | undefined, appVersion: string): boolean;
export const VAULT_NEEDS_NEWER_APP = 'core.vaultNeedsNewerApp' as const satisfies ErrorCode;
```

**Tests:**
- leer → `undefined`
- `inline` → `'0.32.0'`, `file` → `'0.32.0'`, `path`/`auto` → `undefined`
- zwei injizierte Regeln → das Maximum
- `effectiveMinAppVersion('0.46.0')` → `undefined`, `('0.46.1')` → `'0.46.1'`
- `minAppVersionOf({ minAppVersion: 47 })` → `undefined`

### 3.4 Geteilte Typen (T1)

```ts
// src/shared/sync-lab.ts
export interface SyncErrorParams { version: string } // always isVersion
SyncLabState.server: + clientVersion?: boolean; minClient?: string; /** from the session reply */ version?: string;
SyncLabState.sync:   + /** highest minAppVersion of skipped newer states */ tooNew?: string;
SyncLabErrorCode:    + 'syncClientTooOld' | 'syncServerTooOld' | 'syncAppTooOld'
SyncLabReply (ok: false): + params?: SyncErrorParams

// src/shared/sync-status.ts – server variant of SyncVaultStatus
+ /** only together with reason */ reasonParams?: SyncErrorParams

// src/main/sync-prototype/sync-core.ts
SyncFailure code union + 'appTooOld';
constructor(public readonly code: …, public readonly params?: { version: string })

// src/main/sync-prototype/vault-sync-crypto.ts
export interface SyncContext { serverId: string; namespace: string; device?: SyncDevice; /** absent: no minAppVersion check (tests, scripts) */ appVersion?: string }
// bound() unchanged: only serverId and namespace enter keys and AAD (B7).

// src/main/sync-prototype/vault-sync.ts (T1: interface only)
VaultSyncResult + /** highest minAppVersion of states this version skipped; never counted in skipped/foreign */ tooNew?: string;

// src/renderer/src/sync-lab-view.ts (T1)
syncErrorKeys + syncClientTooOld: 'syncLab:errors.syncClientTooOld', syncServerTooOld: 'syncLab:errors.syncServerTooOld', syncAppTooOld: 'syncLab:errors.syncAppTooOld'
export const SERVER_VERSION_KEY = 'syncLab:serverVersion' as const;
```

### 3.5 Transport (T3)

```ts
// http-common.d.mts
SyncServerInfo + clientVersion: boolean; minClient?: string;
// probeSyncServer: clientVersion: info.clientVersion === true, ...(isVersion(info.minClient) ? { minClient: info.minClient } : {}); an invalid minClient is ignored.
// boundedJson: with status 426 the error additionally gets `minClient?: string` (B7). No header on /v1/info.

// account-transport.d.mts
constructor(info: SyncServerInfo, options?: { signal?: AbortSignal; fetch?: SyncFetch; /** x.y.z; absent = no header (scripts, scenes) */ clientVersion?: string });
AccountSession + serverVersion?: string;
```

- `AccountStore` prüft `clientVersion === undefined || isVersion(clientVersion)`, sonst schlägt `check` fehl.
- Die private Hilfe `#headers(extra)` setzt `'x-shellherd-client': clientVersion` auf **jede** Anfrage: `#signed`, `request`, `createAccount`, `enroll`, `enrollWithInvite`, `openSession` und `#challenge`. Nur `probeSyncServer` (`/v1/info`) bleibt ohne.
- `openSession` übernimmt `serverVersion` nur, wenn `isVersion` gilt. Ein ungültiger oder fehlender Wert lässt das Feld weg und bricht die Sitzung nicht ab.

### 3.6 Host, IPC, Koordinator (T3)

```ts
// lab-host.ts
export const REQUIRED_SERVER_FEATURES: readonly { readonly name: 'enrolledDevice' | 'deviceSessions' | 'invites' | 'objectEpochs'; readonly since: string; present(info: ServerInfo): boolean }[] = [
  { name: 'enrolledDevice', since: '0.34.0', present: info => info.authentication === 'enrolled-device' },
  { name: 'deviceSessions', since: '0.34.0', present: info => info.deviceSessions === true },
  { name: 'invites', since: '0.34.0', present: info => info.invites === true },
  { name: 'objectEpochs', since: '0.34.0', present: info => info.objectEpochs === true },
];
/** maxVersion of `since` over the missing features; undefined when all are present. */
export function serverTooOldVersion(info: ServerInfo): string | undefined;
type Failure = { code: …existing… | 'syncClientTooOld' | 'syncServerTooOld'; params?: SyncErrorParams };
AccountDriver.openSession(): Promise<{ …existing…; serverVersion?: string }>;
constructor(probe?, accountFactory?, syncVault?, matchesVaultPassword?, identity?, trust?, appVersion: string = APP_VERSION)
syncCodes + appTooOld: 'syncAppTooOld'
```

- **`connect` nach der Probe, in dieser Reihenfolge:**
  1. `info.minClient` gesetzt und `compareVersions(appVersion, info.minClient) < 0` ergibt `failure('syncClientTooOld', { version: info.minClient })`. Das ist unabhängig vom Flag `clientVersion`.
  2. `serverTooOldVersion(info)` ergibt `failure('syncServerTooOld', { version })`.
  3. Danach folgen Identität und alles Weitere wie bisher.
- Die Rückgabe von `connect` (`:242`) reicht `params` durch.
- `unavailable` bleibt nur für „aus, kein Schlüsselspeicher, keine Identität“.
- `Connection.serverVersion?: string` wird in `#apply` aus der Sitzungsantwort gesetzt. `#state` liefert `server: { ...c.info, ...(c.serverVersion ? { version: c.serverVersion } : {}) }`.
- `performSync`, `catch` (`:576`): Ist `error.code` in `syncCodes`, gilt `{ ok: false, code: syncCodes[...], ...(isVersion(error.params?.version) ? { params: { version: error.params.version } } : {}) }`.
- `lab-ipc.ts`:
  - `buildSyncLabHost(transport, account, options: { …; appVersion?: string }, trust)` mit Standard `APP_VERSION`.
  - `AccountStore(info, { signal, clientVersion: appVersion, …fetch })`.
  - `const context = { ...info, ...(device ? { device } : {}), appVersion }` für synchronize, import, rotate und invite.
  - `removeForeign` braucht keine Version.
  - Der Host bekommt `appVersion` als 7. Argument.
  - `AccountModule` nimmt `clientVersion?: string` in die Optionen auf.
  - `transport.ts` reicht die Optionen unverändert durch (Typ ergänzen).
- `src/main/remote/lab-ipc.ts` (Labs): `new accounts.AccountStore(info, { signal, clientVersion: APP_VERSION })` und lokaler Typ. Sonst sperrt ein Server mit `minClient ≥ 0.46.0` den Fernzugriff.
- **`coordinator.ts`:**
  - `Outcome` bekommt `reasonParams?: SyncErrorParams`.
  - `failureOutcome(code, params?)`.
  - Das Feld `#reasonParams` wird in `#setPhase` gesetzt und in `#reset` gelöscht.
  - `status()` liefert `reasonParams` nur zusammen mit `reason`.
  - `syncOutcome` prüft in dieser Reihenfolge: `conflict` → `bindings` → `review` (wie heute) → `sync.tooNew` (`attention`, `syncAppTooOld`, `{ version: sync.tooNew }`) → `synced`.
  - `manualSynced` bleibt unverändert (M5).

### 3.7 Server (T2)

```js
// scripts/sync-prototype/server.mjs
export const LEGACY_CLIENT = '0.45.0';
createSyncServer({ …, minClient = null, serverVersion = null })
// check((minClient === null || isVersion(minClient)) && (serverVersion === null || isVersion(serverVersion)))
```

- **Platzierung:** direkt nach dem Zweig `GET /v1/info` (der zurückkehrt) und vor `readJson` bzw. jeder weiteren Route:
  ```js
  if (minClient !== null && !(request.method === 'GET' && path === '/v1/challenge')) {
    const header = request.headers['x-shellherd-client'];
    if (header !== undefined) check(isVersion(header), 400);
    if (compareVersions(header ?? LEGACY_CLIENT, minClient) < 0) throw Object.assign(Error('Request rejected'), { status: 426, body: { error: 'client-too-old', minClient } });
  }
  ```
  - Ohne `minClient` wird der Header **vollständig ignoriert**, auch ein ungültiger. Das ist Regel 4.
  - Doppelte Header kommen bei Node als `"a, b"` an und sind damit ungültig (400).
  - Die Prüfung kostet nur die bereits genommenen Budgets. Sie ruft weder `failSession` noch `failPassword` auf.
- **Fehlerantwort:** `.catch(error => send(error.status ?? 400, error.status === 426 && error.body ? error.body : { error: 'request-rejected' }, error.retryAfter))`. 426 ist der einzige Status mit eigenem Body.
- **`/v1/info`:** zusätzlich `clientVersion: true, ...(minClient !== null ? { minClient } : {})`. **Keine** Server-Version.
- **`POST /v1/session`:** Die Antwort bekommt `...(serverVersion !== null ? { serverVersion } : {})`. Keine andere Route erhält das Feld (`/v1/users` und `/v1/devices` werden beim Client exakt geprüft).
- **`server/main.mjs`:**
  ```js
  export const BUILT_IN_MIN_CLIENT = null; // set only by the release of a break, in that break's spec (R6)
  /** Version from package.json next to server/; undefined if missing, unreadable or not x.y.z. */
  export async function readServerVersion(url = new URL('../package.json', import.meta.url)): Promise<string | undefined>;
  ```
  - `serveConfig(env)` gibt in **beiden** Zweigen (auch beim Socket, `:149`) `minClient` zurück.
  - `SHELLHERD_SERVER_MIN_CLIENT`: `undefined` oder `''` bedeutet `null`. Sonst gilt `check(isVersion(v), 'SHELLHERD_SERVER_MIN_CLIENT must be a version like 0.46.0')`.
  - Wirksam ist `maxVersion([BUILT_IN_MIN_CLIENT ?? undefined, env])`, ohne Wert `null`.
  - `startServer` reicht `minClient` und `serverVersion: await readServerVersion() ?? null` weiter.
  - Beim Start erscheint bei gesetztem Wert die Zeile `Clients older than ${minClient} are refused (426).`
- **`Dockerfile`:** siehe B4. **Compose und Installer:** siehe K2.

### 3.8 Sync-Nutzlast (T4)

- `versionSchema` und `keyboxSchema` werden zu `z.looseObject(...)`, mit denselben deklarierten Feldern wie heute. `minAppVersion` wird **nicht** deklariert. Es wird nur über `minAppVersionOf(opened)` vor dem Parsen gelesen (ungültig gilt als nicht gesetzt).
- `Graph` speichert nur die deklarierten Felder (`kind, parents, portable, compacts, author`), nie die übrigen Schlüssel einer `loose`-Nutzlast. So landet nichts Unbekanntes in Ergebnis, Fehler oder Checkpoint (#87, R5).
- `stateSchema` bleibt `.strict()`.
- **Schreiber:**
  - `Graph.create` setzt `...(need ? { minAppVersion: need } : {})` mit `need = effectiveMinAppVersion(maxVersion([requiredAppVersion(validated.document), SYNC_PAYLOAD_SINCE]))`.
  - `sealKeybox` setzt `minAppVersion` nur bei `effectiveMinAppVersion(SYNC_PAYLOAD_SINCE)`.
  - `export const SYNC_PAYLOAD_SINCE: string | undefined = undefined;` gilt in `vault-sync.ts`.
- **Leser:** B2 und B3. Ohne `context.appVersion` findet keine Prüfung statt.
- **Import:** K1.
- `rotateSyncKey`, `removeForeignObjects` und `createInvite` bleiben unverändert (M2).
- **Testinjektion für den Schreiber:** `vi.mock('../../shared/vault/required-version', async orig => ({ ...(await orig()), REQUIRED_VERSION_RULES: [{ since: '0.47.0', uses: () => true }] }))` in einer eigenen Testdatei `vault-sync-min-version.test.ts` (T4), damit `vault-sync.test.ts` ohne Mock bleibt.

### 3.9 Vault-Datei (T5)

K4 und K5. Typ: `Vault` bekommt `/** Computed on save (requiredAppVersion); never kept in memory. */ minAppVersion?: string;`. Schema: `minAppVersion: z.string().regex(VERSION_RE).optional()`.

---

## 4. Texte (wörtlich)

`src/shared/locales/{de-DE,en-US}/syncLab.json`, unter `errors`:

| Key | de-DE | en-US |
|---|---|---|
| `syncClientTooOld` | Dieser Server verlangt Shellherd {{version}} oder neuer. Aktualisiere Shellherd auf diesem Gerät; bis dahin wird nichts abgeglichen. | This server requires Shellherd {{version}} or newer. Update Shellherd on this device; nothing is synced until then. |
| `syncServerTooOld` | Dieser Server ist zu alt für diese Shellherd-Version. Er braucht das Server-Image ab Version {{version}}. Führe install-server.sh erneut aus oder aktualisiere das Image. | This server is too old for this version of Shellherd. It needs the server image version {{version}} or newer. Run install-server.sh again or update the image. |
| `syncAppTooOld` | Ein anderes Gerät hat einen Stand gespeichert, der Shellherd {{version}} oder neuer braucht. Diese Version übernimmt ihn nicht; aktualisiere Shellherd auf diesem Gerät. Dein lokaler Vault bleibt erhalten. | Another device saved a state that needs Shellherd {{version}} or newer. This version does not take it over; update Shellherd on this device. Your local vault is kept. |
| `unavailable` (geändert) | Der Sync ist ausgeschaltet oder auf diesem Gerät nicht verfügbar. | Sync is turned off or not available on this device. |

`syncLab.json` außerhalb von `errors`: `serverVersion` lautet „Server-Version {{version}}“ / „Server version {{version}}“.

`errors/core.json` (`core`): `vaultNeedsNewerApp` lautet „Dieser Vault braucht Shellherd {{version}} oder neuer und lässt sich mit dieser Version nicht öffnen. Aktualisiere Shellherd.“ / „This vault needs Shellherd {{version}} or newer and cannot be opened with this version. Update Shellherd.“

`server/README.md`, neuer Abschnitt „Mindestversion der App“ (T6), Kernsätze wörtlich:
- „Setze `SHELLHERD_SERVER_MIN_CLIENT=0.46.0` in eine Datei `.env` neben `compose.yaml` und starte den Server neu (`docker compose up -d`). Die Datei `shellherd-server.conf` nimmt diese Variable nicht auf.“
- „Ältere Apps erhalten dann die Antwort 426 und melden ‚Dieser Server verlangt Shellherd 0.46.0 oder neuer‘. Apps vor 0.46 senden keine Version und gelten als 0.45.0; sie sehen nur einen Verbindungsfehler. Ein Wert unter 0.46.0 wirkt auf sie nicht.“
- „Der Header `X-Shellherd-Client` wird vom Proxy unverändert durchgereicht; Shellherd und die mitgelieferten Proxy-Beispiele protokollieren ihn nicht.“

Bedrohungsmodell, Zeile im Metadateninventar: „App-Version des Geräts (Header `X-Shellherd-Client`) | Mindestversion prüfen, verständliche Meldung statt stillem Scheitern | Nur je Anfrage im RAM; vom Server und den mitgelieferten Proxy-Beispielen nicht gespeichert oder protokolliert; nicht signiert, keine Sicherheitsgrenze.“ Dazu kommen die Grenzen aus Recherche 4 sowie M2.

Die übrigen Doku-Texte kommen aus Recherche 11. Es gilt: „x.y“ wird „x.y.z“, und `since` ist 0.34.0.

---

## 5. Entscheidungen

- **E1 Versionsformat.** Gültig ist nur `VERSION_RE`: jeder Teil höchstens 4 Ziffern, keine führende Null. Ein ungültiger Wert gilt überall als nicht gesetzt (Probe, Nutzlast, Vault-Datei, Sitzungsantwort, 426-Body). Ausnahme ist der Header am Server: Ist dort `minClient` gesetzt, ergibt ein ungültiger Header 400. Versionen erreichen den Renderer nur über geprüfte `params` und Zustandsfelder.
- **E2 `APP_VERSION` über Define.** Prüfungen nehmen die Version als Parameter (3.2). Der Main nutzt `app.getVersion()` weiter für Update und IPC.
- **E3 Header nur aus dem Main.**
  - Die Option `clientVersion` des `AccountStore` wird nur in `lab-ipc.ts` und `remote/lab-ipc.ts` gesetzt.
  - Fehlt sie, gibt es keinen Header. Das betrifft Skripte, Szenen und `check-server-*`; sie verhalten sich wie ein alter Client.
  - Der Renderer hat keinen Weg, Header oder Version zu setzen. `SyncLabRequest` bleibt unverändert.
- **E4 Server-Prüfung.** Platzierung und Ausnahmen wie in 3.7. Ausgenommen sind `GET /v1/info` und `GET /v1/challenge`. Rendezvous-Routen werden geprüft. Der Rendezvous-Client nutzt `AccountStore.request` und sendet den Header damit.
- **E5 Server-Version.** Sie ist eine Option von `createSyncServer` und kommt aus `readServerVersion()` in `main.mjs`. Sie steht nur in der Sitzungsantwort. Anonyme Antworten (`/v1/info`, 426, 4xx) nennen nie die Server-Version, nur die Richtlinie `minClient`.
- **E6 Reihenfolge in `connect`.** Erst `minClient`, dann die Fähigkeiten, dann die Identität. Ein Gerät ohne Einschreibung sieht die Meldung also auch. Das ist für die Szene nötig.
- **E7 Fehlender Header gilt als `LEGACY_CLIENT = '0.45.0'`** (R2), als exportierte Konstante in `server.mjs`.
- **E8 Vault-Feld.** Es ist deklariert, wird beim Lesen immer entfernt und beim Speichern neu berechnet (K4). Im Sync wird es abgetrennt und eingehend entfernt (K5).
- **E9 Anzeige von `tooNew`.**
  - Der Dialog zeigt im Ergebnisblock `t(syncErrorKeys.syncAppTooOld, { version: state.sync.tooNew })` als `p.sync-lab-notice`. Dafür gibt es keinen neuen Key.
  - Der Chip nutzt `reasonParams`. `sync-badge.ts` liefert `titleParams?: SyncErrorParams`. `SyncBadge.tsx` ruft `t(view.titleKey, { time, ...view.titleParams })` auf.
  - Fehler im Dialog werden als `{ code, params? }` gehalten. Aufgerufen wird `t(syncErrorKeys[code], params)`.
  - Die Serverzeile nach der Anmeldung zeigt `t(SERVER_VERSION_KEY, { version })` als `p.sync-lab-caption`, nur wenn `state.server.version` gesetzt ist.
  - Es gibt nur vorhandene CSS-Klassen, kein neues CSS (Design-Gate).
- **E10 Die Nutzlast bleibt nach außen schmal.** Nur deklarierte Felder kommen in `Graph`. `minAppVersion` ist in den Nutzlast-Schemas nicht deklariert (3.8).
- **E11 Betrieb.** Der Wert wird über Compose-Interpolation und `.env` gesetzt. In den Compose-Vorlagen des Installers steht eine Zeile. Es gibt keinen `conf`-Schlüssel und keine Installer-Option (K2). Die Spec-Aussage „Installer unverändert“ gilt damit nur für Ablauf und Konfiguration, nicht für den Compose-Text.
- **E12 Koordinator-Priorität:** `conflict` → `bindings` → `review` → `syncAppTooOld`. Der Sicherheitshinweis „Neues Gerät“ geht vor.

---

## 6. Sicherheit (Prüfergebnis)

- **DoS durch `minClient` oder 426.** Ein bösartiger oder kompromittierter Server kann jeden Abgleich verweigern. Das konnte er schon vorher. Die Meldung führt nur zu einem signierten Update. Die Probe stellt keine weitere Anfrage. Der Koordinator plant weiter im Intervall; jeder Lauf kostet eine Probe. Annehmbar.
- **DoS durch `minAppVersion`.**
  - Nur Schlüsselinhaber können es schreiben (AEAD). Mit B2 und K1 entsteht keine neue Blockade.
  - Abgleich und Import laufen weiter. Fatal sind nur die Keybox (setzt Kenntnis des Codes voraus, M1-Klasse) und „nichts lesbar“ (heute ebenfalls ein Fehler).
  - Ein widerrufenes Gerät kann einen dauerhaft roten Chip erzeugen. Das ist dieselbe Wirkung wie heute mit `quarantined` (Grund `review`).
- **Autorenstempel und Quarantäne.**
  - Der Stempel v2 bindet `minAppVersion` nicht. Die Prüfung `tooNew` liegt **vor** Stempel und Quarantäne.
  - Ein Objekt eines widerrufenen Geräts mit hohem `minAppVersion` erscheint deshalb als Hinweis „braucht x“ statt als „quarantined“. In beiden Fällen ist es nicht im Graphen und nicht im Checkpoint, es gewinnt also keine Macht.
  - Die Bindung an den Stempel kommt mit Stempel v3 (Bruch B), wie in der Recherche.
- **Kein Header aus dem Renderer:** bestätigt (E3). Der Header entsteht nur in `AccountStore`. Der Wert ist geprüft (`isVersion`), Header-Injection ist ausgeschlossen.
- **Keine Versionsangabe anonym:** bestätigt (E5).
- **Metadaten:** Die App-Version wird je Anfrage im RAM gelesen. `server.mjs` protokolliert keine Header. `Caddyfile.example` hat das Zugriffsprotokoll ausdrücklich aus. Die Inventarzeile steht in Abschnitt 4.
- **Kubeconfig:** Sie wird nicht berührt. `requiredAppVersion` liest nur `kubeconfig.source`, nie `text` oder `path`, und gibt nichts davon aus.

---

## 7. Wellen (exklusiver Dateibesitz je Welle)

Nach jedem Task: `npm run typecheck` und `npx vitest run` grün, vor dem Commit. Innerhalb einer Welle fasst kein Task eine Datei eines anderen an.

| Welle | Task | Dateien (exklusiv) | Inhalt |
|---|---|---|---|
| 0 | T0 Basis | – | B6: auf `origin/staging` rebasen, Baseline grün |
| 1 | T1 Shared | neu `src/shared/version-compare.mjs`, neu `src/shared/version-compare.d.mts`, `src/shared/version.ts`, `src/shared/version.test.ts`, neu `src/shared/app-version.ts`, neu `src/shared/app-version.d.ts`, neu `src/shared/app-version.test.ts`, `electron.vite.config.ts`, `vitest.config.ts`, neu `src/shared/vault/required-version.ts`, neu `src/shared/vault/required-version.test.ts`, `src/shared/sync-lab.ts`, `src/shared/sync-status.ts`, `src/main/sync-prototype/sync-core.ts`, `src/main/sync-prototype/vault-sync-crypto.ts` (nur `SyncContext`), `src/main/sync-prototype/vault-sync.ts` (nur `VaultSyncResult.tooNew`), `src/renderer/src/sync-lab-view.ts` (nur `syncErrorKeys` und `SERVER_VERSION_KEY`), `src/shared/locales/{de-DE,en-US}/syncLab.json`, `src/shared/locales/{de-DE,en-US}/errors/core.json` | 3.1–3.4, Texte aus Abschnitt 4, B5, K3 |
| 1 | T6 Doku und Version | `package.json`, `package-lock.json` (0.46.0), `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md`, `docs/handbuch.md`, `docs/manual.md`, `server/README.md`, `docs/architecture.md`, `docs/plans/selfhosted-threat-model.md`, `docs/plans/selfhosted-protocol.md` | Recherche 11 mit Abschnitt 4 und K2. `npm run check:version` muss grün sein. |
| 2 | T2 Server | `scripts/sync-prototype/server.mjs`, `server/main.mjs`, `server/Dockerfile`, `server/compose.yaml`, `server/compose.wireguard.yaml`, `install-server.sh` (nur die Compose-Zeile), `scripts/server-installer.test.mjs` (falls nötig), `scripts/check-server-container.mjs`, neu `scripts/sync-prototype/min-client.test.mjs`, `scripts/sync-prototype/server-main.test.mjs` | 3.7, B4, K2 |
| 2 | T3 Client-Transport, Host, Koordinator | `scripts/sync-prototype/http-common.mjs`, `http-common.d.mts`, `account-transport.mjs`, `account-transport.d.mts`, `account-transport.test.mjs`, `src/main/sync-prototype/transport.ts`, `transport.test.ts`, `lab-ipc.ts`, `lab-host.ts`, `lab-host.test.ts`, `coordinator.ts`, `coordinator.test.ts`, `src/main/remote/lab-ipc.ts` | 3.5, 3.6, B7, K6, K7 |
| 2 | T4 Sync-Nutzlast | `src/main/sync-prototype/vault-sync.ts`, `vault-sync.test.ts`, neu `vault-sync-min-version.test.ts` | 3.8, B1 (Nutzlast), B2, B3, K1 |
| 2 | T5 Vault-Datei | `src/shared/vault/schema.ts`, `types.ts`, `migrations.ts`, `migrations.test.ts`, `src/main/vault/crypto.ts`, `crypto.test.ts`, `src/main/sync-prototype/vault-merge.ts`, `vault-merge.test.ts` | 3.9, B1 (Datei), K4, K5 |
| 2 | T7 Renderer | `src/renderer/src/sync-lab-view.ts`, `sync-lab-view.test.ts`, `sync-badge.ts`, `sync-badge.test.ts`, `components/SyncBadge.tsx`, `components/SyncLabDialog.tsx`, `components/SyncLabDialog.test.ts` | E9 |
| 3 | T8 run-app-Szene | `.claude/skills/run-app/sync-beta-scene.mjs`, `.claude/skills/run-app/SKILL.md` | Abschnitt 8 |
| 3 | T9 Integration | neu `scripts/sync-prototype/min-version.test.mjs` | K9 |
| 4 | T10 Prüfung | – | Typecheck, Tests, Szene, Container-Check (falls Docker), `git diff` gegen `staging` auf Dateien außerhalb der Tabelle |

**Überschneidungen geprüft:**
- **T1 und T4 teilen `vault-sync.ts`, T1 und T7 teilen `sync-lab-view.ts`.** Sie liegen in verschiedenen Wellen. T1 ändert dort nur die genannten Zeilen.
- **T3 und T4 teilen sich `SyncContext.appVersion` und `VaultSyncResult.tooNew`.** Beide Typen kommen aus T1. T3 setzt bzw. liest, T4 liest bzw. schreibt, ohne gemeinsame Datei.
- **T5 und #87 teilen `vault-merge.ts`.** #87 ist gemergt, eine Überschneidung gibt es nur durch die Basis (B6). T4 importiert aus `vault-merge.ts` nur unveränderte Signaturen.
- **T2 und T3 teilen `version-compare.mjs`.** Es kommt aus T1 und wird nur gelesen.
- **T6 ändert `package.json`, T1 liest es in der Konfiguration.** Der Test `APP_VERSION === package.json.version` ist in jeder Reihenfolge grün.

---

## 8. run-app-Szene (machbar, mit diesen Vorgaben)

Der Stub in `sync-beta-scene.mjs` beantwortet `/v1/info` aus `INFO(origin)` (`:90`). Machbar ist das so:
- `INFO(origin, extra = servers.infoExtra)` mischt `extra` ein. Ein Wert `undefined` entfernt einen Schlüssel.
- Die beiden Schritte laufen nach Schritt 4d (Pin vorhanden, Grund `notEnrolled`) und vor dem 302-Beweis.

1. **Client zu alt** (Shot `sync-beta-client-too-old`):
   - Setze `servers.infoExtra = { clientVersion: true, minClient: '99.0.0' }`, danach `unlockAgain`.
   - Warte, bis Phase `attention` mit Grund `syncClientTooOld` gilt.
   - Der Chip-Titel muss gleich `de.errors.syncClientTooOld.replace('{{version}}', '99.0.0')` sein.
   - Klick auf den Chip: Der Dialog zeigt denselben Text in `.field-error[role=alert]`. Danach Shot, dann den Dialog schließen.
2. **Server zu alt** (Shot `sync-beta-server-too-old`):
   - Setze `servers.infoExtra = { invites: undefined }`.
   - Erwartet werden Grund `syncServerTooOld` und der Text mit `0.34.0`. Ablauf wie oben.
3. **Zurücksetzen:** `servers.infoExtra = {}`, dann weiter mit dem 302-Schritt.
4. **Nachweis:** Der Stub zählt die Anfragen außer `/v1/info`, die nach dem Setzen von `minClient` eintreffen. Erwartet wird 0: Die Probe stoppt vor der ersten Kontoanfrage.

`SKILL.md`: Die Shot-Liste bekommt die beiden Namen. Verwendet wird nur der synthetische Demo-Vault, kein echter Vault.

---

## 9. Tests (Ergänzungen zu Recherche 7, bindend)

- **B1:** `inline`-Kubeconfig ergibt kein Feld in Nutzlast und Datei. Die injizierte Regel 0.47.0 ergibt das Feld in beiden.
- **B2 und B3:** siehe dort. **K1:** beide Import-Fälle.
- **K4:**
  - ungültiger Wert: Der Vault öffnet.
  - `'99.0.0'` aus dem Renderer wird beim Speichern verworfen.
- **K5:** portable Form von 0.45 mit Wurzelfeld wird angenommen.
- **K7:** 426 in allen sieben Handlern. Ein 426 ohne Version ergibt `connection`.
- **Server:**
  - Ohne `minClient` ergibt der Header `abc` 200.
  - Ein doppelter Header ergibt 400, wenn `minClient` gesetzt ist.
  - Der Socket-Zweig von `serveConfig` liefert `minClient`.
  - `SHELLHERD_SERVER_MIN_CLIENT=''` gilt als nicht gesetzt.
  - `readServerVersion` mit fehlender Datei ergibt `undefined`.
  - `/v1/session` hat `serverVersion` genau bei gesetzter Option. `/v1/users`- und `/v1/devices`-Antworten haben das Feld nie.
- **Transport:**
  - `AccountStore({ clientVersion: '1.2' })` wirft.
  - Ohne Option gibt es keinen Header.
  - Mit Option tragen alle sieben Aufrufstellen den Header.
  - Die Probe sendet keinen.
- **Alte Form (Regel 8):**
  - Client ohne Header
  - Objekt ohne `minAppVersion`
  - Vault ohne `minAppVersion`
  - `/v1/info` ohne `clientVersion` und `minClient`
  - Sitzungsantwort ohne `serverVersion`

---

## 10. Minor

- **M1** Laut RFC 9110 verlangt 426 einen `Upgrade`-Header. Es gibt kein Protokoll, auf das umgestellt werden könnte. Der Header wird bewusst nicht gesendet; Node, undici und Chromium behandeln 426 nicht gesondert. Akzeptiert und in `selfhosted-protocol.md` vermerkt.
- **M2** `rotateSyncKey` sieht `tooNew`-Objekte als „ungesehen“ und meldet weiter `rotateBlocked`. Ein Kontingent voller `tooNew`-Objekte ist durch „Fremde Objekte entfernen“ nicht löschbar. Beides gilt heute genauso für Objekte widerrufener Geräte. Unverändert; als Grenze im Bedrohungsmodell vermerkt.
- **M3** `newestVaultId` parst mit dem jetzt `loose` Schema auch `tooNew`-Objekte. Unkritisch, weil `pull` sie danach ausschließt.
- **M4** Die Dialogprüfung `discovery.state.server?.authentication !== 'enrolled-device'` (`SyncLabDialog.tsx:241`) ist nach T3 nicht mehr erreichbar. Sie bleibt als Netz.
- **M5** `manualSynced` setzt nach einem manuellen Lauf mit `tooNew` den Chip auf `synced` (wie heute bei `quarantined`). Der Dialog zeigt den Hinweis, der nächste automatische Lauf setzt `attention`. Unverändert.
