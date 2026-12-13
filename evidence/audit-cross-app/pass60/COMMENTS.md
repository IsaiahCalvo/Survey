# Pass 60 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p60-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped Survey #2487 (closed). Skipped #2497 / #2211 (account words / plan; this pass is layout + bidi). Did not file “no XSS” (liveScript 0, no dialogs, markdown not a link). Mailpit 0 — no email comment.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Account chip overflows the sidebar when full_name is HTML`

**Body:**

**Severity:** medium

Pass 60, local e2e. Throwaway Pro user only (`e2e-p60-owner@example.test`). Survey `ea0896ff0` on :5173. Did not use production. Did not open Plot Sign in or the production ref. Not a Vault tester. `full_name` was set to a harmless marker: `P60ZIG307e <script>console.log('P60XSS-name')</script>`.

**Steps**
1. Sign in as the throwaway. Open Documents (hub) and a project Issues tab.
2. Read the left-rail account chip (avatar + name + Synced · Pro).

**What went wrong**
The chip prints the tags as **text** (no script ran: liveScript **0**, no dialogs). The string wraps across **Archive** and **Synced · Pro**, so the footer is unreadable. Same overflow on Documents, Files, Issues, Photos, and the viewer.

Walkthu on the same account shows **`e2e-p60-owner`** (email local-part) and does not overflow. Plot has no hub chip.

This is not XSS. It is a missing max-width / ellipsis on `full_name`.

**Expected**
One line: ellipsis plus the shared tooltip chip with the full name. Archive and Synced · Pro stay on their own rows.

**Recommended fix**
Clamp the chip name (`overflow: hidden; text-overflow: ellipsis; white-space: nowrap`) and show the full `full_name` with `{...tip(...)}`. Do not render HTML. Walkthu’s local-part chip is a reasonable fallback if the display name is empty, not a reason to skip the clamp on Survey.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass60 (`MEASUREMENTS.md`)

![Hub chip wraps over Archive and Synced · Pro](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/10-hub.png?raw=true)

![Same overflow on Issues; payloads stay text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/20-issues-b.png?raw=true)

![Walkthu chip uses email local-part, no wrap](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/39-walk-home.png?raw=true)

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] U+202E in comments and Plot names displays reversed glyphs`

**Body:**

**Severity:** medium

Pass 60, local e2e. Throwaway `e2e-p60-owner@example.test`. Survey `ea0896ff0`, Plot `2671aee1f`. Did not use production. Did not open Plot Sign in or the production ref. Stored string was `P60ZIG307e` + U+202E + `desrever` (harmless bidi probe).

**Steps**
1. Open ISS-1. Read the Discussion comment (`@P60ZIG307e Editor` + the RLO string).
2. Create a Plot project whose name is that same RLO string. Read the title bar on the desk and on sheet B1.
3. Export Issues CSV. The Most recent comment cell still contains U+202E.

**What went wrong**
The stored letters are `desrever`. The screen shows **`reversed`**. Survey comment: `@P60ZIG307e Editor P60ZIG307e reversed`. Plot title bar: **`P60ZIG307e reversed`**. A person (or a later reviewer) can think the text is a different word than what was saved. Issues CSV **845 B** keeps the RLO byte (`U+202E` present). No script ran.

Plot already rejects `<>:"/\\|?*` on Create (`Project name cannot use these characters`). It does **not** strip bidi overrides.

**Expected**
Show the stored characters in visual order that matches the bytes, or strip / escape U+202A–U+202E and U+2066–U+2069 on display and in CSV. Do not let a comment or project name look like a different word.

**Recommended fix**
Strip bidi overrides on write (names, comments, sheet names) and on CSV export. Unicode TR9 isolation (`\u2066…\u2069`) around untrusted strings is the display fallback if you must keep the bytes.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass60 (`MEASUREMENTS.md`, `files/11-issues-register.csv`)

![ISS-1 comment shows reversed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/21-issue-open.png?raw=true)

![Plot title bar shows P60ZIG307e reversed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/52-plot-desk.png?raw=true)

![Plot Create still blocks angle brackets](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass60/shots/51b-plot-illegal-err.png?raw=true)
