# Pass 127 — big teams

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway 80 local members + 20 pending invites on `P127ZIG307e job`, wiped to leftover **0**. No Stripe. No real OAuth. No paid APIs. No real email (local Mailpit only). Emails masked or dotted in every published screenshot. No secret hunting.

Seeded on the local stack only: 80 `auth.users` (`e2e-p127-*`, wiped), roles owner / editor / commenter / viewer, two display names `Alex Kim`, unicode `Café Müller 李雷 naïve`, one 60-char name, one empty name, 20 pending invites, 39 walk shares, 30 `document_presence` rows, 80 document collaborators.

## Lists

| App | Surface | Count | Load | Search | Sort | Paging |
| --- | --- | --- | --- | --- | --- | --- |
| Survey | Manage team | 80 members · 20 pending (then 45 pending after bulk) | ~229 ms | Find a teammate filters members (2× Alex Kim); **pending invites stay** | Users / Role / Added work | One `overflow-y` list, no pages (`scrollH` > `clientH`) |
| Survey | Hub Team column | 80, `scrollH` 3145 vs 680 | already on screen | none | none | Slim-scroll, no pages |
| Survey | Project card avatars | 3 faces + numeral `80` | — | — | — | No `+N` glyph (Archive `teamAvatarSlots` does `+N`) |
| Walkthu | Share / Members | 80 rows | ~70 ms | **none** | none | Fits the panel as a long email list (emails redacted) |
| Plot | Members / Manage team | **absent** (local `.plt`) | — | — | — | File / Issue chrome only |

## Pickers and presence

| Surface | Result |
| --- | --- |
| Survey Issues assignee | 81 options, **no search**. Two identical `Alex Kim` rows. Nameless member uses the email local-part. Long name wraps. |
| Survey PDF `@mention` | Not reached (Comments rail opened Spaces). `matchPeople` still caps at 6 in code. |
| Survey issue comment `@` | No picker in that box. |
| Survey presence | `30 people on this document`, compact stack `+29`. Overflow list: two Alex Kim with no extra label, empty name → `Teammate`, long name ellipsis; ~10 of 30 rows fit. |
| Role change at 80 | Viewer → Editor ~884 ms; editor count 25 → 26. |
| Bulk invite 25 | ~16 s; result **0 of 25 invite emails sent**; 25 pending rows still created (45 open). No per-project member cap in UI (`company.seat_limit` only, not exercised). |

## Wipe / attest

| Check | Value |
| --- | --- |
| leftover `e2e-p127-*` after wipe | **0** |
| Eddie on P13 | editor |
| E2E Sample Project | unchanged |
| P19 rows | 0 |
| Plot jobs | `P12Pass12Job` only |
| JWT | 3600 before and after |
