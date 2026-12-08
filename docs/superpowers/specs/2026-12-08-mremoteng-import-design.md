# mRemoteNG-Import: verschlüsselte Dateien und optionale Passwörter

Datum: 2026-12-08 · Branch `claude/feature/mremoteng-import` · Recherche: `.superpowers/sdd/mremoteng-import-research.md` (Details zu Format und Krypto, hier nicht wiederholt)

## 1. Ziel

Der bestehende mRemoteNG-Import (`src/shared/import-mremoteng.ts`, Dateidialog im Import-Dialog) liest heute nur unverschlüsselte Dateien ohne Namensraum-Präfix. Echte Dateien aus mRemoteNG ≥ 1.75 (ConfVersion 2.6, `<mrng:Connections … FullFileEncryption="true">`) liefern „Keine Verbindungen gefunden“. Nach diesem Feature:

1. Dateien mit Präfix-Wurzel, AES-256-GCM (ConfVersion ≥ 2.6) und Legacy-AES-128-CBC/MD5 (ConfVersion < 2.6), jeweils mit und ohne Ganzdatei-Verschlüsselung, werden gelesen.
2. Zuerst wird das Standard-Masterpasswort `mR3m` versucht. Schlägt die `Protected`-Prüfung fehl, fragt der Dialog nach dem Master-Passwort, ohne die Datei neu zu wählen.
3. In der Vorschau gibt es ein Häkchen „Passwörter mit importieren“ (nur mRemoteNG, standardmäßig aus). Ist es an, landen die Passwörter der gewählten Verbindungen im Vault.
4. `Inherit*` für Username, Password, Domain, Port und Protocol werden über die Container-Kette aufgelöst. `Descr` wird zum Kommentar der Verbindung.

## 2. Rulings

- **R1 Passwort-Opt-in hebt R2/R-B/V3.3 der Import-Spec (`2026-10-24-import-update-design.md` und `-validation.md`) für mRemoteNG auf.** Nutzerentscheidung vom 2026-12-08. Opt-in, standardmäßig aus, Ziel ist derselbe verschlüsselte Vault wie bei Handeingabe. Für OpenSSH, PuTTY und WinSCP gilt R-B unverändert.
- **R2 Blobs statt Klartext.** Der Worker entschlüsselt nur `Protected` und den Dateikörper. Passwort-Blobs bleiben verschlüsselt und reisen Worker → Main, nie zum Renderer. Entschlüsselt wird erst beim Commit, asynchron, nur für gewählte Kandidaten mit gesetztem Häkchen. Das hält die 5-s-Worker-Grenze und begrenzt die Lebenszeit von Klartext auf den Commit. Kosten, falls falsch: Entschlüsselungsfehler erscheinen erst in der Ergebnisnotiz.
- **R3 Passwörter pro Verbindung.** SSH/SFTP `authentication = { method: 'password', password }`, RDP `password`. Keine geteilten Credentials, keine Deduplizierung (das Vault-Modell kennt sie nicht).
- **R4 Nur AES/GCM und Legacy-CBC.** Andere Engines (Serpent, Twofish) und Modi (CCM, EAX, OCB) → `core.importCipherUnsupported`. `KdfIterations` außerhalb 1 … 50 000 → `core.importKdfTooHigh`.
- **R5 Ein Slot, kein Token.** Genau eine `ImportSession` in Main. Ein neuer Read, Discard, Commit, Vault-Lock und Session-Wechsel leeren ihn.
- **R6 Commit-Ergebnis ist der ganze Vault** und geht wie jede Speicherung an den Renderer. „Klartext nur in Main“ gilt für Vorschau und Import-IPC, nicht für den gespeicherten Vault (heutiges Modell).
- **R7 Keine Portable-Erkennung.** Der Dateidialog behält `%APPDATA%\mRemoteNG\confCons.xml` als Startpfad, Windows merkt sich den letzten Ordner.
- **R8 Master-Passwort wird nie gespeichert,** nie zurückgeschickt, nie geloggt, nie in `AppError.detail`.

## 3. Vertrag (bindend für alle Tasks)

### 3.1 `src/shared/import.ts`

```ts
/** Upper bound of mRemoteNG's own options page; bounds all PBKDF2 work. */
export const MAX_KDF_ITERATIONS = 50_000;
export const MREMOTENG_DEFAULT_PASSWORD = 'mR3m';

/** legacy: AES-128-CBC with MD5 key (ConfVersion < 2.6); otherwise AEAD from the root attributes. */
export interface MRemoteNgCipherParams { legacy: boolean; engine: string; mode: string; iterations: number }
/** decrypt('') === ''. Throws on a wrong password or a damaged blob. */
export interface MRemoteNgCipher { decrypt(blob: string): string }
/** Throws AppError core.importCipherUnsupported / core.importKdfTooHigh for unusable params. */
export type MRemoteNgCipherFactory = (params: MRemoteNgCipherParams, password: string) => MRemoteNgCipher;

/** Encrypted password blobs of one preview, keyed by candidate key. Never sent to the renderer. */
export interface ImportSecrets { params: MRemoteNgCipherParams; blobs: Record<string, string> }

ImportCandidate += {
  /** mRemoteNG: the resolved Password blob is not empty. Never the password itself. */
  hasPassword?: true;
  /** mRemoteNG Descr, clipped to 1024. */
  comment?: string;
}

export type ImportReadResult =
  | { canceled: true }
  | { canceled: false; preview: ImportPreview }
  | { canceled: false; passwordRequired: true; file: string };

/** nodeId (uuid) → candidate key of the current preview. */
export interface ImportCommitRequest { vault: Vault; passwords: Record<string, string> }
export type ImportCommitResult = VaultSessionResult & { passwordsImported: number; passwordsFailed: number };
```

- `remoteNode` übernimmt `candidate.comment` in `comment`.
- `buildImportNodes` gibt zusätzlich `keys: Map<string, string>` zurück (nodeId → candidateKey) für jede gebaute Verbindung. Bestehende Aufrufer bleiben gültig.
- `VaultSessionResult` bleibt in `src/shared/ipc.ts`. `import.ts` importiert den Typ von dort (nur `import type`).

### 3.2 `src/main/import-mremoteng-crypto.ts` (neu, nur `node:crypto`)

```ts
export interface MainMRemoteNgCipher extends MRemoteNgCipher { decryptAsync(blob: string): Promise<string> }
export function openMRemoteNgCipher(params: MRemoteNgCipherParams, password: string): MainMRemoteNgCipher;
```

- AEAD: Blob = base64(`salt[16] | nonce[16] | ct | tag[16]`), Key = PBKDF2-HMAC-SHA1(UTF-8 pw, salt, iterations, 32), AES-256-GCM, AAD = salt. Ein Blob unter 48 Byte wirft einen Fehler.
- Legacy: Key = MD5(UTF-8 pw), AES-128-CBC, PKCS7, Blob = base64(`iv[16] | ct`). Ein Blob unter 32 Byte wirft einen Fehler.
- `''` → `''` für beide. Engine ≠ `AES` oder Modus ≠ `GCM` (wenn nicht legacy) → `core.importCipherUnsupported`. MD5 nicht verfügbar → derselbe Code. `iterations < 1 || > MAX_KDF_ITERATIONS || !Number.isInteger` → `core.importKdfTooHigh`. Die Prüfung läuft beim Öffnen, nicht erst beim ersten Decrypt.
- Der Key wird je Salt abgeleitet (jeder Blob hat einen eigenen Salt). `decryptAsync` nutzt `crypto.pbkdf2` (Threadpool).
- Andere Fehler (Auth, Länge, Base64) werfen ein einfaches `Error` ohne Blob oder Klartext in der Nachricht.

### 3.3 `src/main/import-session.ts` (neu, ohne Electron-Import)

```ts
export class ImportSession {
  /** Starts a new read; replaces everything held before. */
  begin(file: string, text: string): void;
  /** The text waiting for a master password, if any. */
  pending(): { file: string; text: string } | undefined;
  /** Preview shown: drops the text, keeps blobs and password. secrets undefined → nothing kept. */
  keep(secrets: ImportSecrets | undefined, password: string): void;
  /** Decrypts the blobs of exactly these keys; unknown keys throw core.invalidRequest. */
  takePasswords(keys: Iterable<string>, open?: typeof openMRemoteNgCipher): Promise<{ passwords: Map<string, string>; failed: number }>;
  clear(): void;
}
```

### 3.4 Parser `src/shared/import-mremoteng.ts`

```ts
export type ParsedMRemoteNg = Omit<ImportPreview, 'source' | 'file'> & { secrets?: ImportSecrets };
export function parseMRemoteNg(text: string, open: MRemoteNgCipherFactory, masterPassword: string): ParsedMRemoteNg;
```

Ablauf (Details: Recherche 4.2, 5):
1. Beginnt der Text (nach Trim) nicht mit `<`, ist es eine Legacy-Ganzdatei: `open({ legacy: true, … }, pw).decrypt(text.trim())`. Wirft das Entschlüsseln oder beginnt das Ergebnis nicht mit `<`, folgt `core.importMasterPassword`.
2. `ROOT_TAG = /<(?:[A-Za-z_][\w.-]*:)?Connections\b([^<>]*)>/`. `READ` wird erweitert um `ConfVersion, EncryptionEngine, BlockCipherMode, KdfIterations, Protected, Password, Descr, InheritUsername, InheritPassword, InheritDomain, InheritPort, InheritProtocol`. Nie gelesen werden `VNCProxyPassword`, `RDGatewayPassword`, `ExtAppPassword`.
3. `ConfVersion` (`,` → `.`; fehlt/ungültig → 0). Bei ≥ 2.6 kommen die Params aus den Attributen (fehlende `KdfIterations` → 1000, fehlende Engine/Mode → `AES`/`GCM`), sonst `legacy: true`. Der Cipher wird nur geöffnet, wenn er gebraucht wird (`Protected`, `FullFileEncryption` oder ein nicht leerer `Password`-Blob irgendwo). Eine unverschlüsselte Datei ohne Passwörter braucht keinen Cipher und darf nie mit Cipher-Fehlern scheitern.
4. Ist `Protected` nicht leer, muss `decrypt(Protected) === 'ThisIsNotProtected'` gelten. Sonst oder bei einer Exception folgt `core.importMasterPassword`.
5. `FullFileEncryption="true"`: Körper = Text zwischen dem Ende des Root-Tags und `lastIndexOf('</')`, getrimmt, entschlüsselt (`indexOf`/`lastIndexOf`, keine Regex über Base64). Bei einer Exception folgt `core.importMasterPassword`.
6. Der Node-Scan bleibt linear. Der Stack hält je offenen Knoten ein Frame `{ named, username, password, domain, port, protocol }` mit **aufgelösten** Werten: `Inherit<X>="true"` nimmt den Wert des Eltern-Frames, sonst gilt das eigene Attribut. Das Root-Frame ist leer. Frames werden immer gepusht, `folder` nur für benannte Container (wie heute, `MAX_FOLDER_DEPTH` gilt für Ordner).
7. `readConnection` nutzt die aufgelösten Werte. Bei Protocol `RDP` wird der Port aufgelöst, Standard 3389 nur, wenn der aufgelöste Port leer ist. Ein nicht leerer aufgelöster Blob ergibt `hasPassword: true` und `blobs[key] = blob`. Blobs entstehen nur für aufgenommene Kandidaten (nicht für `tooMany`, `invalid` oder `unsupported`). `secrets` gibt es nur, wenn `blobs` mindestens einen Eintrag hat.
8. Der Parser entschlüsselt **keine** Passwort-Blobs. `candidates` enthält nie einen Blob.
9. Der Fehlercode `core.importEncrypted` entfällt (inklusive Locale-Keys und Test).

### 3.5 Worker und Lesepfad

- `src/main/import-parse.ts`: `parseImport(source, text, home, masterPassword = MREMOTENG_DEFAULT_PASSWORD): ParsedMRemoteNg` (für andere Quellen ohne `secrets`). mRemoteNG bekommt `openMRemoteNgCipher` übergeben.
- `src/main/import-worker.ts`: `ImportRequest { source; text; home; masterPassword?: string }`, `ImportReply = { ok: true; preview: Omit<ImportPreview,'source'|'file'>; secrets?: ImportSecrets } | { ok: false; error: CodedError }`. `preview` wird ohne `secrets` gebaut.
- `src/main/import-source.ts`:
  - `ImportDeps.parse: (source, text, home, masterPassword?) => Promise<{ preview: Parsed; secrets?: ImportSecrets }>`. `parseInWorker` entsprechend.
  - `readImport(source, parent, session: ImportSession, deps?)`: Zu Beginn immer `session.clear()`. Für mRemoteNG gilt nach `readText`: `session.begin(file, text)`, dann parsen mit dem Standardpasswort. Bei `AppError` `core.importMasterPassword` wird `{ canceled: false, passwordRequired: true, file }` zurückgegeben (der Text bleibt im Slot). Bei Erfolg folgt `session.keep(secrets, MREMOTENG_DEFAULT_PASSWORD)`. Andere Fehler leeren den Slot und werden geworfen.
  - `unlockImport(session, password: string, deps?)`: Ohne `session.pending()` folgt `core.invalidRequest`. Sonst wird mit `password` geparst. Bei Erfolg folgt `keep` und es kommt `{ canceled: false, preview }`. Bei `core.importMasterPassword` wird der Fehler geworfen und der Slot bleibt pending. Andere Fehler leeren den Slot.

### 3.6 Commit und IPC

- `src/main/import-commit.ts` (neu): `commitImport(session, request: ImportCommitRequest, save: (vault: Vault) => Promise<VaultSessionResult>): Promise<ImportCommitResult>`.
  - Zod: `passwords` = `z.record(z.string().uuid(), z.string().min(1).max(1024))`, höchstens `MAX_IMPORT_CANDIDATES` Einträge. Jede nodeId muss im eingereichten Vault (rekursiv) eine Verbindung mit `protocol` `ssh|sftp|rdp` sein. Sonst folgt `core.invalidRequest`.
  - `session.takePasswords(values)`. Die Injektion geschieht in einer Kopie des Vaults: SSH/SFTP `authentication = { method: 'password', password }`, RDP `password`. Fehlgeschlagene Keys bleiben unverändert und zählen in `passwordsFailed`.
  - Dann `save(vault)`. `session.clear()` läuft immer (auch bei Fehler, `finally`). Rückgabe: `{ ...result, passwordsImported, passwordsFailed }`.
  - Klartext lebt nur in lokalen Variablen dieser Funktion.
- `src/main/index.ts`: eine `const importSession = new ImportSession()`. Kanäle (alle mit `windowRegistry.requireMain(event)` und `vaultSessionManager.getSnapshot()` wie `import:read`):
  - `import:read` ruft `readImport(…, importSession)` auf.
  - `import:unlock (password: unknown)`: `z.string().min(1).max(1024)`, dann `unlockImport`.
  - `import:commit (request: unknown)`: Zod-Grobform `{ vault: unknown, passwords: unknown }`, dann `commitImport(importSession, request, vault => saveWithSideEffects(vault))`. Dabei läuft derselbe Pfad wie bei `saveCurrentVault` in `vault/ipc.ts`: `vaultSessionManager.save`, `vaultWriteCode`, `recent.touch`, `onVaultChange`. Lässt sich der Pfad nicht teilen, wird er in `vault/ipc.ts` als exportierte Funktion herausgezogen (nur Extraktion, kein Verhaltenswechsel).
  - `import:discard`: `importSession.clear()`.
  - `importSession.clear()` läuft zusätzlich beim Vault-Lock und bei `onSessionChange`.
- `src/shared/ipc.ts`/`src/preload/index.ts`: `importUnlock(password): Promise<ImportReadResult>`, `importCommit(request): Promise<ImportCommitResult>`, `importDiscard(): Promise<void>`, Kanäle in `IPC_CHANNELS`.

### 3.7 Renderer

- `ImportDialog.tsx`:
  - Zustand `password` für `passwordRequired`: Absatz `vault:import.master.intro`, Label `vault:import.master.label`, Feld `type="password" autoComplete="off"` (Muster `LockScreen.tsx`), Button `vault:import.master.submit`. Bei `core.importMasterPassword` erscheint der Fehler inline (`role="alert"`), das Feld bleibt gefüllt und fokussiert.
  - Abbrechen/Schließen in jedem Zustand nach einem erfolgreichen Read ruft `importDiscard()` auf.
  - Häkchen `vault:import.passwords.toggle` mit Hinweis `vault:import.passwords.hint`, nur bei `source === 'mremoteng'` und mindestens einem `hasPassword`, standardmäßig aus. Badge `vault:import.passwords.badge` je Zeile mit `hasPassword`.
  - Hinweiszeile: `vault:import.hint` wird quellenneutral. `vault:import.hintNoPasswords` erscheint für OpenSSH/PuTTY/WinSCP.
  - Ergebnisnotiz: `vault:import.resultPasswords` (count = `passwordsImported`, nur > 0) und `vault:import.resultPasswordsFailed` (nur > 0).
- `App.tsx` `onImport`: Ist das Häkchen an und es gibt mindestens eine Zuordnung, wird über `importCommit({ vault: next, passwords })` gespeichert (`passwords` aus `buildImportNodes().keys`, gefiltert auf Kandidaten mit `hasPassword`). Sonst bleibt `persistVault` unverändert. `usePersistVault` bekommt dafür ein optionales `save`-Override je Aufruf (`persistVaultWith` hat es schon).
- CSS nur aus Tokens (`import-ui.css`), keine Bewegung, kein neues Token nötig.

### 3.8 Texte

Wie Recherche Abschnitt 7 (de-DE und en-US), mit genau diesen Keys:
- `errors/core.json`: `importMasterPassword`, `importCipherUnsupported`, `importKdfTooHigh` kommen neu dazu, `importEncrypted` entfällt.
- `vault.json` `import.*`: `hint` (neuer Text), `hintNoPasswords`, `passwords.toggle`, `passwords.hint`, `passwords.badge`, `master.intro`, `master.label`, `master.submit`, `resultPasswords_one/_other`, `resultPasswordsFailed_one/_other`.

## 4. Sicherheit (Pflicht, wird im Review geprüft)

- Kein Passwort-Klartext oder Blob in `ImportPreview`, `ImportCandidate`, `ImportReadResult`, Fehlern, Logs. Test: `JSON.stringify` der Vorschau enthält keinen Blob.
- Keine Entschlüsselung im Renderer und kein `node:` in `src/shared` (Nicht-Test-Dateien).
- Kein Entschlüsseln ohne Häkchen, kein Entschlüsseln nicht gewählter Kandidaten.
- Kein `console.*` in den neuen/geänderten Main-Import-Dateien.
- Testfixtures sind synthetisch und werden zur Laufzeit mit `node:crypto` verschlüsselt. `C:\TOOLS\mRemote\confCons.xml` (echte Daten) wird nie gelesen, kopiert oder zitiert, auch nicht in Tests.

## 5. Grenzen (bleiben bzw. kommen dazu)

4 MiB Datei, 500 Kandidaten, lineare Regexe, Clipping, Worker 5 s / 256 MB, KDF 1 … 50 000 (Worker höchstens 2 PBKDF2-Läufe: `Protected` und Körper; Commit höchstens 500 Läufe, async).

## 6. Nicht Teil dieses Features

„Ohne Passwörter fortfahren“, AES-CCM, Portable-Erkennung, Gateway-/VNC-Proxy-Passwörter, geteilte Credentials, Übernahme von `Expanded`, Fehler je Zeile beim Commit.

## 7. Abnahme

- Unit-Tests für Krypto (Roundtrip AEAD und Legacy, falsches Passwort, manipulierter Tag, Grenzen, Cipher-Fehler), Parser (Präfix, Protected, Ganzdatei AEAD und Legacy, Inherit-Kette, InheritProtocol → RDP + 3389, Descr, `ConfVersion="2,6"`, Blobs und `hasPassword`, kein Blob in candidates, unverschlüsselte Datei ohne Cipher), Session, Commit (Injektion SSH/RDP, unbekannte nodeId/Key → `invalidRequest`, Fehlerzählung, clear in finally), Worker/Lesepfad (`passwordRequired`, Unlock ohne neuen Dialog).
- Demo-Fixture (`.claude/skills/run-app/import-fixtures.mjs`) wird echt verschlüsselt (`mR3m`). Eine zweite Datei hat das Master-Passwort `demo-master`. Abnahme in der App per Skill `run-app`: Vorschau, Master-Passwort-Formular, Häkchen, Ergebnis, danach hat die Verbindung im Formular Passwort-Auth.
- `npm run typecheck`, `npx vitest run` grün.
