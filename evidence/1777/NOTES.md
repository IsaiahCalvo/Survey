# Survey #1777: [UI] Survey: sign-in dialog and sidebar controls are under 44px at 640px wide

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1777
State when backfilled: closed

## Steps taken

1. Open Survey Nightly signed out.
2. Make the window 640x626.
3. Open Sign in (sidebar button) and inspect the controls above.

## What went wrong

At 640px wide, the controls on the signed-out Home and the sign-in dialog are small for a finger. The suite already treats 44px as the touch size for frequent controls (Walkthru #405, Walkthru PR 328).

## Where and how big (measured in the browser)
- Dialog close x: 24x24
- Select button: 28x28
- Sidebar Sign in button: 147x32
- New project button: 99x28
- Forgot password? link: 111x19
- Privacy Policy link (in the line under Google/Microsoft): 76x14
- Email and password fields: 38px tall
- Sign in, Continue with Google, Continue with Microsoft: 40px tall

## What it should do

Size only: about 44px tall for buttons and fields, and a bigger hit area for the small links. Copy what the rest of the suite does for touch (Walkthru #405). No new layout or wording.

Caveats: this was a narrow desktop window, not a phone or touch emulation, so it may not show the real phone layout. Please decide whether 640px should count as a touch width. I could not sign in (#1773), so nothing signed-in was checked.

## Files

- `01-signin-modal-top.png`
- `02-signin-modal-scrolled-cloudflare-error.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
