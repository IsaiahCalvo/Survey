# Pass 122 — signed-out visitors

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P122ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Pass 111 (not-found / no-access) and signed-in roles were not re-run.

Throwaway owner was a local `example.test` user on the e2e stack only. Fresh Chromium contexts, no session cookies.

## Route table (what showed, what data)

| Route | First paint (~250ms) | Settled | Network | Data exposed |
| --- | --- | --- | --- | --- |
| Survey `/` | Blank dark shell | Welcome back over empty Documents (0 files) | `get_my_feature_flags` 200 (boolean map). Local Vite password grant 400 | No throwaway name, PDF, or thumbnail |
| Survey `/?project={hub}` | Blank | Same empty hub + Welcome back. Query kept | Same two calls. No `projects`/`documents` REST | Hub UUID only in the URL we typed |
| Survey `/?project={hub}&doc={id}` | Blank | Same empty hub | Same | Doc UUID only in the URL we typed |
| Survey `/?docId={id}` | Blank | Same empty hub | Same | Same |
| Survey `/invite/{fake}` | Invite card | Sign in to accept this invite | Flags + failed grant | No project name |
| Survey `/?guest={fake}` | Blank | Welcome back / empty hub (guest-links off) | Same | No document. Sister: Survey #2500 |
| Survey `/flags` | Loading card | Feature switches + Sign in | Flags RPC only. No `feature_flags` table | No tester emails, no switches |
| Survey `/kits` | Loading card | Kits + Sign in | Flags RPC. **No** `kits-admin` | No kit list |
| Survey `/reset-password` | Reset card | This reset link is no longer valid | Flags | None |
| Survey `/agent-link`, `/oauth/consent` | Agent sign-in card | Sign in or create a free account | Flags | No consent payload |
| Survey `/agentid/callback` | Agent received | Agent sign-in received | Flags | None |
| Survey `/sign/{fake}` | Signature card | This link doesn't work | Flags | None |
| Survey `/teams` `/settings` `/admin` `/account` `/share/{fake}` | Blank | Same empty hub + Welcome back (SPA) | Flags + failed grant | No admin data. Sister: Survey #2595 (no native 404) |
| Walkthu `/` | Marketing | Sign in / Create account | bootstrap `user:null` | No walks |
| Walkthu `/auth` | Welcome back | Welcome back | bootstrap + auth-state | None |
| Walkthu `/walkthroughs/{id}` | Already Welcome back | Stays on `/auth?next=…` | bootstrap. **No** details JSON | Id only in `next=` we typed. No flash of walk name |
| Walkthu `/shared/{fake}` | 404 card | This page isn't here | `_page-data/shared` not-found | No walk JSON |
| Walkthu `/invites/{fake}` | Join a Company | Sign in / Create account | bootstrap | No org name |
| Walkthu `/guest` | Guest card | This guest link is not whole | bootstrap | None |
| Walkthu `/try` | Device try | Mark up a PDF · no account needed | bootstrap | Local-only copy; no cloud walk |
| Walkthu `/import` | Redirect | Welcome back `next=/import?…` | bootstrap | None |
| Walkthu `/privacy` `/terms` | Legal | Local privacy/terms | bootstrap | Footer still production ref (Walkthu #1081) |
| Walkthu `/survey-projects/{hub}` | Marketing | Same marketing home; **no redirect** | bootstrap `user:null` | No project name. Hub UUID in the URL we typed |
| Walkthu `/survey-projects/{hub}/walks/{id}` | Welcome back | `/auth?next=…` | **401** `{"error":"Unauthorized","redirectTo":"/auth?next=…"}` | No walk details. Ids only echoed from the path |
| Walkthu `/auth/update-password` | Reset | Expired-link copy on forgot form | bootstrap | None |
| Walkthu `/settings` `/admin` `/flags` `/account` | 404 | This page isn't here | bootstrap | Walk has a not-found page (Survey/Plot do not: #2595) |
| Plot `/` (fresh, no session) | Landing | New Project / Open / **RECENT P12Pass12Job** | `/api/jobs-root`, `/api/plots` lists local folders | Local job **names** on this VM. Job was **not** opened |
| Plot `/?plot=P122ZIG307e/…` | Throwaway desk | P122ZIG307e, no sheets | GET plot JSON for throwaway only | Throwaway name (we created it). Query stripped. P12 not opened |
| Plot `/settings` `/admin` `/share` `/invite` | Same desk | Same local Plot SPA; no auth router | Same local API | No cloud account data |

## Storage object URLs (throwaway PDF)

Signed-in Survey uploaded `documents/{owner}/{doc}.pdf` (POST object 200 + GET object/info with the user JWT). The unsigned app never called `createSignedUrl` in this capture (PDF opened from the authenticated session). Replayed **only those object URLs**:

| URL the app produced | Unsigned GET | Body |
| --- | --- | --- |
| `GET /storage/v1/object/documents/{path}` no headers | 400 | Bucket not found |
| same + anon JWT | 400 | Object not found |
| `GET /storage/v1/object/info/documents/{path}` + anon | 400 | Object not found |
| `GET /storage/v1/object/sign/documents/{path}` no token | 400 | querystring must have required property `token` |
| `GET /storage/v1/object/public/documents/{path}` | 400 | Bucket not found |

Anon REST: `documents?id=eq.{doc}`, `projects?id=eq.{hub}`, `documents?limit=5` → **200 `[]`**.

## Edge functions

Unsigned visits called **zero** `functions/v1/*`. `/kits` did not invoke `kits-admin`. `/flags` did not invoke staff RPCs (those wait for a user). No extra function names were invented.

Walk unsigned `/api/walkthroughs/home` → **307** `/auth`. Survey unsigned still posts a Vite **dev auto-login** password grant that **400 invalid_credentials** (local `.env` only; not a production session).

## Flash

No throwaway name, thumbnail, or PDF flashed then hid. Survey first paint is blank. Walk private routes are already Welcome back by 250ms.

## Caption checks

Kept shots match `captions.json`. `plot-file-menu` is the landing RECENT list (P12 listed, not opened), not an open File menu. `signed-in-walk` is the empty walk after a **Walk** sign-in (Survey localStorage does not sign Walkthu).

## Protected / wipe

Eddie `editor` on P13. Sample `E2E Sample Project`. P19 `0` rows. Plot jobs only `P12Pass12Job`. Leftover `e2e-p122-*` users `0`. JWT `3600` before and after grant.

## GitHub

No new `[Audit-CrossApp]` issue. Nothing new vs Pass 111 empty hub, Survey #2500 guest-links, Survey #2595 SPA shells, Walkthu #1081 footer, Plot #890 RECENT list. No comments (repeat-only).
