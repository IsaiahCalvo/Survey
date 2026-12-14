# Pass 139 measurements

Local e2e only. Frozen 2026-12-14 America/New_York. JWT `GOTRUE_JWT_EXP=3600` before and after.

Plan path: UI Add plan still fails (#1054 Could not prepare this upload). Working local path is a direct `walkthrough-assets` upload plus `floors` / `floor_assets` / `nodes` rows (same shape as p59–p66). Said so in the run.

Seed (throwaway only): 3 floors (L1 Lobby, L2 Offices, L3 Roof), 16 pins (Camera / Issue / Door / Note), 8 pin notes + 1 walk note, 5 fixture photos (`icon-192.png`), 2 action items, measure length + area strokes on L1.

| Surface | Expected | Seen |
| --- | --- | --- |
| Add plan UI | plan lands | Could not prepare this upload |
| Seeded L1 | 8 pins + plan | 8 pins, 4 kinds, page 1/3 |
| L2 | 5 pins | 5 pins, page 2/3, title L2 |
| L3 | 3 pins | 3 pins, page 3/3, title L3 |
| Pin popup | note / type | CAM-01 note with Owner/Status text; type glyphs not 1–16 |
| Node list CSV | 16 rows, Location filled, same order | 17 lines (header+16); titles match; Location/Building/Wing/Floor empty; Plan has floor name; Photos 1 on five nodes; order is alpha-by-title not CAM-01…D-04 seed order |
| Download PDF | 3 pages with pins | Confirmed annotations contain unsupported geometry — no file |
| kvjob | 16 items + 5 photos + 3 pages in seed order | package.json: 16 tags CAM-01…D-04, pages P01–P03, 5 media, notes intact |
| Send to Survey | copy in Survey | Kal Voe transfers need a shared account |
| Send to Plot | copy in Plot | same shared-account error |
| Public share | pins + plan | This page isn't here |
| Survey Files | imported markers | live link only: 3 drawings · 16 nodes · 5 photos · 9 notes · 2 next actions; Files 0 |
| Re-send after CAM-01 edit | update vs duplicate | no prompt; live link only |
| Delete walk | walk gone | Couldn't delete: Walkthrough deletion could not be scheduled |

Protected: Eddie editor on P13, E2E Sample Project, P19 Camera pin, P12 listed not opened.

Leftover after wipe: 0 users, 0 walks, 0 Plot jobs. JWT 3600.
