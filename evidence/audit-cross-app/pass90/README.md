# Pass 90 — Keyboard shortcuts across Survey, Walkthru, and Plot

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P90 Alpha** on throwaway **P90ZIG307e job**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin (empty name), or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p90.mjs` then `/tmp/p90b.mjs` / `/tmp/p90c.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. P12Pass12Job still the only Plot job folder. Screen-reader / tab-order was Pass 63; skipped.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## Shortcut table (sheet + code)

| Action | Survey | Walkthru | Plot (this desk) |
| --- | --- | --- | --- |
| Select | V | V | V |
| Pen | P | P | P |
| Rectangle | R | R | (dock; no letter) |
| Ellipse | O | O | **O = Offset** |
| Line | L | L | L |
| Arrow | A | A | A |
| Text | T | T | **T = Trim** |
| Callout | Q | Add key (none) | **Q = Cloud** |
| Eraser | E | E | E toggle Erase |
| Highlighter | H | H | (dock) |
| Pan | M / Space hold | Space hold (Pan tool has Add key) | none (Space unused) |
| Undo / Redo | Ctrl/⌘ Z · Shift+Z / Y | same | same (skipped in fields) |
| Delete | Delete / Backspace | Delete / Backspace | Delete / Backspace **with confirm** |
| Select all | Ctrl/⌘ A on Pages panel (viewer also selects marks) | Ctrl/⌘ A every node and mark | Ctrl/⌘ A |
| Save | Ctrl/⌘ S | not listed | auto **Saved** |
| Search | Ctrl/⌘ F | Ctrl/⌘ G / F3 next match | Search is a field, not a chord |
| Snap | Shift+S | Shift+S | magnet / **F3 on Nightly** (#741); this desk shows Snap on, no sheet |
| Help sheet | ? / Ctrl/⌘ / ; can remap | ? / Ctrl/⌘ / ; can change or clear tool letters | **none** (?, F1, Alt+Q did nothing) |
| Escape | deselect / put the tool down | stop drawing / drop the pick | leave tool / prompts |

Survey sheet text: “To change a shortcut, click it, then press the new keys.” Walkthru: “Click a key to change it.” Plot: no remap.

## What held

- Survey `?` opens **Keyboard shortcuts** on Linux with **Ctrl** (not ⌘). Mac user agent opens the same sheet; hub search chip is **⌘K**. You can remap (except Space / Esc / Delete / Backspace / ?).
- Survey **R** arms Rectangle (`aria-pressed=true`). **Ctrl+F** opens in-app **Search text**, not the browser find bar.
- Typing **keepV** then **V** and **Delete** in a Survey text box left **keepVv** in the box; Text stayed armed. Walkthru text box also kept **keepVv**. Plot **Search Blocks** kept **Vv** and left Select armed until Search was blurred.
- Walkthru `?` lists Pen **P**, Text **T**, Undo **Ctrl Z**, Pick every **Ctrl A**, and **Add key** on tools with no default letter.
- Plot landing lists **P12Pass12Job** in Recent. Live Sign in was not clicked. After **T** (Search unfocused) the HUD is **Click the piece to trim**. After **P** it is **Set the first point** / Pen. Status **Saved**.
- JWT **3600**. Eddie still **editor**. Sample still **E2E Sample Project**. P19 name still empty.

## What broke

- **T / O / Q are not the same job.** Survey and Walkthru: T Text, O Ellipse, Q Callout. Plot: T Trim, O Offset, Q Cloud. Pan is M+Space / Space / nothing. Select-all is Pages-only in the Survey sheet, every mark in Walkthru and Plot.
- **This Plot desk has no shortcuts sheet.** `?`, F1, and Alt+Q did not open one. Nightly had a sheet (#784, closed). Character keys cannot be turned off (WCAG 2.1.4). Survey and Walkthru can remap.
- Snap is still Shift+S in Survey/Walkthru and F3 in Plot Nightly (#741). This desk shows **Snap on** with no sheet to read.

## Filed

- Plot [#934](https://github.com/IsaiahCalvo/Plot/issues/934) — T / O / Q (and pan / select-all) clash
- Plot [#935](https://github.com/IsaiahCalvo/Plot/issues/935) — no shortcuts list; letter keys cannot be turned off

## Not filed / comments

- Plot #741 snap mismatch — still true; comment only.
- Plot #784 Nightly sheet vs live keys — this desk has no sheet, so those row mismatches do not apply here.
- Walkthu #856 Pan twice / no Pen — Pen **P** is on the sheet now.
- Survey #2556 / #2552 copy and print chords — nothing new.
- Pass 63 tab order / screen reader — skipped.
