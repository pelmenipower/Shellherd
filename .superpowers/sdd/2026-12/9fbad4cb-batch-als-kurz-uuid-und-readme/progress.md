# Ledger: Batch als Kurz-UUID und README

Change-ID: 9fbad4cb-94a0-44f6-9a2d-0fb8fa354717
Batch: 2026-12 (Cut auf 1d91c3b8 in dieser Änderung)
Branch: `claude/2026-12/docs/9fbad4cb-batch-als-kurz-uuid-und-readme`

## Auftrag (Nutzer, 2026-12-17)
> 2. die batch sollte eine kurze uuid sein! 3. räum auf 4. die Reame zeig timmer noch auf 0.33! das sit falsch!

## Rulings
- Batch = erste 8 Hex einer UUID; `new-change.mjs cut` schreibt sie. Erster Cut in dieser Änderung (1d91c3b8).
- README-Wächter: `## New in x.y` muss zur Minor-Version passen (version.test.ts); Patch-Versionen dürfen ihn behalten.
- Aufräumen: 3 gemergte Branches gelöscht; 8 ältere (alle in main) nicht gelöscht – Freigabe fehlte (Klassifikator), beim Nutzer nachgefragt.
