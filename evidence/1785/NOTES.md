# Survey #1785: [UI] Survey: sign-up "I agree" checkbox is 13px on a phone

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1785
State when backfilled: closed

## Steps taken

1. Open Survey signed out.
2. Set the window to 400px wide (phone).
3. Open Create account.
4. Inspect the "I agree" checkbox and read its box size.

## What went wrong

On the Create account dialog, the "I agree to the Terms of Service and Privacy Policy" checkbox is 13x13 pixels. That is far under the 44px touch size the suite already uses for frequent phone controls.

This is not covered by #1777, which is about the Sign in dialog and the sidebar at 640px wide. This control is only on Sign up. It is also 13x13 on the desktop dialog.

## What it should do

Size only: a tap target about 44px tall, the same rule as #1777 and Walkthru #405. No new layout or wording.

## Files

- `04-signup-phone400.png`
- `05-signup-desktop.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
