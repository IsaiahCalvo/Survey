# Pass 121 — export then re-import round trip

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P121ZIG307e` / `P121RoundTrip` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Export-alone and import-alone from earlier passes were not re-run as inventories.

Throwaway owner was a local `example.test` user on the e2e stack only.

## What round-trips

| Path | Kept | Lost / changed |
| --- | --- | --- |
| Survey annotated PDF of imported Cloud/shape annots → re-import | 6/6 types (Square×2, Circle×2, Polygon, PolyLine). Same rects. Same RGB (196,39,71). Rotation 0. Viewer shows the same six Clouds | No unicode text (fixture annots have empty contents; Text tool did not land a mark). XFDF / review ZIP downloads not captured this pass. No XFDF import in the UI |
| Survey flattened PDF | File writes (15 259 B) | **Blank page.** 0 PDF annotations. pdftoppm and pdftocairo: 0 non-white pixels. Marks are not burned in |
| Plot `.plt` copy | Byte-equal JSON. 1 sheet, 2 devices, 1 underlay, layers | Native format; opening the copy is the round trip |
| Plot Camera Schedule `.xlsx` → second job import | Tag `C-1-01` / `C-1-02`, Type `C`, unicode description `café Δ 日本語 P121` (openpyxl) | **Placement.** Source C-1-01 on B1 at ~10.49in, 5.02in. After import both Unplaced. New device ids. Underlay and Issue PDF are not in the xlsx. UI copy: “Excel cannot place or move a Device on the plan.” Footer: Applied Excel · 2 Unplaced Devices |
| Plot Issue PDF | 1 Arch D page. pdftoppm shows underlay, camera C-1-01, red square, title block | Schedule unicode is not in PDF text. Scale None. pdftotext of the title block is mirrored. No PDF annotations |
| Walkthru PDF import | — | Same **Could not prepare this upload** as [#1054](https://github.com/IsaiahCalvo/Walkthu/issues/1054). Seeded walk opens empty (Add plan). Share menu has no Download PDF. Node list CSV is headers only (131 B) |

## Independent tools

- pdfjs-dist (Uint8Array, not Buffer) + `pdftotext` + `pdftoppm` + `pdftocairo` + `pdfinfo` + openpyxl.
- Source fixture `debug/fixtures/e2e/cloud-export-all-shapes.pdf`: 14 776 B, 1 page, 6 annots.
- Annotated export: 14 799 B, 6 annots, rectsEqual true, colorsEqual true.
- Flattened export: 15 259 B, Form none, 0 annots, blank raster.
- Plot xlsx sheet title `Camera Schedule`. Rows Tag/Type/Sheet/Description with unicode in Description.

## Walkthru exports on an empty walk

Share or export (no floor): Share walkthrough, Download PowerPoint, Excel, node list, live Excel, Send to Plot, Send to Survey, Download job file (.kvjob). **No Download PDF** (`canExport` is false without a floor). Node CSV header: Node, Category, Plan, Page, Building, Wing, Floor, Location, X (%), Y (%), Notes, Photos, Videos, Audio clips, Talked about at, What was said — zero data rows.

## Caption checks

Every kept `shots/*.png` matches `captions.json`. Walk “after note” and “open plan” were recaptioned to the empty-walk frames. Flattened rasters were recaptioned to blank, not “marks still visible.”

## Protected / wipe

Eddie `editor` on P13. Sample `E2E Sample Project`. P19 `0` rows. Plot jobs only `P12Pass12Job`. Leftover `e2e-p121-*` users `0`. JWT `3600` before and after grant.
