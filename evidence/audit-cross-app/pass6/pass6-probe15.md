# Pass 6 probe 15 — Account switch leak in open tabs

2026-12-07 15:23 UTC. Official local e2e. Olive Owner then Vera Viewer in Survey. Throwaway P12. Seed untouched. Olive restored Survey-first. HEADs unchanged.

## Steps

Olive signed in Survey-first. P12 open in Survey. Plot `?project=` P12. Walkthru home. Cookies `kv_sb_auth.0/.1` on `.kalvoe.com`.

Survey Sign out (cookies gone) then Sign in as Vera Viewer **2290 ms**. Survey is **Vera Viewer · Free**. No P12. Seed **E2E Sample Project** only (Viewer).

Plot and Walkthru tabs were not reloaded.

## What happened

Live Plot still showed **e2e-owner@example.com**, throwaway **P12 Survey 292665**, local job **P14LiveWrite**, and Survey document **P15-once-292665.pdf**. Toast: Plot couldn't reach its online file store.

Live Walkthru still listed **E2E Sample Walk** (Olive’s seed walk). Vera is not on the Walkthru Nightly tester list.

Shared cookies at that moment were already Vera’s. The other two apps kept Olive’s identity and Olive’s items in the open tab.

Plot project-name edit was not on screen (no write). Original P15 filename stayed.

Reload Plot **~8.7 s**: **e2e-viewer@example.com**, no P12, **E2E Sample Project** (0 documents) plus Local drawings. **New Project** still on (same as [#2201](https://github.com/IsaiahCalvo/Survey/issues/2201)).

Reload Walkthru: **Walkthru Nightly is for testers** / account not on the tester list.

Sign-out live-tab gap is [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180). This probe is the stronger case: after a **different user** signs in, open tabs still show the previous user’s email and projects.

## Restore

Olive Survey-first. P12 Files 1 **P15-once-292665.pdf**. Plot leftover local name **P14LiveWrite**. Seed walk not deleted.

JSON: `pass6-probe15.json`.
