# Pass 119 — links, help and legal pages

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin is not in this local DB (0 rows). Throwaway `P119ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Deep links (Pass 70) and moving between apps (Pass 112) not re-run.

Marketing `kalvoe.com` pages were HEAD/GET read-only from the VM. App hosts (`survey.kalvoe.com`, `walkthru.kalvoe.com`, `plot.kalvoe.com`) and `?signin=1` were recorded as production ref and not opened in the browser.

## Inventory

| App | Surface | Links | Resolves |
| --- | --- | --- | --- |
| Survey | Welcome back / Create account | Terms → `/terms.html`, Privacy → `/privacy.html` | 200, headings match |
| Survey | `/terms.html` `/privacy.html` | Cross-link + mailto contact | 200. Suite copy. Terms last updated **Dec 3**, Privacy **Dec 12** |
| Survey | `/faq` `/status` `/whats-new` `/docs` `/changelog` `/support` | none (SPA shell / Welcome back) | No local help pages. Help dialog (when on) points at production ref (`SITE_ORIGIN` + `/faq` `/status` `/whats-new`) — #2565 |
| Survey | signed-in empty Documents | New/Import, Try a sample drawing | No learn-more URL to a docs host |
| Survey | Help & support | not in the account menu on this local stack | #2565 |
| Walkthru | Auth / signed-out Home footer | Privacy, Terms, Pricing, Docs, About Kal Voe → **production ref** (`kalvoe.com/…`); Contact mailto | Marketing GET 200 (privacy, terms, pricing, docs/walkthru, changelog, support, about) |
| Walkthru | `/privacy` `/terms` | Walk-only copy; last updated Privacy Dec 12, Terms **Nov 2** | 200 in the browser |
| Walkthru | `/docs` `/changelog` `/support` | Go home | **This page isn't here** (footer does not use these paths) |
| Walkthru | `/try` | Sign in / Create one | local auth |
| Plot | Landing | New Project, Open, recent P12 listed | **No** Terms, Privacy, Help, Docs, mailto. No Sign in on this card (#2550) |
| Plot | `/privacy` `/terms` `/docs` `/help` `/about` | — | Same app shell, no legal document |

## Cross-app legal

| | Survey local | Walkthru local `/privacy` `/terms` | Walkthru footer | Marketing `kalvoe.com` | Plot |
| --- | --- | --- | --- | --- | --- |
| Terms heading | Terms of Service | Terms of Service | production ref | Terms of Service 200 | missing |
| Terms updated | Dec 3, 2026 | **Nov 2, 2026** | suite site | Dec 3, 2026 | — |
| Privacy updated | Dec 12, 2026 | Dec 12, 2026 | suite site | Dec 12, 2026 | — |
| Scope | Kal Voe Suite (Survey, Walkthru, Plot) | Walkthru website and mobile only | suite site | Suite | none |
| Google API policy | link, GET 200, title matches | (in Walk privacy body) | — | — | — |

Walkthru auth **Privacy Policy** does not open Walkthru `/privacy`. It opens the suite site. Suite site matches Survey HTML dates. Walkthru `/terms` is a week behind.

## Version / help text

- `package.json`: Survey `0.1.48`, Walkthru `0.1.0`, Plot `0.1.0`. Help dialog version line not shown (menu item absent).
- Help start steps still mention survey markers, Excel/Google Sheets, Esc → Select — those features still exist in Survey. Not a stale-removed-feature hit this pass.
- Help FAQ/status/what's new still hard-coded to production ref (#2565).

## Caption checks

- `s-signin-legal.png` Welcome back with Terms of Service and Privacy Policy.
- `s-signup-legal.png` Create account I agree + Terms/Privacy.
- `s-terms.png` / `s-privacy.png` match suite headings and dates.
- `w-auth-footer.png` footer Privacy, Terms, Pricing, Docs, About, Contact.
- `w-privacy.png` / `w-terms.png` Walk-only pages and dates.
- `w-docs-404.png` / `w-changelog-404.png` “This page isn't here”.
- `p-home.png` no legal links; P12 listed not opened (recaptioned).
- `s-account-menu.png` empty Documents, not a help menu (recaptioned).
- `w-home.png` signed-in Documents loading, no footer (recaptioned).

## What was fine

- Survey Terms/Privacy exist, 200, titles match the link text, Google API policy 200.
- Walkthru local `/privacy` and `/terms` exist and render.
- Marketing privacy/terms/pricing/docs/changelog/support GET 200. Link text Pricing/Docs/About matches those titles.
- JWT 3600. Protected rows untouched. Throwaways wiped. Production ref app sign-in not followed.

## What went wrong (this pass)

- Walkthru auth footer sends Privacy/Terms/Docs to production ref. In-app `/privacy` and `/terms` are a different, Walk-only document; Terms last updated Nov 2 vs suite Dec 3. New issue.
- Plot still has no Terms, Privacy, or Help (#2550).
- Survey has no local `/faq` `/status` `/whats-new`; Help is off and those URLs are production ref (#2565).
- Walkthru `/docs` `/changelog` `/support` 404 if you type them; the footer does not use them.
