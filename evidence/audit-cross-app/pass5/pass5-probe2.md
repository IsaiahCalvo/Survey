# Pass 5 probe 2 — sign out and token expiry

2026-12-07 11:23 UTC. Official local e2e. Olive Owner. Survey-first. Running HEADs unchanged. Session restored. P12 name unchanged.

## Sign out in one app

Expected: shared cookies, so Sign out in one app signs the suite out on the next load. Live tabs can stay until reload. Same as [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180).

| Action | Time | Cookies | Live other apps | After reload |
| --- | --- | --- | --- | --- |
| Survey Sign out | 2416 ms | gone | Plot email, Walkthru home | Plot Sign in 3697 ms; Walkthru Sign in 3249 ms |
| Walkthru Sign out | 2526 ms | gone | Survey Olive, Plot email | Survey Welcome back 3414 ms; Plot Sign in 3774 ms |

Commented [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180). No second sign-out ticket.

## Token expiry mid-edit

Renaming P12 with a dead `access_token` and past `expires_at`, `refresh_token` still present. Save **9033 ms**. Toast `Failed to rename project: permission denied for function get_user_tier`. Hub still **Olive Owner**, list **0 projects / No projects yet**. Rename did not stick. Restore brought P12 back.

Local GRANT wording noted; product gap is no refresh, no sign-in prompt, empty list. Filed [#2227](https://github.com/IsaiahCalvo/Survey/issues/2227).

Screenshots: `p5p2-*.png`.
