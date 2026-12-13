# Pass 69 — printing and print output (throwaway data only)

Local e2e only. Olive Owner on throwaway **P69ZIG307e**. Vault testers not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present, P19 pin intact. Throwaways wiped (`e2e-p69%` **0**, `P69ZIG307e` projects **0**, leftover objects **0**, Plot jobs only **P12Pass12Job**). Did not post tokens or invite links.

**How:** Vite **5173 / 3000 / 5174**. Playwright Chromium `channel: chrome`. `window.print` stubbed so the OS dialog never hangs. Browser “Save as PDF” is `page.pdf({ printBackground: true, preferCSSPageSize: true })`. Seeded Pass 66’s known 6-page PDF (letter 1/4"=1'-0" with a **180 pt / 2.50 in** red **10'** line, rotated pages, A4, tabloid). 14 issues + a long comment + a photo. Walk pin on the 10' start. Plot empty B1 sheet, then Issue PDF.

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

Red line on paper measured on the 72 dpi raster (near-red run). Expected 1:1 = **2.50 in**.

## Is there a Print option?

| Surface | In-app Print? | What browser print / Issue actually wrote |
| --- | --- | --- |
| Survey **drawing** | **Ctrl+P** only. Share or export is Export PDF / XFDF / ZIP / PDF tools — **no Print**. Custom Print panel (`Letter / Tabloid / A4 / Arch D`) is compiled **off** (`PRINT_PANEL_ENABLED = false`). | 6-page **Letter** set, chrome **hidden**, white paper |
| Survey **project / Files** | **None** | 1 Letter page, **dark chrome** (sidebar, New / Import, Send to Plot) |
| Survey **issues list** | **None** (More is Export CSV) | 1 Letter page, dark chrome, 14 rows fit, Assignee column clipped |
| Survey **comment thread** | **None** | 1 Letter page, dark chrome, long comment **clipped**, photo thumb present, no page 2 |
| Survey **project report** | **None** — there is no report Print | same as Files chrome dump |
| Walkthu **walk** | Share menu **Print** and **Download PDF** | Both fail: *Could not load confirmed imported PDF edits for this PDF.* Browser print: Letter with **Home rail** still on the page |
| Plot **sheet** | Title-bar **Issue** (tooltip Ctrl+P). File menu: Rename / Save / Add a Sheet — **no Print** | **Issue PDF** = Arch D 36×24. Browser print = Letter screenshot of STENCIL chrome. Web Ctrl+P did **not** open Issue (`__printCalls` 0) |

## Page size / orientation / scale / chrome

| Output | Paper | Orient | 10' line on paper | Chrome | Dark pages | Header / page X of Y |
| --- | --- | --- | --- | --- | --- | --- |
| Survey drawing Ctrl+P | Letter 8.5×11 (pp. 2–3 **11×8.5** landscape) | mix | **2.57 in** (≈1:1) | **hidden** | Screen invert on; print **white** | none |
| Survey hub / issues / thread | Letter 8.5×11 | portrait | n/a | **sidebar + buttons** | avg RGB ≈ 33,33,45, **darkFrac 0.87–0.92** | none |
| Walkthu browser | Letter 8.5×11 | portrait | **1.92 in** (shrunk) | **Home rail + tab** | darkFrac **0.62** | none |
| Walkthu Print / Download PDF | — | — | — | — | — | failed, no file |
| Plot Issue PDF | **Arch D 36×24** | landscape | n/a (empty viewport) | title block only | white | **Sheet in Set 1 of 1**, job name, Drawing Scale **None** |
| Plot browser | Letter 8.5×11 | portrait | n/a | **STENCIL, SHEET, Issue** | light UI | none |

Tabloid and A4 pages in the known set printed as **Letter**. There is no way to pick Tabloid / 11×17 / A4 in the web app while the Print panel is off.

A `?testPdf=` Ctrl+P that did not wait produced one Letter page of *Document is still preparing for print — please cancel and retry.* Signed-in Ctrl+P that waited for `data-browser-print-ready` got the real 6 sheets.

## Cross-app consistency

The same letter 10' sheet:

- Survey Ctrl+P: white Letter, line **2.57 in**, chrome off.
- Walkthu browser print: dark Letter, line **1.92 in**, chrome on, pin visible.
- Walkthu **Print** (the real marked-up PDF): **did not run**.
- Plot Issue: Arch D title block, no plan (we did not Place the PDF). Plot’s print path is Issue, not browser print.

Issues / comments / a project report do not exist as print jobs in any app. Survey Export CSV is the issues list stand-in. Walkthu’s walk “report” is Download PDF / Print. Plot’s sheet “report” is Issue PDF.

## Attest (after wipe)

```
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed|pro|active
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
P19 Camera pin
e2e-p69% users=0  P69ZIG307e projects=0  walks=0  leftover objects=0
Plot-jobs: P12Pass12Job only
```
