# Pass 66 — measurement, scale and units accuracy

Local e2e only. Throwaway **`e2e-p66-owner@example.test`**. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present, P19 pin intact. Throwaways wiped (`e2e-p66%` auth **0**, `P66ZIG307e` projects **0**, Plot jobs only **P12Pass12Job**). Did not post tokens or invite links.

**How:** Vite **5173 / 3000 / 5174**. Playwright Chromium `channel: chrome`. Seeded a 6-page known PDF (`p66-known.pdf`): letter 1/4"=1'-0" with a 180 pt / 2.50 in **10'** line, 189 pt **10' 6"**, 189.9 pt rounding to **10' 7"**, 180×180 pt **100.00 sq ft**; A4 1:100 with 283.4646 pt **10.00 m**; `/Rotate 90` page; 1" crop; tabloid mixed size. Plot: letter PDF fitted into an Arch D viewport, calibrated 10' on LINE10 UV, cameras on the endpoints.

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

Hand math: 1/4"=1'-0" is **18 pt/ft**. 1:100 is **28.346… pt/m**. Survey `formatMeasureLength(189.9, quarter)` = **10' 7"**.

## Survey (testPdf + signed-in throwaway)

| Case | Expected | Actual | Shot |
| --- | --- | --- | --- |
| No scale, 180 pt | `2.5 in (no scale)` | `2.5 in (no scale)` | `02-survey-noscale-10ft.png` |
| 1/4" restamp, 180 pt | `10' 0"` | `10' 0"` | `04-survey-10ft.png` |
| 189 pt | `10' 6"` | `10' 6"` | `06-survey-round.png` |
| 189.9 pt rounding | `10' 7"` | `10' 7"` | `06-survey-round.png` / `07-survey-area.png` |
| 180×180 pt area | `100.00 sq ft` | `100.00 sq ft` | `07-survey-area.png` |
| Zoom 138% | same four captions | same | `08-survey-zoom.png` |
| A4 1:100, 283.4646 pt | `10.00 m` | `10.00 m` | `11-survey-metric-10m.png` |
| Cropped page, 180 pt | `10' 0"` | `10' 0"` | `13-survey-crop.png` |
| `/Rotate 90` 180 pt page-space | `10' 0"` | `10' 0"` (printed line is vertical) | `12-survey-rotated.png` |
| Signed-in reload | `10' 0"` | `10' 0"` | `21-survey-reload.png` |
| Tabloid page 6 after This-page 1/4 on page 1 | `10' 0"` if all-pages; `2.5 in (no scale)` if this-page | `2.5 in (no scale)` + *No scale set* | `80-survey-tabloid.png` |

Scale dialog has **This page** / **All N pages**. Default is this page, so mixed-size page 6 staying 1:1 is that default, not a silent loss of the letter scale. Export annotated PDF was not captured (hub file row not visible on the second sign-in). Reload of the signed-in letter page kept `10' 0"`.

## Walkthru

Pins (CSS `%`, 4 dp) vs 72/612 and 220/792:

| Pin | Expected | Actual | After zoom |
| --- | --- | --- | --- |
| 10 ft start | left **11.765%** top **27.778%** | **11.765%** / **27.778%** | unchanged |
| 10 ft end | **41.176%** / **27.778%** | **41.176%** / **27.778%** | unchanged |
| square center | **26.471%** / **61.869%** | **26.471%** / **61.869%** | unchanged |

Pins sit on the printed endpoints (`31-walk-pins.png`). View rotation control was not hit (`data-view-rotation` null).

Measure length + Page scale 1/4" + two clicks on the 180 pt line: expected **`10' 0"`**. Actual **`2.5 in (no scale)`**. Chip still *No scale set. Lengths read 1:1.* Toast **Couldn’t save that stroke. Try again.** (`62-walk-scale-set.png`, `63-walk-measured-10ft.png`). Survey on the same PDF reads `10' 0"`.

## Plot (did not click Sign in; opened only `P66ZIG307eJob`)

Letter 8.5×11 PDF fitted into Arch D viewport 32.6×23.44 in (`fitUnderlayInViewport`, height fill). Fit ratio **2.131**. Printed 2.50 in 10' line occupies **5.327** viewport inches.

| Quantity | If PDF paper 1:1 | Actual (fitted viewport inches) |
| --- | --- | --- |
| `paperInPerWorldIn` | 0.020833 (`1/4" = 1'-0"`) | **0.044394** |
| Status / Drawing Scale | `1/4" = 1'-0"` | **`1" = 1'-10 1/2"`** |
| Recalibrate 10' preview | `1/4" = 1'-0"` | **Will set Drawing Scale to `1" = 1'-10 1/2"`** |
| Camera drop size (12" world) | 0.25 in | **0.533 in** (on-screen 12.67 px) |
| C-1-01 → C-1-02 world | 10.00 ft | **10.00 ft** (5.32727 / 0.044394 = 120.00 in) |

PDF title still says `1/4"=1'-0"`. B2 copies the same scale (`sameUnderlaySource`). No coverage cones. Cursor world readout after Viewport: `Plan x 28'-1" y 12'-9"`.

`10m` in the length field: preview **Type a length such as 20' or 10'-6"** (reject). `parseWorldInches` has no metre branch. Survey/Walkthu 1:100 presets accept metres. Typing `32.808'` (10 m as feet) previews `1" = 6'-1 7/8"` (hand: 5.327 / 393.70 in = 73.9 in/in → 6'-1.9", snaps to 6'-1 7/8").

## Attest (after wipe)

```
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed|pro|active
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
P19 Camera pin
e2e-p66% users=0  P66ZIG307e projects=0
Plot-jobs: P12Pass12Job only
```
