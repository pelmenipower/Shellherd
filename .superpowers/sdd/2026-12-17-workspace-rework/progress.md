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
- Review: 0 Critical, I1 Menü-Layout, I2 Fokus, 5 Minor. Fix 313d5b2. Nachprüfung: ready, N1 (Grid-Regel griff nicht, Spezifität) + I2-Szenenprüfung fehlte.
- Ruling: N1 durch Entfernen der toten Grid-Regel gelöst statt Spezifität anzuheben — der einzeilige Look (Name, Badge, Zusammenfassung rechts) ist im Screenshot sauber und kompakter — Kosten: Menü weicht leicht von Willkommensseite/Verwalten ab.
- I2-Fokusprüfung in `closeManage` (screens.mjs) ergänzt; Block `workspaces` grün, 0 CSP.
