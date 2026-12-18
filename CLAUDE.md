# Shellherd – Regeln für Claude

Electron-44-App (TypeScript, React 19, xterm, ssh2, `@kubernetes/client-node`). UI-Texte auf Deutsch, Code-Kommentare auf Englisch.

## Arbeitsweise (verbindlich)

**Jedes neue Feature und jede größere Änderung läuft über den Skill `feature-pipeline`.** Fable konzipiert, Opus validiert die Spec, Sonnet setzt parallel in Wellen um, Opus prüft. Die Agenten mit festen Modellen liegen in `.claude/agents/` (`konzept`, `pruefer`, `umsetzer`). Zwischen den Stufen gibt es keine Rückfragen. Entscheidungen werden als Rulings festgehalten und am Ende genannt.

Ausnahme sind kleine, klar umrissene Fehlerbehebungen (eine Ursache, wenige Zeilen). Sie gehen direkt nach `superpowers:systematic-debugging`, test-first, ohne Pipeline.

## Batch und Change-ID (verbindlich)

- Jede Änderung beginnt mit `node scripts/new-change.mjs <feature|fix|refactor|docs|hotfix> "<Thema>" [--write]`. Das Skript liest `.batch`, erzeugt die Change-ID (UUID) und gibt die Namen aus. `--write` legt das Ledger an, bei Features Pflicht und bei kleinen Fixes optional.
- Branch `claude/{batch}/{typ}/{id}-{thema}` (Hotfix: `claude/hotfix/{id}-{thema}`), Ledger `.superpowers/sdd/{batch}/{id}-{thema}/progress.md`, Specs `docs/superpowers/specs/{batch}/{id}-{thema}-….md`. Der PR-Body beginnt mit `Change-ID: <uuid>` und `Batch: <batch>`. Details in `CONTRIBUTING.md`.
- PRs gehen immer direkt gegen `staging`, nie gestapelt auf einen offenen Feature-Branch.
- Der Batch in `.batch` ist eine Kurz-UUID (8 Hex-Zeichen). Ein Cut schreibt mit `node scripts/new-change.mjs cut` eine neue.

## Kompatibilität (verbindlich)

- Wir arbeiten abwärtskompatibel nach `docs/compatibility.md`: Altes wird immer gelesen, Formate, Felder, IDs und Server-Routen werden nur ergänzt, nie umbenannt oder entfernt. Inkompatible Formate bekommen eine neue Kennung, neue Server-Fähigkeiten ein Flag in `/v1/info`.
- Ein harter Bruch (Liste in Abschnitt 3 der Datei, dazu jedes neue geteilte Vault-Feld) braucht die Zustimmung des Maintainers und wird mitgeteilt: `**Bruch:**` als erster CHANGELOG-Punkt DE/EN mit Mindestversionen und Update-Reihenfolge, README `New in`, bei Bedarf Handbuch und `server/README.md`.
- Jeder PR-Body nennt `Kompatibilität: keine Auswirkung | additiv – … | Bruch – …`.

## Design (verbindlich)

- Jede Oberfläche folgt `docs/design-system.md`. Farben, Abstände, Radien, Schrift, Ebenen, Schatten und Bewegung kommen ausschließlich als `var(--…)` aus `src/renderer/src/tokens.css`. Keine harten Werte in Komponenten-CSS oder Inline-Styles (Inline nur für berechnete Geometrie).
- Fehlt ein Wert, kommt er zuerst als Token in `tokens.css` (mit Rolle), nie als Einzelwert in eine Komponente.
- Bewegung nur mit Eintrag im Motion-Gate der Doku: nur `transform`/`opacity`, Kurven und Dauern aus den Tokens, `prefers-reduced-motion` in derselben Datei, nie auf per Tastatur ausgelöste oder 100-mal-am-Tag-Aktionen.
- `src/renderer/src/design-tokens.test.ts` setzt das durch und läuft mit `npx vitest run`.

## Texte (verbindlich)

- UI-Texte stehen nie als Literal im Code, sondern nur über `t()`/`useT()` aus `src/renderer/src/i18n.ts`. Der Main-Prozess nutzt ausschließlich `mainT`, Fehler gehen als `AppError`-Codes zum Renderer.
- Neue Keys immer in de-DE und en-US anlegen (`src/shared/locales/`), mit Namespace-Präfix und ohne dynamische Key-Zusammensetzung (Maps mit vollen Literalen).
- `src/shared/locales/i18n-catalog.test.ts` setzt das durch (Parität, Platzhalter, verwaiste Keys, deutsche Literale im Code). Ausnahmen nur mit `i18n-ignore` und kurzem Grund.
- Zahlen, Daten und Sortierung nur über `src/shared/format.ts`, nie `localeCompare` oder `new Intl.*` in Komponenten.

## Prüfen

- `npm run typecheck` und `npx vitest run` müssen vor jedem Commit grün sein.
- Sichtbare Änderungen zusätzlich in der echten App prüfen: Skill `run-app` (`.claude/skills/run-app/SKILL.md`). Er startet die App isoliert mit synthetischem Demo-Vault und lokalem SSH-Testserver und macht Screenshots. Echte Vaults und `%APPDATA%\Shellherd` werden dabei nie geöffnet.
- Specs liegen in `docs/superpowers/specs/`, Pläne in `docs/superpowers/plans/`. Validierungs-Anhänge (`…-validation.md`) sind bindend.
