# Pass 4b probe 13 — Member/Viewer rights across apps

Local e2e, 2026-12-07 08:51 UTC. Vault testers only. Olive invited Eddie/Vera onto throwaway **P12 Survey 292665**. Rights matrix uses seeded **E2E Sample Project** (Eddie Editor, Vera Viewer). Protected seed not deleted. No production.

## Invite onto throwaway

Olive Manage team on P12: Invite Eddie as Editor **2758 ms** (dialog still **Sending invite…**). After: **1 member · 1 pending** (Eddie, expires Dec 14). Vera invite **2545 ms**, also Sending; Vera did not appear on the list. Eddie/Vera still see **1 project** (E2E Sample only). Pending email invite does not grant until accept. Local mail; not filed.

## Survey rights (E2E Sample Project)

| Action | Editor (Eddie) | Viewer (Vera) |
| --- | --- | --- |
| Open project / 14 files | yes | yes |
| Add files / OneDrive / Walkthru / job file | yes | **no** |
| Send to Plot / Send to Walkthru | yes | **no** |
| Manage team | yes, **Only the owner can invite** | yes, **Only the owner can invite** |
| Share click | toast **Only the project owner can do this** | same |
| Delete | not offered on the click we hit | not offered |

Survey roles work on Survey. Sign-in **Eddie 1709 ms**, **Vera 1731 ms**.

## Plot (Survey-first SSO)

Both signed in (Eddie **3723 ms**, Vera **3292 ms**). Same list: **Local drawings 2 documents** (shared VM `PLOT_JOBS_ROOT`, not a product share) and **E2E Sample Project 0 documents**. **New Project** is on for both. No Viewer vs Editor chrome. P12 not listed (invite still pending).

## Walkthru

Both hit **Walkthru Nightly is for testers** (~33 s). This stack set `WALKTHROUGH_NIGHTLY_TESTER_EMAILS=e2e-owner@example.com` only. Local-stack; not filed. Product gate is `apps/web/src/components/nightly/nightly-gate.tsx`.

JSON: `pass4b-probe13-perms.json`. Screenshots: `p13b-*.png`.
