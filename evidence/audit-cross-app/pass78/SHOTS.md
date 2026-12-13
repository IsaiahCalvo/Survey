# Pass 78 screenshots

Every file listed here was opened and matches this caption. Blank `13b` and harness-miss `33` / `41` are not cited.

| File | Caption |
| --- | --- |
| `shots/10-survey-empty.png` | Survey Settings → Connected services. **Kal Voe account** Signed in as **e2e-p78-a@example.test**. **Microsoft Not linked** / Link Microsoft. **Google Not linked** / Link Google. |
| `shots/11-survey-after-link-ms.png` | After Link Microsoft (provider aborted). Chrome **This site can’t be reached**. Authorize URL asks **User.Read Files.ReadWrite.All Sites.ReadWrite.All openid profile offline_access**. `redirect_uri` is production ref (not `127.0.0.1:5173`). |
| `shots/12-survey-after-link-google.png` | After Link Google on the local stack: red **Unsupported provider: provider is not enabled**. Rows still Not linked. Local Kong identity authorize used scopes `openid email profile`. |
| `shots/13-survey-error-access-denied.png` | After `/?error=access_denied` while signed in: **Welcome back** / Sign in. No “Microsoft access was declined” copy. Signed out. |
| `shots/20-survey-reconnect-stub.png` | Stub `connected_services` with empty metadata: Microsoft **Sign-in ran out. Reconnect to keep OneDrive syncing.** Reconnect. Google Not linked. |
| `shots/21-survey-linked-stub.png` | Stub far-future `expires_at` plus `STUB` keys: Microsoft **Linked as p78-stub-ms@example.test · OneDrive** Unlink. Hub chip **P78 Stub MS**. |
| `shots/22-survey-after-unlink.png` | After Unlink with no confirm dialog: Microsoft **Not linked** / Link Microsoft. SQL row count 0. Hub chip still **P78 Stub MS**. |
| `shots/30-walk-empty.png` | Walkthru Settings → Connected services. Same three rows. Microsoft / Google **Not linked**. |
| `shots/31-walk-after-link-ms.png` | After Link Microsoft (popup stubbed to a local fake authorize URL). Settings still **Not linked**. No declined copy yet (poll still running). |
| `shots/32-walk-linked-stub.png` | Mocked sheet-sync status connected: Microsoft **Linked as p78-stub-ms@example.test · OneDrive** Unlink. Google Not linked. |
| `shots/33b-walk-unlinked.png` | After Unlink (no extra confirm): Microsoft **Not linked** / Link Microsoft. Mock disconnect flipped status. |
| `shots/34-walk-reconnect-stub.png` | Mocked sheet-sync status `{error, code: reconnect}`: **both** Microsoft and Google show **Sign-in ran out. Reconnect to keep … working.** |
| `shots/40-survey-has-connected-row.png` | Survey still has a `connected_services` Microsoft row: **Reconnect**. |
| `shots/41b-walk-not-linked-while-survey-has-row.png` | Same user in Walkthru: Microsoft **Not linked**. Survey’s row does not appear. |
| `shots/50-plot-landing.png` | Plot local landing. **New Project** / Open…. RECENT lists **P12Pass12Job**. No Sign in. No Connected services. Did not click Sign in. Did not open P12Pass12Job. |
| `shots/60-walk-finish-cancelled.png` | Local `google-connected.html?result=cancelled&provider=msgraph`: **Microsoft was not connected** / You stopped before saying yes. |
| `shots/61-walk-finish-no-access.png` | Local finish `result=no_access`: **Microsoft was not connected** / Walkthru needs permission to open your files… |
| `shots/62-walk-finish-failed.png` | Local finish `result=failed`: **Something went wrong** / Microsoft did not finish connecting. |
| `shots/63-walk-finish-google-cancelled.png` | Local finish Google cancelled: **Google was not connected**. |
| `shots/64-survey-finish-cancelled.png` | Survey local finish cancelled: **Microsoft was not connected** / try again from Survey. |
| `shots/65-survey-finish-no-access.png` | Survey local finish no_access: Survey needs permission to edit Excel files… |
| `shots/66-survey-finish-failed.png` | Survey local finish failed: **Something went wrong**. |
