# Pass 54 — plan limits and paywalls (Free vs Pro)

Local e2e only. Throwaway users **`e2e-p54-free@example.test`** and **`e2e-p54-pro@example.test`** (not Vault). Vault testers Olive / Eddie / Vera / `e2e-free@example.com` / `e2e-pro@example.com` were not written. No account feature-flag changes. No real payments and no live Stripe checkout/portal. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Harness patches were not applied to product repos. Protected projects untouched (E2E Sample, P13 Eddie still editor). Throwaways wiped at the end (`p54_users=0`, `p54_proj=0`, `p54_walks=0`). Did not post tokens or invite links.

JWT 3600. Playwright Chromium `channel: chrome`, 1440×900. Token `P54ZIG307e`.

## Limits in code + live SQL

| | Survey (`user_subscriptions` + `get_user_tier`) | Walkthu (JWT `app_metadata.account_plan`) | Plot |
| --- | --- | --- | --- |
| Free projects / walks | 1 project | 2 active walks (UI: “documents”) | none / unlimited local `.plt` |
| Free documents | 5 | n/a (walks are called documents) | n/a |
| Free storage | 100 MB | 2 GB | n/a |
| Free templates | 0 (Pro feature) | 1 | n/a |
| Free seats | invite UI blocked | share defaults in Settings | no accounts |
| Pro | unlimited projects/docs, 10 GB | unlimited walks/templates, 100 GB, $12–$24.99 | no plan |
| Plan source | `public.user_subscriptions` (`status` in `active\|trialing\|past_due`) | JWT `account_plan` / `billing_plan_id` | none |

SQL on the throwaways before UI: Free `get_user_tier=free` limits `1 / 5 / 104857600`. Pro `pro` limits `999999 / 999999 / 10737418240`.

## Seed (local throwaways only)

| | Free | Pro |
| --- | ---: | ---: |
| Survey projects | 1 | 3 (then 4 after REST) |
| Survey documents | 5 (then 4 after one delete + 200 MB REST row) | 8 (then 10 after REST) |
| Walkthu walks | 2 | 1 (then 3 after REST RPC) |
| JWT `account_plan` | `free` | `pro` (`billing_plan_id=pro_50`) |

## REST / RPC as the signed-in user (password grant, anon key, not service role)

| Call | Free | Pro (active) | Pro after `status=canceled` |
| --- | --- | --- | --- |
| `POST /projects` `{name, user_id}` | **403** RLS | **201** | **403** RLS |
| `POST /documents` 6th small file | **403** RLS (count) | **201** | — |
| `POST /documents` `file_size=209715200` with count &lt; 5 | **201** (200 MB row; usage then **209 718 652** bytes vs 100 MB cap) | **201** | — |
| `POST /templates` | **403** RLS (`has_feature_access` templates) | **201** | — |
| `POST /project_invites` | **201** | **201** | **201** |
| `POST rpc/create_project_walkthrough` `p_active_walkthrough_limit=2` | **409** `PT409 Active walkthrough limit reached` | **200** | — |
| same RPC `p_active_walkthrough_limit=null` | **200** (3rd walk created) | **200** | — |
| `POST walkthru.walkthroughs` direct | **403** RLS | **403** RLS | — |

`DELETE` of the minted invite by token returned `200 []`; leftover rows were removed with SQL. Tokens were local dummies and are not posted.

Documents INSERT checks `get_actual_storage_usage() <= get_storage_limit()` **without adding the new `file_size`**. Project count and document **count** are enforced. Sharing is **not** in `has_feature_access` Pro list; `project_invites` INSERT only checks owner.

## UI copy (throwaways)

Survey Free New project toast: **You've reached the limit of 1 project on the Free plan. Upgrade to Pro for unlimited projects.** + **See plans**.

Survey Free Settings: Free **Current plan** — 1 project / 5 documents / 100 MB. Pro $12 /month **Start 7-day trial**. Did not click trial (no Stripe).

Survey Free Templates: **Templates are part of Pro** / **Saving needs Pro** / gold **New template** still shown.

Survey Free Invite User: **Free plan accounts cannot create invite links. Upgrade to Pro or higher to share.** Copy link disabled. REST still **201**.

Walkthu Free New document: **Your plan allows 2 active documents.** (walks are labeled documents). Settings Free **Current** — 2 active documents / 1 template / 2 GB. Pro card $12–$24.99 / 100 GB.

Survey Pro New project opens **Create project**. Chip **Synced · Pro**. Settings Pro **Current plan**.

## Pro → Free with data over the Free cap

`UPDATE user_subscriptions SET status='canceled'` (tier column stayed `pro`). `get_user_tier` → **free**. Reload: chip **Synced · Free**. **4 projects** and **10 documents** (including the 200 MB REST row) still listed and openable. New project toast same 1-project copy. REST 5th project **403**. Invite REST still **201**.

Walkthu JWT still `account_plan=pro`. Hub **Synced · Pro**. Settings **Current plan Pro** + **Manage billing**. Survey cancel did not change Walkthu.

## Plot

Landing only: **New Project** / **Open…** / RECENT **P12Pass12Job**. **Sign in count 0**. No plan. Not opened.

## Attest after wipe

Olive `e2e-owner@example.com` `pro|active`. P13 Eddie **editor**. E2E Sample present. `e2e-p54-*` users/projects/walks **0**. Vault `e2e-pro@example.com` / `e2e-free@example.com` still present (untouched).
