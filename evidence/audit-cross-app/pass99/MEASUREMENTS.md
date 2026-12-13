# Pass 99 — slow and flaky network (not fully offline)

Local e2e only. Throwaway `P99ZIG307e`. Vault testers not used or altered. P13 Eddie stays editor. P12Pass12Job listed on Plot landing, never opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches. Fully offline skipped (Passes 20/27/41).

Chrome CDP Slow 3G: 2000 ms latency, 50 kB/s down/up. Request faults: ~20% delay 2.5 s or abort, mid-flight PATCH abort, overlapping PATCH (first delayed 7 s).

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## First load (Slow 3G, 3 s snapshot)

| App | Wall | Spinner | Skeleton | Empty flash | What showed |
| --- | ---: | ---: | ---: | --- | --- |
| Survey `/` | 5064 ms | 0 | 0 | no “No projects” | blank dark (`htmlLen` 14079) |
| Walkthru `/auth` | 5050 ms | 0 | 0 | no form | blank white (`htmlLen` 6319) |
| Plot `/` | 5051 ms | 0 | 0 | no landing card | blank white (`htmlLen` 369) |

Unthrottled Plot landing after that: 343 ms, `P12Pass12Job` listed, Sign in not clicked.

Signed-in Survey with a 2.5 s delayed `projects*` GET stayed on Documents **No documents yet** (true empty for this throwaway). It did not flash **No projects**.

## Saves, retries, order

| Probe | UI | SQL | Notes |
| --- | --- | --- | --- |
| Overlapping title PATCH (slow then fast) | `P99 second-fast` | `P99 second-fast` | last-write-wins. 2 patches. No stale overwrite. |
| Mid-flight PATCH abort | title rolled back to `P99 second-fast`. Toast **Survey could not save that change. TypeError: Failed to fetch** | unchanged | Footer still **Synced · Pro**. No spinner hang. Sister of #2457 / #2481. |
| Double-click Send on a delayed comment | Send disabled while in flight | `1\|P99 double-submit comment` | `posts=1`. No duplicate. |
| ~20% drop/delay on REST (3 calls: 1 drop, 1 delay) | `P99 flake title` | `P99 flake title` | Saved. No hang. |

## Slow upload

Review dialog appeared. Storage POST delayed 6 s then continued (`storageN=1`). No progress bar. Cancel not shown (`cancelVisible=false`). Editor opened `clickable-link-test.pdf`. Hub `documents` stayed **0** after 41 s. No resume control.

## Walkthru / Plot

Walkthru home listed the throwaway walk. Rename never found a name box (`patches=0`). No timeout-save probe on Walkthru.

Plot double-click **New Project** on delayed `/api`: one Create dialog. Create on delayed `/api` opened `P99ZIG307ePlot` with **Saved**. One throwaway job folder, then wiped. `P12Pass12Job` never opened.

## Console (survey)

- GoTrue `lock` deprecation warning.
- One `invalid_credentials` 400 from unused `dev-auto-login`, then throwaway password sign-in.
- Local Realtime websocket failures on Kong (known on this stack).
- No forever spinner. No uncaught hang after the abort toast.

## Timings (ms)

| Step | ms |
| --- | ---: |
| cold-survey-3s | 5064 |
| cold-walk-3s | 5050 |
| cold-plot-3s | 5051 |
| cold-slow3g-2s (extra) | 19489 |
| signin | 3069 |
| flash-delayed-projects | 6930 |
| stale-overwrite | 12317 |
| abort-timeout-save | 2778 |
| double-submit-comment | 6124 |
| flake-20 | 4289 |
| slow-upload | 41538 |
| walk-stale-and-timeout | 5106 |
| plot-slow-and-flake | 35671 |

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
