# Survey #1628: [Tester] Survey: Nightly /api/analytics/track returns 503

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1628
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and use the page (draw, select, and reload as in this pass).
3. Watch the browser console.

## What went wrong

The console showed 70+ 503 errors from /api/analytics/track. The app otherwise kept working.

Related: https://github.com/IsaiahCalvo/Survey/issues/1606 (closed) was CORS blocks when Nightly called https://surveytool.app/api/analytics/track. That was fixed in #1609 by sending events to Nightly's own /api/analytics/track. This is the follow-on: the Nightly endpoint is being called, but it returns 503. No open issue already covered the 503s.

Tested Nov 25 2026, about 3:14 AM ET.

## What it should do

Usage events posted to Nightly's own /api/analytics/track succeed, and the console is not filled with repeated failed requests.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
