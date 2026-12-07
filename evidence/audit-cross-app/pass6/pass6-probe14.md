# Pass 6 probe 14 — Sign-out in one app, writes in the others

2026-12-07 15:01 UTC. Official local e2e. Olive Owner. HEADs unchanged. Throwaway P12. Seed untouched. Filename restored. Olive restored Survey-first.

## Survey Sign out → other tabs

Survey Sign out **3469 ms**. Cookies `kv_sb_auth.0/.1` gone. Survey Welcome back.

Live Plot: sheet stayed open. Toast **Plot couldn't reach its online file store.** Live Walkthru still the Walkthroughs home.

**Plot still wrote.** Project name `P13Plot` → `P14LiveWrite` in **1579 ms** (toast Renamed to P14LiveWrite). Suite did not take it: after Olive signed in again, Survey Plot drawings still **P13Plot**. Plot's own list shows **P14LiveWrite** (local file). Reload of the open sheet kept **P14LiveWrite** (local job, not a Sign in screen).

**Walkthru did not write.** Projects → **Could not load projects. Try again** (**31277 ms**). Reload: marketing Sign in.

Same live-tab gap as [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180). New: Plot local write still works; suite sync does not. Walkthru live navigation fails closed.

## Plot Sign out → Survey write

Plot Sign out: cookies gone, Plot Sign in. Live Survey still **Olive Owner**.

Rename of `P15-once-292665.pdf` → `P14Live.pdf` **2112 ms**. Toast **Failed to rename document: Cannot coerce the result to a single JSON object**. Files list **0 / No files in this project yet**. Hub still Olive. Rename did **not** stick. Reload: Welcome back.

Same blank-list as [#2227](https://github.com/IsaiahCalvo/Survey/issues/2227), triggered by the other app clearing cookies.

Olive final: original filename, P12 Files 1. Plot leftover local name **P14LiveWrite** vs suite **P13Plot**.

JSON: `pass6-probe14.json`.
