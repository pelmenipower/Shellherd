# Review: mRemoteNG-Import (verschlüsselt, optionale Passwörter)

Datum: 2026-12-08 · Prüfer (Opus) · Umfang `git diff 8585eab..HEAD` (10 Commits, `b2f19ab`..`ff4e34f`) · Maßstab: Spec `2026-12-08-mremoteng-import-design.md`, bindende Validierung `2026-12-08-mremoteng-import-validation.md` (Abschnitte 2, 6, 8, RV1–RV4), `CLAUDE.md`.

**Urteil: ready after fixes.** 0 Blocker, 0 Major, 7 Minor (davon 2 optional). Keiner der Befunde gefährdet Klartext, Blob oder Master-Passwort.

Typecheck, vitest (3771) und die run-app-Abnahme hat der Auftraggeber bereits belegt. Sie wurden hier nicht wiederholt.

---

## 1. Sicherheit (Validierung Abschnitt 6)

| Prüfpunkt | Ergebnis | Beleg |
|---|---|---|
| Klartext nur in Commit-Locals, Blobs und Master-Passwort nur in `ImportSession` | erfüllt | `import-commit.ts:240-255` (Klartext nur in `taken`), `import-session.ts:116-117`. Kein Renderer-Typ hat ein Feld dafür (`shared/import.ts`: `hasPassword?: true`, `comment`). |
| Vorschau explizit gebaut, kein Spread aus Parser oder Worker | erfüllt | `import-worker.ts` `preview: { candidates, skipped }`, `import-source.ts:185,203,243` und `registryPreview`. Tests prüfen `'secrets' in preview === false`. |
| Worker-Antwort | erfüllt | `secrets` enthält Params und Blobs, nie das Passwort. Das Passwort geht nur Main→Worker. |
| Fehlertexte | erfüllt | Krypto wirft feste englische Texte (`import-mremoteng-crypto.ts:14-15`), der Parser nur Codes. `import:commit` mappt über `toVaultAppError` (`index.ts:475-483`), Unlock nutzt `safeParse`. Der Worker macht aus Nicht-AppError `importUnreadable`. Kein `console.*` in Main-Importdateien, Parser oder Dialog. |
| Kein Entschlüsseln ohne Häkchen | erfüllt | Das Häkchen steht auf `false` (`ImportDialog.tsx:85`). Ohne Häkchen oder mit leerer Map läuft der normale `saveCurrentVault` (`App.tsx:1044-1046`). Main entschlüsselt nur die genannten Keys, sequentiell und höchstens 500 (`import-commit.ts:217`, `import-session.ts:151`). |
| Commit-Validierung | erfüllt | Ablauf: `safeParse` → Limit → `VaultSchema` (mit try/catch) → Verbindung `ssh/sftp/rdp` → nicht im gespeicherten Vault (RV4) → Keys eindeutig → `takePasswords` → Generation → Injektion → Speichern. Ein Speicherfehler behält den Slot (RV2), ein Erfolg leert ihn. |
| Slot-Lebensdauer | erfüllt | Geleert wird an folgenden Stellen: `readImport` am Anfang, Discard (Unmount-Cleanup und verspätetes Ergebnis), `onSessionChange`, `onLock`, `finally` von Auto-Lock und `syncVaultChanged` (`index.ts:431-450`). Die Generation verwirft veraltete Reads und Unlocks (`import-source.ts:189-203`). Discard braucht keinen entsperrten Vault. Lücke siehe M2 (nur Defense-in-Depth). |
| Injektion | erfüllt | SSH/SFTP: `authentication = { method: 'password', password }`. RDP: `node.password` auf oberster Ebene (Schema `RdpConnectionNodeSchema.password`). Test `import-commit.test.ts:56-69`. |
| R6 (Vault mit Passwörtern im Renderer) | bewusst offen, unverändert | — |

## 2. Korrektheit

- **Krypto:** Das AEAD-Layout `salt|nonce|ct|tag` stimmt, ebenso PBKDF2-HMAC-SHA1 mit 32 Byte, AAD = Salt und Tag mit 16 Byte (entspricht jbtule/BouncyCastle). Latin-1 kommt vor UTF-8, nur wenn nötig. Legacy: MD5(UTF-8) mit AES-128-CBC, IV vorangestellt, Grenzen 48/32 Byte und `% 16`. Die Params werden ohne KDF geprüft, `decryptAsync` nutzt das asynchrone `pbkdf2` (blockiert den Main-Thread nicht). Alles korrekt.
- **Parser:**
  - Präfix-Wurzel, `Protected` mit beiden Werten (B1), nur bei `ConfVersion > 1.3`, Komma-Version, Ganzdatei und Legacy-Ganzdatei (BOM als echtes U+FEFF), K4 (leer/Nicht-Base64) und K6 (Open-Fehler behalten ihren Code) sind korrekt.
  - Inherit läuft über Frames, auch durch unbenannte Container. Der Blob wird erst im Aufnahmezweig gesetzt, Proxy-, Gateway- und Ext-App-Passwörter nie. Die Linearzeit-Tests K15 sind vorhanden.
  - Zusätzlich gibt es `MAX_BLOB = 8192` (`import-mremoteng.ts:29,144`). Das ist eine sinnvolle Härtung gegen einen vervielfachten, geerbten Riesen-Blob im Structured Clone. Sie steht nicht in der Validierung und wird als Ruling RR1 übernommen (siehe unten).
- **Lesepfad und Unlock:** entsprechen Abschnitt 2.6. Ein falsches Passwort lässt den Slot pending, andere Fehler leeren ihn, ein veralteter Stand endet mit `{ canceled: true }`.
- **Renderer:** Häkchen, Badge, Master-Formular (Inline-Fehler über `decodeError`, Fokus und Markierung, Leeren nach Erfolg), Discard im Cleanup und bei spätem Ergebnis sowie die Ergebniszählung entsprechen Abschnitt 2.10. Eine Regression siehe M1.
- **Regeln:**
  - Tokens: `.import-secrets` und `.import-master` verwenden nur `var(--…)`, ohne Bewegung.
  - i18n: Alle Keys existieren in beiden Sprachen, wörtlich nach Abschnitt 4. Es gibt keine Literale und keine zusammengesetzten Keys. `importEncrypted` ist entfernt.
  - Code-Kommentare sind englisch.

---

## 3. Befunde

### Blocker
Keine.

### Major
Keine.

### Minor

**M1 Im Zustand „Wird gelesen …“ fehlt der Abbrechen-Button (Regression)**
`src/renderer/src/components/ImportDialog.tsx:262` rendert `form-actions` nur noch bei `preview || error`. Vorher (`8585eab`) stand die Aktionsleiste immer da, mit Abbrechen (`disabled={locked}`). Die Validierung B5 setzt ausdrücklich voraus, dass „Abbrechen während ‚Wird gelesen …‘ aktiv“ ist. Mit Maus gibt es jetzt bis zu 5 s (Worker-Limit, PBKDF2 bei Ganzdatei) keinen sichtbaren Ausweg, nur Escape.
**Fix:** Die Bedingung wird zu `{masterFile === null && <div className="form-actions">…</div>}`, also überall außer im Master-Formular, das eigene Buttons hat. Der Zweig bleibt unverändert: `error` ergibt Schließen, sonst Abbrechen und Importieren (Importieren ist ohne `plan` gesperrt wie vorher).

**M2 Eine Sperre, während der native Dateidialog offen ist, wird in Main nicht erkannt**
`src/main/import-source.ts:164,182-183`: `readImport` leert den Slot vor `showOpen`. `session.begin` läuft erst nach Dateiwahl und `readText`. Sperrt Auto-Lock, während der Dateidialog offen ist (Leerlauf), passiert Folgendes: `onLock` leert, danach `begin`, dann `keep`, und Blobs plus `mR3m` liegen bei gesperrtem Vault im Slot. Heute räumt nur der Renderer auf (Unmount-Discard und `accept()` bei `!mounted`). Main selbst erkennt den Fall nicht. Kein Klartext ist betroffen, es geht um Defense-in-Depth.
**Fix:** In `readImport` nach `session.clear()` `const opened = session.generation` merken und an `readFromDialog` übergeben. Dort direkt vor `session.begin(...)` gilt: `if (session.generation !== opened) return { canceled: true };`. Test in `import-source.test.ts`: `showOpen` ruft `session.clear()` auf und liefert dann eine Datei. Erwartet werden `{ canceled: true }`, `pending() === undefined` und keine `parse`-Aufrufe.

**M3 Der Fall „doppelter Key“ im Commit-Test prüft den falschen Pfad**
`src/main/import-commit.test.ts:95`: `{ [a.id]: 'ka', [randomUUID()]: 'ka' }`. Die zweite Id steht nicht im Vault, deshalb scheitert der Fall schon an „unknown id“. Die Eindeutigkeitsprüfung `import-commit.ts:237-238` ist damit ungetestet, und ihr Entfernen bliebe grün.
**Fix:** `const b = ssh();` und dann `['duplicate key', { vault: vaultWith([a, b]), passwords: { [a.id]: 'ka', [b.id]: 'ka' } }]`.

**M4 Der Leak-Test der Krypto kann leer durchlaufen**
`src/main/import-mremoteng-crypto.test.ts:79-88` prüft nur im `catch`. Wirft `decrypt` nicht, ist der Test trotzdem grün.
**Fix:** `expect.assertions(3)` am Anfang. Alternativ `let m = ''` vor dem try mit `expect(m).not.toBe('')` danach. Dieselbe Prüfung zusätzlich für `decryptAsync` (`await … .catch(e => e.message)`).

**M5 Englisches Changelog nennt das deutsche UI-Label**
`CHANGELOG.en.md:10`: `The checkbox "Passwörter mit importieren"`. Die übrigen Einträge nennen englische Labels (z. B. Zeile 19 „File view (SFTP)“).
**Fix:** `The checkbox "Import passwords too" (off by default) …`.

**M6 Holpriger Satz im Handbuch** (optional)
`docs/handbuch.md:452`: „Danach meldet eine Meldung, wie viele Passwörter übernommen wurden.“
**Fix:** „Die Abschlussmeldung nennt, wie viele Passwörter übernommen wurden und wie viele sich nicht entschlüsseln ließen.“ In `docs/manual.md:431` entsprechend: „The final notice says how many passwords were imported and how many could not be decrypted.“

**M7 Die Szene prüft das Passwort-Badge unscharf** (optional)
`.claude/skills/run-app/screens.mjs:1272` prüft `.import-badge`. Das trifft auch das Duplikat-Badge, das dieselbe Klasse hat.
**Fix:** Auf den Text prüfen: `[...document.querySelectorAll('dialog.import-dialog[open] .import-badge')].some(e => e.textContent === 'mit Passwort')`.

### Hinweise ohne Fix (akzeptiert)

- `ImportSession.takePasswords` entschlüsselt nach einem Lock während des Commits die restlichen Keys weiter. Erst Schritt 4 verwirft das Ergebnis. Das ist spec-konform (2.5/2.7), Klartext bleibt nur in Locals.
- Ein Retry aus dem Fehler-Toast läuft mit der Commit-Save-Funktion. Nach dem Schließen des Dialogs endet er mit `core.invalidRequest`, wie in RV2 vorgesehen.
- Der Commit-Testfall „cyclic vault“ erreicht den `RangeError`-Pfad nicht, weil zod unbekannte Keys nicht traversiert. Der Pfad ist trotzdem durch try/catch abgesichert.

### Rulings

- **RR1** `MAX_BLOB = 8192` (`import-mremoteng.ts:29`) bleibt. Größere Password-Werte gelten als „ohne Passwort“, die Verbindung wird trotzdem importiert. Grund: Ein per `InheritPassword` auf 500 Kandidaten vervielfachter 4-MiB-Wert würde im Structured Clone der Worker-Antwort etwa 2 GiB belegen. Echte Blobs sind etwa 100 Zeichen lang. Kosten, falls falsch: Ein exotisch langer Blob bekommt kein Badge und wird nicht übernommen.

---

## 4. Fix-Welle (eine Welle, zwei Agenten, getrennte Dateien)

Danach müssen `npm run typecheck` und `npx vitest run` grün sein. Test-first, kein Commit durch die Umsetzer.

| Agent | Dateien (exklusiv) | Befunde |
|---|---|---|
| F1 Main | `src/main/import-source.ts`, `src/main/import-source.test.ts`, `src/main/import-commit.test.ts`, `src/main/import-mremoteng-crypto.test.ts` | M2, M3, M4 |
| F2 Renderer und Doku | `src/renderer/src/components/ImportDialog.tsx`, `CHANGELOG.en.md`, `docs/handbuch.md`, `docs/manual.md`, `.claude/skills/run-app/screens.mjs` | M1, M5, M6, M7 |

Nach F2 kommt ein kurzer run-app-Blick auf den Lesezustand: Abbrechen sichtbar und aktiv, Importieren gesperrt.
