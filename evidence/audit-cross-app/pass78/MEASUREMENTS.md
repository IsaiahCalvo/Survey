# Pass 78 measurements

Local only. No real OAuth. Token **values** were never logged; only column names and JSON **keys**.

## Lists

| App | Rows (empty throwaway) | Google button meaning |
| --- | --- | --- |
| Survey Settings → Connected services | Kal Voe (signed-in), Microsoft (none), Google (none) | Sign-in identity (`linkIdentity` Google, scopes `openid email profile`) |
| Walkthru Settings → Connected services | Same three labels | Google **Drive** via `sheet-sync` `connect` (`drive.file`) |
| Plot | No Connected services UI. Landing only. Did not click Sign in. | n/a |

## Connect up to the provider redirect (aborted)

Survey **Link Microsoft** (web PKCE, `MSGraphContext`):

- URL: `login.microsoftonline.com/common/oauth2/v2.0/authorize`
- `redirect_uri`: **production ref** when origin is `http://127.0.0.1:5173` (`microsoftRedirectUriFor` registers `localhost:5173` and production ref only)
- scopes: `User.Read Files.ReadWrite.All Sites.ReadWrite.All openid profile offline_access`
- `prompt=select_account`, PKCE S256
- Not minimal: `Sites.ReadWrite.All` plus `Files.ReadWrite.All`

Walk **Link Microsoft** (`connectDrive` → `sheet-sync` action `connect`, then `window.open`):

- Client sends `{ provider: msgraph, client: web, appOrigin: http://127.0.0.1:3000 }`
- Local stub authorize scopes (match code `MSGRAPH_SCOPES`): `offline_access User.Read Files.ReadWrite.All Sites.Read.All`
- Real function not called (mocked). Code path is confidential-client, tokens stay on the server.

Survey **Link Google**: Kong `/auth/v1/user/identities/authorize?provider=google&scopes=openid%20email%20profile&prompt=select_account`. Local stack: **Unsupported provider: provider is not enabled**.

## Cancelled / denied / failed return

| Path | What shows |
| --- | --- |
| Survey `/?error=access_denied` (no `code=`) | **Welcome back**. `detectSessionInUrl: true`. `handleOAuthCallback` does not run unless `search` includes `code=`. `AccountSettings` does not read `useMSGraph().error`. |
| Survey / Walk `google-connected.html?result=cancelled` | “Microsoft/Google was not connected. You stopped before saying yes.” |
| `result=no_access` | Needs permission copy (Walk: open files; Survey: edit Excel files). |
| `result=failed` | “Something went wrong … did not finish connecting.” |
| Walk popup closed immediately | Settings stay Not linked; no error for ~10 min (`CONNECT_FOR_MS`). |

## Stubbed connected / reconnect / disconnected

| State | Survey wording | Walk wording |
| --- | --- | --- |
| none | Not linked / Link … | Not linked / Link … |
| reconnect (`is_connected` without `refresh_token`) | Sign-in ran out. Reconnect to keep OneDrive **syncing**. | Sign-in ran out. Reconnect to keep OneDrive **working**. |
| linked (stub) | Linked as p78-stub-ms@example.test · OneDrive | same · OneDrive |
| Walk status `{error, code:reconnect}` | n/a | **Both** Microsoft and Google show reconnect |

## Unlink

Neither app asks to confirm. Survey `msLogout` deletes `connected_services` (count 0). Walk `disconnect` then `status` returns Not linked (mock). Hub chip can keep the Microsoft display name after Survey Unlink.

## Cross-app

A Survey `connected_services` Microsoft row does **not** show in Walkthru (Walk reads `sheet-sync` status). Two stores: `public.connected_services.metadata` vs `public.sheet_sync_connections.refresh_token_enc`.

## Token locations (names only)

| Store | What’s there | Who can read |
| --- | --- | --- |
| `public.connected_services.metadata` | keys `access_token`, `refresh_token`, `id_token`, `expires_at` (web PKCE). Observed on REST SELECT for the owner. | Owner RLS SELECT. Browser. |
| Electron | `token_custody=main-process` marker; refresh stays in main-process MSAL | Renderer should not hold refresh |
| `public.sheet_sync_connections.refresh_token_enc` | encrypted refresh | service role / edge function. `REVOKE ALL` from anon, authenticated |
| `sessionStorage` | `ms_pkce_verifier`, `ms_oauth_state`, `ms_oauth_redirect_uri` (PKCE, not Graph tokens) | tab |
| `MSGraphContext` `tokenMetadataRef` | access + refresh in the renderer on the web path | memory |

No Graph token keys in `localStorage` besides `sb-127-auth-token` (Supabase session).

## Empty state

Throwaway with no connections: Kal Voe signed-in + two Not linked rows. Plot has no list.
