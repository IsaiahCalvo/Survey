# Pass 28 — billing, session, company

Local e2e only. Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Vault testers Olive / Eddie / Vera plus Fran Free. Throwaway **P28ZIG307e** / **P28 Alpha Co** / **P28 Beta Co** removed. E2E Sample Project left untouched. No production writes. No real Stripe. Harness stayed in `/tmp`.

## What was probed

1. Billing and plan gates: Olive Pro vs Free footer, Subscription cards, Fran Free templates, Send to Survey / Send to Plot, local checkout/portal probes.
2. Sign-out and JWT: Survey sign-out while Walkthu and Plot stay open; expire access token; GoTrue global logout; corrupt JWT.
3. Company: unique one-company-per-user, no switcher, Walkthu Settings has no Company tab, REST leak checks for Alpha/Beta projects and walks.

## Outcome in one page

- Plan is per app store, not per account. Olive: Survey Subscription **Pro $12 Current plan**, hub **Synced · Pro**. Walkthu Subscription **Free Current**, hub **Synced · Free**. Plot landing has no sign-in and no plan. Fran Free: Templates **Saving needs Pro**. Local `create-checkout-session` and `create-portal-session` timed out at **8,005 / 8,004 ms**.
- Cross-app send never checks the other app's plan. Walkthu Send to Survey opens the picker then **Kal Voe transfers need a shared account** (**4,073 ms**). Survey Send to Plot leaves the Survey tab for the Plot app origin; local Vite refuses it (**3,064 ms**). `suite_transfers` stayed **0**.
- Survey sign-out shows Welcome back. Walkthu stays **e2e-owner / Synced · Free** with no reload and after reload. Plot never had an account. Expired access token refreshes in **1,100 ms** and keeps Olive. Global logout then refresh is **400 refresh_token_not_found**. Corrupt JWT shows Welcome back (**3,086 ms**).
- A person can belong to only one company (`organization_members_one_company`). No switcher. Walkthu Settings has no Company section, so the selected company cannot carry. Olive does not see **P28 Beta Only** (REST `[]`); Eddie does not see **P28 Alpha Only** (REST `[]`). Walks stay with their owner/org.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
