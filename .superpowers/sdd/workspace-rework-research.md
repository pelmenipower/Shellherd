# Recherche: Workspaces übersichtlich machen

Stand: Branch `claude/feature/workspace-rework` (Basis 0.42.0), 2026-12-17. Geprüft im Code und in der laufenden App (run-app, Demo-Vault; Screenshots unter `%TEMP%\shellherd-run\shots\ws-0*.png`).

## 1. Diagnose: Warum fühlt es sich unfertig an

Die Bausteine sind alle da (Speichern, Speichern unter, Öffnen, Umbenennen, Löschen, Schließen, Zusammenfassung, Willkommens-Liste, Nebenfenster). Was fehlt, ist ein **Zustandsmodell**, das der Nutzer lesen kann, und **Regeln**, die ihn vor Unordnung schützen. Belege:

| # | Befund | Beleg |
|---|---|---|
| D1 | **„Ungespeicherter Workspace geändert“ ohne Bezug.** Ohne aktiven Workspace gilt jeder offene Tab als „geändert“ (`dirty = tabs.some(!welcome)`). Es gibt nichts, wovon er abweicht. Die Kopfzeile behauptet also dauernd eine Änderung, und „Speichern“ ist immer aktiv. | `src/renderer/src/App.tsx:1019-1021`, `WorkspaceControls.tsx:83-84,116`; Screenshot `ws-03-tabs-unsaved.png` |
| D2 | **Leerer Workspace speicherbar.** „Speichern“ ist ohne Tabs aktiv; nach „Workspace schließen“ bleibt ein leerer Bereich, kein Willkommens-Tab, und man kann ein leeres Layout als Workspace sichern. | `WorkspaceControls.tsx:116` (`disabled` nur bei aktivem und sauberem Workspace), `App.tsx:701-711` (`closeWorkspace` ruft kein `openWelcome`); Screenshot `ws-09-welcome-after-close.png` |
| D3 | **Doppelte Namen.** Weder `saveWorkspace` noch `renameWorkspace` prüfen auf vorhandene Namen, nicht einmal exakt gleich. In der App ließen sich `dev`, `DEV`, `dev` nacheinander anlegen (`ws-06-menu-three.png`, Menütext „dev / DEV / dev“). Die Willkommensseite listet sie dreimal gleich aussehend. | `App.tsx:648-660,662-667`, `src/shared/vault/mutations.ts:9-13` (nur ID-Abgleich) |
| D4 | **Das Menü vermischt zwei Dinge:** ein natives `<select>` für „irgendeinen gespeicherten Workspace“ (Auswahl ohne Wirkung, erst „Öffnen“ wirkt) und darunter Aktionen für den aktiven. Umbenennen/Löschen gelten für die *Auswahl*, „Layout speichern: dev“ für den *aktiven*. Zwei Bezüge in einem Menü, Handbuch muss es erklären („die Auswahl im Menü ändert den aktiven Workspace erst beim Öffnen“). | `WorkspaceControls.tsx:94-111`, `docs/handbuch.md:299-303` |
| D5 | **Kein Blick in die Liste.** Das `<select>` zeigt nur Namen; die Zusammenfassung erscheint nur für den gewählten Eintrag. Mehrere gleich benannte Einträge sind nicht unterscheidbar. Keine Sortierung (Vault-Reihenfolge = Anlagereihenfolge). | `WorkspaceControls.tsx:96-100`; `WelcomePage.tsx:42-50` ebenfalls Anlagereihenfolge |
| D6 | **Zwei Speichern-Knöpfe mit drei Wortlauten:** Kopfzeile „Speichern“, im Menü „Layout speichern: dev“, dazu „Speichern unter …“. Dass „Speichern“ den aktiven überschreibt und „Speichern unter“ neu anlegt, steht nur im Handbuch. | `WorkspaceControls.tsx:108-109,116`; `handbuch.md:297-301` |
| D7 | **Wechsel verliert Änderungen still.** `openWorkspace` fragt nur wegen laufender Sitzungen (und nur, wenn die Vault-Einstellung an ist). Ungespeicherte Layout-Änderungen am aktiven Workspace werden nicht erwähnt. | `App.tsx:685-688`, Dialogtext `app:dialogs.replaceWorkspace` + `endConnections` (`App.tsx:1057-1060`) |
| D8 | **Kein Bezug zum Start.** Nach App-Start steht „Ungespeicherter Workspace“; welcher zuletzt offen war, weiß niemand. Beim Sperren bleibt der aktive erhalten (`App.tsx:748`), nach `openFresh` ist er weg (`App.tsx:399-403`). Die Willkommensseite zeigt die Liste, aber ohne „zuletzt“. | `App.tsx:399-403,748,755-759`, `WelcomePage.tsx:42-50` |
| D9 | **Nebenfenster zählen nicht als Änderung.** `workspaceDirty` vergleicht nur `layout`/`views`; neue oder verschobene Nebenfenster bleiben „gespeichert“. Beim Speichern werden sie dennoch neu erhoben. | `App.tsx:1018-1020`, `App.tsx:651-654` |
| D10 | **Begriffe reiben sich:** „Ansicht 1“ in der View-Leiste, „Layout speichern“, „Workspace“ in der Kopfzeile. Die Willkommens-Tipps erklären es („ein Workspace speichert alle Ansichten und Fenster“), die Kopfzeile nicht. | `app.json` `welcome.tips.views`, `vault.json` `workspaces.saveLayout` |

Kein Befund betrifft den Datenbestand: Das Modell (`Workspace { id, name, comment?, layout, views?, windows? }`, `src/shared/vault/types.ts:228-238`) ist tragfähig, die Wiederherstellung (`terminal-views.ts:104-139`) und die Sync-Trennung der Fenster (`vault-merge.ts:182-185,279-282`) funktionieren. Das Problem liegt ausschließlich in Zustand, Regeln und Oberfläche.

## 2. Mehrwert und Modell

**Mehrwert für den Admin:** Ein Workspace ist die **Arbeitsumgebung für eine Aufgabe oder ein System** („Shop-Cluster“, „Bereitschaft“, „Migration DB“): mehrere Hosts, Dateibrowser, Cluster-Reiter, Container-Logs in einer bestimmten Anordnung, auf Wunsch über mehrere Monitore. Er ersetzt zehn Doppelklicks und das Nachziehen der Aufteilung durch einen Klick, und weil er im Vault liegt, kommt er per Sync auf das zweite Gerät. Das ist der Wert, und er geht heute verloren, weil (a) niemand weiß, ob er gerade „in“ einem Workspace arbeitet, und (b) die Liste nach drei Wochen aus `dev`/`DEV`/`dev` besteht.

**Modell (verbindlich für die Spec):**

1. **Ein Workspace = alle Ansichten des Hauptfensters mit Bereichen und Tabs + Nebenfenster.** Nichts Neues; nur klar benannt: Im UI heißt die Einheit „Workspace“, die Zusammenfassung „2 Ansichten · 7 Tabs · 1 weiteres Fenster“ (bestehend, `terminal-views.ts:128-136`) steht überall daneben.
2. **Genau ein aktiver Workspace oder keiner.** Zustand in der Kopfzeile: `Kein Workspace` · `dev` · `dev` + `geändert`. „Geändert“ gibt es **nur** mit aktivem Workspace (D1 entfällt).
3. **Speichern aktualisiert immer den aktiven Workspace.** Neu anlegen heißt ausdrücklich „Als neuen Workspace speichern …“. Ohne aktiven Workspace gibt es nur das Anlegen.
4. **Namen sind eindeutig ohne Groß-/Kleinschreibung.** Die App legt keine zweite „dev“ an und benennt nicht so um.
5. **Wechseln, Schließen und Sperren verlieren nie still etwas.** Bei ungespeicherten Änderungen fragt ein Dialog mit „Speichern und wechseln“.
6. **Verwalten ist ein eigener Ort** (Dialog „Workspaces verwalten“), nicht Teil des Wechsel-Menüs.

## 3. Konkrete UI

### 3.1 Kopfzeile: ein Umschalter statt Umschalter + Knopf

Ein Knopf `⊞ dev ⌄` (bestehendes `<details>`-Popover, `--layer-popover`, Motion-Eintrag bleibt). Der getrennte BusyButton „Speichern“ in der Kopfzeile entfällt; Speichern ist der erste Menüeintrag und hat die Tastenkombination **Strg+Umschalt+S** (frei; `common:shortcuts` kennt nur Strg+Umschalt+K und Strg+,). Zustände des Knopfs:

| Zustand | Text im Knopf | Tooltip |
|---|---|---|
| kein aktiver | `Kein Workspace` (gedämpft, `--color-text-muted`) | „Workspace öffnen oder die aktuelle Anordnung als Workspace speichern“ |
| aktiv, wie gespeichert | `dev` | „Workspace „dev“ – 2 Ansichten · 7 Tabs“ |
| aktiv, geändert | `dev` + Badge `geändert` (bestehend, Akzent) | „Änderungen an „dev“ sind nicht gespeichert (Strg+Umschalt+S)“ |

Das Menü (`role="menu"`, Tastatur wie `ContextMenu`: Pfeile, Pos1/Ende, Escape; kein `<select>` mehr) hat drei Blöcke:

```
Workspace „dev“                       ← Kopf, muted; ohne aktiven: „Kein Workspace“
2 Ansichten · 7 Tabs · 1 weiteres Fenster · geändert
──────────────────────────────
Speichern                 Strg+Umschalt+S     (nur aktiv und geändert)
Als neuen Workspace speichern …              (nur mit mindestens einem Tab außer Willkommen)
Workspace schließen                          (nur mit aktivem Workspace oder Tabs)
──────────────────────────────
WECHSELN ZU
✓ dev                       2 Ansichten · 7 Tabs
  prod-k8s                  1 Ansicht · 3 Tabs · 1 weiteres Fenster
  Bereitschaft              3 Ansichten · 12 Tabs
──────────────────────────────
Workspaces verwalten …
```

- Liste sortiert mit `compareText` (`src/shared/format.ts:48`), der aktive mit Haken, jede Zeile zweizeilig (Name, Zusammenfassung in `--fs-sm` muted). Klick wechselt (mit Schutz, 3.4). Bei mehr als 12 Einträgen scrollt der Block (`max-height` wie heute).
- Leer: „Noch kein Workspace. Öffne Verbindungen und speichere die Anordnung mit „Als neuen Workspace speichern …“.“
- Namensformular für „Als neuen Workspace speichern …“ bleibt im Popover (wie heute `workspace-name-form`), Vorschlag: `<aktiver Name> Kopie` bzw. leer. Fehler inline (`aria-invalid`, `.area-error`).

**Wert ★★★, Aufwand: nur Renderer** (`WorkspaceControls.tsx` neu schreiben, `navigation-ui.css`, Locales).

### 3.2 Dialog „Workspaces verwalten“

Eigener `<dialog>` (Muster `TreeActionsDialog`/`KnownHostsDialog`): Liste aller Workspaces, sortiert, pro Zeile Name (Inline-Umbenennen per F2/Doppelklick wie View-Tabs), Zusammenfassung, Markierung `aktiv`, Aktionen `Öffnen`, `Umbenennen`, `Duplizieren`, `Löschen …` (ConfirmDialog, bestehende Texte `confirmTitle/confirmDescription`). Über der Liste bei Namenskollisionen ein Hinweis (`.area-error`-Fläche in Warnfarbe, keine neue Farbe): „2 Workspaces heißen „dev“ (Groß-/Kleinschreibung zählt nicht). Benenne sie um oder lösche einen.“ Betroffene Zeilen tragen das Badge `doppelt`.

- Duplizieren: Kopie mit `id` neu, Name `<name> Kopie`, bei Kollision `<name> Kopie 2`, `… 3`; ohne `windows` (Fensterpositionen gehören zum Gerät; gleiche Fenster zweimal zu öffnen ist nicht gewollt).
- Umbenennen des aktiven aktualisiert den Kopfzeilentext sofort (Vault-Änderung, kein Dirty-Flag).
- Keine Reihenfolge-Verwaltung (siehe 5: nicht jetzt).

**Wert ★★★, Aufwand: nur Renderer** (`WorkspaceManageDialog.tsx` neu, `App.tsx` `appDialog`-Kind `workspaces`).

### 3.3 Namensregeln

Reines Modul `src/shared/vault/workspace-names.ts` (shared, damit Konsistenzprüfung und Tests es nutzen; keine Schema-Änderung):

- `normalizeWorkspaceName(raw)`: `trim`, innere Mehrfach-Leerzeichen zu einem, NFC. Leer → Fehler `nameRequired` (bestehend). Länge > 60 → Fehler „Höchstens 60 Zeichen.“ (60 wie `WorkspaceViewsSchema.name`, `schema.ts:229`; nur UI-Grenze, das Vault-Schema bleibt bei `min(1)`, damit alte Vaults mit längeren Namen weiter laden).
- `workspaceNameKey(name) = foldCase(normalize(name))` (`format.ts:57`).
- `findWorkspaceByName(workspaces, name, exceptId?)`: Treffer über `workspaceNameKey`.
- `duplicateWorkspaceNameGroups(workspaces): Workspace[][]` für den Hinweis im Verwaltungsdialog.
- `uniqueCopyName(workspaces, base)`.
- `sortWorkspaces(workspaces)`: `compareText`, stabil.

Verhalten bei Kollision:
- **Als neuen Workspace speichern** mit vorhandenem Namen → Inline-Fehler „Es gibt schon einen Workspace „DEV“.“ und daneben der Knopf **„DEV“ überschreiben** (ConfirmDialog mit `alternateLabel` ist nicht nötig; ein zweiter Knopf im Formular genügt). Überschreiben = `upsertWorkspace` auf die vorhandene ID, sie wird aktiv. Kein zweites „dev“ mehr.
- **Umbenennen** auf vorhandenen Namen → nur der Fehler.
- **Bestehende Duplikate (`dev`/`DEV`)**: keine Migration, kein Auto-Umbenennen, kein Zusammenführen (Datenverlust- und Sync-Risiko: zwei Geräte würden verschieden umbenennen). Sie bleiben, sind in Menü und Dialog durch Zusammenfassung und Badge `doppelt` unterscheidbar, und jede Umbenennung erzwingt ab jetzt Eindeutigkeit. Der Verwaltungsdialog ist der Ort, an dem der Nutzer aufräumt.

### 3.4 Wechseln, Schließen, Sperren, Start

- **Öffnen eines anderen Workspace** (Menü, Willkommensseite): ist der aktive geändert, kommt **ein** Dialog `Zu „prod-k8s“ wechseln?` mit Beschreibung „Änderungen an „dev“ sind nicht gespeichert.“ + (falls Sitzungen laufen und Einstellung an) der bestehende Satz `endConnections`. Knöpfe: **Speichern und wechseln** (primär), **Ohne Speichern wechseln** (`alternateLabel`), **Abbrechen**. Ohne Änderungen bleibt der heutige Dialog (`replaceWorkspace`), erweitert um den Satz „Die offenen Tabs werden ersetzt.“ Es gibt nie zwei Dialoge nacheinander. Technisch: `pendingSshAction` um `{ type: 'switchWorkspace', workspaceId, dirty }` erweitern; die Einstellung `confirmBeforeClosingSession` steuert nur den Sitzungssatz, nicht den Änderungs-Schutz.
- **Workspace schließen**: dieselbe Dreiteilung („Speichern und schließen“ / „Ohne Speichern schließen“ / Abbrechen). Danach öffnet sich der **Willkommens-Tab** (`openWelcome`-Pfad wie `openFresh`, `App.tsx:758`) statt eines leeren Bereichs (D2).
- **„Als neuen Workspace speichern“ ohne Tabs** ist gesperrt; Menühinweis „Öffne zuerst Verbindungen.“
- **Sperren/Entsperren**: unverändert, aktiver Workspace und Tabs bleiben (`App.tsx:748`).
- **Start / Vault öffnen**: **kein automatisches Verbinden** (Workspaces starten SSH-Sitzungen, 2FA-Hosts fragen, `handbuch.md:406`). Stattdessen merkt sich der Renderer je Vault den zuletzt aktiven Workspace in `localStorage` (`shellherd.lastWorkspace.<vaultId>` → Workspace-ID; Muster `useAssistantToggle.ts:4-14`, reine Bequemlichkeit, keine Geheimnisse). Die Willkommensseite zeigt den Block „Workspaces“ mit dem zuletzt benutzten **zuerst** und Beschriftung „Zuletzt benutzt“, Knopf „Fortsetzen“ als Primärknopf; die übrigen alphabetisch. Fehlt die ID im Vault (gelöscht, anderes Gerät), wird der Eintrag still ignoriert.
- **Sync-Übernahme** (`adoptVault`, `App.tsx:761-779`): unverändert; verschwindet der aktive Workspace, geht die Kopfzeile auf „Kein Workspace“ (bestehend `App.tsx:776`). Neu: dann ein Hinweis `notify.info` „Workspace „dev“ wurde auf einem anderen Gerät gelöscht. Deine Anordnung bleibt offen.“

### 3.5 Willkommensseite

Block „Workspaces“: Liste wie 3.4 (zuletzt zuerst, dann alphabetisch), jede Zeile Name + Zusammenfassung (bestehend), Badge `doppelt` bei Namenskollision, Link „Workspaces verwalten …“ am Blockende. Ohne Workspaces: Block bleibt mit Hinweis statt wegzufallen: „Noch kein Workspace. Öffne Verbindungen, ordne sie an und speichere sie oben über „Kein Workspace“.“ Der Tipp `welcome.tips.views` wird präzisiert: „Ansichten (Reiter oben) bündeln Bereiche; ein Workspace speichert alle Ansichten, Tabs und Fenster unter einem Namen.“

**Wert ★★, Aufwand: nur Renderer.**

### 3.6 Nebenfenster im Dirty-Vergleich (D9)

Stufe 1: Nebenfenster bleiben außerhalb des Dirty-Vergleichs (die Erhebung ist asynchron über IPC, `window-ipc.ts:186-198`). Der Kopf des Menüs zeigt aber live die Anzahl „· 1 weiteres Fenster“ aus `vault.workspaces`‑Stand, nicht live; das ist der bekannte Rest. Stufe 2: Main meldet Änderungen am Fensterbestand (`registry`-Ereignis → Renderer setzt `windowsDirty`). **Nicht jetzt**, kleine Main-Änderung.

## 4. Datenmodell, Migration, Sync, Risiken

- **Keine neuen Felder im portablen Vault in dieser Stufe.** Grund: `validatePortableVault` (`src/main/sync-prototype/vault-merge.ts:204-218`) vergleicht das empfangene Dokument **streng** mit dem Ergebnis aus `VaultSchema`-Parse + `splitDocument`. Ein 0.42-Client würde ein unbekanntes Feld wie `updatedAt`/`lastUsedAt`/`order` am Workspace wegparsen (Schema nicht strict, `schema.ts:233-244`) und mit „Device fields refused in portable vault“ abbrechen, genau wie R3 der Ordnergestaltung (`2026-12-16-folder-appearance-design.md:22`). Weil 0.42 gerade erst die Grenze gezogen hat, darf 0.43 sie nicht gleich wieder brechen. Alles in Stufe 1 arbeitet mit `id`, `name`, `layout`, `views`, `windows`, `comment` (vorhanden).
- **Keine Schema-Verschärfung** (`name.max`, Eindeutigkeit) im Vault-Schema: Alte Vaults mit `dev`/`DEV` müssen weiter laden und synchronisieren. Eindeutigkeit ist eine Regel beim **Schreiben** im Renderer, kein Invariant der Datei. `validateReferences` (`vault-merge.ts:118-132`) bleibt unverändert.
- **Sync-Merge**: Workspaces werden je ID gewählt (`vault-merge.ts:331-337`), die Reihenfolge über `order()` (`:339-350`). Wir sortieren nur zur Anzeige und schreiben die Array-Reihenfolge nie um → keine `order`-Konflikte. Zwei Geräte können weiterhin unabhängig je ein „dev“ anlegen (verschiedene IDs, gleicher Name); der Verwaltungsdialog zeigt es als `doppelt`. Das ist der akzeptierte Rest.
- **Fenster** bleiben gerätelokal (Split `vault-merge.ts:182-185`, Wiederherstellung `:279-282`, `local-parts.ts`); Duplizieren übernimmt sie nicht.
- **localStorage** für „zuletzt benutzt“: nur Vault-ID → Workspace-ID (UUIDs). Kein Inhalt, keine Pfade, kein Secret. Fällt bei Profilwechsel weg; dann fehlt nur die Markierung.
- **Risiken:**
  - Das Entfernen des Kopfzeilen-„Speichern“ bricht run-app-Szenen: `demo-setup.mjs:160` und `screens.mjs:1574,2426` warten auf `.workspace-save`. Der neue Umschalter behält deshalb die Klasse `.workspace-save` **am Umschalter-Knopf** (Sichtbarkeitsmarker „Vault entsperrt“), die Szenen bleiben unverändert.
  - `WorkspaceControls` ist `<details>`-basiert; Umbau auf `role=menu` muss den Motion-Gate-Eintrag (`design-system.md:290`) erhalten: Keyframe auf `.workspace-menu-content`, nur `opacity`/`transform`, Reduced-Motion-Variante. Kein Exit.
  - „Speichern und wechseln“ ruft `saveWorkspace` (asynchron, `persistVault`) und danach `openWorkspace`. Schlägt das Speichern fehl, bleibt alles stehen, Fehler wie heute (`workspaceNotSaved`), kein Wechsel.
  - Strg+Umschalt+S darf nicht im Terminal verschluckt werden: Registrierung auf `window`-Ebene wie der Assistent (`App.tsx`, Suche `shortcuts.assistant`); xterm bekommt die Kombination nicht (prüfen, ob `attachCustomKeyEventHandler` sie schon durchlässt).

## 5. Umfang: Stufe 1 gegenüber später

**Stufe 1 (dieses Feature, 0.43.0):** 3.1 Umschalter und Menü, 3.2 Verwaltungsdialog mit Duplizieren und Duplikat-Hinweis, 3.3 Namensregeln, 3.4 Schutzdialoge, Willkommens-Tab nach Schließen, „zuletzt benutzt“ auf der Willkommensseite, 3.5 Willkommensseite, Strg+Umschalt+S. Alles nur Renderer + ein reines Shared-Modul. Keine Vault-, Schema-, Sync- oder Main-Änderung.

**Später (nicht jetzt):**
- Manuelle Reihenfolge / Favoriten (★, bräuchte Array-Umsortierung → Sync-`order`-Konflikte).
- Zeitstempel `updatedAt`/`lastUsedAt` im Vault, „zuletzt“ geräteübergreifend (★★, bricht ≤ 0.42; erst beim nächsten bewussten Kompatibilitätsbruch).
- Nebenfenster im Dirty-Vergleich (★★, kleine Main-Änderung, 3.6).
- Beschreibung (`comment`) im Verwaltungsdialog pflegen (★, Feld existiert, aber Nutzen gering).
- Automatisches Öffnen des letzten Workspace beim Start (bewusst **nicht**: startet Sitzungen ungefragt).

## 6. Betroffene Dateien, Tasks, Wellen

### Welle 1 (parallel, getrennte Dateien)

| Task | Dateien | Inhalt |
|---|---|---|
| **W1-A Namensregeln** | `src/shared/vault/workspace-names.ts` (neu), `src/shared/vault/workspace-names.test.ts` (neu) | Funktionen aus 3.3; Tests: Normalisierung, Fold-Case-Treffer (`dev`/`DEV`/` Dev `), `exceptId`, Gruppen, `uniqueCopyName` (`Kopie`, `Kopie 2`), Sortierung numerisch (`ws2` vor `ws10`). |
| **W1-B Locales** | `src/shared/locales/de-DE/vault.json`, `en-US/vault.json`, `de-DE/app.json`, `en-US/app.json`, `common.json` (beide) | Neue Keys unter `vault:workspaces.*` (`none` „Kein Workspace“, `saveNew` „Als neuen Workspace speichern …“, `switchTo` „Wechseln zu“, `manage` „Workspaces verwalten …“, `duplicate` „Duplizieren“, `duplicateBadge` „doppelt“, `duplicateHint`, `exists` „Es gibt schon einen Workspace „{{name}}“.“, `overwrite` „„{{name}}“ überschreiben“, `tooLong`, `noTabs` „Öffne zuerst Verbindungen.“, `lastUsed` „Zuletzt benutzt“, `resume` „Fortsetzen“, `manageTitle`, `activeBadge` „aktiv“), `app:dialogs.switchWorkspace.*` (`title` „Zu „{{name}}“ wechseln?“, `unsavedLine`, `tabsReplaced`, `saveAndSwitch`, `switchWithoutSaving`, `saveAndClose`, `closeWithoutSaving`), `app:notices.workspaceGone`, `common:shortcuts.saveWorkspace` „Strg+Umschalt+S“. Alte Keys `saveLayout`, `saveLayoutNamed`, `savedLabel`, `selectAria`, `choose`, `unsaved` entfernen (Verwaiste-Keys-Test). Entfernen erst in Welle 2, wenn die Komponenten umgestellt sind; W1-B legt nur neu an. |
| **W1-C Verwaltungsdialog** | `src/renderer/src/components/WorkspaceManageDialog.tsx` (neu), `WorkspaceManageDialog.test.ts` (neu, `renderToStaticMarkup`-Muster wie `DeleteNodeDialog.test.ts`), CSS-Block in `navigation-ui.css` nur über Tokens | Props: `workspaces, activeId, busy, onOpen, onRename, onDuplicate, onDelete, onClose`. Nutzt W1-A (Schnittstelle vorab festgelegt). Tests: Duplikat-Hinweis, Badge `aktiv`, Sortierung. |

### Welle 2 (nach W1-A, W1-B)

| Task | Dateien | Inhalt |
|---|---|---|
| **W2-A Umschalter** | `src/renderer/src/components/WorkspaceControls.tsx` (Neufassung), `navigation-ui.css` (Workspace-Block), `WorkspaceControls.test.ts` (neu) | Menü nach 3.1, Namensformular mit Kollisionsfehler + Überschreiben, Tastatur, `.workspace-save` am Knopf, Motion-Gate erhalten. Props-Vertrag: `workspaces, activeId, dirty, hasTabs, busy, lastUsedId, onSave(), onSaveNew(name, overwriteId?), onOpen(id), onClose(), onManage()`. Tests per statischem Markup: Zustandstexte, Sperren der Einträge, Listensortierung, Haken. |
| **W2-B App-Logik** | `src/renderer/src/App.tsx` | `workspaceDirty` nur bei aktivem Workspace; `saveWorkspace` prüft Namen (W1-A) und nimmt `overwriteId`; `duplicateWorkspace`; `pendingSshAction` um `switchWorkspace`/`closeWorkspace` mit `dirty` erweitern und einen Dialog mit `alternateLabel` rendern; `closeWorkspace` öffnet Willkommens-Tab; `appDialog` Kind `workspaces`; `localStorage`-Merker in neuem Hook `src/renderer/src/hooks/useLastWorkspace.ts` (eigene Datei, auch W2-B); Shortcut Strg+Umschalt+S; Hinweis `workspaceGone` in `adoptVault`. |
| **W2-C Willkommensseite** | `src/renderer/src/components/WelcomePage.tsx`, `styles.css` (`.welcome-list`) | Reihenfolge, Badges, „Fortsetzen“, Leerzustand, Link „Workspaces verwalten …“; neue Props `lastUsedId`, `onManageWorkspaces`. |

### Welle 3 (nach Welle 2)

| Task | Dateien | Inhalt |
|---|---|---|
| **W3-A Doku/Version** | `docs/handbuch.md` (Abschnitt „Split-Ansichten und Workspaces“ ab Zeile 297 neu fassen; Zeile 63 „Gespeicherte Workspaces …“), `docs/manual.md` (ab Zeile 259), `CHANGELOG.md`, `package.json` (`npm run version:minor`), `README.md:37` (Satz anpassen: „… save the layout as a named workspace, switch between workspaces and manage them in one place“) | Eine Task. |
| **W3-B run-app** | `.claude/skills/run-app/screens.mjs` (neuer Block `workspaces`), `SKILL.md` (Liste ergänzen) | Szene: zwei Tabs öffnen, „Als neuen Workspace speichern …“ → `dev`; nochmals mit `dev` → Fehler + „überschreiben“ sichtbar (`workspace-name-exists.png`); Tab hinzufügen → Badge `geändert`, Strg+Umschalt+S → Badge weg; Menü offen (`workspace-menu.png`); Verwaltungsdialog mit Duplikaten (`workspace-manage.png`); Wechseldialog mit drei Knöpfen (`workspace-switch.png`); Willkommensseite mit „Zuletzt benutzt“ (`welcome-workspaces.png`). CSP-Pflichtprüfung. |

Alte Locale-Keys werden in W2-A entfernt (gleicher Agent, der sie als Letzter benutzt). `design-tokens.test.ts` und `i18n-catalog.test.ts` laufen nach jeder Welle mit `npx vitest run`, dazu `npm run typecheck`.

## 7. Regeln (was ausdrücklich nicht getan wird)

- Keine neuen Felder, keine Verschärfung im Vault-Schema, keine Migration, keine Änderung in `vault-merge.ts`, `local-parts.ts`, `window-ipc.ts`. 0.42-Clients synchronisieren weiter.
- Kein automatisches Umbenennen oder Zusammenführen vorhandener Duplikate.
- Kein automatisches Öffnen eines Workspace beim Start oder Entsperren.
- Keine Umsortierung des `workspaces`-Arrays.
- Keine Farben, Abstände oder Dauern außerhalb der Tokens; Menü-Bewegung nur mit dem bestehenden Motion-Gate-Eintrag, Dialoge mit dem bestehenden Dialog-Übergang.
- UI-Texte nur über `t()`, Keys mit vollem Literal, de-DE und en-US gemeinsam.

## 8. Abnahme (run-app)

1. Start: Kopfzeile `Kein Workspace ⌄`, kein „geändert“, kein Speichern-Knopf; Menü zeigt Leerhinweis.
2. Zwei Tabs, „Als neuen Workspace speichern …“ `dev` → Kopf `dev`, Hinweis „Workspace „dev“ gespeichert · 1 Ansicht · 2 Tabs“.
3. Nochmals `DEV` → Fehler „Es gibt schon einen Workspace „dev“.“ + „„dev“ überschreiben“; Überschreiben klappt, Liste hat weiterhin einen Eintrag.
4. Dritten Tab öffnen → Badge `geändert`; Strg+Umschalt+S → Badge weg, Hinweis.
5. Zweiten Workspace `prod` anlegen, Tab schließen (geändert), im Menü `dev` wählen → Dialog mit drei Knöpfen; „Speichern und wechseln“ → `dev` offen, `prod` hat den neuen Stand.
6. „Workspaces verwalten …“: Duplizieren → `dev Kopie`; Umbenennen auf `prod` → Fehler; Löschen mit Bestätigung.
7. „Workspace schließen“ → Willkommens-Tab mit Block „Workspaces“, `dev` als „Zuletzt benutzt“ mit „Fortsetzen“.
8. Sperren/Entsperren: Kopf unverändert. `GET /console` ohne CSP-Meldungen.
