# Pass 33 — plan parity, account export/delete, session lifetime

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P33ZIG307e** (none left). No production writes. Did **not** confirm Delete on a vault tester. Survey `2790cd579`, Walkthu `d16d60b`, Plot `2671aee1f`.

Cleanup: P33 projects 0, vault 5, E2E Sample Project intact, P13 Eddie still editor, Olive auth row intact.

## 1. Plan and billing parity

Olive `user_subscriptions` **pro / active**. Eddie **free / active**. JWT `app_metadata` for both is only `provider` / `providers` — no `account_plan`.

| Read | Olive | Eddie |
| --- | --- | --- |
| RPC `my_effective_tier` | **200 `"pro"`** (25 ms) | **200 `"free"`** (24 ms) |
| Survey chip | **Synced · Pro** | **Synced · Free** |
| Survey Settings → Subscription | **Current plan** on **Pro $12** | — |
| Walkthu chip | **Synced · Free** | — |
| Walkthu Settings → Subscription | **Current** on **Free $0** (2 active documents / 1 template) | — |
| Walkthu `POST /api/billing/suite-sync` | **200** `{"ok":true,"changed":false,"configured":false}` in **95 ms** | — |

Survey reads `my_effective_tier()`, then `user_subscriptions.tier` if `active|trialing` (`AuthContext.resolveSubscriptionTier`). The hub chip is `Synced · {tier}` from that value.

Walkthu reads JWT `app_metadata.account_plan` (`accountPlanFromMetadata`). Missing → **free**. `useSuitePlanSync` only writes that JWT field when the suite key is configured; on this stack it is not.

Survey Pro unlocks templates, excel export, OneDrive, sharing / live editing, unlimited projects and documents. Free: 1 project, 5 documents, 100 MB, templates locked. Walkthu Free: 2 active walks, 1 template. Walkthu Pro: unlimited walks and templates.

Olive can open **E2E Doors** in Survey (Pro). Eddie Survey Templates: **Templates are part of Pro** / **Saving needs Pro**. Olive Walkthu still has **1** active walk (SQL: 1 not archived and not deleted) so the Free 2-walk cap does not fire; **New / Import** opens. Walkthu Templates **0**, **New template** offered (Free allows 1). Plot has no Kal Voe plan.

A Survey Pro seat does not turn on Walkthu Pro. A Walkthu Free seat cannot use Survey templates. Eddie Free can still sit as **editor** on Olive’s P13 (collab, not his own plan).

## 2. Account deletion and data export

Did not type DELETE / the email. Did not call Auth `deleteUser` on Olive.

| Step | ms | Result |
| --- | ---: | --- |
| Survey **Download my data** | 4082 | Banner **We couldn't reach the server. Check your connection and try again.** No ZIP. |
| `export-account` probe | 8001 | Timeout |
| `delete-account` probe | 8002 | Timeout |
| Survey Delete copy | — | Type **DELETE**. “documents, projects, survey photos and audio.” No walks, no Plot jobs. |
| Walkthu `/?section=settings` | — | Settings opens. **No Download my data.** **Delete this account** (type email). Copy: personal content and Company. No Survey / Plot / Eddie. |
| Walkthu `/settings` | — | **This page isn't here.** |
| Plot | — | Local start card. **New Project** / `.plt`. No account. |

`prepare_account_deletion` is still missing. `delete_account_owned_rows` exists (service_role) and deletes documents, templates, `email_send_events` — not walks, nodes, or `project_items`. `export-account` `collectRows` is the same Survey-only table list.

Auth FKs: `projects.user_id`, `documents.user_id`, `templates.user_id`, `walkthru.walkthroughs.owner_id` **ON DELETE CASCADE**. `project_collaborators.project_id` **CASCADE** (so Eddie’s P13 editor row dies with Olive’s project). `project_collaborators.user_id` CASCADE. `project_items.project_id` CASCADE; `created_by` SET NULL. `project_walkthroughs` CASCADE from project and walk.

If Auth delete ever returned 200 for Olive: her 3 projects, 4 documents, 1 active walk, and Eddie’s P13 collab would go. Eddie’s own auth user would stay. Plot `.plt` files stay on disk. If only the RPC ran, walks would remain and Eddie would keep P13 until the projects were removed.

Olive now owns 3 projects, 4 documents, 7 `project_items`, 1 active walk.

## 3. Session lifetime

Survey `signOut()` (default global). Walkthu `signOutAction` is `supabase.auth.signOut()` then `/auth`. Access JWT `expInS` ≈ **3600**. Plot has no suite session.

| Step | ms | Result |
| --- | ---: | --- |
| Olive sessions after Survey + Walkthu sign-in | — | **2** `auth.sessions` |
| Survey Sign out click | 512 | Survey **Welcome back**. Sessions **0** |
| Walkthu cookie `GET /auth/v1/user` | 52 | **403** `session_not_found` |
| Walkthu refresh | 38 | **400** `refresh_token_not_found` |
| Walkthu Home reload | 1981 | Still **e2e-owner Synced · Free**, 1 document listed. Sessions still **0** |
| Walkthu **Open** walk | 1631 | **Couldn't load walkthrough** / **The request failed. Try it again.** |

GoTrue is dead on the next API call (**52 ms**). Walkthu Home keeps the signed-in chrome from the chunked cookie. The first load of a walk fails in **~1.6 s**.
