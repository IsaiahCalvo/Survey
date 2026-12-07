# Pass 4b probe 17 — account deletion / data export coverage

Local e2e, 2026-12-07 09:04 UTC. Olive Owner. Survey-first. No production. Did **not** confirm Delete. Did **not** wipe testers.

HEADs unchanged: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f`.

## What each app offers

| App | Export | Delete | Copy names the other apps? |
| --- | --- | --- | --- |
| Survey Settings → General | **Download my data** — “One ZIP file with your documents, annotations, survey photos and audio, and account details.” | **Delete account** — dialog: “your documents, projects, survey photos and audio. Documents other people own stay with them.” Type `DELETE`. | **No** Walkthru walks, **no** Plot drawings |
| Walkthru Settings → General | **None** (the Download row is share-recipient PDF permission, not an account ZIP) | **Delete account** — “account and personal content. Shared Company content passes to another member…” Type email. Cancelled. | Company wording only. No Survey / Plot. Code path is `auth.admin.deleteUser` on the shared user. |
| Plot sheet Settings | **None** | **None** | Account: **Sign out of Plot**. “Your Project files stay on this computer.” Avatar menu: Settings… / Sign out only. |

## Timings

- Survey **Download my data** stayed on **Gathering your data…** for **45020 ms**. No ZIP saved. Local `export-account` on this Kong is the likely cause (not filed). Product copy and `export-account/index.ts` `collectRows` still list Survey tables only (`projects`, `documents`, `survey_sessions`, …). No walkthrough tables.
- Plot Settings from Projects landing is missing; had to open **P12 Plot 292665** (local `.plt`) to get `[data-head-menu=account]`.

## Coverage finding

Suite account is shared. Survey ZIP/delete copy is Survey-only. Walkthru delete would remove the shared Auth user without saying Survey/Plot go with it. Plot cannot export or delete at all; local `.plt` files stay on disk.

Did not actually delete. Cancelled Walkthru. Closed Survey dialog.

Screenshots: `p17b-*.png`.
