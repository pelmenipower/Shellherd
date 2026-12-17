# Review: Workspaces übersichtlich machen (0.43.0)

Geprüft: `git diff origin/staging HEAD` auf `claude/feature/workspace-rework` (HEAD `9c534a0`, 34 Dateien). Maßstab: Spec `2026-12-17-workspace-rework-design.md`, bindend `2026-12-17-workspace-rework-validation.md` (B1–B4, Vertrag 3.x, Ü1–Ü15, K1–K21, RV1–RV9), `CLAUDE.md`, `docs/design-system.md`, Ledger `.superpowers/sdd/2026-12-17-workspace-rework/progress.md`.
Eigene Läufe: `npm run typecheck` grün. `npx vitest run` für die 7 betroffenen Dateien (WorkspaceControls, WorkspaceManageDialog, WelcomePage, workspace-state, workspace-names, i18n-catalog, design-tokens): 150/150 grün. Gesamtlauf (4623) und run-app laut Auftraggeber grün. Alle sechs Screenshots angesehen.

**Urteil: ready after fixes.** 0 Critical, 2 Important, 5 Minor.

---

## 1. Sicherheit (bestanden)

- **Exec nur per Klick:** Kein Pfad öffnet ohne Klick einen Workspace. Ü1, Ü12 und Ü15 bleiben `null` (`openFresh` unverändert). Das Kürzel Strg+Umschalt+S (`App.tsx:327-335`) ruft nur `saveActiveWorkspace` oder erhöht `workspaceNameRequest`. Es öffnet nie etwas und greift nicht bei offenem Modal, Fokus in Eingabefeldern, gesperrtem Vault oder `busy`. „Zuletzt benutzt“ öffnet erst beim Klick und läuft dabei durch `requestOpenWorkspace` mit Schutzdialog.
- **Gesperrt:** `request…`, `apply…`, `save…`, `rename`, `duplicate` und `delete` prüfen `lockedRef.current`. `afterLock` verwirft offene Workspace-Dialoge (`App.tsx:824`). `persistVault` bekommt im gesperrten Zustand `null`, und die Epoch-Prüfung in `persistVaultWith` verwirft Ergebnisse über ein Sperren hinweg. „Speichern und wechseln“ unter Auto-Lock speichert also nicht und wechselt nicht.
- **Main, IPC, kubeconfig:** Es gibt keine Änderung unter `src/main/**`, `preload`, `src/shared/vault/types.ts`, `schema.ts` und `mutations.ts`, und keinen neuen IPC-Kanal. Die kubeconfig ist nicht berührt.
- **Secrets und localStorage:** `useRecentWorkspaces` speichert unter `shellherd.recentWorkspaces.<vaultId>` nur ein JSON-Array von IDs. Lesen und Schreiben filtern beide über `/^[A-Za-z0-9_-]{1,64}$/` (`workspace-state.ts:49-93`). Namen, Layouts und Verbindungs-IDs landen nicht im Profil. Schlüssel mit unsicherer `vaultId` werden nie geschrieben. Der Hook gibt IDs eines anderen Vaults auch im Render vor dem Effekt nicht heraus (`useRecentWorkspaces.ts:25`). **RV8 und der Datenschutzblock in 3.3 sind erfüllt.**
- **run-app:** Der Duplikat-Seed (`window.desktopApi.unlockVault`/`saveCurrentVault`) läuft nur im synthetischen Demo-Profil, so wie RV9 es vorsieht.

## 2. Datenverlust-Pfade (geprüft)

| Pfad | Ergebnis |
|---|---|
| Wechsel, dirty | Dialog mit drei Knöpfen (Screenshot `workspace-switch.png`). „Speichern und wechseln“ löst das Ziel vor dem Speichern auf und wechselt nur, wenn `saveActiveWorkspace()` `true` liefert (`App.tsx:792-801`). B3 ist behoben, denn `applyOpenWorkspace` prüft weder `busy` noch den Vault aus der Closure. |
| Wechsel auf den aktiven Workspace, dirty | „Speichern und wechseln“ speichert nur und lädt nicht neu (`App.tsx:800`). Das ist die bewusste Abweichung aus dem Ledger. **ACCEPTED:** Nach dem Speichern ist der gespeicherte Stand gleich dem aktuellen, ein Neuladen würde nur Sitzungen neu starten. „Ohne Speichern wechseln“ lädt weiter neu (RV4). |
| Schließen | Dieselbe Dreiteilung. `applyCloseWorkspace` öffnet den Willkommens-Tab (Ü6, Screenshot `welcome-workspaces.png`). |
| Sperren | Workspace-Dialoge werden verworfen, `activeWorkspaceId` bleibt. Nach dem Entsperren zeigt der Kopf `ws-dev` (`workspace-unlocked.png`, K21). |
| Entsperren, aktiver Workspace gelöscht | `dropMissingWorkspace(vault, result.vault)` setzt `null` und meldet `workspaceGone` mit dem Namen aus dem redigierten Vault (Ü11, K14). |
| Sync-Übernahme | Wie Ü11 (`App.tsx:871`). Ist der aktive Workspace umbenannt, folgt der Kopf, weil er den Namen aus `vault.workspaces` ableitet. Einen Restfall beschreibt M3. |
| Speichern, aktiver Workspace dazwischen gelöscht | Es wird nicht neu angelegt, `setActiveWorkspaceId(null)` (K13, `App.tsx:691`). |
| Überschreiben | `storeWorkspace(target, target.id, target.name)`: Name, Position (`upsertWorkspace` am Platz) und `comment` (über `rest`) bleiben (Ü4, K7). Bei mehreren Treffern gibt es kein Angebot, nur den Hinweis `ambiguous` (K8). |
| Löschen des aktiven Workspace | `null`, die Tabs bleiben offen, `forget(id)` (Ü9). |
| Ü14 (alle Tabs zu) | `isWorkspaceDirty` verlangt `savableTabCount > 0`, „Speichern“ ist dann gesperrt, und der gespeicherte Stand bleibt unberührt. |

**Namensprüfung:** `checkWorkspaceName` normalisiert (NFC, Leerraum), faltet über `foldCase`, zählt Codepoints und prüft in der Reihenfolge `required`, `tooLong`, `exists`. Die App prüft beim Anlegen und Umbenennen noch einmal maßgeblich (`App.tsx:707`, `App.tsx:716`). Ein unverändertes Umbenennen endet ohne Aufruf (`WorkspaceManageDialog.tsx:46`). „Speichern“ prüft den Namen nie, Legacy-Namen bleiben also erhalten. Screenshot `workspace-name-exists.png` zeigt Fehler und Angebot „„ws-dev“ überschreiben“ wie verlangt.

**Sync-Kompatibilität R1:** Das Array `workspaces` ändern nur `upsertWorkspace` (am Platz ersetzen oder anhängen) und `removeWorkspace`. Sortiert wird ausschließlich in Kopien (`sortWorkspaces` mit `[...workspaces].sort`). Neue Objekte haben nur `id`, `name`, `comment?`, `layout`, `views?` und `windows?`, eine Kopie nie `windows` (`App.tsx:723`). Es gibt keine neuen Felder. **Bestanden.**

---

## 3. Befunde

### Critical

Keine.

### Important

**I1: Das Workspace-Menü ist uneinheitlich angeordnet und bricht um (Screenshot `workspace-none.png`).**
- **Ort:** `src/renderer/src/components/navigation-ui.css:44`, `:49`, `:51`. Struktur in `WorkspaceControls.tsx:183-189`.
- **Fehlerszenario:**
  1. Die Einträge unter „Wechseln zu“ liegen in `div[role="group"]`, und das ist ein normaler Block, kein Grid. Ein `<button>` streckt sich im Blockfluss nicht, er wird so breit wie sein Inhalt. Darum steht „1 Ansicht · 1 Tab“ in jeder Zeile an anderer Stelle, und Hover-Fläche und Klickziel enden mitten in der Zeile (bei „dev“ bei etwa 437 px statt am Menürand).
  2. Die Breite eines Eintrags ist die Summe aus Name, `gap: var(--space-16)`, Badge, `gap` und Zusammenfassung. Bei „WS-LEGACY“ (Großbuchstaben) übersteigt diese Summe die verfügbaren etwa 246 px (290 − 2 × 12 Padding − 2 × 10). Durch `flex-wrap: wrap` (`:49`) rutscht die Zusammenfassung in eine eigene Zeile, und `margin-left: auto` (`:51`) schiebt sie nach rechts.
  3. „Als neuen Workspace speichern …“ (gesperrt) setzt Beschriftung und Grund „Öffne zuerst Verbindungen.“ mit `justify-content: space-between` nebeneinander (`:44`). Zusammen sind beide etwa 340 px breit, also brechen beide Spalten je zweizeilig um.
  4. Genau das soll das Feature beheben („Unübersichtlich“), deshalb ist der Befund Important.
- **Fix (nur CSS mit Tokens, in `navigation-ui.css`):**
  - Zeile 49 (`.workspace-menu-entry { flex-wrap: wrap; justify-content: flex-start; }`) und Zeile 51 (`.workspace-menu-entry small { margin-left: auto; }`) **ersatzlos streichen**.
  - In Zeile 44 an `.workspace-menu-list [role="menuitem"]` zusätzlich `width: 100%;` anhängen.
  - Direkt nach Zeile 46 einfügen:
    ```css
    /* Switch entries live in a group: stretch them like the top-level commands. */
    .workspace-menu-list [role="group"] { display: grid; gap: 1px; }
    /* Commands: label left, shortcut right, each on one line. */
    .workspace-menu-list [role="menuitem"] > span, .workspace-menu-list [role="menuitem"] > small { white-space: nowrap; }
    /* A blocked command shows its reason below the label, not as a second column. */
    .workspace-menu-list [role="menuitem"]:disabled:has(small) { flex-direction: column; align-items: flex-start; justify-content: center; gap: var(--space-2); }
    .workspace-menu-list [role="menuitem"]:disabled > small { white-space: normal; }
    /* Switch entries: name and badge on the first line, summary below (same as the welcome page and the manage dialog). */
    .workspace-menu-entry { display: grid; grid-template-columns: minmax(0, max-content) auto; justify-content: start; align-items: center; column-gap: var(--space-8); row-gap: var(--space-2); padding-block: var(--space-6); }
    .workspace-menu-entry > small { grid-column: 1 / -1; }
    ```
  - **Entscheidung:** Die Zusammenfassung steht unter dem Namen, nicht in einer rechten Spalte. Gründe: Willkommensseite und Verwaltungsdialog machen es genauso (`strong` über `small`), lange Zusammenfassungen wie „2 Ansichten · 12 Tabs · 1 Fenster“ passen in 290 px nicht neben Name und Badge, und linksbündig steht jede Zeile an derselben Stelle. Der Name kürzt mit Ellipse (`.workspace-menu-entry-name`, `:50`, bleibt). Das Badge „doppelt“ steht direkt hinter dem Namen.
  - Die Menübreite `290px` (`:40`) bleibt.
  - TSX und DOM-Vertrag 3.6 bleiben unverändert, die Tests (statisches Markup) sind nicht betroffen.
- **Abnahme:** Im run-app-Block `workspaces` stehen im Screenshot `workspace-none.png` alle Einträge in voller Menübreite mit Hover bis zum Rand. Jede Zusammenfassung steht in der zweiten Zeile linksbündig, „WS-LEGACY“ mit Badge in einer Zeile. „Als neuen Workspace speichern …“ steht einzeilig, darunter „Öffne zuerst Verbindungen.“.

**I2: Nach einer Menüaktion geht der Tastaturfokus verloren.**
- **Ort:** `src/renderer/src/components/WorkspaceControls.tsx:144` (`run` ruft `closeMenu(false)` auf) und `:171` (Abbrechen im Formular).
- **Fehlerszenario:**
  1. Per Tastatur öffnet man das Menü und wählt „Workspaces verwalten …“. `closeMenu(false)` schließt das `<details>`, der fokussierte Eintrag wird unsichtbar, und danach speichert `openWorkspaceManager` (`App.tsx:803-806`) als Rückkehrziel `document.activeElement`, also den versteckten Menüeintrag oder `body`. Nach „Schließen“ fokussiert `closeDialogs` ein Element, das nicht fokussierbar ist, und der Fokus landet auf `body`.
  2. Dasselbe gilt für „Wechseln zu“ und „Workspace schließen“ ohne Dialog sowie für die Rückkehr aus einem `ConfirmDialog`.
  3. Abbrechen im Namensformular entfernt den fokussierten Knopf, und der Fokus fällt auf `body`.
  4. Die Tastaturbedienung des Menüs (3.6, „Tastatur und Fokus“) ist damit nach jeder Aktion abgerissen.
- **Fix:**
  - `:144` ändern in `const run = (action: () => void) => () => { closeMenu(); action(); };`. Damit hat der Summary den Fokus, bevor die Aktion läuft. Dialoge übernehmen den Fokus selbst und geben ihn an den Summary zurück.
  - Der Effekt `:69` wird zu
    ```ts
    useEffect(() => {
      if (mode === 'form') { nameRef.current?.focus(); nameRef.current?.select(); }
      else if (menuRef.current?.open) items()[0]?.focus();
    }, [mode]);
    ```
    So landet der Fokus nach Abbrechen im Formular auf dem ersten aktiven Eintrag. `closeMenu` schließt das Menü vor `setMode('list')` und löst diesen Zweig darum nicht aus.
  - **Test (`WorkspaceControls.test.ts`):** Eine Quelltext-Prüfung, dass `run` `closeMenu()` ohne `false` aufruft, genügt nicht. Stattdessen deckt run-app das ab (siehe Abnahme).
- **Abnahme (run-app, Block `workspaces`):** Nach „Workspaces verwalten …“ und Escape oder „Schließen“ gilt `document.activeElement.matches('summary.workspace-save') === true`.

### Minor

**M1: Der Verwaltungsdialog ordnet Zeilen unterschiedlich an (Screenshot `workspace-manage.png`).**
- **Ort:** `navigation-ui.css:72-73`.
- **Szenario:** `li` ist ein umbrechendes Flex mit `.workspace-manage-main { flex: 1; min-width: 160px }`. Zeilen mit Badge brechen die Knöpfe in eine zweite Zeile um, Zeilen ohne Badge („ws-dev Kopie“) behalten sie rechts daneben. Die Liste wirkt dadurch unruhig.
- **Fix:**
  - Zeile 72 ersetzen durch `.workspace-manage-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-8); align-items: start; padding: var(--space-8) var(--space-10); border: 1px solid var(--color-border); border-radius: var(--radius-md); }`.
  - Zeile 73 ersetzen durch `.workspace-manage-main { display: grid; gap: var(--space-2); min-width: 0; }`.
  - Neu: `.workspace-manage-actions { grid-column: 1 / -1; flex-wrap: wrap; }`. Die bestehende Regel für `.workspace-manage-badges, .workspace-manage-actions` (`:76`) bleibt.
  - Damit stehen in jeder Zeile Name und Zusammenfassung links, die Badges rechts und die Knöpfe immer in der zweiten Zeile.

**M2: Im Schutzdialog mit drei Knöpfen steht „Speichern und wechseln“ allein in einer zweiten Reihe (Screenshot `workspace-switch.png`).**
- **Ort:** `src/renderer/src/components/editor-ui.css:34` (`.compact-confirm` mit `width: min(420px, …)`).
- **Szenario:** Die drei Knöpfe brauchen zusammen etwa 480–490 px, im Dialog sind 380 px frei. Der Primärknopf rutscht dadurch allein nach unten rechts. Er funktioniert, steht aber unruhig.
- **Fix:**
  - Neuer Token in `tokens.css` (Block der Breiten, nach `--width-search-status`): `/* Confirm dialog with a third (alternate) button: all three stay on one row */ --width-confirm-wide: 560px;`
  - In `editor-ui.css` nach Zeile 34: `.confirm-dialog.compact-confirm:has(.form-actions > :nth-child(3)) { width: min(var(--width-confirm-wide), calc(100vw - 2 * var(--space-16))); }`
  - In der Token-Tabelle von `docs/design-system.md` (neben `--width-search-status`) die Zeile ergänzen: `| `--width-confirm-wide` | `560px` (Bestätigungsdialog mit drittem Knopf, alle Knöpfe in einer Reihe; kein Farbwert, deshalb nicht im hellen Block) |`.
  - `ConfirmDialog.tsx` bleibt unverändert (K10). `alternateLabel` nutzen bisher nur die Workspace-Dialoge, andere Dialoge sind also nicht betroffen.

**M3: Eine Sync-Übernahme bei offenem Wechseldialog lässt einen leeren Titel stehen.**
- **Ort:** `App.tsx:1119` (`openTarget`) und `adoptVault` (`App.tsx:871`).
- **Szenario:** Der Dialog „Zu „X“ wechseln?“ ist offen, und ein Sync löscht X auf einem anderen Gerät. Der Titel wird dann zu „Zu „“ wechseln?“. Beide Bestätigungswege tun still nichts (`applyOpenWorkspace(undefined)`), „Speichern und wechseln“ speichert allerdings vorher noch.
- **Fix:** In `adoptVault` direkt nach `dropMissingWorkspace(vault, info.vault);` einfügen: `setPendingSshAction(current => current?.type === 'openWorkspace' && !info.vault.workspaces.some(item => item.id === current.workspaceId) ? null : current);`. Eine Meldung ist nicht nötig, die Liste im Menü zeigt den Stand.

**M4: Gesperrte Menüeinträge nennen ihren Grund nicht für Screenreader.**
- **Ort:** `WorkspaceControls.tsx:145-146`, `:32`.
- **Szenario:** Einträge mit `disabled` sind nicht fokussierbar und werden bei den Pfeiltasten übersprungen. Den Grund „Öffne zuerst Verbindungen.“ sieht man, aber der Screenreader liest ihn nie vor. Der Kopf (`role="presentation"` innerhalb von `role="menu"`) wird beim Navigieren ebenfalls nicht angesagt.
- **Bewertung:** Das ist vertragskonform (3.6: `disabled` wie `ContextMenu`). **Nicht in der Fix-Welle.** Folgearbeit für alle Menüs gemeinsam: `aria-disabled="true"` statt `disabled`, mit fokussierbaren, aber wirkungslosen Einträgen.

**M5: Unbenannte Anordnungen sind nicht geschützt, wenn die Sitzungsrückfrage aus ist.**
- **Ort:** `App.tsx:740-747`, `:765-772`.
- **Szenario:** Bei „Kein Workspace“ mit offenen Tabs und `confirmBeforeClosingSession = false` ersetzt ein Klick auf „Wechseln zu …“ oder auf „Workspace schließen“ die Anordnung ohne Rückfrage.
- **Bewertung:** Das ist vertragskonform (3.1/K4/K9: „geändert“ gibt es nur mit aktivem Workspace). Das Verhalten bestand schon vor dem Umbau. **ACCEPTED** für 0.43, in der nächsten Stufe als „ungespeicherte Anordnung“ prüfen.

---

## 4. Abdeckung der Spec

| Abnahme | Stand |
|---|---|
| 1 Kopf „Kein Workspace“, Name, „geändert“ | erfüllt (`workspace-none.png`, `workspace-switch.png`) |
| 2 Speichern, Kollision „DEV“/„dev“ mit Überschreiben | erfüllt (`workspace-name-exists.png`) |
| 3 Wechsel mit drei Knöpfen | erfüllt. Die Anordnung der Knöpfe behebt M2 |
| 4 Verwalten mit Umbenennen, Duplizieren, Löschen und Duplikat-Markierung | erfüllt (`workspace-manage.png`). Die Zeilenanordnung behebt M1 |
| 5 „Zuletzt benutzt“ ohne automatisches Öffnen | erfüllt (`welcome-workspaces.png`, K1) |
| 6 Typecheck, vitest, run-app, 0 CSP | erfüllt laut Lauf |
| Vertrag 3.2, 3.3, 3.5, 3.7, 3.8 | erfüllt |
| Vertrag 3.4 | erfüllt. Die Abweichung zum aktiven Workspace ist ACCEPTED (siehe Abschnitt 2) |
| Vertrag 3.6 | Struktur, Rollen und Pfeil/Pos1/Ende/Escape/Tab sind erfüllt. Den Fokus nach Aktionen behebt I2 |
| K18 und Doku (`design-system.md`, Handbuch, Manual, CHANGELOG, Version 0.43.0) | erfüllt |

---

## 5. Fix-Welle (eine Welle, 2 Umsetzer parallel, exklusive Dateien)

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| **F1 Menü und Verwalten** | `src/renderer/src/components/navigation-ui.css`, `src/renderer/src/components/WorkspaceControls.tsx` | I1 (CSS wörtlich wie oben), I2 (`run` und Effekt), M1 (CSS wie oben) |
| **F2 Dialogbreite und Sync-Rest** | `src/renderer/src/tokens.css`, `src/renderer/src/components/editor-ui.css`, `docs/design-system.md`, `src/renderer/src/App.tsx` | M2 (Token, Regel, Doku-Zeile), M3 (eine Zeile in `adoptVault`) |

- Kein Task fasst Locale-Dateien an, es gibt keine neuen Texte.
- Danach: `npm run typecheck` und `npx vitest run` grün, `design-tokens.test.ts` eingeschlossen. Erneut laufen der run-app-Block `workspaces` (Screenshots `workspace-none.png`, `workspace-switch.png`, `workspace-manage.png` neu ansehen), dazu die Fokusprüfung aus I2 im Block `workspaces` (`.claude/skills/run-app/screens.mjs`; macht der Orchestrator nach der Welle, nicht F1/F2), sowie die Blöcke `views` und `settings`, weil sie `.compact-confirm` und das Menü berühren. 0 CSP.
- M4 und M5 bleiben offen (ACCEPTED) und kommen als Ruling ins Ledger.

---

## Nachprüfung

Geprüft: Fix-Commit `313d5b2` (`git show HEAD`, 6 Dateien, +24/−7). Neu angesehen: `workspace-none.png`, `workspace-switch.png`, `workspace-manage.png` (Lauf 10:13–10:14). Typecheck, vitest (4623) und run-app `workspaces` laut Orchestrator grün, 0 CSP. Sicherheit: Der Diff berührt weder `src/main/**`, `preload` noch IPC, Vault-Schema oder kubeconfig. Es gibt keine neuen Texte und keine Exec-Pfade.

**Urteil: ready.** 6 ADDRESSED (I2, M1, M2, M3, dazu M4 und M5 wie vorgesehen ACCEPTED), 1 teilweise (I1), 1 NEW ISSUE (Minor), 0 Critical, 0 Important.

| Befund | Status | Beleg |
|---|---|---|
| I1 Menü-Anordnung | **teilweise ADDRESSED** | `navigation-ui.css:44` `width: 100%`, `:48` Gruppe als Grid, `:50-53` nowrap und gesperrter Eintrag zweizeilig. Die alten Regeln `flex-wrap` und `margin-left: auto` sind gestrichen. Screenshot: Alle Einträge haben volle Breite, „WS-LEGACY“ bricht nicht mehr um, „Als neuen Workspace speichern …“ steht einzeilig mit dem Grund darunter. Die Grid-Regel `:55-56` greift aber nicht, siehe N1. Darum steht die Zusammenfassung rechts in derselben Zeile statt darunter, und das Ruling aus I1 ist nicht umgesetzt. Ein Umbruch tritt nicht mehr auf, deshalb nur Minor. |
| I2 Fokus nach Menüaktion | **ADDRESSED** (Code) | `WorkspaceControls.tsx:147` `run` ruft `closeMenu()` auf, der Summary hat also vor `onManage`/`onOpen`/`onClose` den Fokus, und `openWorkspaceManager` merkt sich ihn als Rückkehrziel. Effekt `:69-72`: Abbrechen im Formular fokussiert den ersten aktiven Eintrag (`ITEMS` schließt `:disabled` aus, `:32`). `closeMenu` setzt `open = false` vor `setMode('list')`, der neue Zweig läuft dort also nicht. **Lücke:** Die Abnahmeprüfung aus I2 (`summary.workspace-save` fokussiert nach „Verwalten“ und „Schließen“) fehlt in `.claude/skills/run-app/screens.mjs`. `closeManage` (`:2476-2479`) prüft den Fokus nicht, und HEAD ändert `screens.mjs` nicht. Der grüne run-app-Lauf belegt I2 deshalb nicht. Nachtrag empfohlen: in `closeManage` nach dem `waitFor` die Zeile `if (!await evaluate(\`document.activeElement?.matches('summary.workspace-save')\`)) fail('Verwalten schließen', 'Fokus auf dem Umschalter', 'woanders');`. |
| M1 Verwaltungszeilen | **ADDRESSED** | `navigation-ui.css:80-82` wörtlich wie verlangt. Screenshot: Name und Zusammenfassung links, Badge rechts, die Knöpfe stehen in jeder Zeile in Zeile 2, auch bei „ws-dev Kopie“ ohne Badge. |
| M2 Dialog mit drei Knöpfen | **ADDRESSED** | Token `tokens.css:84-85`, Regel `editor-ui.css:35`, Doku-Zeile in `design-system.md:195`. Screenshot: Alle drei Knöpfe stehen in einer Reihe. |
| M3 Sync bei offenem Wechseldialog | **ADDRESSED** | `App.tsx:872` direkt nach `dropMissingWorkspace`, wörtlich wie verlangt. `closeWorkspace` ist zu Recht nicht betroffen. |
| M4 Screenreader bei gesperrten Einträgen | ACCEPTED | Wie im Review vorgesehen eine Folgearbeit. |
| M5 Unbenannte Anordnung ohne Rückfrage | ACCEPTED | Wie im Review vorgesehen. |

### Neue Befunde (nur im Fix-Diff)

**N1 (Minor): Die Grid-Regel für Wechsel-Einträge ist wirkungslos (Spezifität).**
- **Ort:** `src/renderer/src/components/navigation-ui.css:55-56` gegen `:44`.
- **Szenario:** `.workspace-menu-entry` hat die Spezifität (0,1,0), `.workspace-menu-list [role="menuitem"]` hat (0,2,0) und setzt `display: flex; justify-content: space-between; padding: …`. Darum gewinnen Flex und Padding, und `display: grid`, `grid-template-columns`, `padding-block` und `grid-column` bleiben tote Regeln. Folge im Screenshot `workspace-none.png`: Das Badge „doppelt“ steht je nach Namenslänge an anderer Stelle (`space-between` verteilt drei Kinder), die Zusammenfassung rechtsbündig in Zeile 1. Abnahme I1 („Zusammenfassung in der zweiten Zeile linksbündig, Badge direkt hinter dem Namen“) ist damit nicht erfüllt. Den Fehler enthielt bereits der wörtliche Fix im Review, der Umsetzer hat ihn korrekt übernommen.
- **Fix:** In `:55` und `:56` den Selektor auf `.workspace-menu-list .workspace-menu-entry` (bzw. `.workspace-menu-list .workspace-menu-entry > small`) anheben. Beide Regeln stehen nach `:44`, gewinnen also bei gleicher Spezifität (0,2,0). Danach `workspace-none.png` erneut prüfen. Es ist eine reine CSS-Änderung ohne Auswirkung auf Tests.
- **Einordnung:** Nicht blockierend. Das Menü bricht nicht mehr um, hat volle Breite und ist bedienbar. Der Fix kann mit dem Nachtrag zu I2 in einem kleinen Folge-Commit kommen.

---

## Review Nachtrag 1

Geprüft: `git diff b9ab138 HEAD` (32 Dateien, +1172/−48) gegen `2026-12-17-workspace-rework-followup.md` und den bindenden Anhang `…-followup-validation.md` (B1–B5, Vertrag 3.1–3.8, Abschnitte 6–8), `CLAUDE.md`, `docs/design-system.md`. Laut Orchestrator: Typecheck grün, vitest 4665 grün, run-app `workspaces`, `welcome`, `recent`, `lock`, `folder-appearance`, `editor-tabs`, `tree-actions` grün, 0 CSP. Angesehen habe ich `workspace-color.png`, `workspace-manage.png`, `welcome-workspaces.png`, `workspace-unlocked.png`, dazu zum Vergleich `workspace-none.png` und `workspace-switch.png`.

**Urteil: ready after corrections.** 0 Critical, 1 Important, 3 Minor. Die T5-Auffälligkeit (Fokus nach „Verwalten“) ist kein App-Fehler (siehe unten).

### Sicherheit (bestanden)

- **Main:** Die einzige Änderung im Main ist der reine Merge in `vault-merge.ts:92-93`, `:338-347`. Er hat weder IPC noch Dateizugriffe oder Secrets. `vault-sync.ts`, `preload`, die IPC-Kanäle und die kubeconfig sind unberührt.
- **Exec nur per Klick:** Die Verbindungsnamen in `ul.workspace-manage-connections` sind reiner Text, ohne Handler und ohne `title`. „+ N weitere“ klappt nur auf. Der Farbwähler persistiert nur den Vault (`App.tsx:721-729`, mit Wächter für `lockedRef` und `busy`).
- **Sync-Freitext:** `color` wirkt nur nach `isHexColor` und nur als React-Style-Objekt `{ color }` (`WorkspaceDot.tsx:6-7`). Workspace-IDs kommen nicht in DOM-IDs (`${id}-c${index}`, `${id}-conn-${index}`). Das belegt der Test „uses distinct colour ids without the workspace id“.
- **Nur lesen, Secrets, localStorage:** keine Änderung. Die Farbe steht nur im verschlüsselten Vault.

### Geprüfte Schwerpunkte (bestanden)

- **Feldweiser Merge nur für `color` (B1, 3.2):**
  - `vault-merge.ts:338-347` entspricht dem Vertrag wörtlich. Hinzufügen und Löschen laufen weiter über `pick` am ganzen Objekt. Löschen hier und Farbe dort ergibt `{ scope: 'workspace', id }` (Test vorhanden).
  - Der Kern ohne `color` bleibt atomar. Der bestehende Test „handles workspace units atomically …“ ist unverändert und grün.
  - `pick` liefert Kopien (`:301-303`). Das Schreiben in `record` verändert also keine Eingabe.
  - Kein Datenverlust:
    - Eine Seite entfernt die Farbe → der Schlüssel fehlt (Test).
    - Beide setzen verschiedene Farben → Konflikt `field: 'color'`, `portable` ist `null` (Test).
    - Unbekannte Felder lehnt weiterhin `checkedVault` (`:139-146`) ab.
  - `vault-sync.ts:425` ist unverändert. Ein Farbkonflikt lässt sich deshalb wie vorgesehen nicht per „Lokal behalten“ lösen.
- **Speichern nur beim Schließen des Farbwählers (B4, 3.4):**
  - `ColorField.tsx` hängt `onCommit` an das native `change` (`useEffect([])` mit Cleanup, `onCommitRef` je Render aktualisiert). React-`onChange` setzt nur den Entwurf.
  - Der Dialog (`WorkspaceManageDialog.tsx:89-96`) speichert ausschließlich in `commitColor`. Bei gleichem Wert oder gesperrtem Dialog verwirft er nur den Entwurf.
  - Der Zeilen-Key ist `workspace.id`. Der Listener bleibt also am selben Input, auch wenn sich der Index im `idPrefix` durch Umbenennen ändert.
  - `AppearanceFields` ist byte-gleich: Die Attributreihenfolge ist gleich, `isHexColor` hat dieselbe Regex wie vorher (`appearance.ts:10`). Die drei Bestands-Tests sind unverändert.
- **Verbindungsliste (3.3, 3.7):**
  - Reihenfolge: zuerst Views (oder Layout), dann Fenster. Im Split kommt `first` vor `second`.
  - Dedupe nach dem ersten Vorkommen, auch für fehlende IDs.
  - Sondertabs werden nur übersprungen, wenn sie keine Verbindung sind. Eine Ordner-ID ergibt `null`. `VaultNode` ist `FolderNode | ConnectionNode`, `collectNames` erfasst also nur Verbindungen.
  - Nach 6 Namen folgt „+ N weitere“. Der Knopf ist nie `disabled`, `aria-expanded` und `aria-controls` sind gesetzt. Bei 0 Einträgen gibt es keine Liste.
  - Die Pflicht-Tests aus 3.3 und 3.7 sind alle vorhanden. run-app 8d belegt Auf- und Zuklappen samt Fokus. `workspace-manage.png` zeigt die aufgeklappte Liste mit 9 Namen.
- **B2, B3, B5:**
  - Inline-Farbe steht nur in `WorkspaceDot.tsx`, mit Ausnahme-Eintrag in `design-system.md`.
  - Der Selektor lautet `.workspace-manage-list > li`. Der Busy-Test schneidet bis `</div></li>` und verlangt mindestens 5 Knöpfe.
  - `screens.mjs` nutzt `> li` und `input:not([type=color])` für das Umbenennen-Feld.
  - T3 hielt Dialog, App und Locales zusammen.
- **Anzeige (3.6):**
  - Umschalter: Punkt ohne Platzhalter. Menü: Punkt im Namens-Span (K3). Willkommensseite: Punkt bzw. `is-empty`, die Spezifität (0,2,1) schlägt die Badge-Regel.
  - Screenshots: `ws-dev Kopie` hat einen blauen Punkt, die Namen fluchten mit `ws-prod` und `dev`. Auf der Willkommensseite fluchten `ws-dev` und `ws-prod`. Der Punkt im Umschalter ist nach dem Entsperren noch da.
- **Doku (3.8):**
  - CHANGELOG de und en, Handbuch, Manual und design-system stehen wörtlich wie vorgegeben. Beide CHANGELOGs haben 8 Punkte (die Willkommensseite zeigt „Alle 8 Neuerungen“).
  - Der Sync-Hinweis ist inhaltlich korrekt. 0.42 lehnt das unbekannte Feld als „Unsupported or normalized sync fields“ ab, überspringt das Objekt, übernimmt nichts mehr und scheitert nach der Verdichtung an der Historie. Das gilt erst, wenn eine Farbe gesetzt ist.
  - „Speichern und Überschreiben behalten die Farbe des Ziels“ und „Als neuen … beginnt ohne Farbe“ decken sich mit `storeWorkspace` und `duplicateWorkspace` (Spread, Befund 1 des Anhangs).

### Klärung der T5-Auffälligkeit (Fokus nach dem Schließen von „Verwalten“)

**Kein App-Fehler, keine Änderung an `App.tsx` oder am Dialog.** Belege:
- `openWorkspaceManager` (`App.tsx:815-818`) merkt sich den Summary als Rückkehrziel. `run()` in `WorkspaceControls.tsx:147` schließt vorher das Menü und fokussiert den Summary.
- `closeDialogs` (`App.tsx:309-321`) gibt den Fokus absichtlich in `requestAnimationFrame` zurück (`:313`), also erst nachdem das modale `<dialog>` aus dem DOM entfernt ist. In der Zwischenzeit liegt der Fokus kurz auf `body`. Dieses Muster nutzen alle App-Dialoge, auch die Einstellungen.
- Die Rückgabe kommt damit frühestens einen Frame nach dem Unmount. Ist das Fenster im run-app-Lauf verdeckt oder im Hintergrund, drosselt Chromium `requestAnimationFrame`. Das ist der Electron-Standard `backgroundThrottling`, nur `media-window.ts:82` schaltet ihn ab. So entsteht die gelegentliche Verzögerung.
- Die frühere Direktprüfung direkt nach `!document.querySelector(DLG)` war deshalb ein Wettlauf im Prüfskript. Andere Blöcke warten ebenfalls per `waitFor` auf den Fokus (`screens.mjs:397`, `:1037`, `:1702`).
- Das `waitFor` mit 3 s in `closeManage` (`screens.mjs:2476-2481`) ist richtig und bleibt. Es bekommt nur einen Kommentar (M3).
- Der neue Code verursacht die Verzögerung nicht: `ColorField` und die Liste haben keine Fokuslogik beim Schließen, und ein noch laufender Commit fasst den Fokus nicht an.

### Important

**I1: Das Workspace-Menü läuft waagerecht über (Bildlaufleiste im Popover).**
- **Ort:** `src/renderer/src/components/navigation-ui.css:41` (`.workspace-menu-list { display: grid }`) und `:48` (`[role="group"] { display: grid }`), dazu `:40` (`width: 290px; overflow: auto`) und `WorkspaceControls.tsx:191`.
- **Szenario:**
  - In `workspace-color.png` und `workspace-none.png` steht unten im Menü eine waagerechte Bildlaufleiste. „1 Ansicht · 1 Tab“ und „Strg+Umschalt+S“ stoßen an den rechten Rand.
  - Die Grid-Spur ist `auto`, und Grid-Items haben `min-width: auto`. Die Spur wird darum so breit wie der Min-Content der breitesten Zeile. Bei „WS-LEGACY“ sind das Name, Badge „doppelt“, die nicht umbrechende Zusammenfassung und zwei Gaps, zusammen breiter als die 266 px Inhaltsbreite. `.workspace-menu-entry-name` (`:57`, `overflow: hidden; text-overflow: ellipsis`) kann deshalb nie kürzen.
  - Der neue Punkt bzw. Platzhalter (`--size-dot` + `--space-6`) macht jeden Eintrag 14 px breiter und verstärkt den Überlauf.
  - Ob die Leiste schon vor dem Nachtrag knapp auftrat, lässt sich ohne Altscreenshot nicht belegen. Jetzt erscheint sie in jedem Menü mit Duplikaten oder längeren Namen, auf einer Fläche, die man viele Male am Tag öffnet.
- **Fix (nur CSS, keine neuen Werte):**
  - An `:41` und `:48` jeweils `grid-template-columns: minmax(0, 1fr);` ergänzen. Die Spur darf dann schmaler als der Min-Content werden.
  - Die Einträge behalten `width: 100%`. Der Namens-Span (`min-width: 0`) kürzt mit „…“. Badge (`flex-shrink: 0`) und Zusammenfassung bleiben ganz.
- **Absicherung in run-app:** In „Punkt im Umschalter und Menü“ direkt vor `shot('workspace-color')` prüfen: `const m = document.querySelector('.workspace-menu-content'); m.scrollWidth <= m.clientWidth`. Sonst `fail('Schritt 8: Menü ohne waagerechten Überlauf', 'scrollWidth <= clientWidth', …)`.
- **Abnahme:** `workspace-color.png` und `workspace-none.png` ohne Leiste. Lange Namen enden mit Auslassungszeichen, die Zusammenfassungen sind vollständig sichtbar.

### Minor

**M1: Die run-app-Prüfung „Zurücksetzen“ belegt nur den Entwurf, nicht das Speichern.**
- **Ort:** `.claude/skills/run-app/screens.mjs:2817`.
- **Szenario:** „Standardfarbe“ ruft zuerst `onColor('')` auf. `.connection-color-value` zeigt also sofort „Standard“, auch wenn `onSetColor` noch läuft. Danach folgen `pause(300)` und `closeManage()`, möglicherweise mitten im Commit. Die Schlussprüfung „kein Punkt im Umschalter“ fängt einen gescheiterten Commit ab, ist aber zeitabhängig. Ein langsamer Commit ergibt sporadisch Rot mit unklarer Ursache.
- **Fix:** Wie in Schritt 8 zusätzlich warten, bis die Zeile keinen gesperrten Knopf mehr hat: `&& ![...${ROW('ws-dev')}.querySelectorAll('button')].some(b => b.disabled)`.

**M2: Pflicht-Test 3.2 Nr. 7 ist nur halb umgesetzt.**
- **Ort:** `src/main/sync-prototype/vault-merge.test.ts:175-178`.
- **Szenario:** Der Anhang verlangt, dass `portable(v)` **und** `validatePortableVault(...)` mit `/Unsupported/` scheitern. Geprüft wird nur `portable(v)`. Ändert sich der Lesepfad, sichert kein Test die Aussage im CHANGELOG ab.
- **Fix:** Im selben `it` zusätzlich die Prüfung über `validatePortableVault` ergänzen (Helfer wie im Test „rejects unknown fields …“). Nicht in der Fix-Welle: Folgearbeit oder mit der nächsten Merge-Änderung (ACCEPTED möglich).

**M3: Kommentar zur Fokus-Wartezeit fehlt.**
- **Ort:** `.claude/skills/run-app/screens.mjs:2479`.
- **Szenario:** Ohne Begründung sieht das `waitFor` mit 3 s aus, als würde es einen App-Fehler verdecken. Baut es später jemand auf die Direktprüfung zurück, wird der Lauf wieder sporadisch rot.
- **Fix:** Darüber einzeilig `// closeDialogs returns focus in requestAnimationFrame; rAF is throttled while the window is occluded.` ergänzen.

### Fix-Welle (eine Task)

| Task | Dateien (exklusiv) | Inhalt |
|---|---|---|
| **F1 Menübreite und run-app** | `src/renderer/src/components/navigation-ui.css`, `.claude/skills/run-app/screens.mjs` | I1 (zweimal `grid-template-columns: minmax(0, 1fr);` und die Überlaufprüfung vor `shot('workspace-color')`), M1, M3 |

- Keine Locale-Datei, kein neuer Text, kein neuer Token.
- M2 bleibt offen, weil dafür eine zweite Task auf `vault-merge.test.ts` nötig wäre, ohne dass sich Verhalten ändert.
- Danach `npm run typecheck` und `npx vitest run` grün, `design-tokens.test.ts` eingeschlossen. run-app `workspaces` erneut laufen lassen und `workspace-color.png`, `workspace-none.png` und `workspace-manage.png` ansehen. 0 CSP.

## Nachprüfung Nachtrag 1

Geprüft: `git show b3837a5` (2 Dateien, +8/−4), Screenshot `workspace-color.png`. `design-tokens.test.ts` habe ich selbst laufen lassen: 37/37 grün. Typecheck, vitest gesamt, run-app `workspaces` und 0 CSP stammen laut Orchestrator aus dem Lauf.

**Urteil: ready.** 3 ADDRESSED, 1 ACCEPTED, 1 NEW ISSUE (Minor, kein Blocker).

| Befund | Status | Beleg |
|---|---|---|
| I1 Waagerechter Überlauf | ADDRESSED | `navigation-ui.css:41` und `:48` haben jetzt `grid-template-columns: minmax(0, 1fr)`. Es gibt keinen neuen Wert und kein neues Token. `screens.mjs:2730-2731` prüft vor `shot('workspace-color')`, ob `scrollWidth <= clientWidth`, und schlägt fehl, wenn das Element fehlt. Im Screenshot ist die Leiste weg, die Zusammenfassungen und „Strg+Umschalt+S“ stehen vollständig mit Abstand zum Rand, lange Namen enden mit „…“. |
| M1 Zurücksetzen nur als Entwurf geprüft | ADDRESSED (mit Abweichung) | `screens.mjs:2820-2821` wartet zusätzlich darauf, dass die Zeile keine gesperrten Knöpfe mehr hat. Die Abweichung `button:not(.workspace-manage-color button)` ist richtig, weil „Standardfarbe“ bei Standardfarbe dauerhaft gesperrt ist und die Wartebedingung sonst nie wahr würde. Die Zeilenaktionen (`WorkspaceManageDialog.tsx:147-150`, `disabled={locked}`) zeigen das Ende des Commits weiterhin zuverlässig an. Chromium unterstützt komplexe Selektoren in `:not()`. Dasselbe Muster in Schritt 8 (`:2706`) ist konsistent und ändert die Aussage dort nicht. |
| M2 Test 3.2 Nr. 7 halb umgesetzt | ACCEPTED | Wie vorgesehen nicht Teil der Fix-Welle und als Folgearbeit offen. Das Verhalten ist unverändert. |
| M3 Kommentar zur Fokus-Wartezeit | ADDRESSED | `screens.mjs:2479` enthält den Kommentar wörtlich. |

### Neuer Befund aus dem Fix-Diff

**N1 (Minor): Die Kürzung trifft gerade die Namen, die das Badge „doppelt“ unterscheiden soll.**
- **Ort:** `navigation-ui.css:44` (`[role="menuitem"]`: `justify-content: space-between; gap: var(--space-16)`) zusammen mit `WorkspaceControls.tsx:197-201` (Name, Badge und Zusammenfassung sind drei Flex-Kinder). Ausgelöst wurde das durch den I1-Fix, der das Kürzen erst möglich macht. Die Ursache ist das bestehende Zeilenlayout.
- **Szenario:** Die 290 px Menübreite lassen nach Padding etwa 246 px pro Zeile. Abzüglich Zusammenfassung (ca. 92 px), Badge (ca. 54 px), zwei Gaps zu je 16 px und Punkt mit Abstand (14 px) bleiben für den Namen rund 55 px. Im Screenshot werden „ws-legacy“ und „WS-LEGACY“ deshalb zu „ws-leg…“ und „WS-LE…“. Das ist genau das Paar, das das Badge als Duplikat kennzeichnet, und man kann die beiden kaum noch auseinanderhalten. Die Einträge haben keinen `title`. Ohne Badge reicht der Platz („ws-legacy-viele“ ist vollständig). Außerdem fluchten die Badges nicht, weil `space-between` den Rest zwischen die drei Kinder verteilt. Das ist für sich vertretbar, aber zu aggressiv für einen Fall, den das Menü ausdrücklich unterscheiden will.
- **Bewertung:** Kein Blocker. Gegenüber vorher (waagerechter Bildlauf in jedem Menü mit Duplikaten) ist das klar besser, und der volle Name steht im Verwalten-Dialog.
- **Fix-Richtung (Folgearbeit, nur CSS und Markup, kein neuer Text):**
  - Name und Badge in einen gemeinsamen Span legen (`display: flex; gap: var(--space-6); min-width: 0`). Die Zusammenfassung bleibt rechts. Das spart 10 px Gap, und das Badge steht direkt hinter dem Namen.
  - Alternativ oder zusätzlich die Zusammenfassung unter den Namen setzen, wie bei den gesperrten Befehlen (`flex-direction: column`). Der Name hätte dann etwa 170 px.
  - Optional `title={workspace.name}` an den Eintrag. Das ist Nutzerdatum, kein UI-Literal, und braucht keinen i18n-Eintrag.
  - Eine breitere Menübreite nur als Token mit Rolle in `tokens.css`, nicht als Einzelwert. Die bestehenden `290px` sind älter als dieser Diff und kein neuer Verstoß.

Sicherheit: Der Fix-Diff berührt nur Renderer-CSS und das Prüfskript. Main, IPC, Secrets, kubeconfig und Exec-Pfade sind unberührt.
