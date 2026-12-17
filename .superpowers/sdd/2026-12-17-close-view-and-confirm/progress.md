# Ledger: Ansicht samt Verbindungen schließen, Nachfrage abschaltbar

Branch: claude/feature/close-view-and-confirm (Basis workspace-rework / PR #80; PR nach dessen Merge direkt gegen staging)

## Auftrag (Nutzer, 2026-12-17, wörtlich)
> wenn ich was schließe fragt er nach. das will ich in den einstellun abschalten kölnnen. ist etwas nervig. und ich will gesamte ansichte schließen. da wird aber immer nachgefragt wenn > 1 verbindugnen vorhnden ist

## Rulings
- Ruling: kein konzept-Lauf — Umfang klein und im Code eindeutig (Einstellung existiert, Ansicht-schließen verschiebt Tabs) — Kosten: Nachbesserung bei falscher Auslegung.
- Spec aa4404f, Validierung (5 Blocker, 3 Wellen). W1 f0b6144, 3aa7643; W2 3d39fec; W3 70581fe (0.44.0). Review 11a16db: 0/0/4 Minor. Fix (screens.mjs) M1/M2. Nachprüfung: ready.
- Hinweis: run-app host-keys vor workspaces/tree-actions lässt diese scheitern (lockere Vorbedingung screens.mjs:1656) – eigenes Härtungsthema, nicht dieser Branch.
