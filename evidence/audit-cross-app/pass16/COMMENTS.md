# Comments that could not be posted (GitHub write blocked)

## Pass 16 — Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`

Local e2e only. Vault testers. Throwaway P13 Audit 240566. Seed untouched. No product PRs. No passwords in this file.

---

### Survey #2308 (closed)

Pass 16: **not this bug.** #2308 was hover colour (`transition: all 0s`, no pressed step). The Pass 16 snap-back is a full document reload that resets `listTab` to Files after a real click. New issue text is in the block at the bottom.

---

### Survey #2171

Pass 16: still true on the local stack, and it now has a user-visible chrome failure.

Survey on `survey.kalvoe.com` against local `sb.kalvoe.com` stores the session in `localStorage` `sb-sb-auth-token` and writes **zero** `kv_sb_auth` cookies (`document.cookie` chunk count 0). `watchKalvoeAccount` still runs because the page host is `*.kalvoe.com`, treats the empty cookie as “not this user”, and reloads about once a second. That reload is what snaps Issues/Photos back to Files. Same root as this issue’s “only writes cookies when the issuer host is the production project.” The tab snap itself is not described here — see the new-issue block.

---

### Survey #2239

Pass 16 reverse: **Survey → Walkthru still missing.**

Olive created ISS-4 `P16 ISS reverse #2239` (240 ms), filled description `P16 Survey note for reverse #2239`, posted Discussion `P16 Survey issue comment / note reverse`, and uploaded a red PNG on Survey Photos (1 of 1, `project_photos` `72fe3043-…`). Walkthru Comments on walk `a4f9269c-…` still shows only `P15 Walkthru comment for #2199`. No P16 issue, note, or Survey photo. Plot has no suite client. Evidence: `report/03-survey-issue-note-comment.png` `04-survey-photo.png` `06-walkthru-no-p16-issue.png`.

---

### Survey #2451

Pass 16: **still split.** Survey `project_item_comments` now has the P16 Discussion row (`1e1bfebf-…`). Walkthru Comments rail does not show it. Walkthru `annotation_comments` still only the Pass 14/15 Walkthru-side rows.

---

### Survey #2199

Pass 16: Walkthru Comments still shows `P15 Walkthru comment for #2199` (Open 1 / Sheet 1). That text still does not appear in Survey. Reverse Survey comment does not appear in Walkthru.

---

### New issue (file this)

**Title:** Issues and Photos tabs snap back to Files because a signed-in Survey tab on *.kalvoe.com reloads every ~1s without kv_sb_auth

**Body:**

**What's wrong:** After a real click on Issues or Photos, the project tab snaps back to Files within about a second. The page is doing a full reload, and `listTab` is `useState('files')` with no persistence, so the chrome always comes back on Files.

This is not #2308 (closed: hover colour, no pressed step).

**Steps (Pass 16, local e2e, Olive, P13 Audit 240566):**
1. Open Survey at `survey.kalvoe.com` on the local stack (Supabase URL host `sb.kalvoe.com`, not the production ref).
2. Open the project, wait until Files shows “From your Kal Voe account”.
3. Click Issues. The Issues list mounts.
4. Sit still. Do not move the mouse.

**What I saw**
- Issues is selected for ~1s (`Issues>Issues>Issues>Issues`), then Files.
- Playwright sees a main-frame navigation to `https://survey.kalvoe.com/` about once a second.
- `kv_sb_auth` cookie chunks: 0. Session is in `localStorage` `sb-sb-auth-token`.
- `watchKalvoeAccount` (`src/utils/kalvoeSharedAuthStorage.js`) polls every 1s on `*.kalvoe.com`. Empty cookie vs signed-in user → `location.reload()`.
- Survey only constructs shared cookie storage when the Supabase host starts with `cvamwtpsuvxvjdnotbeg` (`src/supabaseClient.js`). Local e2e does not. Same gap as #2171, different symptom.
- Control: the same click on `http://127.0.0.1:5173/` (not a Kal Voe cookie host) **keeps Issues** after 2.5s.

**Expected:** The selected list tab stays selected. `watchKalvoeAccount` should no-op when this tab is not using `kv_sb_auth` cookies.

**Recommended fix:** Skip the cookie watcher unless shared storage is actually in use, or persist `listTab` across remounts. Do not reload just because the shared cookie is absent.

Local only; no production writes. SHAs: Survey `c27c2d7c6`, Plot `2671aee1f`, Walkthu `29e3048e6`.
Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass16
