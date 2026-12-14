# Pass 146 — multi-page drawings and comparing versions

Local e2e only. One throwaway owner, one 22-page mixed PDF (Letter / Tabloid / landscape, rotations, PageLabels i/ii/iii then A-101…A-119), two versions linked with `supersede_document`. Vault testers untouched. JWT 3600. leftover 0 after wipe. P12Pass12Job never opened.

## GitHub

- New: Survey #2624 — PDF page labels (i, A-101) are ignored; jumper, Pages strip, search, and version compare all use 1–n
- Comment: Survey #2142 — same-file version overlay works on this 22-page mixed set (letter p1 and tabloid p11); View still has no two-sheet overlay; Walkthru and Plot still have none
- Comment: Plot #758 — three-sheet throwaway A1/A2/A3 still has no Overlay or Compare; tabs switch Sheet 1 of 3 → Sheet 2 of 3

Skipped as repeat-only: Survey #2615 / #2616 (this pass did not use Upload as new version), #2133 (jumper height not measured).

## What held

- Next, Previous, jump to 22, and PageDown all move the 22-page set. Search `P146FIND` hits FRONT / MID / LAST on pages 1, 11, and 22.
- Pages strip thumbs match letter pages 1–4 and later 20–22. Scrolling the strip loads the end thumbs without changing the canvas page.
- After supersede, Versions lists v2 current and v1 (both 22 pages). Compare v1 with v2 overlays page 1 at 71% and page 11 (tabloid) at 46%. Red NEW IN REV-B is the v2-only layer.
- Plot tabs A1 / A2 / A3 work (Sheet 1 of 3 → Sheet 2 of 3). P12 stayed listed and unopened.

## What did not

- PDF `/PageLabels` (i, A-101) never appear. The jumper is digits-only; typing A-101 stays on page 22.
- Manual zoom is not kept when jumping to a different page size (199% on letter page 1 → 63% on tabloid page 11). Next/Prev on same-size pages stayed at 96%.
- Cloud tool was armed; no Survey cloud ink landed, so markup-on-page was not proven.
- Walkthru P146-MULTI-FLOOR had three seeded floors but no floor assets: empty black canvas, no floor names, no overlay.
- Plot desk has Place floor plan and no Overlay. Survey View still has no two-sheet compare (#2142).
