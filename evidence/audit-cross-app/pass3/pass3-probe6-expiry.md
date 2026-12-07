# Pass 3 probe 6 — expired access token

2026-12-07 ~08:09 UTC. Official local e2e. Olive Owner. Sign-in via Survey. Shared cookies `kv_sb_auth.0` / `.1`, Domain `.kalvoe.com`, Secure, SameSite=Lax.

## Setup

All three apps signed in. Session JSON has `access_token`, `refresh_token`, `expires_at`.

On the Survey tab only, `expires_at` was written ~2 minutes in the past (refresh token left in place). Shared cookie, so Plot and Walkthru see the same store.

## Result — pass, no loop

| Surface | After expire, no reload | After reload | After fresh navigation |
| --- | --- | --- | --- |
| Survey | still Olive Owner, Synced | still Olive | still Olive |
| Plot | still e2e-owner, Sign out | still signed in | still signed in |
| Walkthru | still Walkthru Nightly home | still home | still home |

No “Welcome back” dialog. No reload loop. Cookie `.1` shrank on reload (session rewritten after refresh).

This is **not** sign-out (#2180) and **not** Walkthru-first sign-in (#2171). An expired access token on the shared cookie recovers on all three apps.
