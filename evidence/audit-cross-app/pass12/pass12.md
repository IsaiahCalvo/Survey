# Pass 12 — Office exports, Slow 3G / offline, 220-page parity

Pulled origin first. Auditor-only. Did not click Connect / Link Microsoft / OneDrive / Entra. Did not sign vault testers into production. Local e2e stack did not finish (`LegacyStartDbSetupError` on `supabase start`); Kong never came up, so Olive was not used. Survey `?testPdf=` (mock Dev Test User, developer tier) and Walkthru `/try` (no account) and Plot local `.plt`. Protected seed untouched.

Running SHAs 2026-12-10:

| App | SHA |
| --- | --- |
| Survey | `c27c2d7c6` (origin/main) |
| Plot | `2671aee1f` (origin/main) |
| Walkthu | `29e3048e6` (origin/master) |

JSON: `pass12.json`. Viewport 1440×900. Evidence shots in `shots/`, files in `exports/`.

## 1. Walkthu #890 / round-trip

**Blocked.** Local e2e stack never became healthy, so vault testers were not signed in. Last live fail remains Pass 12 first run 2026-12-07 on Walkthu `51516af`: New Walkthrough in Project **5550 ms**, toast “Could not save to the project. Try again.” Issue **#890 is closed Done** (2026-12-07 22:21Z) with only the Pass 11 “still” comment — no passing live retest on record. HEAD is now `29e3048`. Round-trip note+photo on P12 was not run. Survey #2239 / #2199 stay blocked.

## 2. Office PPTX / XLSX (no OneDrive)

Did not click Save to OneDrive / SharePoint, Connect Microsoft, or Link Google.

| App | Result |
| --- | --- |
| Survey | **PPTX works.** More export options → Export PDF… → Export as Download PowerPoint (.pptx) → Export. **7332 ms.** File `clickable-link-test-flattened.pptx`, **293690 bytes**, zip with `ppt/slides/slide1.xml` (1 slide). One-click toolbar download is still annotated **PDF**, not PowerPoint. |
| Survey | Export data (.xlsx) is the survey-items spreadsheet. Not on `?testPdf=` (no items). Not timed. |
| Walkthru | `/try` Share is **Download PDF** and **Print** only. Code hides PowerPoint and Excel for device files. Signed-in Share (PPTX/XLSX) was not retested without local auth. Dec 7 signed-in seed: Share listed both; PPTX download timed out at 90 s on a 57-node walk. |
| Plot | **No PowerPoint** on `main` (local shop-drawing desk). **Excel works:** Schedules → Camera Schedule → Export .xlsx. **15799 ms.** File `P12Pass12Plot Camera Schedule.xlsx`, **1631 bytes**, real `xl/` workbook (empty Tag/Type/Sheet/Description header). |

## 3. Slow 3G then offline

Chrome Slow 3G after first paint (2000 ms RTT, 50 KB/s). Full reload **under** Slow 3G does not finish the Vite SPA in 90 s (empty body). That is the local dev graph, not Nightly.

After load, no full navigation:

| App | After-load Slow 3G | Offline | Recover |
| --- | --- | --- | --- |
| Survey `?testPdf=` | Home click **2871 ms**, hub still painted | Footer **Offline · Developer** in **32309 ms**. Ctrl+C clipboard empty. | **1671 ms**, footer **Synced · Developer** |
| Plot / Walkthru | Full goto under leftover throttle **90000 ms** timeout (dev). Did not re-apply Slow 3G on a fresh context. | — | — |

Copy did not keep a clipboard payload. No typed edit was made while offline (no Olive / no P12). #2208 rename TypeError was not retested.

## 4. 220-page PDF parity

Fixture `debug/fixtures/P12-220-pages.pdf` (untracked, not committed).

| App | Open | Memory | Flip |
| --- | --- | --- | --- |
| Survey `?testPdf=P12-220-pages.pdf` | **5633 ms**, pager 1 / 220 | **227 MB** used | Next page to **12 / 220** in **9638 ms**, **237 MB** |
| Walkthru `/try` | **4347 ms**, 1 / 220 | **113 MB** | PageDown **1783 ms** stayed on 1 / 220. Pager 1/220 is on screen. |
| Plot Place floor plan | Add Sheet, then underlay **15349 ms**. Rail: `P12-220-pages.pdf · page 1 of 220`. Viewport shows PAGE 1 / 220. | **13–184 MB** (heap after place) | Still **page 1 of 220** — same as Plot #796 (one page placed). |

Walkthru signed-in home Upload of this PDF was **Could not prepare this upload** on 2026-12-07 (Olive, 8082 ms). Not retested signed-in this pass.

## Not a new issue

Survey PPTX downloading a PDF on Dec 7 was the one-click **Export annotated PDF** control, not the Export PDF dialog. With Export as PowerPoint selected, the file is a real `.pptx`.
