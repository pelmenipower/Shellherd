# Mitwirken an Shellherd

Diese Datei beschreibt, wie eine Änderung von der Idee bis zum Release läuft. Architektur und Stand stehen in [docs/architecture.md](docs/architecture.md), Regeln für Oberflächen in [docs/design-system.md](docs/design-system.md), Regeln für Abwärtskompatibilität und harte Brüche in [docs/compatibility.md](docs/compatibility.md), verbindliche Regeln für Claude in [CLAUDE.md](CLAUDE.md).

## Batch und Change-ID

Jede Änderung trägt zwei Kennungen:

- **Batch:** Er steht in der Datei `.batch` im Repo-Wurzelverzeichnis, eine **Kurz-UUID** (die ersten 8 Hex-Zeichen einer UUID), zum Beispiel `1d91c3b8`. Ein Batch ist ein Abschnitt der Arbeit zwischen zwei „Cuts“. Beim Cut wird `.batch` auf den nächsten Namen gesetzt, als eigener kleiner PR. Alles, was danach beginnt, gehört zum neuen Batch.
- **Change-ID:** eine UUID (v4) je Änderung. Die ersten 8 Zeichen sind die Kurz-ID. Sie verbindet Branch, Ledger, Specs und PR eindeutig, auch wenn zwei Themen ähnlich heißen.

Beides erzeugt das Skript:

```sh
node scripts/new-change.mjs feature "Ordner Farben"           # zeigt die Namen nur an
node scripts/new-change.mjs feature "Ordner Farben" --write   # legt zusätzlich das Ledger an
node scripts/new-change.mjs hotfix "Absturz beim Start"       # dringend, außerhalb des Batches
```

Ausgabe (Beispiel):

```json
{
  "id": "3f2a9c1e",
  "uuid": "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f",
  "branch": "claude/1d91c3b8/feature/3f2a9c1e-ordner-farben",
  "ledger": ".superpowers/sdd/1d91c3b8/3f2a9c1e-ordner-farben/progress.md",
  "specPrefix": "docs/superpowers/specs/1d91c3b8/3f2a9c1e-ordner-farben"
}
```

## Namen

| Was | Schema |
|---|---|
| Branch | `claude/{batch}/{typ}/{id}-{thema}`. Typen sind `feature`, `fix`, `refactor` und `docs`. Ein Branch hat genau einen Zweck. Sonderfälle: `hotfix` (dringend, außerhalb des Batches) ergibt `claude/hotfix/{id}-{thema}`. `--next` ordnet Arbeit für den nächsten Batch vor dem Cut ein: `claude/next/{typ}/{id}-{thema}`. |
| Ledger | `.superpowers/sdd/{batch}/{id}-{thema}/progress.md`. Die erste Zeile nach dem Titel lautet `Change-ID: <uuid>`. `.superpowers` ist in `.gitignore` eingetragen, deshalb wird das Ledger mit `git add -f` eingecheckt. |
| Specs | `docs/superpowers/specs/{batch}/{id}-{thema}-design.md`, `…-validation.md`, `…-review.md`, bei Nachträgen `…-followup.md`. |
| PR | Titel im Commit-Stil (`feat(scope): …`). Der Body beginnt mit `Change-ID: <uuid>` und `Batch: <batch>`. |
| Commits | Format nach `~/.claude/CLAUDE.md` (`type(scope): summary`, What/Why, Stichpunkte). Die Change-ID steht im PR, nicht in jedem Commit. |

Ältere Specs und Ledger mit Datum im Namen (`2026-12-15-…`) bleiben, wo sie sind. Das neue Schema gilt für alle neuen Änderungen. Der erste Batch hieß noch `2026-12`; seit dem ersten Cut ist der Batch eine Kurz-UUID.

## Ablauf

1. **Start:** `node scripts/new-change.mjs <typ> "<Thema>" --write` ausführen und den Branch mit dem ausgegebenen Namen vom aktuellen `staging` anlegen. Unbekannte Optionen bricht das Skript ab. Auch kleine Fixes bekommen eine Change-ID und einen Branch aus dem Skript. Ein Ledger ist dort optional, dann ohne `--write`.
2. **Feature oder größere Änderung:** Skill `feature-pipeline` mit den Schritten Konzept, Spec, Validierung, Wellen, Review, Fix-Welle und Nachprüfung (siehe `.claude/skills/feature-pipeline/SKILL.md`). **Kleiner Fix** mit einer Ursache und wenigen Zeilen: `superpowers:systematic-debugging`, test-first, ohne Pipeline.
3. **Prüfen:** `npm run typecheck` und `npx vitest run` müssen grün sein. Sichtbare Änderungen werden zusätzlich in der echten App geprüft, über den Skill `run-app` mit isoliertem Profil und Demo-Vault, Screenshots ansehen.
4. **Doku und Version:** in derselben Änderung (bei Features und sichtbaren Fixes) Abschnitt in `docs/handbuch.md` und `docs/manual.md`, CHANGELOG DE/EN und Version (`npm run version:minor` bzw. `version:patch`). Die README bekommt einen Punkt je Feature, von Hand. Bei einer neuen Minor-Version wird der Abschnitt `## New in x.y` mitgezogen, das prüft `src/shared/version.test.ts`. Ein harter Bruch steht als erster Punkt `**Bruch:**` / `**Breaking:**` im CHANGELOG, nie in einer PATCH-Version (`docs/compatibility.md`, Abschnitt 4).
5. **PR:** **immer direkt gegen `staging`**, nie gestapelt auf einen anderen offenen Feature-Branch. Der Body beginnt mit `Change-ID`, `Batch` und `Kompatibilität: keine Auswirkung | additiv – … | Bruch – …`. Hängt eine Änderung an einem offenen PR, wird sie erst nach dessen Merge geöffnet, oder sie enthält ihn sichtbar und der Body nennt die Merge-Reihenfolge.
6. **Nutzertest:** Die CI baut für PRs gegen `staging` die Windows-exe (oder per `gh workflow run release.yml --ref <branch>` als Probelauf). Die Portable-exe wird vor dem Merge von Hand getestet. Erst nach dem „passt“ wird der PR von Entwurf auf bereit gesetzt.
7. **Merge und Release:** Der Maintainer mergt den PR nach `staging`, danach `staging` nach `main`. Der Merge nach `main` löst das Release aus, sobald die Version in `package.json` noch keinen Tag hat. Auf `main` wird nie direkt gepusht.
8. **Aufräumen:** Gemergte Branches werden erst gelöscht, wenn der Maintainer zustimmt.

## Cut

Ein Cut schließt einen Batch ab:

1. Alle PRs des Batches sind gemergt oder bewusst verschoben.
2. `node scripts/new-change.mjs cut` schreibt eine neue Kurz-UUID nach `.batch`; ein kleiner PR bringt sie nach `staging`.
3. Neue Änderungen bekommen damit automatisch Branches und Ordner des neuen Batches.
