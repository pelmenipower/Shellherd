# Validierung: Unbekannte Vault-Felder bewahren (0.45.0)

Change-ID: 6df39156-3f28-4c0f-82ba-03eadf1d76e0 · Batch: 1d91c3b8

Geprüft wurden:
- die Spec `docs/superpowers/specs/1d91c3b8/6df39156-unbekannte-felder-bewahren-design.md`,
- die Recherche `.superpowers/sdd/1d91c3b8/6df39156-unbekannte-felder-bewahren/research.md`,
- `docs/compatibility.md` aus `origin/claude/1d91c3b8/docs/a597bf35-abwaertskompatibilitaet` (PR #86).

Alles wurde gegen den Code auf `claude/1d91c3b8/feature/6df39156-unbekannte-felder-bewahren` (`b504e16`, Version 0.44.0) und gegen Zod 4.6.5 in `node_modules` geprüft.

Ausgangslage: `npm run typecheck` ist grün. `npx vitest run` ist ebenfalls grün (279 Dateien, 4683 Tests bestanden, 346 übersprungen).

**Urteil: ready after corrections.** 6 Blocker, 12 Korrekturen, 7 Rulings. Dieser Anhang ist **bindend**. Er geht Spec und Recherche vor. Wo er schweigt, gilt die Spec, danach die Recherche.

---

## 1. Befunde im Code (Belege)

### Zod 4.6.5 (empirisch geprüft mit `node -e` gegen `node_modules/zod`)

- `z.looseObject` liefert unbekannte Schlüssel **per Referenz**: dasselbe Objekt, keine Kopie.
- Ein undeklarierter Top-Level-Schlüssel `__proto__` aus `JSON.parse` erreicht die Ausgabe **nicht**. Der Prototyp bleibt `Object.prototype`.
- Ein **verschachteltes** eigenes `__proto__` in einem unbekannten Wert bleibt als eigene Eigenschaft erhalten. Das betrifft nur das lokale Laden. Im Sync lehnt `json()` solche Schlüssel ab.
- `.partial()`, `.omit()`, `.pick()` und `.extend()` auf einem `looseObject` behalten den Catchall. `ConnectionTimeoutsSchema.partial()` (`schema.ts:109,123`) wird damit loose. `LegacyConnectionSchema = SshConnectionNodeSchema.omit(...)` (`migrations.ts:9`) wird ebenfalls loose. Beides ist ohne Folgen.
- `.refine()` liefert weiter ein `ZodObject` (`instanceof z.ZodObject`, `.shape` vorhanden). `ConnectionNodeSchema.options` besteht also auch für `AiCli…` und `Kubernetes…` nur aus `ZodObject`. `discriminatedUnion` über `looseObject`-Optionen funktioniert und behält Zusatzfelder.
- `z.lazy(...)` ist **kein** `ZodObject` (`VaultNodeSchema`, `WorkspaceLayoutSchema`). Dagegen sind `FolderNodeSchema`, `WorkspaceSchema`, `VaultSettingsSchema`, `TerminalSettingsSchema` und `VaultSchema` zur Laufzeit `ZodObject`. Ihre TS-Annotation `z.ZodType<…>` verbirgt aber `.shape`. `VaultSettingsSchema.shape.viewColors` ist deshalb ein **Typfehler** (Blocker B6).
- `z.record(z.string(), z.unknown())` lässt `__proto__` weg und liefert ein Objekt mit `Object.prototype`.
- Typen: Die Ausgabe eines `looseObject` ist `Prettify<{…} & Record<string, unknown>>`, und `ZodType<out Output, …>` ist kovariant. Die Annotationen `z.ZodType<Vault>`, `<FolderNode>`, `<Workspace>`, `<WorkspacePane>`, `<WorkspaceSplit>`, `<TerminalSettings>` und `<VaultSettings>` bleiben zuweisbar. Der Nachweis ist `npm run typecheck` nach T1. Ein `z.infer` über Vault-Schemas gibt es nur in `migrations.ts:10`.

### Schemas

- `schema.ts` Zeilen 1–316 enthält **39** `z.object(`. Davon sind 3 `.strict()` (204, 206, 207), also werden 36 loose (Liste in Abschnitt 3).
- „not .strict()“-Kommentare gibt es **sechs**, nicht vier: 64, 71, 90, 113, 274, 278.
- `src/shared/kubernetes-schema.ts` ist vollständig `.strict()` (7–62) und bleibt unverändert. Dasselbe gilt für `ContainerTargetSchema` (`containers-schema.ts:5–8`, strict) und `ToolbarConfigSchema` (`toolbar.ts:29`, strip, gerätelokal).

### Sync-Adapter `vault-merge.ts`

- `splitDocument.strip` (161–182) überspringt Ordner (`continue`, 164). `local.nodes` hat **nur Verbindungen**. `hydrate` (257–278) überspringt Ordner ebenfalls. Ein `folder.device` bliebe deshalb portabel (Blocker B2).
- `materializeVault` 283: `if (binding) workspace.windows = pruneWindows(copy(binding.fields.windows) …)`. Ein Binding **ohne** `windows` (nur `device`) ruft `pruneWindows(undefined).map` auf und wirft (Blocker B3).
- `connectionTarget` (`connection-delta.ts:31–34`) übernimmt **alle** `kubeconfig`-Schlüssel außer `path`. Ein unbekanntes `kubeconfig.future` ist also Teil des Ziels und löst eine Freigabe aus. Die Recherche (R5, „Freigabe“) behauptet das Gegenteil (Korrektur K3).
- `DeviceBindings` werden je Lauf aus dem lokalen Vault berechnet (`vault-sync.ts:273, 441, 623`) und nie persistiert. Neue optionale Felder sind also unkritisch.

### Pins, die beim Lockern sofort rot werden (Blocker B1)

- `vault-merge.test.ts:175–178` (`badge` am Workspace), `:181–184` (`futureSecrets`), `:396–399` (`badge` am Ordner). `:400–402` (`icon: 'rocket'`) bleibt rot und richtig.
- `session.test.ts:183–191` („drops unknown fields … on save“).
- `schema.test.ts:268–271` („strips unknown binding fields“).

### Speicherpfade

- Alle Speicherungen aus Renderer und Main laufen über `vaultIpc.saveCurrent` → `session.save`: `vault/ipc.ts:273–297`, Import-Commit (`index.ts:539`, `import-commit.ts:91`) und Sicherung (`local-parts-ipc.ts:57`).
- Der Sync-Commit läuft über `lease.commit` (`session.ts:206`). Es gibt keinen weiteren Speicherpfad.
- `restoreLocalParts` speichert nur bei `toolbar + windows + nodes > 0` (`local-parts-ipc.ts:53`). Ein nur aus `device` bestehender Gewinn würde also still verworfen (Blocker B4).

### Wo Vault-Daten den Main verlassen (Frage 3)

- **Nebenfenster:** `window-ipc.ts:85` `catalog()` schickt `redactSecrets(vault.nodes)` an jedes registrierte Fenster. `redactSecrets` (`connections.ts:39–49`) arbeitet mit einer **Sperrliste**. Unbekannte Knotenfelder und künftig `device` gingen ungefiltert an Nebenfenster (Korrektur K6).
- **Sperren im Renderer:** `App.tsx:862` `redactVault` entfernt ebenfalls nur bekannte Geheimnisse. Unbekanntes bliebe im gesperrten Renderer stehen (K6).
- **KI:** `aiCatalog` (`assistant.ts:58`) nimmt eine Erlaubnisliste. `streamChat` (`providers.ts:27–150`) liest nur benannte Felder. `aiTest` (`ai/ipc.ts:47`) nimmt jetzt Zusatzfelder an, die aber ungenutzt bleiben. `vaultLiterals` maskiert nur bekannte Geheimnisse. Für ein altes Gerät ist das hinnehmbar, weil es ein unbekanntes Feld nie in ein Terminal bringt.
- **JSX:** Es gibt kein `{...node}`, `{...connection}` oder `{...vault}` in JSX-Props (grep `src/renderer/src`). Die Spreads in `SplitTerminalArea.tsx:496–504` gelten berechneten `panel`-Props.
- **Export:** Ein Vault-Export oder Konfigurationsexport existiert nicht (grep).
- **Weitere IPC-Eingänge mit Vault-Schemas:**
  - `connectionTest` (`index.ts:430`, `ConnectionNodeSchema`) und `aiTest` lesen nur benannte Felder.
  - `window-ipc.ts:55–57` (`WorkspaceLayoutSchema`/`WorkspaceViewsSchema` in `.strict()`-Hülle) nimmt künftig unbekannte Pane-Felder aus Nebenfenstern an. Diese landen nur in gerätelokalen `windows` (K10).
- **Querlesen über Varianten:** Bekannte lokale Namen in fremder Variante (`authentication.keyPath` bei `agent`, `kubeconfig.path` bei `auto`) werden nirgends ohne Diskriminanten-Prüfung gelesen. Geprüft wurden `connection-form.ts:122–124`, `cluster-form.ts:67`, `secret-mask.ts:301–305`, `client-config.ts:41` und `local-parts.ts:47–54` (K9).

### Kompatibilität (Frage 4)

**Bestätigt: additiv, kein Bruch.**
- 0.45 schreibt selbst kein neues geteiltes Feld, denn `device` erreicht die portable Form nie.
- Die portable Form, der Zustand v3, `projection` und `working` bleiben für Vaults ohne Zusatzfelder bitgleich. Damit gibt es nach dem Update keinen Scheinunterschied gegen die von 0.44 gespeicherte `projection`.
- 0.44 liest jeden von 0.45 geschriebenen Stand. Nur Stände späterer Versionen mit neuen Feldern lehnt 0.44 ab, wie heute.
- Lokal öffnet 0.44 eine 0.45-Datei. Dabei verliert es `device` und unbekannte Felder beim Speichern, was Regel 7 erlaubt.

---

## 2. Blocker (mit verbindlicher Korrektur)

### B1: Welle 1 bleibt mit dem Plan der Spec nicht grün
- **Problem:**
  - T1 allein lockert die Schemas. Das macht sofort Tests in Dateien anderer Tasks rot: `vault-merge.test.ts` (T2) und `session.test.ts` (T3). Denn `checkedVault` nimmt dann unbekannte Felder schon ohne jede T2-Änderung an, und `session.save` streicht sie nicht mehr.
  - Der in T2 vorgesehene Test „Rundlauf altes Gerät“ importiert `preserveUnknownFields` aus T3 (Welle 2). In Welle 1 wäre das ein Typecheck- und Importfehler.
  - T2 selbst kann seine Bewahrungs-Tests isoliert nicht grün sehen.
- **Fix:** der Wellenplan in Abschnitt 9.
  - T1 übernimmt alles, was nur von den lockeren Schemas abhängt: Schemas, Typen, die 3.1-Zeile in `vault-merge.ts`, **alle** Umkehrungen der Pins aus Abschnitt 1 sowie die Annahme-, Merge-, Grenz- und Freigabe-Tests in `vault-merge.test.ts`.
  - T2 (nur `device` im Sync) wandert in Welle 2.
  - Der Rundlauf-Test gehört T3, in einer neuen Datei.
  - T1 ist in Welle 1 die einzige Task mit Dateien unter `src/`. Schlägt `npm run typecheck` oder `npx vitest run` nach der Lockerung in einer fremden Datei fehl, behebt T1 das dort und nennt es im Bericht. Erlaubt sind dabei nur reine Typkorrekturen oder Umkehrungen von Pins, die das Strippen festschreiben. Eine Laufzeitänderung außerhalb der T1-Dateien ist nicht erlaubt.

### B2: `device` an Ordnern würde geteilt
- **Problem:** `strip` und `hydrate` überspringen Ordner. Ein `folder.device` bliebe im portablen Dokument. `validatePortableVault` würde es nicht ablehnen, weil die Probe-Gleichheit dann übereinstimmt. Das widerspricht R4.
- **Fix:** Vertrag in Abschnitt 4.3. Ordner bekommen eigene Bindings (`DeviceBindings.folders`). `strip` trennt `folder.device` ab, `hydrate` setzt es vor dem `continue` wieder ein.

### B3: `materializeVault` wirft bei einem Workspace-Binding ohne `windows`
- **Problem:** `vault-merge.ts:283` ruft `pruneWindows(copy(undefined))` auf, sobald ein Workspace nur `device` hat.
- **Fix:** Zeile 283 wird ersetzt durch:
  ```ts
  if (binding?.fields.windows !== undefined) workspace.windows = pruneWindows(copy(binding.fields.windows) as unknown as NonNullable<Workspace['windows']>, connectionIds) as unknown as Json;
  if (binding?.fields.device !== undefined) workspace.device = copy(binding.fields.device);
  ```
  Ein Test deckt das ab: ein Workspace mit `device` und ohne `windows` durchläuft Split und Materialize.

### B4: Wiederhergestelltes `device` würde nicht gespeichert
- **Problem:** `local-parts-ipc.ts:53` speichert nur bei `toolbar + windows + nodes > 0`. Die Datei steht in keiner Task.
- **Fix:** T4 besitzt zusätzlich `src/main/vault/local-parts-ipc.ts` und `local-parts-ipc.test.ts`. Vertrag und Zählung stehen in Ruling V4.

### B5: Die deklarierten Schlüssel sind je Variante nicht eindeutig festgelegt
- **Problem:** Die Recherche sagt nur „über `.options`“. Nimmt ein Umsetzer die Schlüssel einer falschen Option, etwa der ersten von `kubeconfig` (`auto`), dann gilt `execConsent` bei `inline` als „unbekannt“. Eine bewusst widerrufene Exec-Zustimmung käme beim Speichern zurück. Dasselbe gilt für `passphrase`, `password` (RDP) und `jumpHost`. Das ist ein **Sicherheitsfehler**. Außerdem ist offen, ob ein Unterobjekt, das `next` ganz weglässt (z. B. `login`), neu angelegt wird.
- **Fix:** Vertrag in Abschnitt 4.2:
  - Die deklarierten Schlüssel stammen aus **genau der Option, deren Diskriminante den Wert des Objekts annimmt**.
  - Ein Anker wird nur überlagert, wenn er in `previous` **und** `next` als Objekt mit gleicher Identität existiert. Ein Unterobjekt wird nie neu angelegt.
  - Pflicht-Tests dafür stehen in Abschnitt 8.

### B6: Die Anker-Schemas sind für T3 nicht typsicher erreichbar
- **Problem:**
  - `viewColors`, `treeActions`, `rdp`, `kubeconfig`, `login` und `containers` sind anonyme Inline-Schemas.
  - `VaultSettingsSchema` ist als `z.ZodType<VaultSettings>` annotiert, `.shape.x` ist also ein Typfehler.
  - T3 (Welle 2) dürfte `schema.ts` nicht anfassen.
- **Fix:** T1 exportiert benannte Teilschemas (Abschnitt 3, Spalte „Export“), ohne Verhaltensänderung. T3 benutzt nur diese Exporte und `shapeOf` mit Laufzeitprüfung.

---

## 3. Liste der Schemas, die `z.looseObject` werden (bindend, T1)

Jede Zeile ersetzt `z.object(` durch `z.looseObject(`. Neue Exporte entstehen durch Herausziehen des Inline-Schemas in eine benannte Konstante. Die Verwendungsstelle bleibt gleich.

| # | `schema.ts` | Schema | Export (neu = fett) |
|---|---|---|---|
| 1–3 | 26, 30, 35 | `AuthenticationSchema`-Optionen `agent`, `password`, `privateKey` | `AuthenticationSchema` (vorhanden) |
| 4 | 58 | `AutoUploadBindingSchema` | vorhanden |
| 5 | 66 | `ConnectionTimeoutsSchema` (auch `.partial()` an 109/123 wird damit loose) | vorhanden |
| 6–8 | 87–89 | `PortForwardSchema`-Optionen `local`, `remote`, `dynamic` | vorhanden |
| 9 | 100 | `SshConnectionNodeSchema` | vorhanden |
| 10 | 105 | `containers` | **`ContainersOptionsSchema`** |
| 11 | 110 | `login` | **`LoginSchema`** |
| 12 | 116 | `SftpConnectionNodeSchema` | vorhanden |
| 13 | 126 | `RdpConnectionNodeSchema` | vorhanden |
| 14 | 131 | `rdp` | **`RdpOptionsSchema`** |
| 15 | 137 | `LocalShellConnectionNodeSchema` | vorhanden |
| 16 | 143 | `AiCliConnectionNodeSchema` (`.refine` bleibt) | vorhanden |
| 17 | 154 | `KubernetesConnectionNodeSchema` (`.refine` bleibt) | vorhanden |
| 18–21 | 159–163 | `kubeconfig`-Optionen `auto`, `path`, `inline`, `file` | **`KubeconfigSchema`** (die `discriminatedUnion('source', …)`) |
| 22 | 187 | `FolderNodeSchema` | vorhanden |
| 23 | 197 | `WorkspacePaneSchema` (die Einträge 204/206/207 bleiben `.strict()`) | vorhanden |
| 24 | 217 | `WorkspaceSplitSchema` | vorhanden |
| 25 | 228 | Element von `WorkspaceViewsSchema` | **`WorkspaceViewSchema`** |
| 26 | 233 | `WorkspaceSchema` | vorhanden |
| 27 | 240 | Element von `windows` | **`WorkspaceWindowSchema`** |
| 28 | 241 | `bounds` | bleibt inline |
| 29 | 247 | `TerminalSettingsSchema` | vorhanden |
| 30 | 257 | `TreeActionBindingSchema` | **jetzt exportiert** |
| 31 | 262 | `VaultSettingsSchema` | vorhanden |
| 32 | 271 | `viewColors` | **`ViewColorsSchema`** |
| 33 | 275 | `treeActions` | **`TreeActionsSchema`** |
| 34 | 281 | `AiProviderSchema` | vorhanden |
| 35 | 292 | `AiSettingsSchema` | vorhanden |
| 36 | 297 | `VaultSchema` | vorhanden |

Neu ist außerdem `export const DeviceAreaSchema = z.record(z.string(), z.unknown());`. Daraus wird `device: DeviceAreaSchema.optional()` in `connectionBase` (42–52), `FolderNodeSchema`, `WorkspaceSchema` und `VaultSchema`.

**Bleiben unverändert:**
- `.strict()` an 204, 206, 207,
- `EncryptedVaultFileSchema` mit `kdf` und `cipher` (317–337),
- `ToolbarConfigSchema` (`toolbar.ts`),
- `ContainerTargetSchema` (`containers-schema.ts`),
- alles in `kubernetes-schema.ts`,
- `VaultV1Schema` und `LegacyFolderSchema` in `migrations.ts` (K2).

**Kommentare:**
- Kopfkommentar direkt über `AuthenticationSchema`, wörtlich: `// Vault objects are loose: an older version keeps fields a newer one added (docs/compatibility.md rule 6). Layout entries that name executable targets stay strict.`
- Die Kommentare an 64, 71, 90, 113 und 274 entfallen.
- 278 wird zu `// unknown groups are kept; effectiveTreeActions ignores them`.

---

## 4. TypeScript-Vertrag (bindend)

### 4.1 `src/shared/vault/types.ts` (T1)

```ts
/**
 * Reserved device-local area (0.45). Never synced: split off like keyPath, restored by materializeVault and refused in
 * the portable form. Future device-local fields live only here, and every reader validates its entry with its own
 * schema. To remove an entry, delete its key inside `device`; omitting `device` on save keeps it (preserveUnknownFields).
 */
export type DeviceArea = Record<string, unknown>;
```

`device?: DeviceArea;` kommt jeweils als letztes Feld in `ConnectionBase`, `FolderNode`, `Workspace` und `Vault`. Sonst ändert sich an den Typen nichts, insbesondere gibt es keine Index-Signaturen.

### 4.2 `src/shared/vault/unknown-fields.ts` (T3, neu)

```ts
import { z } from 'zod';
import type { Vault, VaultNode } from './types';

/**
 * Declared keys of an object schema. Unwraps ZodOptional; any other non-ZodObject throws Error('shapeOf: not an object schema'),
 * so a Zod API change fails the tests instead of treating every key as unknown.
 */
export function shapeOf(schema: z.ZodType): ReadonlySet<string>;

/** Declared keys of the option whose discriminant schema `shape[key]` accepts `value`; undefined if no option does. */
export function variantShapeOf(options: readonly z.ZodType[], key: string, value: unknown): ReadonlySet<string> | undefined;

/**
 * Re-adds what a renderer editor dropped. For every anchor present as a plain object in both `previous` and `next`
 * (same identity, table below), each own key k of the previous object is copied with structuredClone when
 *   (k is not declared by the anchor's schema, or k === 'device') and (next has no own k, or next[k] === undefined)
 *   and previous[k] !== undefined and k is not '__proto__' | 'constructor' | 'prototype'.
 * Declared keys never come back. Absent anchors in `next` are never created. Pure: mutates neither argument and
 * returns a deep copy of `next`.
 */
export function preserveUnknownFields(previous: Vault, next: Vault): Vault;

/** Deep copy with only declared keys at every anchor and without `device`; for redaction towards secondary windows. */
export function knownNodeFields(nodes: VaultNode[]): VaultNode[];

/** Like knownNodeFields for the whole vault: root, settings anchors, ai, nodes, workspaces (top level only). */
export function knownVaultFields(vault: Vault): Vault;
```

**Pflicht in der Umsetzung:**
- Kein Ausdruck auf Modulebene darf Schema-Exporte auswerten. Schlüsselmengen entstehen erst beim ersten Aufruf (Memo). Das ist Schutz gegen Import-Zyklen, denn `schema.ts` importiert `connections.ts`.
- Es gibt keine handgepflegten Schlüssellisten.
- Die Knoten werden flach nach `id` über den ganzen Baum indiziert, getrennt für `previous` und `next`.

**Anker (identisch für `preserveUnknownFields` und `known*Fields`):**

| Anker | Identität in `previous` und `next` | Deklarierte Schlüssel |
|---|---|---|
| Wurzel | – | `shapeOf(VaultSchema)` |
| `settings` | – | `shapeOf(VaultSettingsSchema)` |
| `settings.terminal` | – | `shapeOf(TerminalSettingsSchema)` |
| `settings.viewColors` | – | `shapeOf(ViewColorsSchema)` |
| `settings.treeActions` | – | `shapeOf(TreeActionsSchema)` |
| `settings.treeActions[g]` für jedes in `TreeActionsSchema` deklarierte `g` | – | `shapeOf(TreeActionBindingSchema)` |
| `settings.timeouts` | – | `shapeOf(ConnectionTimeoutsSchema)` |
| `ai` | – | `shapeOf(AiSettingsSchema)` |
| `ai.providers[]` | gleiche `id` | `shapeOf(AiProviderSchema)` |
| Ordner | gleiche `id`, beide `type: 'folder'` | `shapeOf(FolderNodeSchema)` |
| Verbindung | gleiche `id`, beide `type: 'connection'`, gleiches `protocol` | `variantShapeOf(ConnectionNodeSchema.options, 'protocol', protocol)` |
| `.authentication` | gleiches `method` | `variantShapeOf(AuthenticationSchema.options, 'method', method)` |
| `.rdp` | – | `shapeOf(RdpOptionsSchema)` |
| `.kubeconfig` | gleiches `source` | `variantShapeOf(KubeconfigSchema.options, 'source', source)` |
| `.login` | – | `shapeOf(LoginSchema)` |
| `.containers` | – | `shapeOf(ContainersOptionsSchema)` |
| `.timeouts` | – | `shapeOf(ConnectionTimeoutsSchema)` |
| `.forwards[]` | gleiche `id`, gleiches `kind` | `variantShapeOf(PortForwardSchema.options, 'kind', kind)` |
| `.autoUpload[]` | gleiche `id` | `shapeOf(AutoUploadBindingSchema)` |
| Workspace | gleiche `id` | `shapeOf(WorkspaceSchema)` |

**Nie Anker:** `children` (wird nur zum Indizieren durchlaufen), `layout`, `views`, `windows` samt Panes und `bounds`, `toolbar`, `workflows`, `tags`, `accessHosts` und der Inhalt von `device`. Der Inhalt von `device` wird als Ganzes kopiert.

Liefert `variantShapeOf` `undefined`, wird der Anker übersprungen. Das ist mit gültigen Daten unmöglich.

### 4.3 `src/main/sync-prototype/vault-merge.ts` (T2, Welle 2)

```ts
interface Binding { guard: string; fields: ObjectValue }
export interface DeviceBindings {
  version: 1;
  vaultId: string;
  /** Connections only, as before; `fields.device` carries the connection's device area. */
  nodes: Record<string, Binding>;
  /** Folders that have a device area; `fields` is exactly `{ device }`, guard ''. Absent when no folder has one. */
  folders?: Record<string, Binding>;
  /** Workspaces with `windows` and/or `device`; `fields` holds `windows?` and `device?`; guard = documentGuard. */
  workspaceWindows: Record<string, Binding>;
  toolbar?: Binding;
  retiredData?: Binding;
  ai?: Binding;
  /** Root `vault.device`; `fields` is exactly `{ device }`; guard = documentGuard. */
  device?: Binding;
  sessionPolicy: ObjectValue;
}
```

**Split (`splitDocument`):**
- Verbindungen: `'device'` kommt in die Feldliste an Zeile 166 und an Zeile 267, als letzter Eintrag.
- Ordner: In `strip` vor `strip(children)` gilt `if (node.device !== undefined) { (local.folders ??= dictionary<Binding>())[text(node.id)] = { guard: '', fields: { device: node.device } }; delete node.device; }`.
- Workspaces: In der Schleife 184–187 wird `device` abgetrennt. Ein Binding entsteht, wenn `windows` oder `device` gesetzt ist. Vorhandene Felder werden zusammengeführt.
- Wurzel: `if (document.device !== undefined) { local.device = { guard: '', fields: { device: document.device } }; delete document.device; }`. Das steht vor `const documentGuard = guard(document)`. Danach gilt `if (local.device) local.device.guard = documentGuard;`.
- Alle Abtrennungen geschehen vor `flatten(document)` (191) und vor `guard(document)` (193).

**Materialize:**
- Wurzel: `if (local?.device) restored.device = copy(local.device.fields.device);`.
- Ordner in `hydrate`, vor `hydrate(children)`: `const own = local?.folders?.[id]?.fields.device; if (own !== undefined) node.device = copy(own);`.
- Workspace: wie in B3.
- `device` wird immer wieder eingesetzt, wie die Fenster (R-KS-4), und zwar unabhängig von `trusted`.

`validatePortableVault`, `mergePortableVaults` und `resolveVaultConfigurationConflicts` bleiben unverändert. Die Ablehnung von `device` ergibt sich aus der Probe-Gleichheit (219).

### 4.4 Weitere Verträge

- `checkedVault` (T1), Zeilen 143–144 wörtlich:
  ```ts
  // Loose schemas keep unknown fields (docs/compatibility.md rule 6). Zod must still neither add, drop nor rewrite anything.
  requireValue(equal(raw, normalized), 'Sync schema must not normalize');
  ```
- `session.ts:150–153` (T3):
  ```ts
  const updatedVault: Vault = {
    ...preserveUnknownFields(session.vault, VaultSchema.parse(vault)),
    updatedAt: nextStamp(session.vault.updatedAt),
  };
  ```
  `commit` (206) bleibt unverändert.
- `window-ipc.ts:85` (T3): `nodes: redactSecrets(knownNodeFields(vault.nodes))`.
- `App.tsx:862` (T3): `setVault(current => current && redactVault(knownVaultFields(current)));`.
- `connections.ts` bleibt unverändert, damit kein Zyklus `connections → unknown-fields → schema → connections` entsteht.
- `local-parts.ts` (T4): siehe V4.

---

## 5. Korrekturen

- **K1 Kommentare:** Es gibt sechs Kommentare, nicht vier. Umgang wie in Abschnitt 3.
- **K2 v1-Migration:** Die Forderung „ein v1-Dokument mit unbekanntem Feld behält es“ (Recherche 5) entfällt. `VaultV1Schema`/`LegacyFolderSchema` bleiben strip, `migrations.ts` bleibt unverändert. v1 ist eingefroren, kein Schreiber erzeugt dort neue Felder. `migrations.test.ts` prüft stattdessen:
  - Ein v2-Dokument mit `future`-Feldern auf Wurzel, Ordner, Verbindung und Workspace behält sie über `parseVaultDocument`.
  - Die bisherigen v1-Fixtures migrieren unverändert (Regel 8).
- **K3 Freigabe:** Ein unbekanntes Feld **in `kubeconfig`** ist Teil von `connectionTarget` (`connection-delta.ts:32`). Es löst also eine Freigabe aus und deaktiviert den Knoten bis dahin. Das bleibt so, weil es konservativ ist. Die Recherche R5 („nie Teil von `connectionTarget`“) gilt nur außerhalb von `kubeconfig`.
  - Test (T1): `kubeconfig.future` ändern → `needsApproval` enthält die ID.
  - Test (T1): `future` auf Knotenebene oder in `authentication`/`rdp` ändern → `needsApproval` leer, `disabled` unverändert.
- **K4 Zusätzliche Anker:** `settings.timeouts`, `node.timeouts`, `forwards[]`, `autoUpload[]` und die Bindungen in `treeActions` (Tabelle 4.2). Die Editoren bauen diese Objekte neu auf (`forwardsFromDrafts`, Formulare). Ohne Anker gingen unbekannte Felder dort beim Bearbeiten verloren.
- **K5 Mechanik von `preserveUnknownFields`:** wie im Vertrag 4.2.
  - „Fehlt“ heißt: kein eigenes Feld, oder der Wert ist `undefined`.
  - Verbotene Schlüssel werden übersprungen. Ein `__proto__`-Setter auf `next` darf nie ausgelöst werden.
  - Unterobjekte werden nie neu angelegt.
  - Schlüsselmengen werden lazy berechnet.
- **K6 Projektion nach außen (Sicherheit):** Unbekanntes und `device` gehen nicht an Nebenfenster und bleiben nicht im gesperrten Renderer. Umsetzung über `knownNodeFields`/`knownVaultFields` an den zwei Aufrufstellen in 4.4 (T3). R5 wird ergänzt um: „Nebenfenster und der gesperrte Renderer bekommen nur deklarierte Felder und nie `device`.“
- **K7 Import und Sicherung:** Der Import-Commit (`import-commit.ts:91`) und `restoreLocalParts` speichern über `session.save`. `preserveUnknownFields` wirkt dort also. Das ist richtig, denn beide speichern einen aus dem aktuellen Stand abgeleiteten Vault. „Nie beim Import“ in Recherche 3.3 meint nur das Einlesen fremder Formate (`import.ts`) und bedeutet keine Ausnahme im Speicherpfad.
- **K8 Testwortlaut:** Recherche 5, `device`-Tests: „Knoten ohne `windows` aber mit `workspace.device`“ heißt richtig „**Workspace** ohne `windows`, aber mit `device`“. Ergänzt werden: Ordner-`device` wird abgetrennt, wieder eingesetzt und in der portablen Form abgelehnt.
- **K9 Bekannte lokale Namen in fremder Variante:** `authentication.keyPath` bei `method: 'agent'` und `kubeconfig.path` bei `source: 'auto'` wurden bisher durch Strippen im Sync abgelehnt. Jetzt bleiben sie als unbekannte, geteilte und wirkungslose Felder erhalten. Kein Leser greift ohne Diskriminanten-Prüfung darauf zu (Abschnitt 1).
  - Test (T1): Schema behält sie.
  - Test (T3): Ein Methoden- oder Quellenwechsel im Editor bringt sie nicht zurück.
  - Das ist ein Prüfpunkt im Review.
- **K10 IPC-Eingänge mit lockeren Schemas:** `connectionTest` (`index.ts:430`), `aiTest` (`ai/ipc.ts:47`) und die Fensterberichte (`window-ipc.ts:55–57`) nehmen Zusatzfelder an.
  - Die ersten beiden lesen nur benannte Felder.
  - Die Fensterberichte landen nur in gerätelokalen `windows`. Ein Nebenfenster kann dort inerte Zusatzfelder ablegen. Das wird hingenommen und in R5 dokumentiert. Eine neue Rechteklasse entsteht nicht.
- **K11 Texte:** Der CHANGELOG-Hinweis der Spec klingt so, als erzeuge 0.45 selbst solche Stände. Die wörtlichen Texte stehen in Abschnitt 7.
- **K12 Reservierung von `device`:** `device` gibt es nur an Wurzel, Ordner, Verbindung und Workspace. Künftige Versionen legen gerätelokale Felder nur dort ab und nirgends sonst (also nicht `settings.device` o. ä.). Jeder künftige Leser validiert seinen Eintrag mit eigenem Schema. Das steht im Typkommentar (4.1) und in `architecture.md` 5.2 (Abschnitt 7).

---

## 6. Rulings der Validierung

- **V1 Wellen:** wie in Abschnitt 9. T1 und T2 werden nicht zusammengelegt. Die Bewahrungs-Tests, die nur die lockeren Schemas brauchen, wandern zu T1 nach Welle 1. Die `device`-Tests bleiben bei T2 und wandern mit T2 nach Welle 2.
- **V2 `device`-Schema:** `z.record(z.string(), z.unknown()).optional()` ist deklariert und nicht bloß geduldet. Ein Nicht-Objekt (`device: 5`) macht den Vault ungültig. Test in T1.
- **V3 Ordner-Bindings:** Ordner-Bindings stehen getrennt in `DeviceBindings.folders` und nicht in `nodes`, damit eine Verbindung nie das Binding eines Ordners gleicher ID erbt. `folders` und `device` sind optional und entstehen nur bei Bedarf. Bestehende `toEqual`-Tests auf `local` bleiben dadurch grün.
- **V4 Sicherung:**
  - `LocalPartsMerge` bekommt `device: number`. Es zählt die wiederhergestellten Bereiche an Wurzel, Ordnern und Workspaces.
  - `device` an Verbindungen läuft über `PLAIN_FIELDS` (`'device'` wird angehängt). Es zählt also in `nodes` und wird bei geändertem Ziel wie alles andere übersprungen.
  - Ordner werden nach `id` mit `type: 'folder'` zugeordnet.
  - `local-parts-ipc.ts` speichert bei `toolbar + windows + nodes + device > 0` und meldet dem Renderer `nodes: merged.nodes + merged.device` mit dem Kommentar `// device areas have no own line yet (0.45 adds no UI text)`.
  - `RestoreLocalPartsResult` und die UI-Texte bleiben unverändert.
- **V5 Rundlauf-Test:** Er steht in der neuen Datei `src/main/sync-prototype/unknown-fields-roundtrip.test.ts` (T3, Welle 2). Ablauf: `materializeVault(portableNeu, bindingsAlt)` → `VaultSchema.parse` → `preserveUnknownFields(prev, Editor-Neuaufbau ohne die Felder)` → `splitVaultForSync(...).portable` ist `toEqual` zu `portableNeu`. Das Editor-Verhalten wird mit `connectionFromFields` simuliert oder mit einem händisch neu gebauten Knoten.
- **V6 Teilschema-Exporte:** Die Namen in Abschnitt 3 sind verbindlich. T1 exportiert sie, T3 benutzt nur sie.
- **V7 Version und Datum:** Die Version ist 0.45.0, Datum 2026-12-18. T5 führt `npm run version:minor` aus. Kein anderer offener Branch im Batch belegt 0.45 (geprüft: `a597bf35` steht auf 0.44.0).

---

## 7. Wörtliche Texte (T5)

**`CHANGELOG.md`, neuer Abschnitt `## [0.45.0] – 2026-12-18`:**
```
- Geändert: Der Vault-Sync übernimmt Stände mit Feldern, die diese Version nicht kennt, und bewahrt sie unverändert beim Zusammenführen, beim Speichern und beim Hochladen. Neue optionale Vault-Felder späterer Versionen brechen den Sync dann nicht mehr.
- Hinweis zum Sync: Geräte mit Shellherd 0.44 oder älter lehnen Stände mit unbekannten Feldern weiterhin ab. Bring alle Geräte auf 0.45, bevor eine spätere Version neue Vault-Felder mitbringt.
```

**`CHANGELOG.en.md`, `## [0.45.0] – 2026-12-18`** (Parität: zwei Punkte):
```
- Changed: Vault sync now accepts states with fields this version does not know and keeps them unchanged when merging, saving and uploading. New optional vault fields of later versions no longer break the sync.
- Note on sync: Devices with Shellherd 0.44 or older still refuse states with unknown fields. Bring all devices to 0.45 before a later version adds new vault fields.
```

**`README.md`:**
- `## New in 0.44.0` wird zu `## New in 0.45.0`.
- Absatz:
  ```
  **Sync keeps fields from newer versions:** a device on 0.45 accepts vault states with fields it does not know yet and keeps them when it saves and syncs. A new vault field in a later version then no longer stops devices on 0.45 or newer from syncing.
  ```
- In „Recent releases also brought:“ kommt oben die Zeile `- **0.44** – “Close view with connections” ends all sessions of a view with at most one prompt.` hinzu. Die Zeile `0.39` entfällt.

**`docs/handbuch.md`**, als letzter Unterabschnitt des Kapitels „Vault-Sync mit eigenem Server (Beta)“:
```
### Ältere Geräte und neue Felder

Ab Shellherd 0.45 übernimmt ein Gerät Sync-Stände auch dann, wenn sie Felder enthalten, die seine Version noch nicht kennt. Es bewahrt diese Felder unverändert, auch wenn du auf diesem Gerät Verbindungen, Ordner oder Einstellungen bearbeitest, und lädt sie beim nächsten Sync wieder hoch. Geräte mit 0.44 oder älter lehnen solche Stände weiterhin ab; halte deshalb alle Geräte mindestens auf 0.45. Neue Verbindungsarten, Symbole oder Farben brauchen weiterhin die neue Version auf allen Geräten.
```

**`docs/manual.md`**, als letzter Unterabschnitt von „Vault sync with your own server (beta)“:
```
### Older devices and new fields

From Shellherd 0.45 on, a device accepts sync states even if they contain fields its version does not know yet. It keeps these fields unchanged, also when you edit connections, folders or settings on this device, and uploads them again with the next sync. Devices with 0.44 or older still refuse such states, so keep all devices on 0.45 or later. New connection types, icons or colors still need the new version on every device.
```

**`docs/architecture.md`:**
- **5.2**, neuer letzter Punkt:
  ```
  - Neue gerätelokale Felder stehen ab 0.45 ausschließlich unter `device` (Wurzel, Ordner, Verbindung, Workspace). Der Sync trennt `device` ab wie `keyPath`, setzt es beim Übernehmen wieder ein und lehnt eine portable Form mit `device` ab. Wer einen Eintrag aus `device` liest, prüft ihn mit einem eigenen Schema.
  ```
- **5.3**, die ersten zwei Punkte werden ersetzt durch:
  ```
  - Die Objekt-Schemas des Vault-Baums sind ab 0.45 `loose` (`z.looseObject`): Unbekannte Felder bleiben beim Laden, Speichern und im Sync erhalten. Beim Speichern aus dem Renderer setzt `preserveUnknownFields` (`src/shared/vault/unknown-fields.ts`) Felder wieder ein, die ein Editor beim Neuaufbau weggelassen hat; Nebenfenster und der gesperrte Renderer bekommen nur deklarierte Felder. Versionen bis 0.44 entfernen unbekannte Felder beim Speichern.
  - Der Sync bewahrt unbekannte Felder: `checkedVault` verlangt weiter `equal(raw, normalized)`, das Schema darf also nichts normalisieren. Unbekanntes gehört zur Einheit, in der es steht (Kern eines Knotens oder Workspace, Wurzelfeld), und wird nie interpretiert. Geräte mit 0.44 oder älter übernehmen solche Stände weiterhin nicht.
  - Weiterhin ein Sync-Bruch: neue Werte einer Diskriminante (`protocol`, `kubeconfig.source`, `authentication.method`, `forwards[].kind`, Layout-`type`) oder einer Aufzählung (Symbole, Ansichtsfarben, `theme`, `cursorStyle`, `tool`, `kind`, `runtime`) und neue Felder in den `.strict()`-Einträgen `containerViews`, `containerTabs` und `kubeTabs`.
  ```
- **6.2**, neuer Satz:
  ```
  Unbekannte Felder eines Knotens oder Workspace gehören zum atomaren Kern; ein unbekanntes Feld in `kubeconfig` zählt zum Ziel und verlangt eine Freigabe.
  ```
- **8:** Überschrift `## 8. Stand bis 0.45.0`, dazu eine Zeile zum Sync mit dem Inhalt von 5.3.

**`docs/plans/selfhosted-threat-model.md`, SEC-05:** Die Zelle bekommt wörtlich den Text aus Recherche R5. Angehängt wird: ` Nebenfenster und der gesperrte Renderer bekommen nur deklarierte Felder und nie den gerätelokalen Bereich \`device\`.`

**PR:**
- Zeile `Kompatibilität: additiv – Geräte ab 0.45 bewahren unbekannte Vault-Felder; reservierter gerätelokaler Bereich device`.
- `docs/compatibility.md` wird nur nach dem Merge von #86 angefasst, als Folge-Commit nach dem Rebase (R7).
- Neue UI-Texte oder Locale-Keys gibt es nicht.

---

## 8. Tests (Ergänzungen zur Recherche 5, bindend)

**T1:**
- **`schema.test.ts`:**
  - wie Recherche 5, zusätzlich: `future` in `timeouts` (Knoten und Einstellungen) und `treeActions.ssh`,
  - `device: 5` wird abgelehnt,
  - `device` am Ordner wird angenommen,
  - K9 (`agent` mit `keyPath`, `auto` mit `path`) bleibt erhalten.
- **`vault-merge.test.ts`:**
  - Fixture `futureVault()`,
  - Annahme,
  - Merge-Fälle 1–8,
  - Grenzen (600-KiB-String → `limit`, 50 Ebenen → `limit`, `__proto__` → `unsafe`),
  - Freigabe laut K3,
  - die Pins 175–178, 181–184 und 396–399 werden umgeschrieben. Die `icon: 'rocket'`-Zeilen 400–402 bleiben.
- **`session.test.ts`:** Nur Test 183 wird umgekehrt zu „keeps unknown fields … on save“.
- **`migrations.test.ts`:** laut K2.

**T2:**
- `device` an Wurzel, Ordner, Verbindung und Workspace wird abgetrennt (nicht in `portable`, aber in `local`) und von `materializeVault` gleich wieder eingesetzt (`toEqual`).
- Eine portable Form mit `device` auf jeder der vier Ebenen → `Device fields refused`.
- Ein Workspace mit `device` und ohne `windows` (B3).
- Eine Verbindung mit geändertem Ziel bekommt ihr `device` trotzdem zurück, wird aber deaktiviert.
- `local` eines Vaults ohne `device` hat weder `folders` noch `device`.

**T3:**
- **`unknown-fields.test.ts`:**
  - wie Recherche 5 und für jeden Anker der Tabelle 4.2,
  - **Widerruf bleibt Widerruf:** `execConsent` bei `inline`, `passphrase` bei `privateKey`, `disabled`, `jumpHost`, `apiKey`, `comment`, `color` und `password` (RDP) kommen nicht zurück, wenn `next` sie weglässt,
  - ein `login`/`containers`/`ai`, das in `next` fehlt, wird nicht neu angelegt,
  - ein Wechsel von `kind` bei einer Weiterleitung bringt nichts zurück,
  - ein Feld mit dem Namen `__proto__` in `previous` (per `Object.defineProperty` erzeugt) ändert den Prototyp von `next` nicht,
  - `knownNodeFields`/`knownVaultFields` entfernen `future` und `device` an jedem Anker, die Eingabe bleibt unverändert,
  - jeder Anker ist ein `ZodObject`.
- **`session.test.ts`:** wie Recherche 5.
- **`unknown-fields-roundtrip.test.ts`:** V5.
- **`window-ipc.test.ts`:** `catalog().nodes` enthält weder `future` noch `device`.

**T4:**
- **`local-parts.test.ts`:** `device` an Wurzel, Ordner, Verbindung und Workspace wird gefüllt, wenn es fehlt, und nie überschrieben. Bei einer Verbindung mit anderem Ziel wird übersprungen.
- **`local-parts-ipc.test.ts`:** Eine Sicherung, deren einziger Gewinn `device` am Workspace ist, wird gespeichert und mit `nodes: 1` gemeldet.

---

## 9. Wellen und Tasks (bindend, exklusiver Dateibesitz je Welle)

| Welle | Task | Dateien | Braucht |
|---|---|---|---|
| 1 | **T1 Schemas, Typen, Sync-Annahme** | `src/shared/vault/schema.ts`, `src/shared/vault/types.ts`, `src/shared/vault/schema.test.ts`, `src/shared/vault/migrations.test.ts`, `src/main/sync-prototype/vault-merge.ts` (nur 4.4 `checkedVault`), `src/main/sync-prototype/vault-merge.test.ts`, `src/main/vault/session.test.ts` (nur Test 183). Dazu reine Typkorrekturen oder Pin-Umkehrungen in fremden Dateien, wenn der Wellen-Check sie verlangt (B1, mit Bericht) | – |
| 1 | **T5 Doku und Version** | `docs/architecture.md`, `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md`, `package.json`, `package-lock.json`, `docs/plans/selfhosted-threat-model.md` (nicht `docs/compatibility.md`) | – |
| 2 | **T2 `device` im Sync** | `src/main/sync-prototype/vault-merge.ts`, `src/main/sync-prototype/vault-merge.test.ts` | T1 |
| 2 | **T3 Bewahren beim Speichern und Projektion** | neu `src/shared/vault/unknown-fields.ts`, neu `src/shared/vault/unknown-fields.test.ts`, neu `src/main/sync-prototype/unknown-fields-roundtrip.test.ts`, `src/main/vault/session.ts`, `src/main/vault/session.test.ts`, `src/main/window-ipc.ts`, `src/main/window-ipc.test.ts`, `src/renderer/src/App.tsx` (nur Zeile 862) | T1 |
| 2 | **T4 Sicherung** | `src/main/vault/local-parts.ts`, `src/main/vault/local-parts.test.ts`, `src/main/vault/local-parts-ipc.ts`, `src/main/vault/local-parts-ipc.test.ts` | T1 |
| nach #86 | Folge-Commit | `docs/compatibility.md` (Regel 6, Regel 7, Altlast 1, Wortlaut Recherche R6) | Merge #86 |

**Wellen-Check** nach jeder Welle: `npm run typecheck` und `npx vitest run` grün. Innerhalb einer Welle hängt keine Task von einer anderen ab. Keine Datei gehört in einer Welle zwei Tasks.

Die Rundlauf-Datei von T3 liegt in `src/main/sync-prototype/`, gehört aber T3 allein. T2 rührt sie nicht an.

---

## 10. Prüfpunkte für das Review (Stufe 5)

1. **Sicherheit `device`:** Kein `device` in einer portablen Form, auf keiner der vier Ebenen. Kein `device` und kein unbekanntes Feld in `catalog()` oder in `redactVault` nach dem Sperren.
2. **Kein Wiederbeleben:**
   - `preserveUnknownFields` läuft nur in `session.save`, nicht in `commit`, `materializeVault`, `mergeLocalParts` oder beim Import fremder Formate.
   - Die deklarierten Schlüssel stammen aus der exakten Variante.
   - Die Widerrufs-Tests aus Abschnitt 8 sind vorhanden.
3. **Grenzen:** `json()` ist unverändert. `.strict()` an 204/206/207 ist unverändert. `kubernetes-schema.ts` ist unverändert. Die Hülle hat weiter genau drei Schlüssel.
4. **Renderer:** Kein `{...node}`, `{...connection}` oder `{...vault}` in JSX-Props. Kein Schlüsselname eines unbekannten Feldes in `AppError`-Daten oder UI-Texten.
5. **Zyklus:** `unknown-fields.ts` wertet auf Modulebene keine Schemas aus. `connections.ts` importiert `unknown-fields.ts` nicht.
6. **Merge:** `mergePortableVaults`, `order`, `resolveVaultConfigurationConflicts`, `targetGuard` und `connectionTarget` sind unverändert.
