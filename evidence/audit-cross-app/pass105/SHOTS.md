# Pass 105 shots

Magenta bars are Playwright masks over the email field. No throwaway address is readable.

| file | caption |
| --- | --- |
| `10-silent-refresh.png` | Survey issue after client expires_at was forced past; refresh allowed, JWT config still 3600 |
| `11-clock-forward.png` | Survey after Playwright/CDP clock jumped past 3600s with JWT config still 3600 |
| `12-issue-blocked-refresh.png` | Survey Welcome back and 0 projects after a 401 refresh during an issue title edit; email field masked |
| `13-issue-after-resignin.png` | Survey after re-sign-in lands on Files; the issue draft was not retried |
| `14-issue-revoked-session.png` | Survey Welcome back and 0 projects after local refresh tokens were revoked mid-issue; email field masked |
| `20-markup-before.png` | Survey PDF open with P105 seed markup before the session is killed |
| `21-markup-after-expire.png` | Survey PDF still open with Your sign-in expired banner and Welcome back on top; email field masked |
| `22-autosave-typing.png` | Survey Welcome back after an uncommitted issue title; typed autosave text is gone and the list is 0 projects |
| `30-upload-stalled.png` | Survey Files review dialog for the 6 MB PDF while still signed in, before Upload |
| `30-upload-review.png` | Survey Files review dialog for package2-rev4.pdf after expires_at was gutted; owner chip still says signed in |
| `31-upload-after-expire.png` | Survey Welcome back plus Couldn’t add the document after Upload on a dead session; 0 projects |
| `40-walk-before.png` | Walkthu open walk still signed in (Start, P chip) before the session is killed; floor PDF visible |
| `41-walk-photo-after-expire.png` | Walkthu after a dead session: still on the walk with Start and no sign-in prompt |
| `50-plot-before-save.png` | Plot Camera Schedule description filled P105 EXPIRED SAVE before Ctrl+S |
| `51-plot-after-save.png` | Plot Camera Schedule after Ctrl+S; local job shows Saved with P105 EXPIRED SAVE and no auth calls |
