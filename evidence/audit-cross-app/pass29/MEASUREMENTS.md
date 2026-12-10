# Pass 29 measurements — local e2e only

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P29ZIG307e proj** / walk / issue removed. Vault testers and E2E Sample Project left intact. No production writes. Mailpit `127.0.0.1:8025` was down (`000`).

## Timings over 3 s

| Step | ms |
| --- | ---: |
| Sign-in Olive + Eddie (isolated contexts) | 9,421 |
| Olive issue title save (Enter) | 321 |
| Eddie Issues list waiting for Olive’s title (never) | 10,000 |
| Eddie reload + reopen Issues (then saw the title) | 5,520 |
| Eddie Walkthu project details after Olive’s title | never (no issue list) |
| Both save ISS-1 at once | last write `EDDIE-WIN`; Olive UI stayed `OLIVE-WIN` |
| Eddie markup wait (Live sync offline banner) | 12,083 |
| Eddie markup reload | 3,617 |
| Survey Send Editor invite | 5,044 |
| Vera open `/invite/<token>` | 5,030 |
| Vera reload after member removed | 4,121 |
| `export-account` probe (service role, 8 s cap) | 8,003 timeout |
| `delete-account` probe (service role, 8 s cap) | 8,001 timeout |
| Settings → Download my data | 20,728 then “We couldn't reach the server.” |

## Live two-user

Olive and Eddie both had **P29ZIG307e proj** Issues open. Olive renamed ISS-1 to `P29ZIG307e olive live` (SQL updated immediately). Eddie’s list still showed `P29ZIG307e issue` for **10 s**. After reload **5,520 ms** the list showed `olive live`. Eddie’s Walkthu project details listed the linked walk only — no Survey issue title at any time.

Same ISS-1, both typed a new title and pressed Enter together. SQL and Eddie’s pane: `P29ZIG307e EDDIE-WIN`. Olive’s pane stayed `P29ZIG307e OLIVE-WIN` (stale). No conflict warning.

Same P13 PDF **Untitled walkthrough.pdf** open in both Survey viewers. Olive had no banner. Eddie immediately had **Live sync is offline** (“Other people's changes won't appear here right now”). `document_annotations` stayed **0**. `doc_yjs_updates` / `doc_yjs_state` stayed **0**. Retry did not connect in **12 s**.

## Invites

Manage team listed Olive + Eddie. Send Editor invite to Vera: **5,044 ms**, banner **We couldn't confirm the invite email… Copy the invite link**. Vera opened the share-link token (Viewer). Accept **5,030 ms**: “You now have viewer access.” Vera then saw **P29ZIG307e proj** in Survey (3 projects) and Walkthu (same name, linked walk). Plot has no account: local landing with a leftover `.plt` on this VM, no Survey project.

After removing Vera’s `project_collaborators` row, Vera’s Survey reload **4,121 ms** showed **2 projects** (P13 + E2E Sample only). Walkthu also dropped P29. P13 viewer membership was not touched.

## Delete / export leftovers (vault testers not deleted)

Survey Settings has **Download my data** and **Delete account** (type `DELETE`). Walkthu Settings has **Delete this account** (type email) and **no** Download my data.

`public.delete_account_owned_rows` exists. `prepare_account_deletion` is **absent** on this stack. Edge `export-account` / `delete-account` both timed out at 8 s.

Olive-owned rows that `delete_account_owned_rows` would **not** delete (function only drops the person’s documents, templates, and `email_send_events`; Walkthu is out of scope):

| Table | count |
| --- | ---: |
| `public.projects` | 3 |
| `public.documents` | 4 |
| `public.project_items` | 7 |
| `walkthru.walkthroughs` (not deleted_at) | 2 |
| `walkthru.nodes` | 1 |
| `storage.objects` (owner folder) | 9 in `documents`, `project-photos`, `walkthrough-assets` |
| `public.document_annotations` | 0 |
| `public.user_subscriptions` | 1 |

Cleanup: P29 rows **0**. Sample name still **E2E Sample Project**. Vault auth users **5**. Vera still viewer on P13.
