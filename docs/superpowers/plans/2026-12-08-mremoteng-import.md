# Plan: mRemoteNG-Import (verschlüsselt, optionale Passwörter)

Spec: `docs/superpowers/specs/2026-12-08-mremoteng-import-design.md` (Vertrag Abschnitt 3 bindend). Jede Task arbeitet test-first, nur auf ihren Dateien, ohne Commit, und schreibt einen Report nach `.superpowers/sdd/2026-12-08-mremoteng-import/<task>.md`.

## Welle 1 (parallel)

| Task | Dateien | Inhalt |
|---|---|---|
| T1 Vertrag | `src/shared/import.ts`, `src/shared/import.test.ts` | Spec 3.1: Typen, Konstanten, `hasPassword`/`comment`, `ImportReadResult`, Commit-Typen, `remoteNode` → `comment`, `buildImportNodes().keys` |
| T2 Parser | `src/shared/import-mremoteng.ts`, `src/shared/import-mremoteng.test.ts` | Spec 3.4. Tests mit Fake-Fabrik (`open` = Präfix-Entschlüsselung `enc:`), keine echte Krypto. Die Typen aus 3.1 werden lokal benutzt, wie T1 sie anlegt (Namen exakt aus der Spec). |
| T3 Krypto + Session | `src/main/import-mremoteng-crypto.ts`, `.test.ts`, `src/main/import-session.ts`, `.test.ts` | Spec 3.2, 3.3. Tests verschlüsseln selbst (AEAD/Legacy-Helfer im Test). |
| T4 Texte | `src/shared/locales/{de-DE,en-US}/vault.json`, `src/shared/locales/{de-DE,en-US}/errors/core.json` | Spec 3.8. `importEncrypted` erst entfernen, wenn kein Code ihn mehr nutzt: Das Entfernen macht T6 in Welle 2 (Key-Löschung in core.json dort), T4 legt nur an. |
| T5 Fixtures | `.claude/skills/run-app/import-fixtures.mjs`, `.claude/skills/run-app/fakes.test.mjs` (falls vorhanden) | Spec 7: `CONF_CONS` echt verschlüsselt (`mR3m`, 1000 Iter., Ganzdatei, Container mit Username/Password, Kind mit Inherit, SSH2 mit eigenem Passwort, RDP mit Domain), zweite Datei mit `demo-master`. |

Abhängigkeit T1 ↔ T2/T3: Sie kompilieren gemeinsam erst nach der Welle. Typecheck und Vitest laufen nach der Welle.

## Welle 2 (parallel)

| Task | Dateien | Inhalt |
|---|---|---|
| T6 Lesepfad | `src/main/import-parse.ts`, `.test.ts`, `src/main/import-worker.ts`, `.test.ts`, `src/main/import-source.ts`, `.test.ts`, `src/shared/locales/{de-DE,en-US}/errors/core.json` (nur `importEncrypted` entfernen) | Spec 3.5, `readImport(…, session)`, `unlockImport` |
| T7 Commit + IPC | `src/main/import-commit.ts`, `.test.ts`, `src/main/index.ts`, `src/main/vault/ipc.ts` (nur Extraktion des Speicherpfads, falls nötig), `src/shared/ipc.ts`, `src/preload/index.ts` | Spec 3.6 |
| T8 Renderer | `src/renderer/src/components/ImportDialog.tsx`, `src/renderer/src/import-ui.css`, `src/renderer/src/App.tsx`, `src/renderer/src/hooks/usePersistVault.ts`, zugehörige vorhandene Tests | Spec 3.7. Programmiert gegen `window.api.importUnlock/importCommit/importDiscard` aus dem Vertrag. |

T7 und T8 teilen keine Datei. Der `DesktopApi`-Typ in `src/shared/ipc.ts` gehört T7. T8 nutzt ihn erst nach der Welle typgeprüft.

## Welle 3

| Task | Dateien | Inhalt |
|---|---|---|
| T9 Doku | `docs/handbuch.md`, `CHANGELOG.md`, `README.md`, `package.json`/Version (`npm run version:minor`), `.claude/skills/run-app/screens.mjs` (Import-Szene) | Handbuch-Abschnitt Import aktualisieren, Passwort-Opt-in und Master-Passwort beschreiben, README-Featurezeile anpassen |

Danach App-Abnahme per `run-app`, Review, Fix-Welle, Nachprüfung, PR gegen `staging`.
