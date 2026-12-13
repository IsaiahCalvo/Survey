# Pass 89 — Profile changes across Survey, Walkthru, and Plot

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P89 Alpha** (owner) and **P89 Bravo** (editor) on throwaway **P89ZIG307e job**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email (local Mailpit only; it stayed at **0** messages). Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin (empty name), or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Did not delete accounts (Pass 56). Harness was `/tmp/p89.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Survey Edit profile **P89 / Renamed** saves. The same tab’s hub chip flips to **P89 Renamed / PR** without sign-out. SQL `full_name` is **P89 Renamed**.
- After Bravo reloads, the ISS-3 assignee and the old Discussion line both read **P89 Renamed**. Comments store `author_id` only; the name is a live lookup, not baked text.
- Issue comments and assignee fields do not show the teammate’s email. Export list on the hub shows the new name on the Team row.
- Walkthru Display name **Walk Renamed** saves (`user_metadata.display_name`). Walkthru home chip becomes **WR Walk Renamed**.
- Survey email stays locked (**You can't change your email.**). Walkthru email stays read-only (**You can't change it here yet.**). Survey Settings has **no** profile photo control (`input[type=file]` inside the dialog is **0**).
- Local Plot landing has **New Project / Open…**, lists **P12Pass12Job** in Recent, and has no account name. The throwaway desk opened **Saved**. Live Sign in was not clicked.
- GoTrue `PUT /auth/v1/user` with a new email returns **500** `Error sending email change email` because this stack has no SMTP. Mailpit stayed **0**. Auth email did not change.

## What broke

- Bravo’s still-open ISS-3 tab kept **P89 Alpha** on assignee and on the Discussion author until reload. Alpha’s own tab already showed **P89 Renamed**.
- Walkthru **Walk Renamed** does not write Survey `full_name` (still **P89 Renamed**). `walkthru.profiles.display_name` stayed **P89 Alpha**. Plot has no profile to update. Same split as #2197.
- Project Activity still prints **Someone created the issue…** with initials **SO**, even after the hub chip is **P89 Renamed**. Same as #2498.
- Manage team lists each member’s email under the name (owner and editor both see both addresses). Issue comments do not.

## Filed

- Survey [#2575](https://github.com/IsaiahCalvo/Survey/issues/2575) — teammate keeps the old display name on comments and assignees until reload.

## Not filed / comments

- Survey [#2197](https://github.com/IsaiahCalvo/Survey/issues/2197#issuecomment-7676477527) — names still do not cross apps (Walk **Walk Renamed**, Survey **P89 Renamed**, Plot none).
- Survey [#2498](https://github.com/IsaiahCalvo/Survey/issues/2498#issuecomment-7676477528) — Activity still **Someone**.
- Walkthu #1023 / #824 — email locked; Display name save works via the placeholder. Nothing new.
- Account deletion skipped (Pass 56).
