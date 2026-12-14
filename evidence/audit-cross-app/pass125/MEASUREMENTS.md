# Pass 125 — tab crash and force-close recovery

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P125ZIG307e` wiped. No Stripe. No real OAuth (Google/Microsoft hosts aborted). No paid APIs. No real email. No secret hunting. Renderer crash is CDP `Page.crash` (this Playwright has no `page.crash()`). One Survey Create issue used Chrome SIGKILL at 1s.

Crash skips `beforeunload`. Survey 30s autosave and Plot `persistOpen` are the flushes that still run if they finished before the crash.

## Table (action × timing × survived × duplicates)

| App | Action | Timing | Server / disk | Local draft / restore prompt | Duplicates | Orphans / ghosts / .plt |
| --- | --- | --- | --- | --- | --- | --- |
| Survey | Draw markup | 0s / 1s / 3s / 10s | `document_annotations` stayed 0 | No restore prompt. Fixture PDF already had those shapes; unique stroke not proven | 0 | Presence 1 row (same person). No extra storage |
| Survey | Create issue | 0s / 1s / 10s | **Survived** (`project_items` 0→1→2→3) | No restore prompt | 0 | — |
| Survey | Create issue then SIGKILL Chrome | 1s | **Survived** ISS-1 | No restore prompt | 0 | — |
| Survey | New issue title typed, not created | 0s | Lost (count unchanged) | Reopen shows placeholder `Short issue summary`. No restore prompt | 0 | — |
| Survey | Rename typed, Save not clicked | 0s | Lost (still old name) | Dialog gone. No restore prompt | 0 | — |
| Survey | Rename confirmed | 3s | **Survived** (`P125 renamed-committed`) | — | 0 | — |
| Survey | Mid-upload Review, Upload not clicked | 0s | Lost (still 1 doc) | Review dialog gone | 0 | Storage objects still 1 |
| Survey | Mid-upload Upload clicked | 0s | Lost (still 1 doc) | — | 0 | Storage objects still 1 |
| Walkthu | Pin note | — | **Not crashed** | Throwaway walk empty. Add plan: `Could not prepare this upload` (64px PNG and Pass 121 underlay) | — | — |
| Walkthu | Rename typed, not confirmed | 0s | Name unchanged | Rename dialog did not keep a new name in the 0s pre frame | 0 | — |
| Plot | Drop device | 0s / 1s / 3s / 10s | **Survived** (0→1→2→3→4 cameras) | No restore prompt. Reopened with `?plot=` | 0 | `.plt` valid JSON, not truncated |
| Plot | Camera Schedule description typed | 0s | **Lost** (field empty, bytes unchanged) | No restore prompt | 0 | `.plt` still valid |
| Plot | Camera Schedule description, blur + 3s | 3s | **Survived** (`P125 draft keep 3s`) | — | 0 | `.plt` valid, +22 bytes |

No `restore unsaved work?` prompt in any app. Plot `sessionStorage` `plot.session.v1` dies with the tab; the file on disk is the source of truth and was never corrupt.

## Presence / locks / storage

`document_presence` stayed 1 for the throwaway owner after crash (upsert of the same user, not a second ghost). No stuck Plot lock. No extra MinIO objects after aborted uploads.

## Walkthu pin notes

Not measured. Empty walk; Add plan rejected the test PNGs. Node tool was under a Rename scrim when the walk name was double-clicked.

## Protected

Eddie editor on P13. Sample name `E2E Sample Project`. P19 0 rows. Leftover `e2e-p125-*` users 0. Plot jobs `P12Pass12Job` only. JWT 3600.
