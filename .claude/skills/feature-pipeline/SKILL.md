---
name: feature-pipeline
description: Pflicht-Ablauf für jedes neue Feature und jede größere Änderung in Shellherd. Fable konzipiert, Opus validiert, Sonnet baut parallel in Wellen, Opus prüft. Laden, sobald etwas gebaut, erweitert oder umgebaut werden soll (nicht für Ein-Zeilen-Fixes).
---

# Feature-Pipeline für Shellherd

Dieser Ablauf gilt für jedes Feature. Zwischen den Stufen fragst du nicht nach Freigabe („frag nicht nach, mach es selber“). Entscheidungen hältst du als `Ruling: <was> — <warum> — <Kosten, falls falsch>` im Ledger fest und nennst sie am Ende. Nur fünf Dinge halten an: unumkehrbare oder destruktive Schritte, Sicherheitsfragen, Seiteneffekte außerhalb des Repos, die man normalerweise vorher abstimmt, ein harter Kompatibilitätsbruch (`docs/compatibility.md`, Abschnitt 3) und ein Plan, bei dem jeder Weg nur geraten wäre.

## Agenten (feste Modelle)

| Agent | Modell | Aufgabe |
|---|---|---|
| `konzept` | Fable | Analyse und Empfehlung |
| `pruefer` | Opus | Spec validieren, Review, Nachprüfung |
| `umsetzer` | Sonnet | eine Task auf zugewiesenen Dateien |

Beim Agent-Aufruf immer `subagent_type` auf einen dieser drei setzen. Ein anderes Modell ist nur erlaubt, wenn der Nutzer es ausdrücklich verlangt.

## Ablauf

1. **Branch und Change-ID:** `node scripts/new-change.mjs feature "<Thema>" --write` ausführen. Es liest `.batch`, erzeugt die Change-ID und legt das Ledger `.superpowers/sdd/{batch}/{id}-{thema}/progress.md` an. Danach den ausgegebenen Branch `claude/{batch}/feature/{id}-{thema}` vom aktuellen `staging` anlegen (siehe `CONTRIBUTING.md`).
2. **Konzept** (`konzept`): Recherche und Empfehlung nach `.superpowers/sdd/{batch}/{id}-{thema}/research.md`.
3. **Spec und Plan** (du):
   - Lege den Umfang fest (erste Stufe gegenüber Extras) und schreibe `docs/superpowers/specs/{batch}/{id}-{thema}-design.md`.
   - Die Spec hat einen Abschnitt „Kompatibilität“: welche Verträge aus `docs/compatibility.md` sie berührt, wie Altes weiter gelesen wird, welches `/v1/info`-Flag neu ist und ob es ein Bruch ist. Ein Bruch hält die Pipeline an, bis der Nutzer zustimmt.
   - Ist das Feature größer, kommt `docs/superpowers/plans/{batch}/{id}-{thema}.md` mit Wellen dazu.
   - Commit: `docs(<scope>): design …`.
4. **Validierung** (`pruefer`): erzeugt `…-validation.md` mit Vertrag, Blockern, Korrekturen und Wellen. Übernimm sie bindend und committe sie.
5. **Umsetzung** (`umsetzer`, so viele parallel wie möglich):
   - Je Welle getrennte Dateien. Jeder Auftrag nennt die Spec-Pflichtpunkte, die eigenen Dateien, „kein Commit“ und eine Report-Datei.
   - **Prüfung nach jeder Welle:** `npm run typecheck` und `npx vitest run` müssen grün sein. Danach committest du pro Task.
   - Bedenken der Umsetzer kommen als Minor ins Ledger.
6. **Doku:** Abschnitt in `docs/handbuch.md` und `docs/manual.md`, CHANGELOG-Eintrag in `CHANGELOG.md` und `CHANGELOG.en.md` (ein Bruch als erster Punkt `**Bruch:**` / `**Breaking:**`, siehe `docs/compatibility.md` Abschnitt 4) und Version (`npm run version:minor`) im selben Task, sonst bricht `version.test.ts`. Bei einer neuen Minor-Version auch den Abschnitt `## New in x.y` in `README.md` (prüft `version.test.ts`). Die README bleibt ein englischer Kurzüberblick: bei neuen oder sichtbar geänderten Features die Feature-Liste in `README.md` (ein Punkt je Feature) von Hand anpassen, nie generieren. Zeigt ein README-Bild die geänderte Fläche (SFTP, Container, Kubernetes, Einstellungen, Assistent), die Bilder mit `node .claude/skills/run-app/screens.mjs --readme` neu erzeugen, jedes ansehen und mitcommitten. Die drei älteren Bilder (Terminals, Fehlerkarte, Hinweis) entstehen von Hand per `/ss?…&crop=status` (Skill `run-app`).
7. **Review** (`pruefer`) des ganzen Branches.
8. **Fix-Welle** (`umsetzer`, ein Agent oder zwei auf getrennten Dateien). Danach eine **Nachprüfung** (`pruefer`). Es gibt keine zweite Fix-Welle, Restbefunde gehen an den Nutzer.
9. **Abschluss:**
   - Push, dann ein PR auf GitHub (`gh pr create`) **direkt gegen `staging`**, nie gestapelt auf einen offenen Feature-Branch. Der Body beginnt mit `Change-ID: <uuid>`, `Batch: <batch>` und `Kompatibilität: keine Auswirkung | additiv – … | Bruch – …`. Baut die Änderung auf einem noch offenen PR auf, nennt der Body die Merge-Reihenfolge. Der PR startet als Entwurf; die CI baut die Portable-exe, der Nutzer testet sie, und erst nach seinem „passt“ wird der PR auf bereit gesetzt.
   - `main` ist geschützt und bekommt nur PRs aus `staging`. Nie auf `main` pushen und nie nach `main` mergen: Das macht der Nutzer von Hand, und sein Merge löst das Release aus, sobald die Version in `package.json` noch keinen Tag hat.
   - Zum Schluss eine Zusammenfassung für den Nutzer mit allen Rulings und den offenen Punkten für den manuellen Test.

## Regeln aus Erfahrung

- **Keine Worktrees mit `node_modules`-Junction.** `git worktree remove` löscht dabei das Ziel. Arbeite stattdessen im Hauptbaum, nacheinander je Branch.
- **Agenten löschen nichts außerhalb ihrer Task,** auch keine unversionierten Dateien.
- **Nichts Veränderndes gegen den echten Cluster,** auch nicht zum Testen. Verändernde Aktionen werden in der Abnahme nur bis zum Dialog geprüft.
- **Commit-Format** nach `~/.claude/CLAUDE.md` (`type(scope): summary`, What/Why, Bullets), ohne Co-Authored-By-Zeile.
