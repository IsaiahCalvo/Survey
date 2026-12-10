# Pass 13 — local stack + closed-issue recheck

2026-12-10 ~03:07–03:16 UTC. Auditor only. No product PRs. No production accounts. Vault testers only on the local e2e stack. Protected seed (`E2E Sample Project`, `E2E Sample Drawing.pdf`) listed, not edited. Throwaway **P13 Audit 240566** (`0a6526ab-2f3f-4f88-b1fd-12537a127743`).

Running HEADs: Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048`.

## Why `LegacyStartDbSetupError` happened

Not the CLI pin and not host ports 544xx.

- CLI `supabase@2.111.0` (same pin as CI). Docker **29.1.3**, API 1.52 (minimum 1.44). Images already present.
- Exact CLI error:

```
Initialising schema...
{"_tag":"Error","error":{"code":"LegacyStartDbSetupError","message":"error running container: exit 1"}}
```

Postgres became healthy, then schema-init one-shots died.

1. Realtime migrate (PG17 `obL`) died without `METRICS_JWT_SECRET` when we reproduced it by hand. Workdir `[realtime] enabled = false` plus `E2E_REALTIME=off` skipped that step.
2. Storage migrate then failed with `Error: timeout expired` as `supabase_storage_admin`. Sibling `psql` to `supabase_db_survey-e2e:5432` was **Connection timed out**. Host ping to `172.18.0.2` worked. Same-bridge ping was 100% loss.
3. Root cause: `net.bridge.bridge-nf-call-iptables = 1` sent bridged ICC through iptables. Docker 29’s `DOCKER` chain `DROP` (`!br-* → br-*`) ate sibling packets. Schema-init containers could not TCP to Postgres.

Fix that worked (this VM, persisted in `/etc/sysctl.d/99-docker-bridge.conf`):

```
net.bridge.bridge-nf-call-iptables = 0
net.bridge.bridge-nf-call-ip6tables = 0
```

After that, `E2E_EDGE_RUNTIME=off E2E_REALTIME=off npm run e2e:stack:up` finished in **~37 s**, seeded Olive / Eddie / Vera, MinIO on 54480.

`E2E_REALTIME=off` alone is not enough: schema init still runs Realtime migrate unless `[realtime] enabled = false` in the gitignored workdir config.

## Round-trip (Olive, throwaway P13)

Survey `--mode e2e` via Caddy `https://survey.kalvoe.com` → `https://sb.kalvoe.com` (Kong). Walkthru needed `NODE_TLS_REJECT_UNAUTHORIZED=0` on the Vite process so server actions could talk to the mkcert host.

| Step | Result | ms |
|---|---|---|
| Olive Survey sign-in | Synced · Pro | 2394 |
| Create **P13 Audit 240566** + `clickable-link-test.pdf` | listed under Files | 943 |
| Walkthru sign-in | e2e-owner · Free chip | 5742 |
| `#2217` `walkthru.kalvoe.com/?project=<P13>` | **opens P13**, Survey PDF listed | 4244 |
| `#890` New / Import → New document (before Walkthru tables) | 502 `Project walkthrough creation is unavailable on this server.` (PGRST202, no `create_project_walkthrough`) | 8031 |
| Local-only schema stub + replay KAL-595 + RPC, then New document again | insert succeeded (`walkthru.walkthroughs` + `project_walkthroughs`); UI then **Walkthrough not found** | 8021 |
| `#2199` comment | blocked (walk page did not open) | — |
| `#2239` Issues / Photos | Issues/Photos tabs exist; this pass did not persist an ISS row (dialog remount) | — |
| `#2268` Vera invite | Manage team visible; Invite User dialog did not stay open | — |

Plot on this SHA has no Supabase client. Round-trip into Plot was not available on local.

Survey e2e migrations skip Walkthru capture tables when `walkthru.walkthroughs` is missing, so a Survey-only stack cannot create a project walk until those objects exist. That is why closed `#890` still failed on a “stack is up” machine until the RPC was installed by hand.

## Closed-issue recheck

- **Survey #2217** (closed Done): **still fixed.** `?project=` opens P13 in 4244 ms.
- **Walkthu #890** (closed Done): **create still broken on an unmodified Survey e2e DB.** With the RPC present, create writes a row, then the viewer says Walkthrough not found because the rest of the Walkthru schema is absent.
- **Survey #2268** (closed Done): **not confirmed.** Invite User dialog did not appear after Manage team in this pass.
