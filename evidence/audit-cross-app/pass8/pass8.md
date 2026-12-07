# Pass 8 — session, profile, carry, import/export

Local e2e (`survey.kalvoe.com` / `plot.kalvoe.com` / `walkthru.kalvoe.com`). Olive Owner only. Throwaway P12 (`e9a208d7-646b-4b24-b4e2-9152e096f871`). No passwords typed as product content. No accounts created. Seed not edited. SHAs unchanged from Pass 7:

- Survey `ae1e379ef76f5acfb8cf746ef52c351c3ab67024`
- Plot `85c5d4a9b554e0e99813176fc2fb83cf70457301`
- Walkthu `ea1562fff2637dfe04b05b9927b60cce3a5aa69e`

Ran 17:20–17:30 UTC 2026-12-07. JSON: `pass8.json`, `pass8-fill.json`, `pass8-fill2.json`.

## Probe 1 — one sign-in / sign-out / expiry

Sign-in Survey (Welcome back, 3828 ms) sets `kv_sb_auth.0` / `.1` on `.kalvoe.com`. Plot already in (email + Sign out, 4025 ms). Walkthru already in (Nightly home + E2E Sample Walk, 2496 ms).

JWT `expires_at` 1796667628, **3584 s** (~60 min) left on the access token; `refresh_token` present. Did not wait the hour. Active expiry = Sign out.

Survey account menu → Sign out → confirm: cookies gone in **1999 ms**, Welcome back. **Live Plot still shows `e2e-owner@example.com` + Sign out + P12** (file-store banner). **Live Walkthru still Nightly home.** Reload Plot **2975 ms** → Sign in, only Local drawings. Reload Walkthru **1964 ms** → Sign in / Create account. Re-sign Survey **1451 ms** hydrates Plot+Walkthru again.

Same as #2180. That issue was marked Done 16:43 UTC with **no SHA move**. Pass 8 still sees the live-tab gap. Do not treat Done as proof.

## Probe 2 — profile / settings sync

Survey Settings → Edit profile last name **P8pass**. Save **2029 ms**. Hub already **Olive P8pass / OP**. Plot reload **3286 ms**: still email, no P8pass. Walkthru home **1999 ms**: still **E**. Walkthru Settings Display name still empty placeholder. Restored Survey to **Olive Owner** (confirmed 17:28). Walkthru Display name save **Walk P8pass** then restored to Olive Owner; Survey/Plot did not pick it up.

No **Theme** / **Appearance** / **Dark** control in Survey Settings (tabs: General, Annotations, Connected services, Subscription, Company, Crash reports, Privacy). Annotations has snapping, not Units (`default-units` flag off). Walkthru Settings has Display name, sharing defaults, sessions — no Units, no Theme. Plot landing is email only.

Same as #2197.

## Probe 3 — same project, three apps

P12 name is visible in all three. That is almost all that carries.

| Field | Survey | Plot | Walkthru |
| --- | --- | --- | --- |
| Name | P12 | P12 folder | P12 row |
| Address | not on project | not on project | not on project |
| Sheets / PDF | `P15-once-292665.pdf` | lost as a Plot sheet; New Document lists “Survey documents … Open in Survey” | lost; no walk from the PDF |
| Markups | on the PDF | lost | lost |
| Photos | Photos tab | lost | lost |
| Issues | Issues tab | lost | lost |
| People | Team Olive Owner | no Invite on the P12 job list | no people on the project list |
| Plot job | Plot drawings (1) | `P14LiveWrite` only | n/a |

New project dialog opened; header briefly showed **P8 Carry 307e** while the list still had three projects (unsaved). Did not persist. Plot/Walkthru never listed P8 Carry.

Send to Plot: toast **Preparing the project for Plot…** then silent after **12123 ms** (no 503 text this pass). Send to Walkthru silent **1531 ms**. Plot New Document can **Share in** P12 (“Everyone in that Survey Project sees this job in their Plot”) and still shows the file-store banner.

Related: #2174 #2239 #2111 #2186 #2200.

## Probe 4 — CSV / XLSX / PDF / BCF / XFDF

Survey Share or export menu: **Export annotated PDF**, **Export annotations (XFDF)**, **Export review package (ZIP)**, **PDF tools…**. No CSV, XLSX, or BCF.

| Format | Survey | Plot | Walkthru | Cross |
| --- | --- | --- | --- | --- |
| PDF | annotated PDF downloaded **2356 ms**, 17104 bytes | Open… lists local `.plt` jobs only | Upload → **Could not prepare this upload** (2518 ms) | Survey PDF does not become a Walkthru walk or a Plot job |
| XFDF | menu item; click; **no download** (11206 ms), page still full of marks | no XFDF import | no XFDF import | n/a |
| ZIP review | menu item; **no download** (10008 ms) | n/a | n/a | n/a |
| CSV / XLSX | not in Share or export | Plot schedules are job-internal xlsx (not this UI) | no import of Survey CSV | cannot round-trip |
| BCF | not present | not present | not present | n/a |

Related: #2143 #2219.

## Probe 5 — open-list retest

SHA did not move. Skipped a full retest. Did **not** close anything.

#2180 and #2254 were closed 16:43 UTC on the same SHAs. Pass 8 still reproduces #2180 live-tab stale. Close only with proof on a new SHA.

Open list still open on this SHA: #2111 #2186 #2199 #2213 #2226 #2239 #2241 #2256 #2268 #2269 #2270. Plus #2197 #2143 #2174 #2219.
