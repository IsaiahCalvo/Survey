# Pass 91 — Cross-app project consistency

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway owner **P91 Alpha** and editor **P91 Bravo** on throwaway **P91ZIG307e job** plus dest **P91ZIG307e dest**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin (empty name), or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. No local orgs (`organizations` count **0**), so “move to another team” was editor membership already on both throwaways plus moving the sheet to dest. Harness was `/tmp/p91.mjs` then `/tmp/p91b.mjs` (not product). Throwaways wiped. Leftover users/projects/walks/docs **0**. P12Pass12Job still the only Plot job folder. Pass 67-era single-app delete/restore and sharing passes were skipped; this pass is the same lifecycle across apps plus Bravo’s still-open tab.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- After a Survey rename, a reload of Survey and Walkthru both show **P91ZIG307e renamed**. The walk and the Plot drawing stay on that project. Dest stays dest.
- Moving the sheet to dest updates Walkthru dest (**Survey documents 1**) and leaves source **Survey documents 0 / None linked yet**. The walk and Plot drawing stay on source. Dest file count in Survey is **Files 1**.
- Archive drops the renamed job from Survey and Walkthru live lists after reload. Dest and the moved sheet stay. Restore brings the renamed job back with the walk and Plot drawing still attached. Collaborators (Alpha owner, Bravo editor) come back.
- Delete forever removes the Survey project row, the `project_walkthroughs` link, the `plot.jobs` row, and the issue. Dest and its sheet survive. Survey live list is dest only.
- Plot local New Project created **P91ZIG307eJob** without Sign in. P12Pass12Job was listed in jobs API and was never opened. JWT **3600**. Eddie still **editor**. Sample still **E2E Sample Project**. P19 name still empty. Mailpit **0**.

## What broke

- **Bravo’s open Survey tab does not pick up rename, archive, restore, or purge until reload.** After rename it still said **P91ZIG307e job**. After archive it still showed the renamed project. After purge it still showed the renamed project until reload. Same class as #2494 / #2474.
- **Walkthru open Projects is stale the same way** until reload. After reload the renamed title is right.
- **Survey `?project=` for an archived or purged id falls through to dest** (URL becomes `/`). Same as #2194.
- **Delete forever leaves the Walkthru walk row.** The direct walk URL still opens. Walkthru Projects list drops the purged Survey project after reload, but **`?project=` of the deleted id still paints the old name, the leftover walk, and a Plot drawing** even though `plot.jobs` cascaded away. #2455 plus a Walkthru deep-link ghost.

## Filed / comments

- Walkthu new `[Audit-CrossApp]` — `?project=` still opens a Survey-purged project
- Survey #2455, #2194, #2494, #2474 — comments only
