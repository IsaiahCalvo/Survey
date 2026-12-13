# Pass 95 — browser history and navigation interruptions

Local e2e only. Throwaway users wiped. Vault testers not deleted. P13 Eddie stays editor. P12Pass12Job not opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches.

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## Back / Forward

| Start | After Back | Forward |
| --- | --- | --- |
| Survey New issue (default flags) | **about:blank** | n/a |
| Survey New issue (`back-button` localStorage on) | Dialog closed, hub stays | n/a |
| Walkthru open walk `/walkthroughs/<id>` | Documents `/`, walk tab stays | Walk reopens, URL matches |
| Plot open job + B2 | **about:blank** | n/a |
| Survey after Sign out | **about:blank** (no cached hub) | n/a |

## F5 mid-edit

| Surface | beforeunload | After F5 |
| --- | --- | --- |
| Survey issue title + unsent comment | no | Draft gone. SQL title unchanged. Lands on Files (query already stripped) |
| Survey cloud sheet markup probe | no | Tab still named; wait ended on “Opening…” |
| Survey `?testPdf=` local file | **yes** | Reload proceeded after dismiss |
| Walkthu Record | Record control not on this walk | skipped |
| Walkthu Notes rail | no typed text visible | Walk reopened, URL kept |
| Plot Add Sheet then F5 | no | Job + B1/B2 still there (`Saved`) |

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
