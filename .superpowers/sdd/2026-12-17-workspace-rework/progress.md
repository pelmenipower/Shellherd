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
- Nachtrag 1 (Farbe, Verbindungsliste): Spec e29a2f0, Validierung 0052e0a (B1 Merge feldweise nur color). W1 04d0a72, dd0197c; W2 24288ed, 5f4d64b; W3 7a0db89. Review: I1 Menü-Bildlauf, M1–M3; Fix b3837a5. Nachprüfung: ready, N1 (Namen mit Badge auf ~55 px gekürzt).
- N1 direkt behoben: Menübreite 290 → 340 px, `title` mit vollem Namen je Eintrag (Test). Ruling: kein neues Token, bestehender Einzelwert angepasst — Kosten: Wert bleibt hart kodiert wie zuvor.
