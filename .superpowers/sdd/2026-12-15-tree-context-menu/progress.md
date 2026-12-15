# Ledger: Baum-Zeilen ohne feste Knöpfe, Rechtsklick-Menü überarbeiten

Branch: `claude/feature/tree-context-menu` (gestapelt auf `claude/fix/tree-delete`, PR #71)

## Auftrag (Nutzer, 2026-12-15)
- Neben dem Verbindungsnamen sitzen feste Plätze für Bearbeiten- und Verbinden-Knopf; dadurch wird der Name abgeschnitten.
- Starten per Doppelklick, Bearbeiten per Rechtsklick (Menü).
- Das Rechtsklick-Menü überarbeiten („dann gewinnen wir sehr viel“, „es gibt ein paar Ideen und Konzepte“).

## Stand
- [ ] Konzept (konzept)
- [ ] Spec
- [ ] Validierung (pruefer)
- [ ] Umsetzung
- [ ] Doku/Version
- [ ] Review, Fix-Welle, Nachprüfung
- [ ] PR

## Rulings
- Ruling: Branch gestapelt auf #71 — dieselben Dateien (VaultTree, Menü-Löschen) — Rebase, falls #71 sich noch ändert.

## Welle 0 (T3) – committet 37f01e0
## Welle 1 (T1, T2) – committet, typecheck + vitest grün (4223)
- Minor (T1): Icon-Pfade eigene Wahl, in der App noch nicht angesehen → Abnahme T10 Screenshots.
- Minor (T1): Klasse `tree-action-icon` ohne CSS-Regel → T7 nutzt oder entfernt.
- Minor (T1): Report-Datei nicht geschrieben (Agentenregel), Bericht nur als Nachricht.
## Welle 2 (T4, T5, T6) – committet, typecheck + vitest grün (4271)
- Minor (T4): Hint-Vorrang Sperrgrund > F2 > Connect-Hint > doubleClickHint > connectAllHint/Hostname.
- Minor (T4): edit/rename nur in „Verwaltung“; stehen sie in der Leiste, fehlen sie dort (Einmaligkeit).
- Minor (T5): Hoch/Runter/Entfernen als Textzeichen ↑ ↓ × mit aria-label; ggf. SVG in T9.
- Minor (T5): Vorschau nutzt eigene Regel `.tree-actions-preview .context-menu-bar-item` (ohne fixed Wrapper).
## Welle 3 (T7, T9, T8) – committet, grün (4280); Welle 4 (T10) – Szene grün, 0 CSP
## Review: 0 Critical, 2 Important, 8 Minor → Fix-Welle (592e679 Doku, bf4462a Code), grün (4293)
- Nach Fix: Szene `tree-actions` erneut grün, 0 CSP. Handprüfung: Menütaste auf „…“ öffnet das Menü (M1 ok).
- Restbefund (M7, Menü-Teil): Nach Esc im per Tastatur geöffneten Menü liegt der Fokus weiter auf body, nicht auf dem Auslöser. Ursache nicht geklärt (rAF-Refokus in closeMenu greift nicht). Verhalten wie vor dem Branch.
- Hinweis: `fakes.test.mjs` „reaches the Kubernetes API directly“ einmal Timeout (openssl), im Gesamtlauf danach grün.

## Nachtrag 1 (Nutzertest 0.39.0, 2026-12-15)
- Spec: docs/superpowers/specs/2026-12-15-tree-context-menu-followup.md (Rulings R1–R5)
- Ruling: Kein konzept-Lauf — Nutzerwünsche sind konkret, Auslegung als Rulings in der Spec — Kosten: Nachbesserung, falls Auslegung falsch.
- [ ] Validierung  - [ ] Umsetzung  - [ ] Doku  - [ ] Review/Fix/Nachprüfung  - [ ] exe
- Nachtrag 1: Validierung bcad6e5; Welle 1 (T1 07530d6, T2 6051656, T3 43650c8), Welle 2 (T4 8cf51bf, T5 d4becfa); Review ed75adb (I1 + M1–M3); Fix ac74861, b8058c8; Nachprüfung: ready, 0 Befunde. vitest 4304, run-app tree-actions grün.
- Ruling: 600 ms Pause in der Szene vor Rechtsklick nach Menütaste — DEDUPE 500 ms in kube-menu-trigger — für Nutzer folgenlos (Nachprüfung ACCEPTED).
- Behoben nebenbei: alter Restbefund M7 (Fokus nach Esc) und N1 (treeReturnNodeId beim Sperren).
