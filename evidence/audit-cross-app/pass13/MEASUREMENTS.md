# Pass 13 measurements

UTC 2026-12-10. Local e2e only. No production. No passwords in this file.

## Stack

| Item | Value |
|---|---|
| CLI | supabase@2.111.0 |
| Docker | 29.1.3 |
| First error | `LegacyStartDbSetupError` / `error running container: exit 1` at `Initialising schema...` |
| Host ports 54421/54422 | free (not the cause) |
| Images | already pulled (postgres 17.6.1.156, storage-api v1.67.20, realtime v2.120.3, gotrue v2.194.0) |
| Realtime hand repro | `System.EnvError could not fetch environment variable "METRICS_JWT_SECRET"` |
| Storage hand repro | `Error: timeout expired` then sibling `psql` `Connection timed out` to 172.18.0.2:5432 |
| Host ping 172.18.0.2 | 0% loss |
| Bridge ICC before sysctl | 100% ping loss |
| `bridge-nf-call-iptables` | 1 → **0** (fix) |
| Stack up | 2026-12-10T03:06:44Z → 03:07:21Z (**~37 s**) |
| Seed | owner/editor/viewer + E2E Sample Project |

## App timings

| Probe | ms | Notes |
|---|---|---|
| Survey Olive sign-in | 2394 | Welcome back → Olive Owner Synced · Pro |
| Create P13 + PDF | 943 | `0a6526ab-2f3f-4f88-b1fd-12537a127743` |
| Walkthru Olive sign-in | 5742 | after `NODE_TLS_REJECT_UNAUTHORIZED=0` on Walkthru Vite |
| Walkthru sign-in before TLS workaround | 6090 | `auth?error=Sign-in is temporarily unavailable` |
| #2217 deeplink | 4244 | opened P13 Audit 240566 |
| #890 New document (no RPC) | 8031 | 502 PGRST202 |
| #890 New document (RPC stubbed) | 8021 | row written; open: Walkthrough not found |

## SHAs

Survey `c27c2d7c6a3002af37340bd2996cf63a1dcb6d95`  
Plot `2671aee1f499bb7cde66458b513f174b6666db7b`  
Walkthu `29e3048e6fd7613b18c80fe3c2bfaefd6bcefe46`
