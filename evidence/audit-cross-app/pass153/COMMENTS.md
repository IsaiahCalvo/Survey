# Pass 153 — Plot drawing aids on sheets (throwaway jobs)

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused. Vault Eddie / e2e-viewer untouched.

## GitHub

No new issues. Comments only:

- [Plot #641](https://github.com/IsaiahCalvo/Plot/issues/641#issuecomment-7692334976) (closed): local `2671aee1f` Issue PDF still drops lines, rectangles, text boxes, and callouts. Numbered notes and devices print.
- [Plot #793](https://github.com/IsaiahCalvo/Plot/issues/793#issuecomment-7692334982): current desk has no Dimension or Measure tool. Calibrate Drawing Scale is disabled without an underlay. Line Distance is paper inches, not a dimension entity.

Skipped: overlay covering devices is still #937 (no new surface). Cable is labeled Reserved · not authored in v1 (not a bug). Callout/text are not bound to a device id.

## What held

- Line, rectangle, text box, and callout draw and persist after reload.
- Notes frame + numbered note + marker persist.
- Snap on a door mark lands ~0.78 in from the device origin (box center).
- Hide Shapes removes geometry; notes and devices stay.
- Lock Shapes refuses draw (red Cannot draw).
- Delete shape removes one rectangle.
- Issue PDF includes P153NOTE and device tags C-1-01 / C-1-02 / D-1-01.

## What did not

- Issue PDF omits P153TXT and P153CALL (#641 on this SHA).
- No Dimension/Measure tool; Calibrate disabled without underlay (#793).
- No cable/conduit run (`cable: null`; Device card Reserved · not authored in v1).
- Place floor plan overlay still covers the cameras (#937); device drag did not move D-1-01; double-click entered Viewport instead of Edit text.
