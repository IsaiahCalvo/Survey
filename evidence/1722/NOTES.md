# Survey #1722: [Tester] Survey: at phone width, markers are tiny dots that are hard to tap

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1722
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Set the window to phone width (here: Chrome DevTools iPhone 16, 393×852, touch).
3. In a new Project (here: Pass23 Phone Chain), add the Walkthru walk Pass14 South Amboy Chain (3 Nodes: Camera, Door, Intercom).
4. Open the drawing. Try to tap an imported marker (for example Lobby Cam Quokka) to select it.

## What went wrong

The three imported markers draw as tiny pale dots with no category symbol (`chain-markers-on-plan.webp`). They are hard to tap. A missed tap placed a new marker (Camera 1) instead of selecting Lobby Cam Quokka (`chain-accidental-marker.webp`). The missing category symbol also shows at desktop width; the hard-to-tap dots and the accidental extra marker were seen at phone width.

No open issue about marker size or symbols was found. (A earlier pass noted that hand-placed markers draw as square dots and imported ones as round symbols, and did not file that shape difference.)

Survey Nightly `4f08def`. About 6:13 PM ET (America/New_York), Nov 25 2026.

## What it should do

Imported markers are large enough to tap, show their category symbol, and a near miss selects the marker instead of placing a new one.

## Files

- `chain-markers-on-plan.webp`
- `chain-accidental-marker.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
