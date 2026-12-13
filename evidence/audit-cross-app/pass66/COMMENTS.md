# Pass 66 GitHub return (copy bodies; do not post tokens)

## New issue — Plot

**Repo:** IsaiahCalvo/Plot
**Title:** `[Audit-CrossApp] Place floor plan then calibrate a 1/4" sheet reports 1" = 1'-10 1/2"`

**Body:**

**Severity:** medium

Pass 66, local e2e. Plot `2671aee1f` on **main**. Throwaway job **P66ZIG307eJob**. Letter PDF with a drawn **10'** line at **1/4"=1'-0"** (180 pt = 2.50 in paper). Did **not** click Sign in. Did **not** open P12Pass12Job. Did not use the production ref.

**Steps**
1. Place the letter PDF on Arch D. Plot fits it in the Viewport (`fitUnderlayInViewport`, height fill **23.44 / 11 = 2.131**).
2. Calibrate Drawing Scale on the printed 10' line. Type `10'`.
3. Drop cameras on the two endpoints.

**What went wrong**
The PDF title still says **1/4"=1'-0"**. Status and the Underlay card say **`1" = 1'-10 1/2"`**. Recalibrate preview: *Will set Drawing Scale to 1" = 1'-10 1/2"*.

Hand: fitted 10' line is **5.327** viewport inches, not 2.50 PDF inches. `paperInPerWorldIn` **0.044394** vs true quarter **0.020833**. Camera default 12" draws **0.533 in** on the sheet (12.67 px), not **0.25 in**. Distance between C-1-01 and C-1-02 is still **10.00 ft** in world units (5.32727 / 0.044394 = 120.00 in) — internally consistent with the fitted scale, **2.131×** off the title block. B2 copies the same scale (`sameUnderlaySource`). No coverage cones.

**Expected**
Calibrating a known 10' line on a 1/4" sheet should read **`1/4" = 1'-0"`**, or the UI should say the number is the scale of the fitted Viewport, not the PDF paper.

**Recommended fix**
Keep PDF paper inches through Place (1:1 with the source page), or show both “sheet scale” and “source scale”. Snap to `1/4" = 1'-0"` when the UV line is 2.50 in of the PDF page and the typed length is 10'.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass66

![Drawing Scale 1" = 1'-10 1/2" on a 1/4" letter sheet, C-1-01 and C-1-02 on the 10' line](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/40-plot-open-scale.png?raw=true)

![Calibrate 10' still previews 1" = 1'-10 1/2"](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/74-plot-10ft.png?raw=true)

## New issue — Plot

**Repo:** IsaiahCalvo/Plot
**Title:** `[Audit-CrossApp] Calibrate Drawing Scale rejects 10m; Survey and Walkthru accept metres`

**Body:**

**Severity:** medium

Pass 66, local e2e. Plot `2671aee1f`. Same throwaway 1:100 / 1/4" known PDF. Did **not** click Sign in. Did not use the production ref.

**Steps**
1. Calibrate Drawing Scale. Click the two ends of the known 10' (or 10 m) line.
2. Type `10m` in Length.
3. Type `10'` as a control.

**What went wrong**
`10m` never becomes a preview scale. The hint under the field is **Type a length such as 20' or 10'-6"**. `parseWorldInches` accepts `20'`, `10'-6"`, `10 ft 6 in`, bare `20` (as feet), and inches. No `m` / `mm` / `cm`. Survey on the A4 1:100 page of the same PDF reads **`10.00 m`**. Walkthru’s Page scale dialog includes a metre unit and a 1:100 preset.

Typing `32.808'` (10 m as feet) previews **`1" = 6'-1 7/8"`** (hand: 5.327 viewport in / 393.70 world in → 73.9 in per paper in, snaps to 6'-1 7/8"). So the only way to enter metric is to convert by hand, and that conversion is of the *fitted* line, not 10 m on the PDF.

**Expected**
`10m` / `10 m` should parse as 393.70 in (or 10 m) the way Survey `parseRealLength` does, and the preview should use that world length.

**Recommended fix**
In `parseWorldInches`, accept `m` / `mm` / `cm` (and `10m`). Keep the existing feet-inches examples. Preview in the same architectural label the desk already uses.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass66

![Length 10m: Type a length such as 20' or 10'-6"](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/73-plot-10m.png?raw=true)

![Length 10' previews 1" = 1'-10 1/2"](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/74-plot-10ft.png?raw=true)

## New issue — Walkthu

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Page scale Save toasts “Couldn’t save that stroke” and a 10' line stays 2.5 in (no scale)`

**Body:**

**Severity:** medium

Pass 66, local e2e. Throwaway **P66ZIG307e**. Walkthu `e3d5943`. Did not use production. Same known letter PDF as Survey (180 pt line = **10'** at 1/4"=1'-0", **2.50 in** at 1:1).

**Steps**
1. Open the throwaway walk. Pins sit on the 10' endpoints (left **11.765%** / top **27.778%** = 72/612 and 220/792).
2. Measure tools → Measure length. Chip: *No scale set. Lengths read 1:1. Set scale*.
3. Page scale… → Drawing scale **1/4" = 1'** → Save.
4. Click the two ends of the printed 10' line.

**What went wrong**
Save toasts **Couldn’t save that stroke. Try again.** The chip stays *No scale set*. The line label is **`2.5 in (no scale)`**, not **`10' 0"`**.

Survey on the same PDF, same 180 pt, after 1/4": **`10' 0"`** (and `10' 6"`, `10' 7"`, `100.00 sq ft`, A4 **`10.00 m`**). Walkthru ports `measure-scale.ts` from Survey, so the math is the same; the save path is not. `use-stroke-annotation-actions.ts` maps a failed create to that toast.

**Expected**
Save of 1/4" should stick. The next 180 pt measure should read **`10' 0"`**, matching Survey.

**Recommended fix**
Persist page scale without requiring a successful stroke row (or surface `result.reason` instead of the generic stroke toast). After a failed save, do not leave the chip saying no scale if the preset was chosen.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass66

![Page scale Save: Couldn’t save that stroke](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/62-walk-scale-set.png?raw=true)

![180 pt line still 2.5 in (no scale)](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/63-walk-measured-10ft.png?raw=true)

![Survey same line after 1/4": 10' 0"](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass66/shots/04-survey-10ft.png?raw=true)

## Skipped

- Survey lengths/area/metric/crop/rotate/reload matched expected. No open Audit-CrossApp scale-accuracy ticket to comment. Skip repeat-only “still correct.”
- Tabloid page 6 stayed `2.5 in (no scale)` after This-page 1/4" on page 1. Dialog offers **All N pages**; default is this page. Not filed.
- Walkthu #678 / #771 / #780: clip, label overlap, calibrate-with-a-line UX. This pass’s new fact is the stroke-save toast. New issue above.
- Plot #743 / #806 / #807: zoom / Issue PDF wrap / NTS. Not this fitted-scale label.
- Plot #840 skipped (repeat-only, nothing new this theme).
- Did not open live Plot Sign in or the production ref.
