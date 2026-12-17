# Ledger: Workspaces übersichtlich machen

Branch: `claude/feature/workspace-rework` (Basis: staging 0.42.0; PR direkt gegen staging)

## Auftrag (Nutzer, 2026-12-17, wörtlich)
> Workspace speichern und laden ist Unübersichtlich. Es fühlt sich an als ob man etwas angefangen hat und es nicht zuende gebracht hat. ich habe mehrere Workspaces die dev oder DEV heißen. Aber mir fehlt heir das tatzächliche mhrwert. bzw der Mehrwert geht durch die unübersichtlichiet verloren. lass usn das optimieren.

## Stand
- [ ] Konzept  - [ ] Spec  - [ ] Validierung  - [ ] Umsetzung  - [ ] Doku/Version  - [ ] Review/Fix/Nachprüfung  - [ ] PR/exe/Nutzertest

## Rulings
- Konzept + Spec 2f21293, Validierung (4 Blocker, 4 Wellen). W1: T1 f56e136, T2 071a5dd. W2: T3 2956f99. W3: T4 (s. git log).
- Minor T4: „Speichern und wechseln“ auf den aktiven Workspace speichert nur (kein Neuladen des alten Stands) — bewusst abweichend vom Wortlaut, verhindert Verlust.
- Minor T3: `.workspace-duplicate-hint` braucht höhere Spezifität wegen `.confirm-dialog p`.
