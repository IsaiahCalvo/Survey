# Pass 100 — comments, @mentions, replies, edit/delete

Local e2e only. Throwaway A owner / B editor / C viewer / D outsider / R revoked (`P100ZIG307e`). Vault testers not used or altered. P13 Eddie stays editor. P12Pass12Job listed on Plot landing, never opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches. Email content skipped (Pass 94). Notification settings skipped (22/26/52).

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## Who appears in @mention (`mark_comment_people` / UI)

| Person | Role | In picker | Email in picker |
| --- | --- | --- | --- |
| A | owner | yes | member email (masked in evidence) |
| B | editor | yes | member email |
| C | viewer | yes | member email |
| D | never a member | no | no |
| R | revoked editor | no | no |
| D as caller | outsider | empty list `[]` | |

SQL `add_mark_comment` with mentions `[D, B, C]` stored `{B, C}` only. Body still contained the outsider’s display name.

## Mark comments (RPC)

- Replies keep thread order (root, then B’s two replies).
- Edit own: `edited_at` set. B edit A → **403** `Comment not found`.
- C viewer post / delete → **403**.
- B delete own → soft `deleted_at`. A owner delete B’s reply → soft delete.
- `notify-comment-mentions` **504** (leftover #2478). `mentions_notified_at` stayed null, so a second notify-on-edit was not proven.

## Issue Discussion (`project_item_comments`)

- No @ list. Markdown, links and `@Name` stay **plain text**. No `edited` marker. No replies.
- PATCH body → **200 []** (no UPDATE grant).
- C insert → **403**. A delete B → **200 []**. B delete own → **200** with row.
- UI: A trash on own rows. B sees none on A’s. C has no composer and no trash.
- Count after delete: SQL 3 → 2, UI Discussion **2**.

## Walkthru

- `annotation_comment_people` **200**: A, B, C (walk shares). Not D.
- `add_annotation_comment` **404** `PGRST202` when optional args omitted (PostgREST). Not treated as a product bug.
- Linked walk opened. Comments rail not on the empty floor. Survey issue bodies **0** rows in `walkthru.annotation_comments`.

## Plot

Local desk only. Notes live on a Sheet. Create opened `P100ZIG307ePlot` with no Sheet, Notes tab said **Open a Sheet**. No @ list. Job wiped. P12 listed, not opened. Sign in not clicked.

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
