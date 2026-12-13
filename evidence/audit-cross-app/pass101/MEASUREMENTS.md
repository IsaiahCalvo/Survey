# Pass 101 — presence and live sync

Local e2e only. Throwaway A owner / B editor / C outsider (`P101ZIG307e`). Vault testers not used. P13 Eddie stays editor. P12Pass12Job listed, never opened. No Stripe. JWT 3600. Same-field conflicts skipped (36/49). Email skipped (94).

## Presence (Survey sheet)

SQL while both were on the sheet: Owner + Editor, one row each (`client_type=app`). A's two tabs did not duplicate SQL rows.

B's list: **2 on this document** (Editor you + Owner). A's list: **Just you** — B never appeared on A. Banner **Live sync is offline**. After B closed the tab, SQL still had B's row. After B was removed, SQL still had B. A's UI never showed B, so the linger was database-only. Phone tab: one PO face.

Walkthru walk: no people row, no cursors (empty floor). Plot: local desk, no presence.

## Live updates without reload

| Change | B without reload | Time |
| --- | --- | --- |
| A created issue ALPHA | not shown | >6s |
| A patched seed title 50 times (216ms writes) | ISS-1 still "P101 seed issue" | >2s |
| A created BETA after socket close | not shown | >6s |
| A renamed the sheet | not shown | >6s |
| A inserted walk stop `P101 live stop` | SQL has the row; B's open walk stayed empty | — |

`project_items` and Walkthru `nodes` are **not** in `supabase_realtime`. Issues reload only on tab visibility. Walkthru comments are in the publication; nodes are not.

## Reconnect / leak

Realtime health: `replication_connected=false`, `db_connected=false`. Member A `postgres_changes` on `document_presence` → CHANNEL_ERROR. Outsider C: CHANNEL_ERROR / TIMEOUT, **0 events**. Cannot prove a channel leak while the member path also fails. B Issues had 0 realtime sockets to kill.

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
