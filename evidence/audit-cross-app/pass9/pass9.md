# Pass 9 — viewers, pens, UI language, navigation

Local e2e. Olive Owner. Throwaway P12 `P15-once-292665.pdf` (1 page). Seed walk opened **read-only** only after Walkthru refused that PDF. SHAs unchanged: Survey `ae1e379ef` Plot `85c5d4a` Walkthu `ea1562f`. 17:34–17:41 UTC.

JSON: `pass9.json` `pass9-fill.json` `pass9-fill2.json`.

## Probe 1 — same file, three viewers

The same PDF does **not** open in all three.

| | Survey `P15-once` | Plot | Walkthru |
| --- | --- | --- | --- |
| Opens this PDF | yes | no — P12 shows `P14LiveWrite` title-block job; Place Floor Plan still file-store 503 | no — Upload **Could not prepare this upload** (2521 ms) |
| First paint | **1944–1947 ms** (canvas) | job sheet **2224 ms** (not the PDF) | seed PNG **12070 ms** (not the PDF) |
| Page flip | 1 page; Next **3408 ms**, still page 1 | 4 sheets A01–A03 / B01; not timed | `1 / 1` |
| Zoom smoothness | headless rAF after ctrl-wheel ~2000 ms (throttled; not a real fps) | Ctrl+wheel is the documented zoom | + clicks 260% → 1119% (8) → **1400%** cap |
| Max zoom | code 4000%; **2063% is already a white void** | code 3000% (`ZOOM_MAX=30`); cover at 31% | **1400%** (`MAX_SCALE=14`) |
| 400% crispness | typed 400%; heading/strokes readable, slightly soft | could not put this PDF at 400% | seed Cs still sharp at 1119% and 1400% (PNG letters, not this PDF) |
| Memory (used MB) | home 144 → open 155 → 400% 159 | home 275 → job 251 | home 48 → seed 62 → max 67 |

## Probe 2 — pens / handles / zoom parity

| | Survey | Plot | Walkthru |
| --- | --- | --- | --- |
| Pen | P (Draw group) | P on bottom dock | Draw tools group |
| Highlighter | H | HL (typed command) | Draw tools |
| Shape | R/O/G/K/L/A | CAD: W wall, L line, R rect… | Shape tools |
| Text | T | T / MT | Text tools |
| Eraser | E (not a top-bar button) | E Erase | under Draw |
| Extra | Counter, Lasso, Partial erase, Survey | Wall, Trim, Fillet, Offset, Hatch, Viewport | **Node**, Start, camera/mic rail |
| Select / handles | V; handle DOM count 0 this pass (Fabric grips) | V; CAD grips | Select + Node pins |
| Rotate/resize | Survey shortcuts sheet (nudge, bring forward) | RO / SC typed commands | not catalogued on seed |
| Snap | magnet on (`aria-pressed=true`); Shift 15/45/90 | F3 / F8 ortho / F10 polar | not on the walk chrome |
| Undo | Ctrl+Z, Undo/Redo in chrome | Ctrl+Z / Ctrl+Y | Undo/Redo in chrome |
| Ctrl-wheel | zooms (same as Plot sheet) | documented **Ctrl wheel** | +/− rail; 8 clicks 260→1119 |
| Pinch | not driven headless | not driven | not driven |

Gaps: Walkthru cannot take the Survey PDF so pen parity on **the same file** was Survey-only. Plot dock is CAD, not markup. Same unlabeled-icon family as #2166 / #2269 / #2270.

## Probe 3 — shared UI language mismatches

- **Shortcuts:** Survey M=Pan, V=Select, P=Pen, H=Highlighter. Plot M=**Move**, Pan=Space-drag, tools are typed commands then Enter (`W ↵`). Walkthru copies Survey’s group names (Draw/Shape/Text/Measure) plus Node.
- **Zoom keys:** Survey and Plot Ctrl++ / Ctrl+0 Fit. Walkthru rail 260%–1400%. Caps 4000 / 3000 / 1400 (#2110).
- **Empty:** Walkthru Templates **0**; P12 “Walkthroughs none linked yet”. Plot title block “No site address yet”. Survey “No labels yet”.
- **Errors:** Walkthru red **Could not prepare this upload**. Plot red **couldn't reach its online file store**. Survey Send to Plot still “Preparing…” (Pass 8).
- **Menus:** Survey Share or export. Plot Export… / Import a walk (.kvjob). Walkthru Share or export + Start.
- **Toasts / copy:** three different sentences for “the other app didn’t get the file”.

## Probe 4 — cross-app navigation

There is **no three-app switcher**.

| From → To (same P12) | Clicks | Notes |
| --- | --- | --- |
| Survey → Walkthru | 2 | Account menu **Open Walkthru**. No project id. Drops you on the walk list (#2202 / #2217). Then Projects + P12 = **4** to the same project. |
| Survey → Plot | none in the account menu | No **Open Plot** (#2107). Send to Plot does not open Plot. Plot drawings expander exists; Open Plot link not visible as a named control this pass. User changes host or already has a tab. |
| Walkthru P12 → Survey | 1 from that page | **Open in Survey** on `P15-once-292665.pdf`. From Walkthru home: Projects + P12 + Open in Survey = **3**. |
| Walkthru P12 → Plot | 1 from that page | **Open in Plot** on `P14LiveWrite`. Home → Projects → P12 → Open in Plot = **3**. |
| Plot → Survey or Walkthru | none | No Open Survey / Open Walkthru on the job or the landing. |

Plot landing Sign out is a header control, not a suite switcher.
