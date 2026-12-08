# Validierung: mRemoteNG-Import (verschlüsselt, optionale Passwörter)

Datum: 2026-12-08 · Prüfer (Opus) · Gegenstand: `2026-12-08-mremoteng-import-design.md` (Spec), `docs/superpowers/plans/2026-12-08-mremoteng-import.md` (Plan), Recherche `.superpowers/sdd/mremoteng-import-research.md`.

**Dieser Anhang ist bindend und geht Spec und Plan vor.** Wo er etwas ersetzt, gilt nur sein Text. Was er nicht berührt, gilt aus der Spec weiter. Die Nutzerentscheidungen (Passwörter optional per Häkchen, Standard aus, Klartext nur im Main und nie in der Vorschau oder im Vorschau-IPC, zuerst `mR3m`, sonst Abfrage im Dialog) sind fest und nicht Gegenstand der Prüfung.

**Urteil: ready after corrections.** 5 Blocker, 19 Korrekturen, 4 Rulings. Mit diesem Anhang müssen die Umsetzer nicht raten.

Geprüft gegen den Code am Stand `b2f19ab`: `src/shared/import.ts`, `import-mremoteng.ts` (+Test), `src/main/import-parse.ts`, `import-worker.ts`, `import-source.ts` (+Tests), `src/main/index.ts:415-461`, `src/main/vault/ipc.ts`, `vault/session.ts:129-165`, `vault/ipc-error.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `ImportDialog.tsx`, `App.tsx:231,1039-1044`, `hooks/usePersistVault.ts`, `shared/errors.ts` (`ErrorCode` wird aus dem Katalog abgeleitet), `i18n-catalog.test.ts` (Test d: verwaiste Keys), `vitest.config.ts` (schließt `.claude/skills/run-app/*.test.mjs` ein), `.claude/skills/run-app/import-fixtures.mjs`/`fakes.test.mjs`/`screens.mjs`. Krypto gegen mRemoteNG-Quellen (`AeadCryptographyProvider.cs` = jbtule-AESGCM mit BouncyCastle, `LegacyRijndaelCryptographyProvider.cs`, `XmlRootNodeSerializer.cs`, `XmlConnectionsDecryptor.cs`, `PasswordAuthenticator.cs`). Node-Fähigkeiten lokal geprüft: AES-256-GCM mit 16-Byte-Nonce, AAD und 16-Byte-Tag funktionieren, MD5 ist vorhanden, `z.record(z.string().uuid(), …)` verhält sich in zod 4.6.5 wie erwartet. `npm run typecheck` ist auf dem Ausgangsstand grün.

---

## 1. Blocker (mit Fix, alle bindend)

### B1 Die `Protected`-Prüfung lehnt jede Datei mit eigenem Master-Passwort ab
mRemoteNG schreibt `Protected = Encrypt(rootNodeInfo.Password ? "ThisIsProtected" : "ThisIsNotProtected", PasswordString)` (`XmlRootNodeSerializer.CreateProtectedAttribute`). Mit eigenem Master-Passwort ergibt das richtige Passwort also `ThisIsProtected`. Spec 3.4 Schritt 4 verlangt `=== 'ThisIsNotProtected'`. Damit wirft jedes Passwort `core.importMasterPassword`, und der Kern des Features fällt aus. Die Demo-Datei aus T5 würde den Fehler sogar verdecken, wenn sie nach der Spec gebaut wird.
**Fix:** Die Prüfung besteht genau dann, wenn `decrypt(Protected)` ohne Exception `'ThisIsNotProtected'` **oder** `'ThisIsProtected'` liefert. Alles andere führt zu `core.importMasterPassword`. Die Fixture `confCons-master.xml` (T5) verschlüsselt `ThisIsProtected` mit `demo-master`. Parser-Test (T2): Beide Werte werden akzeptiert, jeder andere Klartext nicht.

### B2 Der Wellenzuschnitt des Plans ist nach Welle 1 rot
- T2 ändert die Signatur von `parseMRemoteNg`, aber `src/main/import-parse.ts:13` ruft weiter `parseMRemoteNg(text)` auf (T6, Welle 2). Das bricht den Typecheck.
- T1 erweitert `ImportReadResult`. `ImportDialog.tsx:93` liest nach `if (result.canceled)` direkt `result.preview` und bricht ebenfalls den Typecheck (T8, Welle 2).
- T2 entfernt den Wurf von `core.importEncrypted`. Damit scheitern `import-worker.test.ts:13-16` und `import-source.test.ts:95-100` zur Laufzeit (beide nutzen den echten Parser), und `core.importEncrypted` bleibt in `core.json` verwaist (Test d). Laut Plan entfernt T6 den Key erst in Welle 2.
- T4 legt alle `vault:import.*`-Keys in Welle 1 an, benutzt werden sie aber erst von T8 in Welle 2. Test d meldet sie nach Welle 1 als verwaist.
- `ErrorCode` wird aus `core.json` abgeleitet (`shared/errors.ts:3-6`). Neue Codes müssen also in derselben Welle in `core.json` stehen, in der Code sie wirft. Entfernte Codes dürfen in keiner Nicht-Test-Datei mehr vorkommen.

**Fix:** Es gilt der Zuschnitt in Abschnitt 5. Er ist so gebaut, dass `npm run typecheck` und `npx vitest run` nach jeder Welle grün sind.

### B3 Der Renderer-Vertrag hat eine Lücke: `App.tsx` kennt weder Häkchen noch Zuordnung noch Ergebniszahlen
`buildImportNodes` läuft im Dialog (`ImportDialog.tsx:103`), das Häkchen lebt im Dialog, und `onImport` liefert heute nur `boolean` (`ImportDialog.tsx:12`). Die Ergebnisnotiz braucht aber `passwordsImported`/`passwordsFailed`. Spec 3.7 („`App.tsx onImport`: Ist das Häkchen an …“) ist so nicht umsetzbar.
**Fix:** Es gilt der Vertrag in Abschnitt 2.9. Der Dialog berechnet `passwords` (über `importPasswordMap`, Abschnitt 2.1) und übergibt sie an `onImport`. `onImport` liefert die Zahlen oder `null`.

### B4 Der Speicherpfad lässt sich aus `index.ts` nicht aufrufen
`saveCurrentVault` benutzt `recent`, eine lokale Variable in `registerVaultIpcHandlers` (`vault/ipc.ts:69`). `onVaultChange` kommt aus `index.ts`. Spec 3.6 lässt offen, wie `import:commit` „denselben Pfad“ nimmt.
**Fix:** `registerVaultIpcHandlers` gibt den Speicherpfad zurück (Abschnitt 2.8). Die Funktion wird nur herausgezogen, das Verhalten bleibt gleich.

### B5 Ein laufender Read überlebt Discard oder Lock und legt danach Geheimnisse ab
`readImport` wartet auf den Worker (bis 5 s). Schließt der Nutzer in dieser Zeit den Dialog (Abbrechen ist während „Wird gelesen …“ aktiv) oder sperrt sich der Vault, läuft `clear()`. Danach ruft der Read `keep(secrets, 'mR3m')` auf und legt Blobs und Passwort ab, die niemand mehr verwirft (Verstoß gegen R5). Dasselbe gilt für `unlockImport` und für `takePasswords`, wenn während des Commits gesperrt oder der Vault gewechselt wird.
**Fix:** `ImportSession` bekommt eine Generation (Abschnitt 2.5). `keep` mit veralteter Generation legt nichts ab, und der Read endet mit `{ canceled: true }`. Der Commit prüft die Generation nach dem Entschlüsseln.

---

## 2. Vertrag (ersetzt Spec 3.1 bis 3.7, wo abweichend)

### 2.1 `src/shared/import.ts` (T1)

```ts
import type { Authentication, FolderNode, PortForward, RemoteConnectionNode, Vault, VaultNode } from './vault/types';

/** Upper bound of mRemoteNG's own options page; bounds all PBKDF2 work. */
export const MAX_KDF_ITERATIONS = 50_000;
/** mRemoteNG's built-in master password (RootNodeInfo.DefaultPassword). */
export const MREMOTENG_DEFAULT_PASSWORD = 'mR3m';

/** legacy: AES-128-CBC with MD5 key (ConfVersion < 2.6); engine/mode/iterations are ignored then. Otherwise AEAD from the root attributes. */
export interface MRemoteNgCipherParams { legacy: boolean; engine: string; mode: string; iterations: number }
/** decrypt('') === ''. Throws on a wrong password or a damaged blob. */
export interface MRemoteNgCipher { decrypt(blob: string): string }
/** Throws AppError core.importCipherUnsupported / core.importKdfTooHigh for unusable params, before any decrypt. */
export type MRemoteNgCipherFactory = (params: MRemoteNgCipherParams, password: string) => MRemoteNgCipher;

/** Encrypted password blobs of one preview, by candidate key. Main only; never sent to the renderer. */
export interface ImportSecrets { params: MRemoteNgCipherParams; blobs: Map<string, string> }

export interface ImportCandidate {
  // … unchanged fields …
  /** mRemoteNG: the resolved Password blob is not empty. Never the password or the blob. */
  hasPassword?: true;
  /** mRemoteNG Descr, clipped to 1024 code units. */
  comment?: string;
}

export type ImportReadResult =
  | { canceled: true }
  | { canceled: false; preview: ImportPreview }
  | { canceled: false; passwordRequired: true; file: string };

/** passwords: nodeId (uuid of a new connection in vault) → candidate key of the current preview. */
export interface ImportCommitRequest { vault: Vault; passwords: Record<string, string> }
/** Structurally VaultSessionResult plus counts; no import from ./ipc (avoids a type cycle). */
export interface ImportCommitResult { filePath: string; vault: Vault; passwordsImported: number; passwordsFailed: number }

export function buildImportNodes(candidates: ImportCandidate[], selected: ReadonlySet<string>, newId?: () => string):
  { nodes: VaultNode[]; invalid: number; jumpsDropped: number; keys: Map<string, string> };

/** nodeId → candidate key for every built connection whose candidate has hasPassword. */
export function importPasswordMap(keys: ReadonlyMap<string, string>, candidates: readonly ImportCandidate[]): Record<string, string>;
```

- `keys` enthält für jede Verbindung in `nodes` den Eintrag `node.id → candidate.key`, keine Ordner und keine ungültigen Kandidaten. Wird in Pass 2 der Jump gesetzt, bleibt die Id gleich.
- `remoteNode` setzt `...(candidate.comment ? { comment: candidate.comment } : {})` in `common`, also für alle drei Protokolle.
- Ersetzt Spec 3.1, letzter Punkt: `import.ts` importiert **nichts** aus `./ipc`. `ImportCommitResult` ist strukturell definiert.

### 2.2 `src/shared/ipc.ts` und `src/preload/index.ts` (T1)

```ts
// IPC_CHANNELS, next to importRead:
importUnlock: 'import:unlock',
importCommit: 'import:commit',
importDiscard: 'import:discard',

// DesktopApi, next to importRead:
/** Retries the waiting mRemoteNG file with this master password; no new file dialog. */
importUnlock: (password: string) => Promise<ImportReadResult>;
/** Saves the vault and injects the passwords of the given new connections in main. */
importCommit: (request: ImportCommitRequest) => Promise<ImportCommitResult>;
/** Drops everything main holds for the current import. Never fails. */
importDiscard: () => Promise<void>;
```

Preload: `importUnlock: password => ipcRenderer.invoke(IPC_CHANNELS.importUnlock, password)`, entsprechend für `importCommit(request)` und `importDiscard()`.

### 2.3 `src/shared/import-mremoteng.ts` (T2) ersetzt Spec 3.4, Schritte 1 bis 7

```ts
export type ParsedMRemoteNg = Omit<ImportPreview, 'source' | 'file'> & { secrets?: ImportSecrets };
export function parseMRemoteNg(text: string, open: MRemoteNgCipherFactory, masterPassword: string): ParsedMRemoteNg;
```

Grundregel: **Fehler aus `open(…)` (AppError mit Cipher- oder KDF-Code) werden unverändert weitergeworfen. Fehler aus `cipher.decrypt(…)` werden zu `core.importMasterPassword`.** Der Cipher wird höchstens einmal je Aufruf geöffnet (`cipher ??= open(params, masterPassword)`).

1. `trimmed = text.trim()`. Ist `trimmed === ''`, ist das Ergebnis `{ candidates: [], skipped: [] }`.
2. Beginnt `trimmed` nicht mit `<`, handelt es sich um eine Legacy-Ganzdatei:
   - Passt `trimmed` nicht auf `/^[A-Za-z0-9+/]+={0,2}$/`, folgt `core.importUnreadable`.
   - Sonst gilt `xml = open(LEGACY, pw).decrypt(trimmed)`, ohne führendes `﻿`, mit `trimStart()`. Beginnt das Ergebnis nicht mit `<`, folgt `core.importMasterPassword`.
   - Sonst gilt `xml = text`.
   - Wörtlich: `const LEGACY: MRemoteNgCipherParams = { legacy: true, engine: '', mode: '', iterations: 0 };`.
3. Das Root-Tag sucht `ROOT_TAG = /<(?:[A-Za-z_][\w.-]*:)?Connections\b([^<>]*)>/` (erster Treffer in `xml`). Die Root-Attribute stammen aus `readAttrs`, ohne Treffer ist es eine leere Map.
4. `confVersion = Number((root.get('ConfVersion') ?? '').replace(',', '.'))`, bei `NaN` gilt 0.
   - Bei `confVersion >= 2.6` gilt `params = { legacy: false, engine: get('EncryptionEngine') || 'AES', mode: get('BlockCipherMode') || 'GCM', iterations }`. Dabei ist `iterations` 1000, wenn `KdfIterations` fehlt oder leer ist, `Number(raw)`, wenn `raw` auf `/^\d{1,9}$/` passt, und sonst `NaN` (die Fabrik meldet dann den Fehler).
   - Sonst gilt `params = LEGACY`.
5. Die `Protected`-Prüfung läuft nur, wenn `confVersion > 1.3` und `Protected` nicht leer ist (wie mRemoteNG). Sie besteht genau dann, wenn `decrypt(Protected)` `'ThisIsNotProtected'` oder `'ThisIsProtected'` ist (B1). Sonst oder bei einer Exception folgt `core.importMasterPassword`.
6. Bei `FullFileEncryption === 'true'` (nur mit Root-Treffer):
   - `start = root.index + root[0].length`, `end = xml.lastIndexOf('</')`.
   - `body = end > start ? xml.slice(start, end).trim() : ''`.
   - Gescannt wird `body === '' ? '' : decrypt(body)`. Eine Exception führt zu `core.importMasterPassword`.
   - Ohne Ganzdatei-Verschlüsselung wird `xml` gescannt, wie heute.
7. Der Knoten-Scan läuft wie heute linear, mit Frames:
   - `interface Frame { username: string; password: string; domain: string; port: string; protocol: string }`. Das Root-Frame hat alle Felder `''`.
   - Für jedes öffnende Tag gilt `resolved.x = attrs.get('Inherit<X>') === 'true' ? parent.x : (attrs.get('<X>') ?? '')`. Dabei ist `parent` das Frame des obersten Stack-Eintrags oder das Root-Frame, und X ist eines von Username, Password, Domain, Port, Protocol.
   - Nicht selbstschließende Tags pushen `{ named, frame: resolved }`. `folder` wird wie heute nur für benannte Container gepflegt, `MAX_FOLDER_DEPTH` gilt für Ordner. `</Node>` auf leerem Stack bleibt ohne Wirkung.
8. `readConnection(attrs, resolved)`:
   - Protokoll, Port, Benutzer und Domain kommen aus `resolved`, `Hostname` und `Name` aus dem eigenen Tag. Port 3389 für RDP bzw. 22 ist nur der Ersatz für einen leeren aufgelösten Port.
   - `Descr` wird zu `comment` (`clip(…, 1024)`, nur wenn nicht leer).
   - Der Blob (`resolved.password`) wird **erst im Aufnahmezweig** ausgewertet: Bei einem nicht leeren Blob gilt `candidate.hasPassword = true` und `blobs.set(key, blob)`. Für `tooMany`, `invalid` und `unsupported` gibt es keinen Blob.
9. Ende: Ist `blobs.size > 0`, wird der Cipher geöffnet (nur zur Prüfung der Params, ohne Decrypt, sofern noch nicht geschehen), und das Ergebnis ist `{ candidates, skipped, secrets: { params, blobs } }`. Sonst gibt es **kein** `secrets`-Feld.
10. `READ` = heutige Namen ohne `FullFileEncryption`-Sonderfall, plus `ConfVersion, EncryptionEngine, BlockCipherMode, KdfIterations, Protected, Password, Descr, InheritUsername, InheritPassword, InheritDomain, InheritPort, InheritProtocol`. Nie gelesen werden `VNCProxyPassword`, `RDGatewayPassword`, `ExtAppPassword`. Der JSDoc-Kommentar nennt `core.importEncrypted` nicht mehr.

### 2.4 `src/main/import-mremoteng-crypto.ts` (T3) ersetzt Spec 3.2

```ts
export interface MainMRemoteNgCipher extends MRemoteNgCipher { decryptAsync(blob: string): Promise<string> }
export function openMRemoteNgCipher(params: MRemoteNgCipherParams, password: string): MainMRemoteNgCipher;
```

- **Öffnen** (Prüfung sofort, ohne KDF):
  - Bei `legacy`: `createHash('md5')` in try/catch, scheitert es, folgt `core.importCipherUnsupported`. `engine`, `mode` und `iterations` werden ignoriert.
  - Sonst führt `engine !== 'AES' || mode !== 'GCM'` zu `core.importCipherUnsupported`, ebenso `!Number.isInteger(iterations) || iterations < 1`. `iterations > MAX_KDF_ITERATIONS` führt zu `core.importKdfTooHigh`.
- **AEAD:**
  - Blob = base64(`salt[16] | nonce[16] | ct | tag[16]`). Unter 48 Byte wirft es einen Fehler.
  - Key = PBKDF2-HMAC-SHA1(pw-Bytes, salt, iterations, 32).
  - `createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 })`, `setAAD(salt)`, `setAuthTag(tag)`, Klartext als UTF-8.
- **pw-Bytes (Korrektur K1):** mRemoteNG nimmt BouncyCastle `PbeParametersGenerator.Pkcs5PasswordToBytes(password.ToCharArray())`, also ein Byte je UTF-16-Codeeinheit (Latin-1). Zeichen über 0xFF wirft dort `Convert.ToByte`. Daraus folgt die Reihenfolge der Kandidaten:
  1. `Buffer.from(pw, 'latin1')`, nur wenn alle Codeeinheiten ≤ 0xFF sind.
  2. Danach, nur wenn das Passwort eine Codeeinheit > 0x7F enthält, `Buffer.from(pw, 'utf8')` als Absicherung.
  
  Der erste Kandidat, dessen Tag stimmt, gewinnt. GCM authentifiziert, deshalb kann es keinen Fehltreffer geben. Für reine ASCII-Passwörter (`mR3m`) läuft genau ein PBKDF2.
- **Legacy:**
  - Key = MD5(UTF-8 pw), AES-128-CBC mit PKCS7, Blob = base64(`iv[16] | ct`).
  - Unter 32 Byte oder bei `ct.length % 16 !== 0` wirft es einen Fehler. Klartext als UTF-8.
  - `decryptAsync` = `Promise.resolve().then(() => decrypt(blob))`.
- `decrypt('')` und `decryptAsync('')` liefern `''`. Der Key wird je Blob aus dessen Salt abgeleitet, ohne Cache. `decryptAsync` (AEAD) nutzt das promisifizierte `crypto.pbkdf2`.
- Alle anderen Fehler werfen ein `Error` mit fester englischer Nachricht (`'mRemoteNG blob too short'`, `'mRemoteNG blob not authentic'`) und nie mit Blob, Passwort oder Klartext. Kein `console.*`.

### 2.5 `src/main/import-session.ts` (T3) ersetzt Spec 3.3

```ts
export type OpenCipher = (params: MRemoteNgCipherParams, password: string) => MainMRemoteNgCipher;

export class ImportSession {
  /** Increases on every begin and clear. */
  get generation(): number;
  /** Drops everything held, stores the text waiting for parsing, returns the new generation. */
  begin(file: string, text: string): number;
  /** Text waiting for a master password, with its generation; undefined when none. */
  pending(): { generation: number; file: string; text: string } | undefined;
  /** Preview shown: drops the text. secrets → keeps them with password; undefined → keeps nothing. Stale generation → changes nothing, returns false. */
  keep(generation: number, secrets: ImportSecrets | undefined, password: string): boolean;
  /** Decrypts exactly these keys, one after another. */
  takePasswords(keys: Iterable<string>, open?: OpenCipher): Promise<{ passwords: Map<string, string>; failed: number }>;
  clear(): void;
}
```

`takePasswords` (Standard `open = openMRemoteNgCipher`):
1. Die Keys werden dedupliziert. Ohne Keys ist das Ergebnis `{ passwords: new Map(), failed: 0 }`.
2. Ohne gehaltene Secrets oder bei einem Key, der nicht in `blobs` steht, folgt `AppError('core.invalidRequest')`, bevor irgendetwas entschlüsselt wird.
3. Params, Passwort und Blobs werden synchron festgehalten, dann `open(params, password)` (AppError wird durchgereicht).
4. Je Key nacheinander `await decryptAsync(blob)`. Eine Exception oder ein Klartext `''` oder länger als 1024 Codeeinheiten erhöhen `failed`. Sonst wird der Klartext in `passwords` gesetzt.
5. Die Generation ändert sich durch `takePasswords` nicht.

### 2.6 Lesepfad: `import-parse.ts` und `import-worker.ts` (T2), `import-source.ts` (T6) ersetzen Spec 3.5

```ts
// src/main/import-parse.ts
export function parseImport(source: ImportSource, text: string, home: string, masterPassword: string = MREMOTENG_DEFAULT_PASSWORD): ParsedMRemoteNg;
//   mremoteng → parseMRemoteNg(text, openMRemoteNgCipher, masterPassword); other sources unchanged (no secrets).

// src/main/import-worker.ts
export interface ImportRequest { source: ImportSource; text: string; home: string; masterPassword?: string }
export type ImportReply =
  | { ok: true; preview: Omit<ImportPreview, 'source' | 'file'>; secrets?: ImportSecrets }
  | { ok: false; error: CodedError };
//   answer: const { candidates, skipped, secrets } = parseImport(...); preview = { candidates, skipped } (built explicitly);
//   reply carries `secrets` only when defined.

// src/main/import-source.ts
type Parsed = Omit<ImportPreview, 'source' | 'file'>;
export interface ParseOutcome { preview: Parsed; secrets?: ImportSecrets }
// ImportDeps.parse:
parse: (source: ImportSource, text: string, home: string, masterPassword?: string) => Promise<ParseOutcome>;
export function parseInWorker(source: ImportSource, text: string, home: string,
  options?: { path?: string; timeoutMs?: number; createWorker?: (path: string) => WorkerLike; masterPassword?: string }): Promise<ParseOutcome>;
export async function readImport(source: ImportSource, parent: BrowserWindow | null, session: ImportSession, deps?: ImportDeps): Promise<ImportReadResult>;
export async function unlockImport(session: ImportSession, password: string, deps?: ImportDeps): Promise<ImportReadResult>;
```

- `parseInWorker`: Der Request enthält `masterPassword` nur, wenn er definiert ist. So bleibt der bestehende Test „posted equals `{ source, text, home }`“ gültig. Die Antwort ist `{ preview: reply.preview, secrets: reply.secrets }`, `secrets` nur, wenn vorhanden. Standard in `defaultImportDeps`: `parse: (s, t, h, pw) => parseInWorker(s, t, h, { masterPassword: pw })`.
- `readImport`:
  - Als erste Anweisung `session.clear()`, für jede Quelle.
  - mRemoteNG nach `readText`: `const gen = session.begin(file, text)`, dann `deps.parse('mremoteng', text, home, MREMOTENG_DEFAULT_PASSWORD)`.
  - Bei `AppError` `core.importMasterPassword` gilt: Ist `session.generation !== gen`, folgt `{ canceled: true }`, sonst `{ canceled: false, passwordRequired: true, file }`. Der Text bleibt pending.
  - Bei anderen Fehlern wird geleert, wenn `gen` noch aktuell ist, und dann geworfen.
  - Bei Erfolg gilt: `if (!session.keep(gen, secrets, MREMOTENG_DEFAULT_PASSWORD)) return { canceled: true }`.
- `unlockImport`:
  - Ohne `pending()` folgt `core.invalidRequest`.
  - Sonst `gen = pending.generation`, Parsen mit `password`.
  - `core.importMasterPassword` wird geworfen, der Slot bleibt pending und unverändert.
  - Bei anderen Fehlern wird geleert, wenn `gen` aktuell ist, und dann geworfen.
  - Bei Erfolg folgt `keep(gen, secrets, password)`. Bei `false` folgt `{ canceled: true }`, sonst die Vorschau.
- Jede Vorschau an den Renderer wird **explizit** gebaut: `{ source, file, candidates: preview.candidates, skipped: preview.skipped }`, nie per Spread eines Parser- oder Worker-Objekts. Das gilt für `readFromDialog`, `readRegistry` und `unlockImport`.

### 2.7 `src/main/import-commit.ts` (T7) ersetzt Spec 3.6, ersten Punkt

```ts
export interface ImportCommitDeps {
  /** Vault of the unlocked session (vaultSessionManager.getSnapshot().vault). */
  current: () => Vault;
  /** The shared save path of vault/ipc.ts (see 2.8). */
  save: (vault: Vault) => Promise<VaultSessionResult>;
}
export async function commitImport(session: ImportSession, request: unknown, deps: ImportCommitDeps): Promise<ImportCommitResult>;
```

Ablauf (bindend, in dieser Reihenfolge):
1. `const generation = session.generation`.
2. Validierung. Jeder Fehler hier führt zu `session.clear()` und `AppError('core.invalidRequest')`:
   - `z.object({ vault: z.unknown(), passwords: z.record(z.string().uuid(), z.string().min(1).max(1024)) }).safeParse(request)`, höchstens `MAX_IMPORT_CANDIDATES` Einträge.
   - `VaultSchema.safeParse(vault)` in try/catch. Zyklische Objekte aus dem Structured Clone werfen `RangeError`, das zählt auch als ungültig.
   - Jede nodeId ist im **geparsten** Vault (rekursiv) eine Verbindung mit `protocol` `ssh | sftp | rdp`.
   - Jede nodeId existiert **nicht** in `deps.current().nodes` (nur neue Verbindungen, kein Überschreiben vorhandener Auth).
   - Die Werte (Keys) sind paarweise verschieden.
3. `const { passwords, failed } = await session.takePasswords(values)`. Ein Fehler führt zu `session.clear()` und wird weitergeworfen.
4. Ist `session.generation !== generation`, wurde während des Entschlüsselns gesperrt, verworfen oder gewechselt. Dann folgt `session.clear()` und `core.invalidRequest`.
5. Die Injektion läuft in den geparsten Vault (frisches Objekt aus zod):
   - SSH/SFTP: `authentication = { method: 'password', password }`.
   - RDP: `password` auf der Verbindung selbst (`RdpConnectionNode.password`, **nicht** `rdp.password`).
   - Keys ohne Klartext bleiben unverändert.
6. `const result = await deps.save(vault)`. Scheitert das Speichern, bleibt der Slot erhalten (Ruling RV2) und der Fehler wird geworfen.
7. Erfolg: `session.clear()`, dann `return { filePath: result.filePath, vault: result.vault, passwordsImported: passwords.size, passwordsFailed: failed }`.
8. Klartext lebt nur in lokalen Variablen. Kein `console.*`, kein Klartext und keine Keys in Fehlern.

### 2.8 `src/main/vault/ipc.ts` (T7, nur Extraktion)

```ts
export interface VaultIpcHandles { saveCurrent: (vault: Vault) => Promise<VaultSessionResult> }
export function registerVaultIpcHandlers(options?: VaultIpcOptions): VaultIpcHandles;
```

- Der Körper des `saveCurrentVault`-Handlers (`vault/ipc.ts:267-280`: `vaultSessionManager.save`, `vaultWriteCode`, `recent.touch`, `onVaultChange`) wird zu `const saveCurrent = async (vault: Vault): Promise<VaultSessionResult> => {…}`.
- Der Handler ruft `saveCurrent(request.vault)` auf, die Funktion gibt `{ saveCurrent }` zurück.
- Sonst ändert sich nichts. `vault/ipc.test.ts` bleibt unverändert grün.

### 2.9 `src/main/index.ts` (T7) ersetzt Spec 3.6, Punkt `index.ts`

- `const importSession = new ImportSession();` steht direkt **vor** `syncVaultChanged = snapshot => {` (`index.ts:428`).
- `importSession.clear()` kommt an vier Stellen dazu:
  1. in `onSessionChange` von `registerVaultIpcHandlers`,
  2. in `onLock`,
  3. im `finally` des `autoLock`-`lock`-Callbacks (`index.ts:446`, ruft `onLock` **nicht** auf),
  4. am Anfang von `syncVaultChanged`.
- `const vaultIpc = registerVaultIpcHandlers({…})`.
- Kanäle, alle mit `windowRegistry.requireMain(event)`:
  - `import:read`: wie heute, plus `readImport(parsed.data, window, importSession)`.
  - `import:unlock (password: unknown)`: Zuerst `vaultSessionManager.getSnapshot()`, dann `z.string().min(1).max(1024).safeParse(password)`. Scheitert die Prüfung, folgt `core.invalidRequest`. Sonst `unlockImport(importSession, data)`.
  - `import:commit (request: unknown)`: Zuerst `vaultSessionManager.getSnapshot()`, dann `commitImport(importSession, request, { current: () => vaultSessionManager.getSnapshot().vault, save: vaultIpc.saveCurrent })`. Der ganze Handler steht in try/catch mit `throw toVaultAppError(error)` (`./vault/ipc-error`), damit nie eine Bibliotheksnachricht (zod, crypto, fs) zum Renderer gelangt.
  - `import:discard`: nur `importSession.clear()`, **ohne** `getSnapshot()`. Verwerfen darf auch im gesperrten Zustand nie scheitern.
- Nirgends `.parse(…)` mit Rohdaten aus dem Renderer, nur `safeParse`. Kein Logging.

### 2.10 Renderer (T8) ersetzt Spec 3.7

```ts
// ImportDialog.tsx
export interface ImportSaveOutcome { passwordsImported: number; passwordsFailed: number }
export interface ImportDialogProps {
  source: ImportSource; nodes: VaultNode[]; busy: boolean; onClose: () => void;
  /** Adds the nodes under parentId and saves; passwords (nodeId → candidate key) only with the tick set. null when saving failed. */
  onImport: (nodes: VaultNode[], parentId: string | undefined, passwords: Record<string, string> | undefined) => Promise<ImportSaveOutcome | null>;
}

// hooks/usePersistVault.ts
export function usePersistVault(vault: Vault | null, setters: Pick<PersistDeps, 'setVault' | 'setVaultPath' | 'setBusy' | 'setSaved' | 'epoch'>):
  (updatedVault: Vault, failureTitle?: string, save?: (vault: Vault) => Promise<VaultSessionResult>) => Promise<boolean>;
// save ?? (next => window.desktopApi.saveCurrentVault({ vault: next })); persistVaultWith unchanged.
```

**App.tsx `onImport`:** Der Vault wird wie heute aufgebaut (`addNode`).
- Ist `passwords` leer oder `undefined`, gilt `return (await persistVault(updated)) ? { passwordsImported: 0, passwordsFailed: 0 } : null`.
- Sonst:

```ts
let outcome: ImportSaveOutcome = { passwordsImported: 0, passwordsFailed: 0 };
const saved = await persistVault(updated, undefined, async target => {
  const result = await window.desktopApi.importCommit({ vault: target, passwords });
  outcome = { passwordsImported: result.passwordsImported, passwordsFailed: result.passwordsFailed };
  return { filePath: result.filePath, vault: result.vault };
});
return saved ? outcome : null;
```

**ImportDialog:**
- Zustände: lesen, `passwordRequired` (mit `file`), Vorschau, Fehler.
- `withPasswords` (Häkchen, Standard `false`). Das Häkchen erscheint nur bei `source === 'mremoteng'` und mindestens einem `hasPassword`.
- Submit: `passwords = withPasswords ? importPasswordMap(plan.keys, candidates) : undefined`.
- Wegwerfen von Geheimnissen:
  - Ein Effekt ohne Abhängigkeiten ruft im Cleanup `void window.desktopApi.importDiscard()` auf. Das deckt Abbrechen, Escape, Schließen nach Fehler, Erfolg, Sperren und Unmount ab. StrictMode ist unkritisch, weil der Discard des ersten Mounts vor dem Read des zweiten ankommt.
  - Kommt ein Read- oder Unlock-Ergebnis nach dem Unmount an (`!current`), ruft der Dialog zusätzlich `importDiscard()` auf.
  - Das ersetzt Spec 3.7, Punkt 2.
- Master-Formular (`<form onSubmit>`):
  - Absatz `vault:import.master.intro`, darunter `sourceLine('mremoteng', file)`.
  - `<label>` mit `vault:import.master.label` und `<input type="password" autoComplete="off" autoFocus>` mit `aria-invalid`/`aria-describedby` wie `LockScreen.tsx:98-101`.
  - Buttons Abbrechen (`common:actions.cancel`) und `vault:import.master.submit`. Der Submit ist gesperrt, solange das Feld leer ist oder ein Unlock läuft.
- Fehlerbehandlung im Formular:
  - Fehlercode über `decodeError(failure instanceof Error ? failure.message : '')` aus `shared/errors`.
  - Bei `core.importMasterPassword` erscheint der Fehler inline (`<p className="field-error" role="alert">`), das Feld bleibt gefüllt, bekommt den Fokus zurück und wird ganz markiert.
  - Andere Fehler führen in den Fehlerzustand.
  - Nach Erfolg wird der Passwort-State sofort auf `''` gesetzt.
- Ergebnisnotiz: `body` wird ergänzt um `t('vault:import.resultPasswords', { count })`, wenn `passwordsImported > 0`, und um `t('vault:import.resultPasswordsFailed', { count })`, wenn `passwordsFailed > 0`.
- Hinweise: `vault:import.hint` gilt für alle Quellen. `vault:import.hintNoPasswords` erscheint zusätzlich für `openssh | putty | winscp`. Der Häkchen-Hinweis ist `vault:import.passwords.hint` (`field-hint`), das Badge je Zeile ist `vault:import.passwords.badge` (`import-badge`).
- Es heißt `window.desktopApi`, nicht `window.api` (Korrektur am Plan).
- CSS: `.import-secrets` als Kopie der Regel `.import-all`, nur Tokens, keine Bewegung, kein neues Token. Das Master-Formular nutzt `.import-target`-artiges Grid (eigene Klasse `.import-master`, nur Tokens).

---

## 3. Korrekturen (bindend)

- **K1 PBKDF2-Passwortbytes:** Latin-1 mit UTF-8 als Absicherung (Abschnitt 2.4). Ersetzt „UTF-8 pw“ in Spec 3.2. Legacy-MD5 bleibt UTF-8.
- **K2 Legacy-Params:** `legacy: true` ignoriert `engine`, `mode` und `iterations`. Literal `LEGACY` siehe Abschnitt 2.3.
- **K3 KDF-Codes:** Nicht ganzzahlig oder < 1 ergibt `core.importCipherUnsupported`. Über 50 000 ergibt `core.importKdfTooHigh` (der Text nennt nur „mehr als 50 000“).
- **K4 Leere und kaputte Dateien:** Eine leere Datei ergibt eine leere Vorschau. Text, der weder mit `<` beginnt noch Base64 ist, ergibt `core.importUnreadable`. So erscheint für Müll nie die Passwortabfrage.
- **K5 `Protected`** wird nur bei `ConfVersion > 1.3` geprüft (mRemoteNG). Akzeptierte Klartexte siehe B1.
- **K6 `open`-Fehler vs. `decrypt`-Fehler** (Grundregel in Abschnitt 2.3). Wer `core.importCipherUnsupported` in `importMasterPassword` umwandelt, macht einen Fehler.
- **K7 Params-Prüfung am Ende:** Hat die Datei Blobs, aber keinen `Protected` und keine Ganzdatei-Verschlüsselung, wird der Cipher trotzdem einmal geöffnet. Ein unbrauchbarer Cipher fällt so beim Lesen auf und nicht erst beim Commit.
- **K8 `blobs` ist eine `Map`:** Keys stammen aus der Datei (`Id`). Ein `Id="__proto__"` würde in einem Record verloren gehen. `Map` ist per Structured Clone übertragbar, und `JSON.stringify(map)` ergibt `{}`.
- **K9 Kein Typ-Zyklus:** `ImportCommitResult` ist strukturell (Abschnitt 2.1).
- **K10 `masterPassword` in den Optionen** von `parseInWorker`, nicht positionell. Die bestehenden Aufrufe bleiben gültig.
- **K11 Vorschau explizit bauen** (Abschnitt 2.6, letzter Punkt). Tests prüfen `'secrets' in preview === false`.
- **K12 Commit-Validierung erweitert:** VaultSchema zuerst, nodeIds nur neue Verbindungen, Keys eindeutig, Generationsprüfung, Klartext leer oder > 1024 zählt als fehlgeschlagen, sequentiell entschlüsseln (Abschnitt 2.7).
- **K13 Lock-Pfade in `index.ts`:** Auto-Lock und Labs-Sync leeren zusätzlich. Discard ohne Vault-Prüfung, Commit-Fehler über `toVaultAppError` (Abschnitt 2.9).
- **K14 Renderer:** Discard im Unmount-Cleanup und bei verspätetem Ergebnis, Code per `decodeError`, Passwort-State nach Erfolg leeren (Abschnitt 2.10).
- **K15 Linearzeit-Tests (T2):** zusätzlich `'<' + 'a'.repeat(4_000_000)` und `'<a:'.repeat(1_000_000)` gegen den neuen `ROOT_TAG`, je < 1000 ms wie die bestehenden Tests.
- **K16 Bestehender Test „never leaks passwords“** (`import-mremoteng.test.ts`): Er prüft künftig `JSON.stringify({ candidates, skipped })`, weil `secrets` die Blobs absichtlich enthält. Zusätzlich gilt `secrets.blobs.get('n1') === 'GEHEIM-PW-123'`, und `candidates[0].hasPassword === true`.
- **K17 Doku-Umfang (T9):** zusätzlich `docs/manual.md` (englisches Handbuch, Zeilen 424/426), `CHANGELOG.en.md` (`scripts/check-version.mjs` prüft beide Changelogs) und `.claude/skills/run-app/SKILL.md` (Liste der Shots).
- **K18 Fixtures (T5):**
  - `writeImportFixtures` liefert zusätzlich `confConsMaster` (`confCons-master.xml`).
  - Beide Dateien: AES-GCM, `KdfIterations="1000"`, `FullFileEncryption="true"`, `ConfVersion="2.6"`, Wurzel `<mrng:Connections xmlns:mrng="http://mremoteng.org" …>`.
  - `confCons.xml` trägt `Protected` = `ThisIsNotProtected` unter `mR3m`, `confCons-master.xml` trägt `Protected` = `ThisIsProtected` unter `demo-master`.
  - Die Passwort-Blobs im Körper sind einzeln verschlüsselt.
  - `fakes.test.mjs` entschlüsselt mit einem eigenen Helfer (ohne TS-Import): `Protected` und Körper lassen sich öffnen, Hostnamen und Klartext-Passwörter stehen nicht im XML-Text, und die bisherigen Erwartungen `FullFileEncryption="false"`/`Password="not-imported"` entfallen.
- **K19 Texte:** Es gelten wörtlich die Texte in Abschnitt 4.

---

## 4. Texte (wörtlich, de-DE und en-US)

`src/shared/locales/{de-DE,en-US}/errors/core.json`: neu `importMasterPassword`, `importCipherUnsupported`, `importKdfTooHigh` (hinter `importUnreadable`). `importEncrypted` entfällt.

| Key | de-DE | en-US |
|---|---|---|
| `importMasterPassword` | Master-Passwort falsch. | Wrong master password. |
| `importCipherUnsupported` | Die Datei nutzt eine Verschlüsselung, die Shellherd nicht liest. Stelle in mRemoteNG unter Optionen → Sicherheit „AES“ mit „GCM“ ein und speichere die Verbindungen neu. | The file uses an encryption Shellherd cannot read. In mRemoteNG set Options → Security to "AES" with "GCM" and save the connections again. |
| `importKdfTooHigh` | Die Datei nutzt mehr als 50 000 KDF-Iterationen. Senke den Wert in mRemoteNG unter Optionen → Sicherheit und speichere die Verbindungen neu. | The file uses more than 50,000 KDF iterations. Lower the value in mRemoteNG under Options → Security and save the connections again. |

`src/shared/locales/{de-DE,en-US}/vault.json`, unter `import`. Bestehende Keys bleiben unverändert, außer `hint`.

| Key | de-DE | en-US |
|---|---|---|
| `hint` | Schlüsseldateien bleiben, wo sie sind; Shellherd speichert nur den Pfad. Weiterleitungen starten erst per Klick. | Key files stay where they are; Shellherd only stores the path. Forwards start only on click. |
| `hintNoPasswords` | Passwörter werden nie importiert. | Passwords are never imported. |
| `passwords.toggle` | Passwörter mit importieren | Import passwords too |
| `passwords.hint` | Standardmäßig aus. Die Passwörter kommen nur in diesen Vault und werden dort wie alle anderen verschlüsselt gespeichert; die Vorschau zeigt sie nicht. | Off by default. Passwords go only into this vault and are stored encrypted like all others; the preview never shows them. |
| `passwords.badge` | mit Passwort | with password |
| `master.intro` | Die Datei ist mit einem eigenen Master-Passwort geschützt. | The file is protected with a custom master password. |
| `master.label` | Master-Passwort | Master password |
| `master.submit` | Entsperren | Unlock |
| `resultPasswords_one` | {{count}} Passwort übernommen. | {{count}} password imported. |
| `resultPasswords_other` | {{count}} Passwörter übernommen. | {{count}} passwords imported. |
| `resultPasswordsFailed_one` | {{count}} Passwort ließ sich nicht entschlüsseln. | {{count}} password could not be decrypted. |
| `resultPasswordsFailed_other` | {{count}} Passwörter ließen sich nicht entschlüsseln. | {{count}} passwords could not be decrypted. |

Aufruf nur mit vollen Literalen (`t('vault:import.passwords.toggle')` usw.), keine zusammengesetzten Keys.

---

## 5. Wellen und Tasks (ersetzt den Plan, bindend)

Regel: Keine Datei steht in zwei Tasks derselben Welle. Nach jeder Welle müssen `npm run typecheck` und `npx vitest run` grün sein. Abhängigkeiten innerhalb einer Welle laufen nur über die wörtlichen Signaturen in Abschnitt 2. Jeder Umsetzer schreibt Namen und Typen exakt so. Jede Task arbeitet test-first, ohne Commit, und schreibt ihren Report nach `.superpowers/sdd/2026-12-08-mremoteng-import/<task>.md`.

### Welle 1

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| T1 Vertrag | `src/shared/import.ts`, `src/shared/import.test.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/renderer/src/components/ImportDialog.tsx` (**nur** Zeile 92: `if (result.canceled \|\| !('preview' in result)) { onClose(); return; }`) | Abschnitte 2.1 und 2.2. Tests: `keys` für Verbindungen (nicht Ordner, nicht invalid, Id gleich nach Jump), `comment` in SSH/SFTP/RDP, `importPasswordMap` filtert auf `hasPassword` |
| T2 Parser und Worker | `src/shared/import-mremoteng.ts`, `src/shared/import-mremoteng.test.ts`, `src/main/import-parse.ts`, `src/main/import-parse.test.ts`, `src/main/import-worker.ts`, `src/main/import-worker.test.ts`, `src/main/import-source.test.ts` (**nur** den Test `passes the encrypted-file error of mRemoteNG through`, Zeilen 95-100, ersetzen durch „passes importMasterPassword through“ mit `<Connections ConfVersion="2.6" FullFileEncryption="true">AAAA</Connections>`) | Abschnitt 2.3 und 2.6 (parse/worker), K4 bis K8, K15, K16. Parser-Tests mit Fake-Fabrik (`'enc:'`-Präfix, merkt sich die Params). Worker-Tests ohne echte Verschlüsselung (Körper `AAAA` ergibt `importMasterPassword`), `masterPassword` wird durchgereicht, `secrets` liegt getrennt von `preview`, `JSON.stringify(reply.preview)` enthält keinen Blob |
| T3 Krypto und Session | `src/main/import-mremoteng-crypto.ts`, `src/main/import-mremoteng-crypto.test.ts`, `src/main/import-session.ts`, `src/main/import-session.test.ts` | Abschnitte 2.4 und 2.5, K1 bis K3. Test-Helfer `encryptAead(plain, pwBytes, iters)` und `encryptLegacy(plain, pw)` im Test |
| T4 Fehlertexte | `src/shared/locales/de-DE/errors/core.json`, `src/shared/locales/en-US/errors/core.json` | Abschnitt 4, erste Tabelle, plus Entfernen von `importEncrypted` |
| T5 Fixtures | `.claude/skills/run-app/import-fixtures.mjs`, `.claude/skills/run-app/fakes.test.mjs` | K18 |

Warum das grün ist: T2 entfernt den letzten Nicht-Test-Verweis auf `core.importEncrypted` in derselben Welle, in der T4 den Key löscht. T2 und T3 werfen die drei neuen Codes in derselben Welle, in der T4 sie anlegt. In Welle 1 entsteht kein `vault:`-Key. T1 hält `ImportDialog` typsicher. `import-source.ts` bleibt unverändert und kompiliert weiter, weil `reply.preview` unverändert existiert und `ImportRequest.masterPassword` optional ist.

### Welle 2

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| T6 Lesepfad | `src/main/import-source.ts`, `src/main/import-source.test.ts` | Abschnitt 2.6 (`parseInWorker`, `ImportDeps.parse`, `readImport` mit Session und Generation, `unlockImport`, explizite Vorschau), K10, K11. Der Fake `parse` im Test trennt `secrets` wie der Worker. Den alten Code `core.importEncrypted` in Zeile 219/222 durch `core.importTooLarge` ersetzen |
| T7 Commit und IPC | `src/main/import-commit.ts`, `src/main/import-commit.test.ts`, `src/main/index.ts`, `src/main/vault/ipc.ts`, `src/main/vault/ipc.test.ts` (nur falls nötig) | Abschnitte 2.7 bis 2.9, K12, K13. `index.ts` ruft `readImport`/`unlockImport` mit den Signaturen aus Abschnitt 2.6 auf (T6, gleiche Welle) |
| T8 Renderer | `src/renderer/src/components/ImportDialog.tsx`, `src/renderer/src/import-ui.css`, `src/renderer/src/App.tsx`, `src/renderer/src/hooks/usePersistVault.ts`, `src/renderer/src/hooks/usePersistVault.test.ts`, `src/shared/locales/de-DE/vault.json`, `src/shared/locales/en-US/vault.json` | Abschnitt 2.10, K14, Abschnitt 4, zweite Tabelle. Die `vault:`-Keys entstehen in derselben Welle wie ihre Verwendung |

### Welle 3

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| T9 Doku und Szenen | `docs/handbuch.md`, `docs/manual.md`, `CHANGELOG.md`, `CHANGELOG.en.md`, `README.md`, `package.json`/`package-lock.json` (über `npm run version:minor`), `.claude/skills/run-app/screens.mjs`, `.claude/skills/run-app/SKILL.md` | Import-Abschnitte (de und en): Passwort-Opt-in, Master-Passwort, Ganzdatei-Verschlüsselung wird gelesen, „bricht mit Hinweis ab“ entfällt. README Zeile 49 wird angepasst. Szene `import`: `import-mremoteng.png` mit sichtbarem Häkchen und Badges, dazu `import-mremoteng-password.png` mit `confCons-master.xml` (falsches Passwort zeigt den Inline-Fehler, `demo-master` öffnet) |

Danach folgen die App-Abnahme per `run-app`, das Review, die Fix-Welle, die Nachprüfung und der PR gegen `staging`.

---

## 6. Sicherheit (Prüfpunkte für das Review, zusätzlich zu Spec 4)

1. **Klartext und Blobs** gibt es nur in `import-session.ts` (Blobs, Master-Passwort) und in lokalen Variablen von `commitImport` (Klartext). Kein Typ, der zum Renderer geht (`ImportPreview`, `ImportCandidate`, `ImportReadResult`), hat ein Feld dafür. Die Vorschau wird explizit gebaut (K11).
2. **Fehler:** Parser und Krypto werfen nur Codes oder feste Nachrichten. `import:commit` mappt alles über `toVaultAppError`. Unlock und Commit benutzen `safeParse`. Electron schreibt Handler-Fehler auf stderr, dort steht nur `§<code>`.
3. **Kein Entschlüsseln ohne Häkchen:** Der Renderer ruft `importCommit` nur mit nicht leerem `passwords` auf. Main entschlüsselt nur die genannten Keys, nur für neue Verbindungen im eingereichten Vault, höchstens 500 Stück, nacheinander.
4. **Lebensdauer des Slots:** Er wird geleert bei neuem Read, Discard (Unmount), erfolgreichem Commit, Validierungsfehler, Lock (manuell und automatisch), Session-Wechsel und Labs-Sync. Veraltete Reads legen dank Generation nichts ab (B5).
5. **Renderer:** Das Master-Passwort steht nur im State des Formulars und wird nach Erfolg geleert. Es geht genau einmal über `import:unlock` und kommt nie zurück. `console.*` gibt es weder im Dialog noch in den Main-Importdateien.
6. **Bewusst offen (R6, unverändert):** Das Ergebnis von `import:commit` ist der ganze Vault mit den neuen Passwörtern, wie jede Speicherung. Ein kompromittierter Renderer könnte über Commit jeden Blob der aktuellen Vorschau in eine neue Verbindung entschlüsseln lassen. Er hält aber ohnehin den ganzen Vault, deshalb entsteht keine neue Fläche.

## 7. Rulings

- **RV1** `ImportCommitResult` ist strukturell statt `VaultSessionResult & …` (K9). Grund: kein Typ-Zyklus `import.ts` ↔ `ipc.ts`. Kosten, falls falsch: zwei Typen müssen von Hand gleich bleiben.
- **RV2** Ein Fehler beim Speichern leert den Slot nicht (ersetzt „`session.clear()` immer, `finally`“ in Spec 3.6). Grund: Der Dialog bleibt bei Fehlschlag offen, und „Erneut versuchen“ bzw. ein zweiter Klick soll funktionieren. Klartext lebt trotzdem nur im Commit, und der Unmount-Discard räumt auf. Kosten, falls falsch: Blobs und Master-Passwort bleiben bis zum Schließen des Dialogs in Main, also so lange wie während der Vorschau. Ein Retry aus dem Toast nach dem Schließen endet mit `core.invalidRequest`.
- **RV3** PBKDF2 nimmt Latin-1 und dann UTF-8 als Absicherung (K1). Grund: BouncyCastle `Pkcs5PasswordToBytes`, GCM schließt Fehltreffer aus. Kosten, falls falsch: ein zusätzlicher PBKDF2-Lauf bei Nicht-ASCII-Passwörtern.
- **RV4** Die Commit-Ziele sind nur neue Verbindungen (nodeId nicht im gespeicherten Vault). Grund: Ein Import darf die Anmeldung vorhandener Verbindungen nie ändern. Kosten, falls falsch: keine, der Dialog erzeugt immer neue Ids.

## 8. Abnahme (ergänzt Spec 7)

- Krypto (T3):
  - Roundtrip AEAD und Legacy, `''`, falsches Passwort, manipulierter Tag, Blob < 48 bzw. < 32 Byte, `ct % 16`.
  - `iterations` 0, 1.5, `NaN` ergeben `CipherUnsupported`, 50 001 ergibt `KdfTooHigh`, 50 000 ist ok. Serpent/CCM ergeben `CipherUnsupported`. Legacy ignoriert `iterations: 0`.
  - Latin-1-Passwort `Grüße` entschlüsselt, UTF-8-verschlüsselt entschlüsselt ebenfalls, `€` geht nur über UTF-8.
  - `decryptAsync` liefert dasselbe wie `decrypt`. Fehlermeldungen enthalten weder Blob noch Passwort.
- Session (T3): `begin`/`pending`/`keep`/`clear`, veraltete Generation, `takePasswords` mit unbekanntem Key oder ohne Secrets ergibt `invalidRequest` ohne Decrypt, Fehlerzählung, leerer und zu langer Klartext zählen als `failed`, Deduplizierung.
- Parser (T2):
  - Präfix-Wurzel, `Protected` mit beiden Klartexten ok, anderer Klartext oder Exception ergeben `importMasterPassword`.
  - `open` wirft `CipherUnsupported` und der Code bleibt erhalten.
  - Ganzdatei, Legacy-Ganzdatei, leere Datei, Nicht-Base64.
  - `ConfVersion="2,6"`, `ConfVersion` 1.3 überspringt `Protected`.
  - Inherit über zwei Container inklusive unbenannter, `InheritProtocol` ergibt RDP + 3389, geerbter Port.
  - `Descr` (geclippt), Blob nur für aufgenommene Kandidaten, kein `secrets` ohne Blobs, unverschlüsselte Datei ohne Passwörter ruft `open` nie auf, K15, K16.
- Lesepfad (T6): `passwordRequired` mit Text im Slot, Unlock ohne neuen Dialog, falsches Passwort lässt den Slot pending, andere Fehler leeren, Discard während des Parsens ergibt `{ canceled: true }` und einen leeren Slot, `'secrets' in preview === false`, `parseInWorker` reicht `masterPassword` nur durch, wenn er definiert ist.
- Commit (T7): Injektion SSH (ersetzt `agent`), SFTP, RDP (oberste Ebene). `invalidRequest` bei unbekannter oder vorhandener nodeId, Ordner-Id, local-shell-Id, doppeltem Key, mehr als 500 Einträgen, kaputtem Vault, Generationswechsel. Zählung von `failed`. Ein Speicherfehler lässt den Slot nutzbar, ein Erfolg leert ihn.
- App (run-app, synthetisch):
  - Vorschau `confCons.xml` mit Badges, das Häkchen ist aus.
  - Import mit Häkchen ergibt die Notiz „… Passwörter übernommen.“, im Formular hat die SSH-Verbindung Passwort-Auth und die RDP-Verbindung ein Passwort.
  - `confCons-master.xml`: Formular, falsches Passwort ergibt den Inline-Fehler, `demo-master` ergibt die Vorschau.
  - Abbrechen im Formular schließt ohne Fehler.
- `npm run typecheck` und `npx vitest run` sind nach jeder Welle grün.
