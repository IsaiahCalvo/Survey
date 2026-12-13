# Pass 62 — sharing / public / guest access

Local e2e only. Throwaways **`e2e-p62-owner@example.test`**, **`e2e-p62-other@example.test`**, **`e2e-p62-member@example.test`**. Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p62%` auth **0**, `P62ZIG307e` projects **0**, walks **0**, today’s anonymous guests **0**). Did not post tokens or invite links. Token `P62ZIG307e`. JWT 3600.

Playwright Chromium `channel: chrome`. Guest-links flag via `localStorage survey.flag.guest-links=1` (rollout, no `defaultOn`). Copied invite URLs in product code still use the production origin; this pass opened **local** `/invite/<token>` and `/?guest=` only.

## What a visitor can do

| Path | Who | Time | What they see |
| --- | --- | ---: | --- |
| Survey `/?guest=` (viewer) | signed-out | **37 372 ms** | Join as guest → **P62ZIG307e sheet.pdf**, banner **View-only access**, badge **Guest: P62 guest**. Hub **1 file**. No secret-job in chrome. |
| Same after revoke, tab left open **8 s** | that guest | 8000 | PDF **still on screen**. |
| Reload `/` after revoke | that guest | — | Spinner **Opening P62ZIG307e sheet…**. Badge still **Guest: P62 guest**. (This frame does not show the empty-hub copy.) |
| Expired `/?guest=` | signed-out | — | Still mints anonymous **Guest: P62 expired** / **Synced · Free**, then **This guest link has ended or was turned off**. |
| Guess `/?guest=deadbeef…` | leftover guest | — | No join card (already a guest session). |
| Survey `/invite/<32-hex>` | signed-out | **1 657 ms** | **Sign in to accept this invite**. No emails, no og tags, no production host in HTML. |
| Same invite, **8 s**, already signed in as Other | Other | 8000 | **Still** **Sign in to accept this invite**. Session from hub is ignored. |
| Email-bound invite to Other | Other, 8 s | 8000 | Same Sign in card. |
| `/?guest=` editor, already signed in as Other | Other | **3 646 ms** | URL becomes `?docId=<sheet>`. Hub **0 files**, **No documents yet**, **Upload a PDF**. SQL `document_guests` has **P62 Other**. Secret-job not listed. |
| Walkthu `/guest#token=` | signed-out | — | Join card → **Open walkthrough** works on this stack (anonymous sign-in **on**). **Start**, pin **C**, 402%. |
| Walkthu `/shared/<token>` | signed-out | **3 901 ms** | **This page isn't here**. Vite `/api/_page-data/shared/` **404**. RPC `get_public_share_walkthrough` **does** resolve with the local service role. Prefix (8) and row UUID also 404. |
| Plot `/shared/<token>` | n/a | — | Same landing as `/`. Did not click **P12Pass12Job**. |

## Guessable IDs / REST

| Probe | Result |
| --- | --- |
| Anon `GET` projects, documents, project_invites, document_invites, walkthru.share_links, walkthrough_shares | **200 `[]`** |
| Anon `GET` document_guest_links | **401** permission denied |
| `/shared/<8-char prefix>` | **This page isn't here** |
| `/shared/<share row uuid>` | **This page isn't here** |
| `/invite/<first 8 of 32>` | Same Sign in card as a live token (page does not resolve until after sign-in) |
| Guest / share / invite token lengths | 64 / 32 / 32. Prefix is not enough on Walk. |

## Revoke / remove already-open tab

| Action | Open tab after 8 s | After reload |
| --- | --- | --- |
| Revoke Survey guest link | PDF still shown | Spinner **Opening P62ZIG307e sheet…** |
| Delete member collab row | Member still on **P62ZIG307e job**, Team still lists them | **0 projects** / **No projects yet** |
| Revoke Walk guest link | Test navigated to `/guest` first (join card). Not a clean live-viewer kick. | Join card again |

## Leaks / og / expiry

- Signed-out guest HTML: no owner email, no Other/Member emails, no secret-job chrome. The red **secret-job must not leak** line is **printed on the shared PDF**, not a second project.
- Invite HTML: no emails, no og tags (`title: Survey`).
- Walk 404 page og: generic **Walkthru \| Site walks on your floor plans** (no walk name). `robots` empty.
- `get_public_share_walkthrough` (service role) returns `owner_id` and `storage_path` (`<owner>/<walk>/raster/…`). No emails, no signed storage URL. Vite page-data did not serve this JSON here (404).
- Expired guest link still creates an anonymous session, then the ended card.

## Plot

No public share / invite / guest route. `/shared/…` is the landing card. Recent list includes local **P12Pass12Job** — not opened.

## Skipped

Did not re-file Pass 32 / #2500 “PDF guest works; next open after revoke ended.” Did not file Walk `/shared` 404 as a product bug (local Vite `SUPABASE_SERVICE_ROLE_KEY` in process env does not match Kong; RPC with the e2e service role returns the walk). Did not comment #1017 (Walk live-viewer revoke not cleanly proven). Did not comment #1034 (empty Add plan; public viewer never mounted). Walk Home from a guest was not reached (Home stayed on the walk). PDF upload and Issues CSV n/a.

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p62%` users **0**. `P62ZIG307e` projects **0**. Walks **0**.
