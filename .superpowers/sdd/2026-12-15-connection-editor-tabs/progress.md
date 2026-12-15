# Ledger: Verbindungseditor in Tabs, Löschen ohne Aufklappen

Branch: `claude/feature/connection-editor-tabs` (gestapelt auf `claude/feature/tree-context-menu`, PR #72)

## Auftrag (Nutzer, 2026-12-15, wörtlich)
> die einstellungen einer SSH verbindung, kubernertex oder sonwas . sollte alles einem ähnlichen Prinzip und tabulatorischen aufbaeu  anpassen. Ich will nicht aufklappen müssen pder "verbidnugenn verwalten" aufklappen umd dies ezulöschen! das ist blöd!

## Stand
- [ ] Konzept  - [ ] Spec  - [ ] Validierung  - [ ] Umsetzung  - [ ] Doku/Version  - [ ] Review/Fix/Nachprüfung  - [ ] PR/exe

## Rulings
- Ruling: eigener Branch gestapelt auf #72, eigene Version (minor) — #72 bleibt separat testbar — Kosten: zusätzlicher Retarget.
- Konzept, Spec 209d3cf, Validierung 5b5a44a; Welle 1 (T1 6de3c64, T2 ccc0fd6, T5 3bdd9bb), Welle 2 (T3 a8498a2, T4 06ee751); Review: 0/0/3 Minor; Fix 7a3b90d; Nachprüfung ready.
- run-app grün: editor-tabs, jump-form, kube-direct, kube-links, tree-actions, import; 0 CSP. sync-keep-sessions (Linux) nur gelesen.
- Hinweis: 4 Zeit-Tests (secret-mask, import-openssh/mremoteng, fakes) flaken unter Volllast, isoliert grün.
