# Ansicht samt Verbindungen schließen, Nachfrage abschaltbar (0.44.0)

Branch `claude/feature/close-view-and-confirm`. Basis ist `claude/feature/workspace-rework` (PR #80, bereit, noch nicht gemergt). Der PR geht nach dem Merge von #80 direkt gegen `staging`.

## Auftrag (Nutzer, 2026-12-17, wörtlich)

> wenn ich was schließe fragt er nach. das will ich in den einstellun abschalten kölnnen. ist etwas nervig. und ich will gesamte ansichte schließen. da wird aber immer nachgefragt wenn > 1 verbindugnen vorhnden ist

## Ist-Zustand (Code)

- Die Einstellung gibt es schon, sie heißt `confirmBeforeClosingSession` und ist voreingestellt aktiv. Sie steht aber unter **Einstellungen → Vault** als „Vor dem Trennen laufender Sitzungen nachfragen“ und ist damit kaum zu finden. Sie gilt für das Schließen eines Tabs (`App.tsx:665`), für Workspace-Wechsel und -Schließen sowie für Nebenfenster.
- **„Ansicht schließen“** beendet heute keine Sitzung. Die Tabs wandern in die Nachbaransicht (`terminal:views.closeTitle`). Eine ganze Ansicht samt Verbindungen zu schließen geht nur Tab für Tab, und bei aktiver Einstellung fragt die App bei jedem Tab nach.

## Umfang

1. **Einstellung auffindbar:** Der Haken zieht nach **Einstellungen → Verbindungen** (Sitzungsverhalten) und bekommt den Text „Vor dem Schließen laufender Verbindungen nachfragen“ (en: „Ask before closing running connections“). Der Hinweis sagt, wofür er gilt: Tabs, Ansichten, Workspace-Wechsel, Nebenfenster. Er wird weiterhin im Vault gespeichert. Datenmodell und Feld bleiben unverändert.
2. **„Ansicht mit Verbindungen schließen“:** neuer Eintrag im Ansichtsmenü (Rechtsklick auf eine Ansicht) neben „Ansicht schließen“.
   - Er schließt alle Tabs der Ansicht und entfernt die Ansicht. Ist es die einzige Ansicht, bleibt sie leer bestehen.
   - **Genau eine Nachfrage für die ganze Ansicht**, und nur, wenn die Einstellung aktiv ist und mindestens ein Tab läuft. Der Text nennt die Zahl der laufenden Verbindungen („3 aktive Verbindungen werden beendet.“). Ist die Einstellung aus, wird ohne Nachfrage geschlossen.
   - „Ansicht schließen“ ohne Verbindungen (Tabs wandern weiter) bleibt unverändert.
3. Ein Workspace, der dadurch geändert ist, bekommt wie gewohnt die Markierung „geändert“. Ein Nebenfenster mit derselben Ansicht ist nicht betroffen, gilt also nur fürs Hauptfenster (Ruling).
4. Doku (handbuch, manual, CHANGELOG DE/EN), Version 0.44.0, run-app-Abnahme.

## Rulings

- **R1:** Die Einstellung zieht um, statt doppelt aufzutauchen, mit neuem Text und gleichem Feld. Grund: kein zweiter Schalter für dasselbe. Kosten: Nutzer, die sie unter „Vault“ suchen, finden sie dort nicht mehr. Ein kurzer Satz im CHANGELOG weist darauf hin.
- **R2:** Eine Nachfrage pro Aktion, nie eine pro Tab. Grund: Der Nutzer empfindet die Mehrfachfrage als nervig.
- **R3:** Nur im Hauptfenster. Grund: Nebenfenster haben eigene Tabs und Ansichten, die passen nicht in diesen Umfang. Kosten: Dort später nachziehen.

## Abnahme

1. Die Einstellung steht unter Einstellungen → Verbindungen und ist abschaltbar. Ist sie aus, schließt ein Tab ohne Nachfrage.
2. Rechtsklick auf eine Ansicht mit drei laufenden Verbindungen → „Ansicht mit Verbindungen schließen“ fragt genau einmal, nennt 3 und schließt dann Ansicht und Sitzungen. Ist die Einstellung aus, kommt keine Nachfrage.
3. „Ansicht schließen“ verhält sich wie bisher.
4. Typecheck und vitest sind grün. run-app ist grün, mit 0 CSP-Meldungen.
