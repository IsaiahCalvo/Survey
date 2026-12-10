# Pass 26 measurements

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only.

## Timings over 3 s (product path)

None. Keyboard sign-in, project pick, and Open walk in Survey and Walkthu were all under 2 s on the clean pass.

## Harness wait (not product)

- `survey-keyboard-signin`: 45025 ms — first attempt after 16 Tabs of trap-probe. Focus was on Terms of Service; typing/Enter took the guest path. The wait was for **Olive Owner** on the guest hub (timeout). Clean retry: **322 ms**, signed in.

## All timings (ms)

| key | ms |
| --- | --- |
| survey-keyboard-signin (contaminated) | 45025 |
| survey-keyboard-signin-fresh | 322 |
| survey-keyboard-project | 517 |
| survey-keyboard-open-walk | 1849 |
| walk-keyboard-signin | 287 |
| walk-keyboard-project | 1515 |
| walk-keyboard-open-walk | 1811 |
| plot-keyboard-tabs | 31 |
| notify-comment-mentions | 504 Gateway Timeout (~2.5 min then abort) |

## axe-core violation counts

| page | n | serious | moderate | top ids |
| --- | --- | --- | --- | --- |
| survey-signin | 3 | 1 | 2 | html-has-lang, landmark-unique, meta-viewport |
| survey-hub | 5 | 3 | 2 | html-has-lang, label-content-name-mismatch, landmark-unique, meta-viewport, nested-interactive |
| survey-files | 5 | 3 | 2 | same |
| survey-manage-team | 5 | 3 | 2 | same |
| walk-signin | 1 | 0 | 1 | meta-viewport |
| walk-projects | 2 | 1 | 1 | label-content-name-mismatch, meta-viewport |
| walk-project-detail | 2 | 1 | 1 | same |
| walk-share | 4 | 1 | 3 | label-content-name-mismatch, landmark-unique, meta-viewport, region |
| walk-settings | 1 | 0 | 1 | meta-viewport |
| plot-home | 1 | 0 | 1 | region |

## Focus traps (Tab × 14)

| dialog | escaped | notes |
| --- | --- | --- |
| survey-signin Welcome back | 0 | Email → password → Forgot password → Sign in → Google → Terms → Privacy → SSO → Create account, wrap stays in dialog |
| survey-manage-team | 0 | Invite, search, Users/Role/Added, More |
| walk-share | 0 counted | hops have `inDialog: null` — Share opened the export **menu**, not `role=dialog` |
