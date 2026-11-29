# Survey #1727: [Tester] Survey: at phone width, a Pen stroke across a comment pin has a gap

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1727
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Set the window to phone width (here: Chrome DevTools iPhone 16, 393×852, touch).
3. Open a drawing that already has a comment pin (here: a GT pin on the Pass14 South Amboy Chain first-floor plan, in Lobby 101).
4. Arm Pen and draw a stroke that crosses the pin.

## What went wrong

The stroke has a gap where it crosses the pin (`phone-1657-zoom2.png`). The ink stops short of the pin and continues on the other side, as if the pin caught the pointer. This is not #1657 (eraser leaving the pin in place), which still passed at this width in the same session.

Survey Nightly. A new deploy of `271c310` (PR #1689) became ready at 6:18:39 PM ET; the prior Nightly SHA was `4f08def`. About 6:21 PM ET (America/New_York), Nov 25 2026.

## What it should do

The Pen stroke is continuous across the pin. The pin should not catch the pointer or cut a gap in the ink.

## Files

- `phone-1657-zoom2.png`
- `phone-1657-after2.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
