# Pass 130 GitHub

## New

- Plot [#945](https://github.com/IsaiahCalvo/Plot/issues/945) `[Audit-CrossApp] Add Sheet drops extra clicks while busy with no wait message`

## Comments

- Walkthu [#892](https://github.com/IsaiahCalvo/Walkthu/issues/892#issuecomment-7687043171) Pass 130: signed-in REST bursts (20 walks, 50+20 Survey issues) all 201, no 429, no user-facing limit sentence.

## Skipped

- Survey #2544 Retry-After: no real HTTP 429 this pass (20 sign-ins, 70 issue inserts, 20 walk inserts). Pass 79 already covered intercepted 429 copy. Repeat-only, skipped.
- Invite Mailpit 0: send path is `send-invite-email` edge function, not GoTrue SMTP; not a new rate-limit surface.
- Survey UI 50 creates matching DB: createBusy serializes; not a bug.
- Rename last-write-wins: expected.
- Walk New mash creating only one walk: navigation away from Home, not a lost REST write.
