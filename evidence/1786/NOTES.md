# Survey #1786: [UI] Survey: on a phone the Reset password dialog sits mid-screen, unlike Sign in

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1786
State when backfilled: closed

## Steps taken

1. Open Survey signed out at 400px wide.
2. Open Sign in, and look at where the dialog sits.
3. Open Forgot password, and look at where that dialog sits.

## What went wrong

On a phone-width screen, the Reset password dialog floats in the middle of the screen. The Projects heading, search box and New project button show clearly above it, and there is empty space below it.

The Sign in dialog on the same width is top-aligned and fills the height, so the two account dialogs do not sit the same way.

## What it should do

The Reset password dialog should sit the same way as Sign in: top-aligned and filling the height. SUITE-RULES, "Test reports on looks": two screens doing the same thing differently. No new UI.

## Files

- `02-signin-phone400.png`
- `03-forgot-phone400.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
