# Review: Unbekannte Vault-Felder bewahren (0.45.0)

Change-ID: 6df39156-3f28-4c0f-82ba-03eadf1d76e0 · Batch: 1d91c3b8

Geprüft wurde `git diff staging...HEAD` auf `claude/1d91c3b8/feature/6df39156-unbekannte-felder-bewahren` (HEAD `ea9d53a`, 7 Commits). Maßstab waren die bindende Validierung (`…-validation.md`, Abschnitte 4, 8 und 10), die Spec (`…-design.md`) und `docs/compatibility.md` aus `origin/claude/1d91c3b8/docs/a597bf35-abwaertskompatibilitaet`.

- `npm run typecheck`: grün.
- `npx vitest run`: grün. 281 Dateien bestanden, 19 übersprungen. 4745 Tests bestanden, 346 übersprungen.
- Gezielter Lauf über `src/shared/vault`, `src/main/sync-prototype`, `src/main/vault` und `window-ipc.test.ts`: 42 Dateien, 788 Tests bestanden.

**Urteil: ready.** 0 Critical, 0 Important, 5 Minor.

---

## 1. Sicherheit (bestätigt)

- **`device` nie portabel, auf allen vier Ebenen.**
  - `splitDocument` trennt `device` vor `flatten` und vor `guard` ab:
    - an Ordnern über `local.folders` (`vault-merge.ts:170–172`),
    - an Verbindungen über die Feldliste (`:174`),
    - an Workspaces über die Feldschleife (`:195–197`),
    - an der Wurzel (`:199`).
  - `validatePortableVault` lehnt `device` auf jeder Ebene über die Probe-Gleichheit ab (`'Device fields refused'`). Getestet ist das in `vault-merge.test.ts`, Block „device area stays on the device“, für alle vier Ebenen.
  - `materializeVault` setzt `device` unabhängig von `trusted` wieder ein (`:264`, `:274–275`, `:284`, `:301`). B3 ist umgesetzt: `windows` und `device` werden getrennt geprüft.
- **Projektion nach außen (K6).**
  - `catalog()` liefert `redactSecrets(knownNodeFields(vault.nodes))` (`window-ipc.ts:86`).
  - Beim Sperren gilt `redactVault(knownVaultFields(current))` (`App.tsx:863`).
  - Beide entfernen Unbekanntes und `device` an jedem Anker aus Tabelle 4.2. Einschränkung bei doppelten IDs: siehe M1.
- **Kein Wiederbeleben.**
  - Die deklarierten Schlüssel kommen aus der exakten Variante. `variantShapeOf` prüft die Diskriminante je Option.
  - Sub-Anker werden nur überlagert, wenn beide Seiten dieselbe Diskriminante haben (`method`, `source`, `kind`) und das Knotenschema den Anker selbst deklariert (`own.has(...)`).
  - Gleich bleiben müssen außerdem `protocol` und `type`.
  - `execConsent`, `passphrase`, `password` (Authentifizierung und RDP), `jumpHost`, `disabled`, `comment`, `color` und `apiKey` kommen nicht zurück. Auch `keyPath`/`passphrase` beim Methodenwechsel und `path` beim Quellenwechsel kommen nicht zurück. Die Tests dazu stehen in `unknown-fields.test.ts:109–158`.
  - `preserveUnknownFields` wird nur in `session.save` aufgerufen (`session.ts:152`). Es läuft nicht in `commit`, `materializeVault`, `mergeLocalParts` oder `import.ts` (grep).
- **Prototype-Pollution.**
  - `FORBIDDEN` überspringt `__proto__`, `constructor` und `prototype`.
  - Kopiert wird mit `structuredClone`, das Eigenschaften neu anlegt und keine Setter auslöst.
  - Im Sync lehnt `json()` diese Schlüssel weiter ab. Test `vault-merge.test.ts` „keeps the limits of json()“.
- **Grenzen unverändert.**
  - `json()` steht nicht im Diff.
  - Die Hülle prüft weiter `Object.keys(raw).length === 3`.
  - `.strict()` an `containerViews`, `containerTabs` und `kubeTabs` ist unverändert (`schema.ts:215–218`).
  - `kubernetes-schema.ts`, `containers-schema.ts`, `toolbar.ts`, `migrations.ts`, `connections.ts` und `connection-delta.ts` sind unverändert (`git diff --stat` leer).
- **Kein Schmuggel in Bindings.**
  - Geteilte Daten kommen nur über `strip` in `DeviceBindings`. `strip` arbeitet ausschließlich auf dem lokalen Vault.
  - Eine portable Form mit lokalen Feldnamen (`workingDirectory`, `login`, `forwards`, `containers`, `disabled`, `device`, `keyPath`, `kubeconfig.path`) scheitert an der Probe-Gleichheit.
  - Ordner-Bindings stehen getrennt in `folders` (V3).
- **Keine Ausführung aus fremden Varianten.**
  - Weiterleitungen und Login-Befehle werden erst nach `connection.protocol !== 'ssh'` → Abbruch gelesen (`ssh/session.ts:274–277`).
  - `command` liest nur `ai-cli.ts`, typisiert auf `aicli`.
  - `jumpHost` lesen `ssh/session.ts`, `sftp-session.ts` und `jump.ts`. Dort ist er deklariert, `jump.ts:28` prüft das Ziel auf `ssh`.
  - `{...node}`, `{...connection}` und `{...vault}` kommen in JSX-Props nicht vor (grep).
  - Neue `AppError`-Daten oder UI-Texte gibt es nicht.

## 2. Kompatibilität (bestätigt: kein Bruch)

- Für Vaults ohne Zusatzfelder bleiben portable Form und `DeviceBindings` bitgleich:
  - Das Workspace-Binding ist weiter genau `{ windows }`.
  - `folders` und `device` entstehen nur bei Bedarf. Test „creates neither folders nor device bindings“.
  - Die Feldreihenfolge der Knoten-Bindings ist unverändert, `device` steht am Ende und nur, wenn es gesetzt ist.
  - `projection` und Zustand v3 bleiben damit gleich.
- 0.45 schreibt selbst kein neues geteiltes Feld.
- Die Einstufung „additiv“ hält.
- Die geänderte Fehlermeldung in `checkedVault` (`:150`) wird nirgends ausgewertet (grep).

## 3. Zusammenspiel (bestätigt)

- `session.save` parst zuerst mit `VaultSchema` und überlagert dann. `commit` ist unverändert.
- Import-Commit und `restoreLocalParts` laufen über `saveCurrent` → `session.save` (K7).
- `restoreLocalParts` speichert bei `toolbar + windows + nodes + device > 0` und meldet `nodes + device` (V4, `local-parts-ipc.ts:53–55`).
- `mergeLocalParts` ordnet Ordner nur nach Ordner-ID zu. `device` an Verbindungen läuft über `PLAIN_FIELDS` mit der Zielprüfung.
- Es gibt keinen Zyklus:
  - `unknown-fields.ts` importiert nur `schema` und Typen.
  - `connections.ts` importiert `unknown-fields.ts` nicht.
- Die Schlüsselmengen werden lazy gebildet: `WeakMap`-Memo und kein Schema-Zugriff auf Modulebene (`unknown-fields.ts:12–27`).

## 4. Abdeckung (Abschnitt 8)

Alle verlangten Tests sind vorhanden und prüfen Inhalte, nicht nur, dass etwas durchläuft.

- **T1:**
  - `schema.test.ts`: `future` an jedem Schema, an Timeouts und an `treeActions.ssh`, `device: 5` abgelehnt, K9.
  - `vault-merge.test.ts`: `futureVault`, Merge-Fälle 1–8, Grenzen, K3, umgekehrte Pins, `rocket` bleibt.
  - `session.test.ts`: Test 183 umgekehrt.
  - `migrations.test.ts`: v2 mit `future`.
- **T2:** vier Ebenen, Ablehnung je Ebene, B3, Ziel geändert, keine leeren Bindings.
- **T3:**
  - jeder Anker,
  - Widerrufe,
  - kein Neuanlegen,
  - `kind`-Wechsel,
  - `__proto__`,
  - Reinheit,
  - Projektion,
  - Rundlauf,
  - `catalog()`.
- **T4:** vier Ebenen, Nicht-Überschreiben, Ziel geändert, IPC-Speicherung mit `nodes: 1`.

Schwächen an einzelnen Fixtures stehen in M2, M3 und M5.

## 5. Doku (bestätigt)

- CHANGELOG (de/en), README, Handbuch, Manual, `architecture.md` (5.2, 5.3, 6.2, 8) und SEC-05 entsprechen wörtlich Abschnitt 7.
- Die Version ist 0.45.0.
- `docs/compatibility.md` ist nicht angefasst, richtig so, er folgt nach #86.
- Ungenauigkeit in 6.2: siehe M4.

---

## Befunde

### Critical

Keine.

### Important

Keine.

### Minor

**M1: Projektion und Bewahren ordnen doppelte Workspace- und Provider-IDs falsch zu.** Betroffen sind `src/shared/vault/unknown-fields.ts:50` (`byId`, erster Treffer gewinnt), `:105`, `:140` und `:165–171` (`stripped` läuft mit `walk(vault, vault)`).
- **Fehlerszenario:**
  - Ein lokaler Vault enthält zwei Workspaces mit derselben `id`. Lokal ist das nicht verboten: `validateVaultConsistency` und `VaultSchema` prüfen nur Knoten-IDs.
  - `knownVaultFields` paart den zweiten Workspace mit dem ersten und löscht nur dort. Unbekannte Felder und `device` des zweiten bleiben im gesperrten Renderer stehen. Das verletzt K6 im Randfall.
  - `preserveUnknownFields` kopiert umgekehrt Unbekanntes und `device` des ersten Workspace in den zweiten. Dasselbe gilt für doppelte `ai.providers[].id`.
  - Die Daten sind inert und standen vor dem Sperren ohnehin im Renderer. Deshalb ist der Befund nur Minor.
- **Fix-Richtung:**
  - `stripped` nicht über ID-Zuordnung laufen lassen, sondern jedes Objekt des einen Baums direkt mit seinem eigenen Schema besuchen. Zum Beispiel ein `walk`-Modus ohne `previous`, der für Arrays jedes Element selbst nimmt.
  - In `preserveUnknownFields` doppelte IDs in `previous` nicht zuordnen, also bei Mehrdeutigkeit überspringen.
  - Test: zwei Workspaces mit gleicher `id`, beide mit `future`/`device`.

**M2: Die Weiterleitungs-Fixtures sind nicht schemagültig.** Betroffen sind `src/shared/vault/unknown-fields.test.ts:69`, `:154–156` und `:200`.
- **Fehlerszenario:**
  - `bindPort`, `host` und `port` sind für keine `kind` deklariert, also überall „unbekannt“.
  - Der Anker-Test für `forwards[]` bliebe deshalb grün, auch wenn `variantShapeOf` die falsche Option wählte.
  - Der `kind`-Wechsel-Test prüft nur das Überspringen des ganzen Ankers. Er zeigt nicht, dass deklarierte Schlüssel der alten Variante (`targetHost`, `targetPort` bei `local` → `dynamic`) nicht zurückkommen.
- **Fix-Richtung:** schemagültige Weiterleitungen verwenden (`localPort`, `targetHost`, `targetPort`, `auto`, UUID-`id`). Im Wechsel-Test ausdrücklich `not.toHaveProperty('targetHost')` prüfen. Zusätzlich ein Fall mit gleicher `kind`, in dem `next` ein deklariertes Feld weglässt und es nicht zurückkommt.

**M3: Den Projektionstests fehlen die Anker `rdp` und `kubeconfig`.** Betroffen ist `src/shared/vault/unknown-fields.test.ts:199–230`.
- **Fehlerszenario:** Abschnitt 8 verlangt, dass `knownNodeFields`/`knownVaultFields` `future` und `device` „an jedem Anker“ entfernen. `full()` enthält aber weder einen RDP- noch einen Kubernetes-Knoten. Eine Regression in diesen Zweigen von `walk` (`unknown-fields.ts:120–123`) bliebe für die Projektion unentdeckt.
- **Fix-Richtung:** `full()` um einen RDP-Knoten mit `rdp.future` und einen Cluster mit `kubeconfig.future` ergänzen.

**M4: `architecture.md` 6.2 beschreibt die Zielrelevanz unbekannter Felder unvollständig.** Betroffen sind `docs/architecture.md:258`, `src/shared/vault/connection-delta.ts:24` und `src/main/sync-prototype/vault-merge.ts:120–122`.
- **Fehlerszenario:**
  - `connectionTarget` liest `host`, `port`, `username`, `jumpHost`, `tool`, `command`, `context`, `namespace` und `accessHosts` ohne Prüfung des Protokolls. `validateReferences` prüft `jumpHost` an jedem Protokoll.
  - Ein Feld dieses Namens, das in der eigenen Variante unbekannt ist, verhält sich deshalb anders als dokumentiert. Beispiele sind `jumpHost` an RDP oder `command` an `bash`.
  - Es zählt zum Ziel und löst eine Freigabe aus. Bei `jumpHost` ohne gültiges SSH-Ziel verwirft es das ganze Dokument.
  - Die Doku sagt dagegen, nur ein unbekanntes Feld in `kubeconfig` zähle zum Ziel.
  - Das Verhalten ist konservativ und damit sicher. Die Doku und die Recherche R5 geben es aber falsch wieder.
- **Fix-Richtung:** In 6.2 ergänzen: „ebenso ein Feld, dessen Name in `connectionTarget` steht, auch wenn die eigene Variante es nicht deklariert“. Im Folge-Commit für `docs/compatibility.md` als Grenze nennen. Kein Code-Fix nötig.

**M5: Der Rundlauf-Test nutzt die Bindings desselben Laufs und nur einen Sub-Anker.** Betroffen ist `src/main/sync-prototype/unknown-fields-roundtrip.test.ts:30–43`.
- **Fehlerszenario:**
  - V5 beschreibt `materializeVault(portableNeu, bindingsAlt)`. Der Test materialisiert mit den Bindings aus genau diesem Split. Der praktisch wichtige Fall bleibt damit ungeprüft: ein altes Gerät mit eigenen Bindings, etwa `keyPath`, Fenster oder `device`, übernimmt einen fremden neueren Stand.
  - Unbekanntes steht außerdem nur in `authentication`, nicht in `kubeconfig`, `forwards` oder `settings`-Unterobjekten.
- **Fix-Richtung:** `local` aus einem Vault ohne Zusatzfelder, aber mit `device`, `windows` und einem `privateKey`-Knoten bilden. Dann den Stand aus `newerVault()` damit materialisieren. Erwartet werden `portable` und `device` unverändert. Ein `forwards[].future` und ein `settings.terminal.future` gehören in die Fixture.

---

## Anzahlen

Critical 0 · Important 0 · Minor 5 · **Urteil: ready**

---

## Nachprüfung

Geprüft wurde Fix-Commit `527b7bd` (`git show 527b7bd`) gegen die Befunde M1 bis M5.

- `npm run typecheck`: grün.
- Gezielter Lauf über `src/shared/vault`, `src/main/sync-prototype`, `src/main/vault` und `window-ipc.test.ts`: 42 Dateien, 791 Tests bestanden, 4 übersprungen.

### Befunde

**M1: ADDRESSED.**
- `byId` ist durch `finder` ersetzt (`src/shared/vault/unknown-fields.ts:53–59`). Eine doppelte ID wird auf `null` gesetzt und liefert keinen Partner mehr. `nodeIndex` (`:62–70`) macht dasselbe über den ganzen Baum. `walk` prüft `!p` (`:119`), also wird ein doppelter Knoten übersprungen.
- `stripped` ruft `walk(vault, vault)` auf (`:174`). Mit `self = previous === next` (`:83`) ist jedes Objekt sein eigener Partner (`:55`, `:118`). Doppelte Workspaces, Provider, Knoten, Weiterleitungen und Uploads werden dadurch jeweils mit dem eigenen Schema bereinigt.
- **Modus `previous === next` verändert die Bewahrung nicht.** `preserveUnknownFields` übergibt `structuredClone(next)` (`:159–160`). Das ist nie identisch mit `previous`, `self` ist dort also immer `false`. Im Self-Modus sind die Vergleiche `p.type`, `p.protocol`, `authentication.method`, `kubeconfig.source` und `kind` trivial wahr. Die Variante bestimmt weiter `n` (`:122`, `:126`, `:129`, `:137`). Gegenüber dem alten Strip-Lauf auf der Kopie ändert sich nur der Fall doppelter IDs.
- **Überspringen belebt keine deklarierten Felder.** Ein übersprungener Partner führt zu keinem `visit`, also wird nichts kopiert. Innerhalb von `visit` bleibt die Sperre `declared.has(k) && k !== 'device'` (`:162`) unverändert.
- Belege in den Tests:
  - `unknown-fields.test.ts`, „skips ids that occur twice in previous“: doppelte Knoten, Workspaces, Provider, Weiterleitungen und Uploads. Der eindeutige Workspace `x` und der Knoten `d` behalten ihre Felder.
  - „visits duplicate workspace and provider ids each with its own schema“ und die Zusatzprüfung in `knownNodeFields` mit zwei Knoten `c`.
  - Laut Auftrag scheitern die drei neuen Tests am alten Code. Der Code-Pfad bestätigt das: Vorher gewann der erste Treffer.

**M2: NOT ADDRESSED (teilweise).**
- Behoben sind der Anker-Test (`unknown-fields.test.ts:70`) und der `kind`-Wechsel-Test. Sie arbeiten jetzt mit schemagültigen Weiterleitungen (UUID `FWD`, `localPort`, `targetHost`, `targetPort`, `auto`). Der Wechsel-Test prüft `not.toHaveProperty('targetHost')`. Neu ist der Fall mit gleicher `kind` und weggelassenem `targetHost`.
- Offen ist die Projektions-Fixture `full()` (`unknown-fields.test.ts:236`). Sie nutzt weiter `{ id: 'fw', kind: 'local', bindPort: 1, host: 'h', port: 2 }`.
  - **Fehlerszenario:** Wählt `variantShapeOf` beim Strippen die falsche Option, würden deklarierte Felder wie `targetHost` gelöscht. Die Fixture hat keine deklarierten Weiterleitungsfelder außer `id` und `kind`, und der Test prüft nur das Fehlen von `future`. Er bliebe also grün.
  - **Fix-Richtung:** In `full()` dieselbe gültige Weiterleitung wie in `:70` verwenden. In der Projektion prüfen, dass `forwards[0].targetHost === 'h'` erhalten bleibt.
- Schwere bleibt Minor, nur Testabdeckung.

**M3: ADDRESSED.** `full()` enthält jetzt einen RDP-Knoten mit `rdp.future` und einen Kubernetes-Knoten mit `kubeconfig: { source: 'auto', future: 'kc' }` (`unknown-fields.test.ts:239–240`, `:246`). `source: 'auto'` ist eine gültige Option (`schema.ts:165`), also läuft der Zweig `:128–129`. Die Prüfung `children` hat Länge 3, und kein `future` stört die Abdeckung beider Zweige.

**M4: ADDRESSED.** `docs/architecture.md:258` nennt jetzt die Feldnamen aus `connectionTarget` als zielrelevant, auch wenn die Variante sie nicht deklariert. Ergänzt ist auch das Verwerfen bei `jumpHost` ohne gültiges SSH-Ziel. Der Hinweis in `docs/compatibility.md` gehört laut Fix-Richtung in den Folge-Commit auf dem Doku-Branch und ist hier nicht zu prüfen.

**M5: ADDRESSED.**
- `unknown-fields-roundtrip.test.ts` materialisiert jetzt den Stand aus `newerVault()` mit den Bindings aus `olderVault()`. Dieser Vault hat keine Zusatzfelder, aber eigenes `device` auf allen Ebenen, ein Fenster und `keyPath: '/old/key'`.
- Geprüft werden `needsBindings: []`, die alten `device`-Bereiche, `keyPath` und `windows`. Dazu kommen `settings.terminal.future` (portabel) und `forwards[0].future`. Die Weiterleitungen sind eine lokale Bindung (`vault-merge.ts:175`, `:284`), also prüft das den Bindungspfad.
- Am Ende stimmen `portable` und `local` nach Editor-Neubau und `preserveUnknownFields` unverändert überein.

### Neue Fehler im Fix-Diff

Keine.
- Hinweis ohne Befund: Doppelte IDs nur in `next` (Workspaces, Provider) bekommen weiter beide dieselben Felder des eindeutigen Partners aus `previous`. Das war schon vorher so, die Fix-Richtung von M1 betraf nur Mehrdeutigkeit in `previous`, und bei Knoten verhindert `validateVaultConsistency` doppelte IDs. Kein Handlungsbedarf.

### Anzahlen

ADDRESSED 4 · NOT ADDRESSED 1 (M2 teilweise, Minor) · ACCEPTED 0 · neue Fehler 0 · **Urteil: ready**
