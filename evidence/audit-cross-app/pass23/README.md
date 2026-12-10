# Pass 23 — billing, search, export

Local e2e only. Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Vault testers Olive / Eddie / Vera. Throwaway `p23-free@example.com` was created and removed. E2E Sample Project left untouched. No production writes. No real Stripe. Harness scripts stayed in `/tmp` and were not committed.

## What was probed

1. Billing and plan limits: Survey 1-project Free cap, Walkthru 2-document Free cap, whether a plan change in one app is seen in the others (SQL / Auth metadata mocks only).
2. Search across apps: project name `P13`, issue `ISS-11`, walk name `Untitled`, plus request counts while typing.
3. Data export / portability: Survey Download my data, Walkthru Settings, Plot landing, and whether `export-account` includes walks / issues / suite links.

## Outcome in one page

- Olive is **Pro** in Survey (`user_subscriptions`) and **Free** in Walkthru (empty `app_metadata.account_plan`). Plot has no account and no plan.
- Free caps fire in each app on that app’s store. Survey: 1-project toast. Walkthru: third upload blocked, SQL stayed at 2 walks.
- Local mock: flipping `user_subscriptions` to Pro updates Survey only. Flipping Auth `app_metadata.account_plan` to Pro updates Walkthru after re-login. Checkout function times out (~8 s). Company seats stay an Enterprise start form on Pro.
- Search is per-app name match. Survey Documents ignores project and issue names (0 API). Projects search finds `P13` by project name. Walkthru does not find `P13` or `ISS-11`. Plot has no job search.
- Survey Download my data cannot reach `export-account` (~18 s banner). The collector has no `walkthroughs`, `project_items`, or `project_walkthroughs`. Walkthru Settings has no Download my data. Plot jobs are local `.plt` files.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
