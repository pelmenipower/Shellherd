# Review: Verbindungsbaum, Schnellzugriffe, Doppelklick, Kontextmenü (Variante C)

Stand 2026-12-15 · Branch `claude/feature/tree-context-menu` gegen `claude/fix/tree-delete` (`git diff claude/fix/tree-delete...HEAD`, 11 Commits, `9dc3b0b`..`3086b03`) · Prüfer: Opus (Stufe 5)
Maßstab: Vorgabe `user-brief-variante-c.md` (bindend), Validierung `2026-12-15-tree-context-menu-validation.md` (bindend), Design-Spec, CLAUDE.md. T10 (run-app) läuft parallel und gehört nicht zu diesem Review.

**Urteil: ready after fixes** · 0 Critical · 2 Important · 8 Minor

Lokal geprüft: `npm run typecheck` grün. `npx vitest run` grün (255 Dateien bestanden, 18 übersprungen; 4280 Tests bestanden, 306 übersprungen).

---

## 1. Sicherheit (zuerst geprüft)

| Pflicht | Befund |
|---|---|
| Main, IPC, Preload unverändert | ja, der Diff berührt nur Renderer, `shared/vault/{types,schema}.ts`, Locales, Doku und einen Test in `main/sync-prototype` |
| Nur IDs im Vault, keine Secrets | ja, `TreeActionBinding { doubleClick?: string; quick?: string[] }`, Schema mit Längengrenzen (`schema.ts:254-257`, `:272-275`) |
| Keine Verbindung und keine Erkennung bei Hover, Menü oder Dialog | ja. `tree-actions.ts`, `vault-tree-menu.ts` und `tree-actions-draft.ts` sind rein (Test „never calls a handler while building the menu“). `quickActionsOf` (`VaultTree.tsx:215-221`) rechnet nur. `containers.onExpand` läuft nur per Klick (Pfeil, `runtimes`, `toggle`, Aktualisieren, Wurzelmenü) |
| Keine Ausführung ohne Klick | ja, alle Wege laufen über `runAction` (`VaultTree.tsx:182-206`). Enter ruft wie bisher direkt `onConnect` (`:243`, B5) |
| Gesperrt/deaktiviert/busy | `runAction` bricht bei `disabled` ab (`:183`) und prüft den Zustand beim Ausführen (`:184`). Gesperrte Ziele zeigen nur den Hinweis (`:186-189`). Die App-Handler prüfen `disabled` zusätzlich, das ist unverändert |
| Löschen aus 0.38.1 | intakt: Menü „Löschen…“ → `onDelete` → `setPendingDeleteId` (`App.tsx:1095`), Entf unverändert (`VaultTree.tsx:245`) |
| kubeconfig verlässt den Main nicht | nicht berührt. `clustersVia` liest nur `isDirectKubeconfig` und `accessHosts` im Renderer-Modell, wie bisher `firstActiveAccessHost` |

Keine Sicherheitsbefunde.

## 2. Abgleich mit Vorgabe und Vertrag

| Prüfpunkt | Ergebnis |
|---|---|
| Ziel bei A ausgewählt, B geklickt | richtig. Zeilenknöpfe schließen über `node` der Zeile (`VaultTree.tsx:265-273`), das Menü über `menu.node` (`:207-214`, `:288`). Rechtsklick ändert die Auswahl nicht (R-TC-7) |
| Doppelte Ausführung | Schnellzugriffe, „…“ und Leisten-Einträge ignorieren `detail > 1` (`VaultTree.tsx:269, 273`, `ContextMenu.tsx:183`). `onDoubleClick` nur am Namensknopf (`:241`), die Zeilen-`div` hat keinen Klick-Handler |
| Unbekannte und alte IDs | `effectiveTreeActions` filtert unbekannte, gruppenfremde, nicht quick-fähige und doppelte IDs, ungültiger Doppelklick → Standard (`tree-actions.ts:78-89`) |
| Deaktiviert | `blocked('disabled')` für hostgebundene Aktionen, `toggle` `hidden`, Dienstgruppe entfällt (K7) |
| Neu-Knopf-Ziel (B4) | `newTargetFolder` (`new-target.ts`), `canCreateFolder = folderTarget !== undefined` (`App.tsx:46-47` im Diff), `addNode(…, folderTarget \|\| undefined)` (`App.tsx:570`), `initialParentId` mit Fallback (`App.tsx` Diff `:112`). „Neuer Ordner“ bei ausgewählter Verbindung legt im Ordner der Verbindung an |
| Tastatur | Enter/F2/Entf/Pfeile unverändert (`VaultTree.tsx:243-259`), Menütaste mit Dedupe (`:246-251`, `:225`, K15), Links/Rechts in der Leiste per `barStep` (`ContextMenu.tsx:163-171`), Alt+Pfeil im Dialog mit Fokus-Nachführung (`TreeActionsDialog.tsx:51-57, 68-73`) |
| Dialog | Entwurf über alle sechs Gruppen, „Standard wiederherstellen“ nur im Entwurf und nur für die gewählte Gruppe, Abbrechen/Esc verwirft alles, Speichern → `persistVault` (`App.tsx:1132-1134`), Gruppe aus dem Menü vorbelegt (`App.tsx:1095`), `data-instant` (R-TC-10) |
| Sync-Schema-Roundtrip | `schema.test.ts` (lokaler `VaultSchema.parse`, 16/17 Einträge, unbekannte IDs/Gruppen), `vault-merge.test.ts` (split/materialize und einseitige Änderung) |
| Layout 240 px | Aktionen nehmen nur bei Hover/Fokus/Auswahl Platz (`navigation-ui.css:30`), Name mit Ellipsis (`:26`), Zeilenhöhe über `min-height` stabil (`:4`, `:19`), Leiste bricht um (`:70`) |
| i18n | Parität und Waisen grün. Gelöschte Keys (`connectNamed`, `connectTitle`, `editNamed`, `renameNamed`, `renameTitle`, `newConnectionBeside`) sind in beiden Sprachen entfernt |
| Motion-Gate | drei neue Zeilen plus angepasste Zeile in `docs/design-system.md:311-314`, keine Bewegung im CSS |

---

## 3. Befunde

### Important

**I1 – Der einzige Ausführungsweg `runAction` hat keinen Test.**
`src/renderer/src/components/VaultTree.tsx:182-206` (Dispatch), `:269`, `:273` (`detail > 1`), `src/renderer/src/components/VaultTree.test.ts:18-48` (nur statisches Markup).
*Fehlerszenario:* Eine Verwechslung im `switch` (etwa `files` → `onConnect`, `cluster` → `onConnect(node.id)` statt Cluster-ID), der Wegfall von `if (disabled) return` oder des `blocked`-Zweigs, oder ein entfernter `detail > 1`-Wächter bleiben in `npx vitest run` grün. Die Abnahmepunkte 1, 2, 5, 6 und 9 (Doppelklick genau einmal, Ziel B statt A, gesperrte Aktion öffnet nichts) hängen allein an der run-app-Szene T10, die nicht in CI läuft.
*Fix:* Den Rumpf von `runAction` als reine Funktion in eine neue Datei `src/renderer/src/tree-action-run.ts` ziehen, z. B. `runTreeAction(node: VaultNode, id: TreeActionId, ctx: TreeActionContext, h: TreeActionRunHandlers): void` mit `h = { busy, onConnect, onOpenFiles, onEdit, beginRename, onOpenView, onOpenContainerView, runtimes, onSetupCluster, onConnectAll, toggleFolder, toggleHost, notify }` und dazu `ignoreRepeatClick(event, run)` für den `detail`-Wächter. `VaultTree` ruft nur noch diese Funktion auf, das Verhalten bleibt gleich. Tests in `tree-action-run.test.ts`: (a) A ausgewählt, Aufruf mit B → jeder Handler bekommt genau einmal die ID von B; (b) `busy` → kein Handler, kein Hinweis; (c) deaktivierte SSH-Verbindung + `connect`/`files`/`docker` → `notify` mit `disabledTitle()`/`disabledNotice(node)`, kein Handler; (d) `docker` bei `ready` ohne Docker bzw. `error` → `notify(treeBlockedText(...))`, kein `onOpenView`; (e) `files` bei RDP (`hidden`) → nichts; (f) `files` → `onOpenFiles(id)` ohne `reuse` (R-TC-8); (g) `cluster` → `onConnect(clusterTarget(...).id)`; `accessHost` → `onConnect(firstActiveAccessHost(...).id)`; (h) `none` → nichts; (i) `ignoreRepeatClick` mit `detail` 0/1 führt aus, mit 2 nicht.

**I2 – Handbuch und Manual beschreiben Dinge, die der Code anders macht.**
- `docs/handbuch.md:53`, `docs/manual.md:54`: „über das Bearbeiten-Symbol der Zeile“. Bei SSH zeigt die Zeile standardmäßig nur „SSH verbinden“ und „SFTP öffnen“ (`DEFAULT_TREE_ACTIONS.ssh.quick` = `connect, files, edit`, Zeile = erste zwei). Ein SSH-Nutzer findet das Symbol nicht.
- `docs/handbuch.md:54`, `docs/manual.md:55`: „Rechtsklick → „Löschen““ bzw. “Delete”. Das Label heißt jetzt „Löschen…“/“Delete…” (`vault:tree.deleteItem`).
- `docs/handbuch.md:473`, `docs/manual.md:452`: „Erkannte Dienste (Docker, Podman)“. Die Gruppe enthält auch die über `accessHosts` verknüpften Cluster („Cluster „X“ öffnen“, `vault-tree-menu.ts:80-85`). Punkt 5 „Kubernetes-Cluster“ meint dagegen „Als Kubernetes-Cluster einrichten…“ und ist missverständlich.
- `docs/handbuch.md:479`, `docs/manual.md:458`: „Das Menü enthält keine Einträge zum Anlegen mehr“. Das Ordnermenü hat „Neu in „X“…“ (`vault-tree-menu.ts:98`), das an das Neu-Menü bindet.
- `docs/handbuch.md:481`, `docs/manual.md:460`: „`Standard wiederherstellen` setzt den Entwurf zurück“. Zurückgesetzt wird nur der gewählte Typ (`resetGroup`, `TreeActionsDialog.tsx:172`). Wer SSH und Ordner geändert hat und auf SSH zurücksetzt, behält die Ordner-Änderung.
- `docs/manual.md:445`: `Connect SSH`. Das Label heißt `Connect via SSH` (`en-US/vault.json:56`).
*Fehlerszenario:* Nutzer folgen der Anleitung und finden Symbol, Label oder Verhalten nicht wie beschrieben.
*Fix:* Die Stellen in beiden Sprachen anpassen. Vorschlag de: Z. 53 „Die Eigenschaften öffnest du über Rechtsklick → „Bearbeiten…“ oder den Schnellzugriff „Bearbeiten…“, falls er in der Zeile steht.“; Z. 54 „Rechtsklick → „Löschen…““; Z. 473 „Erkannte Dienste: Docker und Podman, wenn die Erkennung sie gefunden hat, und Cluster, die diesen Host als Zugang nutzen“; Z. 474 „… Container-Ansicht öffnen, Als Kubernetes-Cluster einrichten…“; Z. 479 „Verbindungsmenüs enthalten keine Einträge zum Anlegen mehr. Dafür gibt es `Neu`, im Ordnermenü zusätzlich „Neu in „X“…“.“; Z. 481 „`Standard wiederherstellen` setzt den gewählten Typ im Entwurf zurück“. Manual entsprechend, `Connect via SSH`. CHANGELOG ist korrekt und bleibt.

### Minor

**M1 – Menütaste auf einem Schnellzugriff- oder „…“-Knopf öffnet kein Menü mehr.**
`src/renderer/src/components/VaultTree.tsx:225` mit `src/renderer/src/kube-menu-trigger.ts:20-22`. `isKeyboardContextMenu` liefert für jedes native `contextmenu` mit `button !== 2` true. Das ist bei der Menütaste und bei Shift+F10 der Fall. `markKeyMenu` sitzt aber nur am Namensknopf (`:248`). Liegt der Fokus auf einem Zeilenknopf (sichtbar per `:focus-within`), schluckt die Zeile das Ereignis. Vor dem Branch öffnete die Zeile das Menü. *Fix:* Am `span.tree-row-actions` ein `onKeyDown` mit `isMenuKey(event)` → `preventDefault`, `markKeyMenu()`, `openMenu(rect.left + 24, rect.bottom, node)` mit dem Rechteck des fokussierten Knopfs.

**M2 – Speichern schreibt alle sechs Gruppen aus dem Anfangs-Snapshot.**
`src/renderer/src/components/TreeActionsDialog.tsx:42, 88`, `src/renderer/src/tree-actions-draft.ts:13-15`. `settingsFromDraft` schreibt jede Gruppe neu, auch unberührte. Zwei Folgen: (a) Gespeicherte IDs einer neueren Version (R-TC-14 „nur ergänzen“) werden in allen Gruppen entfernt, sobald eine ältere 0.39-Installation irgendeine Gruppe speichert. (b) Synchronisiert ein anderes Gerät eine andere Gruppe, während der Dialog offen ist, setzt Speichern sie zurück. *Fix:* Den Anfangsentwurf merken und nur Gruppen über `withTreeActions` schreiben, deren Entwurf sich davon unterscheidet oder die zurückgesetzt wurden. Test in `tree-actions-draft.test.ts`: unberührte Gruppe mit unbekannter ID bleibt wörtlich erhalten.

**M3 – Die Vorschauzeile kann von der echten Zeile abweichen.**
`src/renderer/src/components/TreeActionsDialog.tsx:162` zeigt `value.quick.slice(0, 2)`. Die Baumzeile nutzt `visibleQuickActions(…, 2)` und überspringt `hidden` (`tree-actions.ts:142-145`). Beispiel: Kubernetes mit `accessHost` an erster Stelle. Die Vorschau zeigt es, bei Clustern mit direkter kubeconfig zeigt die Zeile stattdessen die nächsten zwei. *Fix:* `quickHint` um „sofern für den Eintrag verfügbar“ ergänzen (beide Sprachen, `app.json`) oder akzeptieren.

**M4 – Harte Breite statt Token.**
`src/renderer/src/components/navigation-ui.css:71` und `src/renderer/src/settings-ui.css:79`: `min-width: 64px`. Der Vertrag §4.2 sieht `calc(var(--control-md) * 2)` vor, CLAUDE.md verbietet harte Werte. Der Lint lässt Breiten ≥ 48 px durch, daher grün. *Fix:* `min-width: calc(var(--control-md) * 2)` an beiden Stellen.

**M5 – Das Menü arbeitet mit dem Knoten-Snapshot vom Öffnen.**
`src/renderer/src/components/VaultTree.tsx:83, 207-214, 288`. `menu.node` ist das Objekt zum Zeitpunkt des Öffnens. Ändert ein Sync oder ein zweites Fenster den Knoten, während das Menü offen ist (deaktiviert, umbenannt, gelöscht), zeigt das Menü den alten Zustand. `runAction` prüft `disabled` dann am Snapshot. Die App-Handler prüfen erneut, deshalb nur Minor. *Fix:* Beim Rendern `const live = findTreeNode(nodes, menu.node.id)`. Fehlt der Knoten, schließt das Menü. Sonst nutzen `menuFor` und `run` den Knoten `live`.

**M6 – Gebundenes Neu-Menü: „Neuer Ordner“ hängt an der Auswahl statt am Ordner.**
`src/renderer/src/App.tsx:1074`: `disabled: !canCreateFolder`. Bei `newMenu.parentId !== undefined` ist das Ziel der gebundene Ordner. Ist die Auswahl gerade verschwunden (`folderTarget === undefined`), bleibt der Eintrag fälschlich gesperrt. *Fix:* `disabled: newMenu.parentId !== undefined ? false : !canCreateFolder`.

**M7 – Nach Menü oder Dialog kehrt der Fokus nicht zur Zeile zurück.**
`src/renderer/src/components/VaultTree.tsx:273` („…“ per Tastatur → Esc) und `src/renderer/src/App.tsx:1134` (`closeDialogs`): Der Fokus landet auf `body`, der Tastaturnutzer verliert die Position im Baum. Dasselbe Muster gab es schon beim alten Menü. *Fix (optional):* In `closeMenu` den Auslöser merken und fokussieren, falls er noch im DOM ist. Beim Dialog den Namensknopf der Zeile fokussieren (`[aria-pressed]` über die Knoten-ID per `data-node-id`).

**M8 – Ledger-Minors aus Welle 1/2, noch offen.**
`src/renderer/src/components/TreeActionIcon.tsx:27, 32`: Die Klasse `tree-action-icon` hat keine CSS-Regel. Das ist harmlos, ein Fix-Agent entfernt die Klasse oder lässt sie als Hook stehen. `TreeActionsDialog.tsx:137, 140, 143`: ↑ ↓ × als Textzeichen mit `aria-label`. Akzeptiert. Die Icon-Formen prüft T10 im Screenshot.

### Geprüft und ohne Befund (Auswahl)

- Dienste im Menü nur bei `ready` mit Laufzeit, nicht bei unbekannt, `loading` oder `error`. Leiste und Gruppen enthalten jede ID höchstens einmal, `cluster` in der Leiste blendet `clusterTarget` in der Gruppe aus.
- Kein Eintrag aus `NEW_CONNECTION_KINDS`, kein FTP und kein „Neuer Ordner“ im Host-, Verbindungs- oder Ordnermenü. Das Wurzelmenü ist unverändert.
- RDP, lokal und SFTP bekommen keine SSH-Aktionen, `hidden` greift auch für gespeicherte typfremde IDs.
- Doppelklick auf einen SSH-Pfeil klappt zweimal (auf und zu) und startet dabei eine Erkennung. Das ist unverändertes Verhalten von 0.38.1 und öffnet keine Sitzung. Abnahme 6 ist erfüllt, kein Fix verlangt.
- Dialogbreite `min(640px, …)` entspricht `.settings-dialog` und `.ai-settings-dialog`.

---

## 4. Abdeckung der Abnahmepunkte (Unit-Tests)

| Abnahme | Unit-Abdeckung | Lücke |
|---|---|---|
| 1 Standard-Doppelklick = eine SSH-Sitzung | `effectiveTreeActions`-Standard | Dispatch ungetestet (I1) |
| 2 SFTP-Doppelklick, SSH per Schnellzugriff, Enter unverändert | Dialog-Markup mit Beispieldaten | Dispatch/Enter ungetestet (I1) |
| 3 Hinzufügen/Entfernen/Sortieren, Abbrechen, Zurücksetzen, Persistenz | `tree-actions-draft.test.ts`, `schema.test.ts`, `vault-merge.test.ts` | Abbrechen/Esc nur per T10 |
| 4 Ohne Schnellzugriffe alles im Menü | `vault-tree-menu.test.ts` („shows the open group when quick actions are removed“), `VaultTree.test.ts` (nur „…“) | – |
| 5 Ziel B bei Auswahl A | – | I1 |
| 6 Pfeil/Bedienelemente ohne Zusatzaktion | – | I1 (`detail`-Wächter) |
| 7 Dienste je Erkennungszustand | `vault-tree-menu.test.ts` „detected services“, `tree-actions.test.ts` | – |
| 8 Keine Erstellungsliste, Neu im richtigen Ordner | `vault-tree-menu.test.ts`, `new-target.test.ts` | – |
| 9 Umbenennen, Aktivieren, Deaktivieren, Löschen | Menü-Handler-Tests | Ausführung (I1) |
| 10 Typabhängige Funktionen | `vault-tree-menu.test.ts` „types“, `VaultTree.test.ts` (RDP) | – |

---

## 5. Fix-Liste (zwei Fix-Agenten, getrennte Dateien)

**Fix-Agent A (Code):**
| Befund | Dateien (exklusiv) |
|---|---|
| I1 | `src/renderer/src/tree-action-run.ts` (neu), `src/renderer/src/tree-action-run.test.ts` (neu), `src/renderer/src/components/VaultTree.tsx` |
| M1, M5, M7 (Baum-Teil) | `src/renderer/src/components/VaultTree.tsx` |
| M2 | `src/renderer/src/tree-actions-draft.ts`, `src/renderer/src/tree-actions-draft.test.ts`, `src/renderer/src/components/TreeActionsDialog.tsx` |
| M3 (falls Hinweistext) | `src/shared/locales/de-DE/app.json`, `src/shared/locales/en-US/app.json` |
| M4 | `src/renderer/src/components/navigation-ui.css`, `src/renderer/src/settings-ui.css` |
| M6, M7 (Dialog-Teil, optional) | `src/renderer/src/App.tsx` |
| M8 (optional) | `src/renderer/src/components/TreeActionIcon.tsx` |

Keine neuen UI-Texte außer bei M3. Neue Keys in beiden Sprachen, nur über `t()`. Danach `npm run typecheck` und `npx vitest run` grün.

**Fix-Agent B (Doku):**
| Befund | Dateien (exklusiv) |
|---|---|
| I2 | `docs/handbuch.md`, `docs/manual.md` |

Die beiden Agenten haben keine gemeinsame Datei. `CHANGELOG*.md`, `README.md` und `docs/design-system.md` bleiben unverändert. `.claude/skills/run-app/*` gehört T10.

---

## 6. Nachprüfung

Stand 2026-12-15 · Fix-Commits `592e679` (Doku, I2) und `bf4462a` (Code, I1, M1–M8), geprüft mit `git diff 5187738..HEAD -- . ':!.claude'` (14 Dateien) · Prüfer: Opus

Lokal geprüft: `npm run typecheck` grün. `npx vitest run` grün (256 Dateien bestanden, 18 übersprungen; 4293 Tests bestanden, 306 übersprungen; vorher 255/4280, neu `tree-action-run.test.ts` und zwei Tests in `tree-actions-draft.test.ts`).

### 6.1 Status je Befund

| Befund | Status | Beleg |
|---|---|---|
| I1 Dispatch ohne Test | ADDRESSED | `src/renderer/src/tree-action-run.ts:28-52` (`runTreeAction`), `:55-58` (`ignoreRepeatClick`); `VaultTree.tsx:191-196` ruft nur noch diese Funktion, `:274`, `:278` nutzen `ignoreRepeatClick`. `tree-action-run.test.ts` deckt alle Punkte (a)–(i) ab, zusätzlich Ordner-`toggle` und `cluster` ohne Ziel (`noCluster`-Hinweis) |
| I2 Handbuch/Manual | ADDRESSED | `docs/handbuch.md:53-54, 473-474, 479, 481`, `docs/manual.md:54-55, 445, 452-453, 458, 460`. Alle sechs Stellen in beiden Sprachen korrigiert (Bearbeiten-Symbol mit SSH-Hinweis, „Löschen…“/“Delete…”, verknüpfte Cluster, „Als Kubernetes-Cluster einrichten…“, Ordnermenü „Neu in „X“…“, Zurücksetzen nur des gewählten Typs, `Connect via SSH`) |
| M1 Menütaste auf Zeilenknopf | ADDRESSED | `VaultTree.tsx:262-269`: `onKeyDown` am `span.tree-row-actions` mit `isMenuKey` → `preventDefault`, `markKeyMenu`, `openMenu(…, event.target)` |
| M2 Speichern schreibt alle Gruppen | ADDRESSED (Grenzfall akzeptiert, s. 6.2) | `tree-actions-draft.ts:13-19` schreibt nur Gruppen, deren Entwurf vom Anfangsentwurf abweicht; `TreeActionsDialog.tsx:42-43, 89` merkt `initial`. Basis ist weiterhin die aktuelle `settings`-Prop, damit bleiben während des Dialogs synchronisierte, unberührte Gruppen erhalten (Folge b). Test `tree-actions-draft.test.ts:60-74` |
| M3 Vorschauzeile | ADDRESSED (Hinweistext) | `de-DE/app.json:450` „…, sofern für den Eintrag verfügbar, …“, `en-US/app.json:450` „… when available for the entry …“. Platzhalter und Parität grün |
| M4 harte Breite | ADDRESSED | `navigation-ui.css:71`, `settings-ui.css:79`: `min-width: calc(var(--control-md) * 2)` |
| M5 Knoten-Snapshot im Menü | ADDRESSED | `VaultTree.tsx:217-220`: `menuNode = findTreeNode(nodes, menu.node.id)`; `:292-293` rendern mit `menuNode` (Label und Einträge), `run`/`menuFor` arbeiten am Live-Knoten |
| M6 „Neuer Ordner“ im gebundenen Neu-Menü | ADDRESSED | `App.tsx:1082`: `disabled: newMenu.parentId !== undefined ? false : !canCreateFolder` |
| M7 Fokus-Rückkehr | ADDRESSED | Menü: `VaultTree.tsx:84-93` (Auslöser merken, per `requestAnimationFrame` nur fokussieren, wenn er noch im DOM ist und der Fokus auf `body` liegt), Auslöser gesetzt bei Menütaste (`:250`, `:268`) und „…“ (`:278`), nicht bei Mausklick. Dialog: `App.tsx:301-307` mit `data-node-id` am Namensknopf (`VaultTree.tsx:237`), gesetzt nur aus dem Baummenü (`App.tsx:1103`) |
| M8 Ledger-Minors | ADDRESSED / ACCEPTED | `TreeActionIcon.tsx:27, 32`: Klasse `tree-action-icon` entfernt. ↑ ↓ × mit `aria-label` bleiben wie im Review akzeptiert |

### 6.2 Geprüfte Risiken der Fixes

- **`runTreeAction` = altes `runAction`:** Zeilenweise verglichen. Reihenfolge (busy → hidden → blocked → switch), alle 14 Fälle und die Ziel-IDs sind identisch. `ctx.nodes` ist dieselbe `nodes`-Prop wie vorher (`ctxFor`, `VaultTree.tsx:188`). `runtimes` kapselt den alten Ausdruck (`expandedHosts` → `onExpand`, sonst `toggleHost`) unverändert. `onOpenFiles` wird weiterhin ohne `reuse` aufgerufen (R-TC-8). `notify(title, undefined)` → `notify.info(title, undefined)` ist gleichwertig zum alten `notify.info(title)` (`options?` in `notice-store.ts:64`). Keine Verhaltensänderung.
- **M2, Grenzfall „Gruppe nur mit unbekannten IDs, auf Standard zurückgesetzt“:** Die gespeicherte Gruppe wirkt in 0.39 bereits wie der Standard, der Anfangsentwurf ist also der Standard. „Standard wiederherstellen“ ändert den Entwurf nicht, die Gruppe wird nicht geschrieben und die unbekannten IDs bleiben im Vault. In dieser Version ist das ohne sichtbare Folge (Anzeige und Verhalten = Standard). Eine neuere Version zeigt danach weiter ihre eigene Belegung, obwohl der Nutzer in der älteren Version „Standard“ gedrückt hat. Das entspricht R-TC-14 („nur ergänzen“, eine ältere Version entfernt nichts, was sie nicht versteht) und betrifft nur gemischte Versionsstände. **ACCEPTED**, kein Fix. Abweichung zum Fix-Vorschlag („oder die zurückgesetzt wurden“): Zurücksetzen wird nicht gesondert verfolgt; nur dieser Grenzfall ist betroffen.
- **M5, Render-Schleife:** Keine. `menuGone` ist ein abgeleiteter Wert; der Effekt (`VaultTree.tsx:220`) setzt `menu` einmal auf `null`, danach ist `menuGone` `false` und der Effekt läuft nicht erneut. Im Zwischenrender verhindert `menu && !menuGone` (`:292`) das Rendern mit `undefined`. Das Wurzelmenü (`node: null`) ist nicht betroffen. Der Effekt umgeht `closeMenu`, `menuTrigger` bleibt dann gesetzt, wird aber beim nächsten `openMenu` (`:214`) überschrieben; der Auslöser gehörte meist zum gelöschten Knoten und ist nicht mehr im DOM. Harmlos.
- **M7, Dialoge und Umbenennen:** `ContextMenu` ruft `onClose()` vor `onSelect()` (`ContextMenu.tsx:98, 105`), der Fokus wird erst im nächsten Frame gesetzt und nur, wenn `document.activeElement` `body` ist. Umbenennen ersetzt den Namensknopf durch das Formular, der Auslöser ist dann nicht mehr verbunden (`isConnected`). Lösch- und Einstellungsdialog öffnen per `showModal` im selben Commit und halten den Fokus, damit greift die Rückkehr nicht. Mausklick setzt keinen Auslöser. Klick außerhalb auf eine nicht fokussierbare Fläche holt den Fokus zur Zeile zurück; das ist erwünscht. Kein Konflikt gefunden, ein Restpunkt siehe N1.
- **M1, Doppelung mit nativem `contextmenu`:** Keine. Das native Ereignis der Menütaste bzw. von Shift+F10 hat `button !== 2`, `isKeyboardContextMenu` liefert dafür immer `true`, und der Zeilen-Handler (`VaultTree.tsx:226`) bricht ab. Kein Vorfahre hat einen eigenen `isMenuKey`-Handler (nur `ContainerDock`, `DetailDock`). Der Namensknopf hat seinen eigenen Handler, ist kein Kind des `span`, eine Doppelung zwischen den beiden ist ausgeschlossen.

### 6.3 Neue Befunde (nur im Fix-Diff)

**Critical:** keine. **Important:** keine.

**Minor**

**N1 – `treeReturnNodeId` wird beim Sperren nicht gelöscht.**
`src/renderer/src/App.tsx:732` setzt beim Sperren `setAppDialog(null)` und löscht `settingsReturnFocus`, aber nicht `treeReturnNodeId` (`:176`). *Fehlerszenario:* Baummenü → „Einstellungen…“ öffnet den Dialog, der Vault sperrt per Zeitablauf, der Nutzer entsperrt und öffnet später die Einstellungen (Strg+,). Beim Schließen setzt `closeDialogs` zuerst den Fokus auf den Auslöser der Einstellungen und im selben Frame danach auf die alte Baumzeile (`:304-307`). Der Fokus landet in der Baumzeile statt dort, wo der Nutzer war. Keine Ausführung, nur Fokus. *Fix:* In `afterLock` (`:732`) zusätzlich `treeReturnNodeId.current = null;`, optional auch in `openSettings` (`:293`).

### 6.4 Restbefunde für den Nutzer

- N1 (Minor, Fokus nach Sperren), einzeilig behebbar, blockiert nicht.
- M2-Grenzfall (ACCEPTED): „Standard wiederherstellen“ auf einer Gruppe, die nur IDs einer neueren Version enthält, lässt diese IDs im Vault stehen. In 0.39 ohne sichtbare Folge.
- M8 (ACCEPTED): ↑ ↓ × als Textzeichen mit `aria-label`.
- Abnahmepunkte 3 (Abbrechen/Esc), Fokus-Rückkehr (M7) und Menütaste auf Zeilenknöpfen (M1) haben keine Unit-Tests und bleiben bei der run-app-Szene T10 bzw. der Sichtprüfung der Portable-Exe.

### 6.5 Endurteil

**ready** · 0 Critical · 0 Important · 1 Minor (neu: N1) · alle 10 Befunde ADDRESSED (M2-Grenzfall und M8-Rest ACCEPTED)
