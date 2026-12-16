# Ledger: Ordner mit eigenen Symbolen und Farben

Branch: `claude/feature/folder-appearance` (Basis: `claude/feature/multi-user-server`, PR #77 → staging; PR dieses Branches erst nach Merge von #77, direkt gegen staging)

## Auftrag (Nutzer, 2026-12-16, wörtlich)
> Ordner Können andere Icon bekommen (mehr als die Verbindungen) und auch Farben!

## Vorab im selben Branch (kleine Fixes, direkt)
- cfc1670 Editor: lokale Shells „Verbinden“ statt „Shell starten“ (Nutzer: „Andere Knopftexte“)
- 9322228 „Leerer Bereich“: + neben dem Titel (flex:1 doppelt)

## Stand
- [x] Konzept  - [x] Spec  - [x] Validierung  - [x] Umsetzung  - [x] Doku/Version  - [x] Review/Fix/Nachprüfung  - [ ] exe/Nutzertest (siehe Verlauf)

## Rulings
- Ruling: ein Branch für Fixes + Feature, PR direkt gegen staging nach #77 — Stapel-Merges sind beim Nutzer schiefgegangen — Kosten: PR-Diff zeigt bis zum Merge von #77 mehr.

## Verlauf
- [x] Konzept (research)  - [x] Spec d0a6ef2  - [x] Validierung a3dd015 (B1 R3 neu gefasst: alte Clients überspringen still, kein Abbruch; B2–B4)
- [x] Welle 1: T1 d833429, T2 8a98c41  - [x] Welle 2: T3 c3ca820, T4 0298229, T5 ede8ae0  - [x] Welle 3: T6 27c7ebe (0.42.0)
- [x] Review: 0/0/5 Minor (M2 ACCEPTED: Kontrast hell wie bei Verbindungsfarben)  - [x] Fix-Welle (U1 M1/M3 8c8e1ee, M4/M5 a7e4040)  - [x] Nachprüfung: ready  - [ ] exe
- PR #79 direkt gegen staging (nach Merge #77, Release 0.41.0).

## Rulings (aus Spec und Validierung)
- R1 Obermenge der Verbindungssymbole (20). R2 Farbe nur aufs eigene Symbol, keine Vererbung. R3 (neu) Clients ≤ 0.41 übernehmen nach gestaltetem Ordner nichts mehr (überspringen als unlesbar), Hinweis „alle Geräte auf 0.42“. R4 Farbe nur per Farbwähler.
- R5–R10 siehe `docs/superpowers/specs/2026-12-16-folder-appearance-validation.md` (u. a. R7 striktes z.enum, R8 nur Baum braucht Symbol/Farbe).
- Minor T6: leeres `style=""` nach „Standardfarbe“ (React), Vault bleibt sauber — ACCEPTED.
