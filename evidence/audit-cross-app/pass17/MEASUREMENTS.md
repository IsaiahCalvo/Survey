# Pass 17 — local suite send, editor role, sign-out SSO

Local only. Official e2e stack (`supabase_db_survey-e2e`). `current_database=postgres`, `inet_server_addr IS NULL`. No production writes. Vault testers Olive / Eddie / Vera. Throwaway P13 `0a6526ab-2f3f-4f88-b1fd-12537a127743`. Seed untouched.

SHAs: Survey `c27c2d7c6` · Plot `2671aee1f` · Walkthu `29e3048e6`.

## 1. Send to Plot / Send to Walkthru

`supabase functions serve suite-transfer` (CLI edge runtime) still hangs: Kong POST to `127.0.0.1:54421/functions/v1/suite-transfer` does not return (8 s curl cap, then `InvalidWorkerCreation`). Fallback used in this pass (already in `docs/E2E-SIGNED-IN.md`): host Deno `scripts/e2e-serve-functions.ts` on `:8000`, Caddy `sb.kalvoe.com/functions/v1/*` → 8000.

Chainguard MinIO returns **501 NotImplemented** on `PutBucketCors` (Content-MD5). The function then answers **503 `transfer_unavailable`** after creating a pending `suite_transfers` row. Local harness skipped that CORS PUT and proxied presigned PUT through `127.0.0.1:54481` so the browser could upload.

| Step | Time | Result |
| --- | ---: | --- |
| Olive **Send to Plot** click → `plot.kalvoe.com/?project=&transfer=` | **1256 ms** | HTTP 200 upload + PUT + commit. Transfer `1bbfce9c…` **ready**, 24168 bytes |
| Plot landing | — | Job picker only (`New Project` / `P12Pass12Plot.plt`). Query ignored. No suite client |
| Olive **Send to Walkthru** click → `walkthru.kalvoe.com/import?project=&transfer=` | **1069 ms** | HTTP 200 upload + PUT + commit. Transfer `7dcd5a74…` **ready**, 24168 bytes |
| Walkthru `/import` (same browser, Survey was localhost) | — | Redirect `/auth?next=/import…` (no shared cookie) |
| After Olive sign-in on Walkthru import | **6876 ms** wall | **Kal Voe transfers need a shared account.** `suite-transfer.ts` requires hostname `cvamwtpsuvxvjdnotbeg.supabase.co`; local issuer is `sb.kalvoe.com` |

CLI `functions serve` path remains unusable. Host Deno path is fast (~1.1–1.3 s click to assign). Receive still fails: Plot ignores the URL; Walkthru refuses the local issuer.

## 2. Eddie Editor (not owner, not viewer)

Eddie was not on P13. Manage team Invite UI did not add him (invite email function still 503 on Kong). Direct local insert: `project_collaborators` role **editor**, status **active**. Not an email invite.

Survey as Eddie (P13):

- **Send to Plot / Send to Walkthru** visible (non-viewer). Eddie send also 200/200/200.
- **Manage team**: “Only the owner can invite”. No Invite button. Matches `ROLE_GUIDE`.
- **New issue** yes. Created `P17 Eddie editor issue`, posted a Discussion comment.
- **Delete issue** owner-only (`canDelete = role === 'owner'`). No Delete in the item menu for editor.
- **Add photo** yes. Photos 1 → 3 (this pass uploaded one).
- **New / Import** visible.

Walkthru as Eddie, walk `a4f9269c…` (Olive’s P13 walk): **Walkthrough not found** / no access. `walkthru.walkthrough_shares` empty for this walk. Survey project membership does **not** grant walk collaborator access.

## 3. Sign-out on `*.kalvoe.com`

Local issuer writes host cookies `sb-sb-auth-token.0/.1` on `walkthru.kalvoe.com`, not `kv_sb_auth` Domain=`.kalvoe.com`. `usesSharedAuth` is false unless hostname is production ref `cvamwtpsuvxvjdnotbeg`.

- `survey.kalvoe.com` still snap-backs (#2452): screenshot of that host timed out in a reload loop. localStorage key `sb-sb-auth-token`, **no** cookies.
- Survey **localhost** Sign out works (Welcome back dialog).
- Walkthru `walkthru.kalvoe.com` stayed on Olive’s walk after Survey localhost sign-out. Cookies still `sb-sb-auth-token.*@walkthru.kalvoe.com`.
- Walkthru avatar **Sign out** is a Next `signOutAction` form; on Vite it did not clear the session.

Sign-out in one app does **not** sign out the others locally. Same class as #2171.

## Local vs production

Every write (transfers, Eddie collaborator row, Eddie issue/comment/photo) is on `supabase_db_survey-e2e`. Seed project/walk not changed.
