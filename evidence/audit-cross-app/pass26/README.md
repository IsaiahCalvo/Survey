# Pass 26 — sharing retest gate, notifications/email, accessibility

Local e2e only. Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Vault testers Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P26 Mail 307e** and guest `p26-guest@example.test` were created and removed. E2E Sample Project left untouched. No production writes. No real Stripe. No live mail provider. Harness scripts stayed in `/tmp` and were not committed.

## What was probed

1. Diff Survey `c27c2d7c6` → `2790cd579` and Walkthu `29e3048` → `d16d60b2`. Retest Walkthu #1015–#1018 only if sharing code changed.
2. Invites, mentions, assignment, and share emails plus in-app notices. Local Mailpit on the e2e Docker network. Sender name, branding, deep link, unsubscribe. Do links open the right app and record.
3. Keyboard-only sign-in, project picker, and Files / walk link in all three apps. axe-core counts per page. Focus traps in modals.

## Outcome in one page

- Sharing diffs are **CI only** (Survey 7 workflow/test-guard files, 174+/28−; Walkthu 2 workflow files, 16+/1−). No sharing-named product files. **#1015–#1018 not retested.**
- Local mail is dead. Mailpit **0** messages before and after UI invite/assign. `email_send_events` **0**. `POST /functions/v1/notify-comment-mentions` **504** upstream timeout. GoTrue has no SMTP host (`GOTRUE_MAILER_AUTOCONFIRM=true`). Edge has no mail API key. Templates were rendered locally only.
- Sender names disagree: suite templates `Kal Voe — Survey|Walkthru|Plot`; mention/assign function From name **Survey**. Accents disagree: Survey `EMAIL_CORAL` is `#8b6500` (gold, still named coral); Walkthru `#ba4f2c`; Plot `#0062e6`. No template has an unsubscribe link. Mention/assign `mentionLinkOrigin` rewrites any origin not on a two-entry hosted allow-list to the first hosted Survey origin, so a local comment email would not open this stack. Walkthu company fallback is unstyled HTML that says **Walkthrough** and links **`/settings`**.
- `/settings` in Walkthu is **This page isn't here.** Real settings is `/?section=settings`. Company Accept invite uses `/settings`.
- Keyboard: Survey sign-in **322 ms** (Olive Owner). Walkthu sign-in **287 ms**. Survey project pick **517 ms**. Walkthu project pick **1515 ms**. Walkthu Open walk **1811 ms** opened Untitled walkthrough. Survey Open walk **1849 ms** stayed on Survey Files (Open walk still points at the hosted Walkthru origin; same as Pass 25 / #2458). Plot has **0** sign-in buttons; 12 Tabs land on **New Project**.
- Survey Welcome back and Manage team traps: **escaped=0**. Walkthu Share click opens the export **menu** (Share walkthrough / PowerPoint / Excel), not a `role=dialog` invite form. Trap hops `inDialog: null`.
- axe: Survey hub/files/manage-team **5** each (`html-has-lang` from `<html>` with no `lang`, `meta-viewport` `user-scalable=no`, `nested-interactive`, `label-content-name-mismatch`). Walkthu sign-in **1**, projects **2**, share menu **4**. Plot home **1** (`region`).
- Assignment UI works: ISS-1 **P26 assign me** shows **Eddie Editor**. No in-app bell on Eddie's hub (section failed on duplicate Activity tabs before the Eddie page). Mailpit still 0.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`. Email fixtures in `emails/` are redacted (hosted origins replaced with `hosted-*.example`).
