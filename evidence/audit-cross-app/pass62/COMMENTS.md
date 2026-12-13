# Pass 62 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaways **`e2e-p62-owner@example.test`** / **`e2e-p62-other@example.test`** / **`e2e-p62-member@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped #1017 (Walk live-viewer revoke not clean). Skipped #1034 (public `/shared` viewer did not mount on this Vite). Skipped Plot (no share route).

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] /invite still says Sign in after the person is already signed in`

**Body:**

**Severity:** high

Pass 62, local e2e. Throwaway Pro users only (`e2e-p62-owner@example.test` / `e2e-p62-other@example.test`). Survey `ea0896ff0`. Did not use production. Did not open Plot Sign in or the production ref. No invite URL is in this ticket.

**Steps**
1. Sign in as Other. Hub shows **P62 Other** / **Synced · Pro**.
2. In the **same** browser context, open `/invite/<live project invite token>` (link-only viewer, and the email-bound editor invite to Other).
3. Wait **8 s**.

**What went wrong**
Both cards stay **Sign in to accept this invite** / **Sign in or create a free Kal Voe account**. **Sign in to continue** and **Create free account**. No “Checking invite…”, no accept, no wrong-account.

`InviteAcceptPage` treats a missing `user` as needs-auth. The hub session in localStorage does not count on this route, even after 8 s.

**Expected**
A signed-in person on `/invite/…` is checked against that invite (accept, already accepted, or wrong account). They are not told to sign in again.

**Recommended fix**
Wait for `authReady` / restored session on the invite route the same way the hub does. Do not set `needs-auth` until that finishes and `user` is still null.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass62 (`MEASUREMENTS.md`)

![Already signed in, invite page still Sign in to accept](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/42b-other-invite-8s.png?raw=true)

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] A signed-in account on a guest link gets a guest grant and an empty Documents hub`

**Body:**

**Severity:** high

Pass 62, local e2e. Throwaway Pro **Other** (`e2e-p62-other@example.test`), not a project member. Survey `ea0896ff0`. Did not use production. This is not #2500 (signed-out guest join works) and not Pass 32 Vera (already a member, so the PDF opened as Vera).

**Steps**
1. Owner mints a document guest **editor** link (`guest-links` on).
2. Sign in as Other. Open `/?guest=<token>`.

**What went wrong**
Redeem writes `document_guests` (**P62 Other**). The address becomes `?docId=<sheet id>`.

The hub is **0 files** / **No documents yet** / **Upload a PDF**. Other’s own name is in the chip. The shared PDF never opens. The owner’s **secret-job** project is not listed (that part is correct).

**Expected**
A signed-in person who redeems a guest link should open that one document (view or edit per the link). Documents should show that file under Shared with me, not an empty upload empty-state.

**Recommended fix**
Hub queries for the signed-in user must include live `document_guests` grants. `docId=` should open that document even when it is not in `documents.user_id`.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass62 (`MEASUREMENTS.md`)

![Signed-in Other after guest redeem: 0 files](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/41-other-guest.png?raw=true)

---

## Comment — Survey #2500 (open guest tab keeps the PDF; expired link still mints a guest)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2500

**Body:**

Pass 62, local e2e. Throwaway `e2e-p62-owner@example.test`. Survey `ea0896ff0`. `guest-links` forced on. Did not use production. No guest URL posted.

Signed-out viewer join still works (**37 372 ms**): **View-only access**, **Guest: P62 guest**, the shared sheet. No second project in chrome.

New: revoke while that tab stays open. After **8 s** the PDF is **still on screen**. Reload of `/` then shows spinner **Opening P62ZIG307e sheet…** with the Guest badge still on. Pass 32 only re-opened `/?guest=` and got the ended card.

Expired link: anonymous sign-in still runs, badge **Guest: P62 expired** / **Synced · Free**, then **This guest link has ended or was turned off**.

![View-only guest PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/20-anon-guest.png?raw=true)

![8 s after revoke, PDF still shown](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/21-anon-guest-live-revoke.png?raw=true)

![Reload still Opening the sheet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/22-anon-guest-reload-revoke.png?raw=true)

![Expired link still created a guest session](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/23-anon-guest-expired.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass62 (`MEASUREMENTS.md`)

---

## Comment — Survey #2458 (removed editor still on the job until reload)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2458

**Body:**

Pass 62, local e2e. Throwaway member `e2e-p62-member@example.test` (editor on **P62ZIG307e job**), not a Vault tester. Survey `ea0896ff0`. Did not use production. P13 Eddie left as editor.

SQL delete of the collab row: for **8 s** the member tab still shows **1 project**, the PDF, **Open walk**, and Team **P62 Member · Editor**. Reload: **0 projects** / **No projects yet**. Same kick-on-reload hole as Pass 32’s viewer removal.

![Member tab 8 s after SQL remove](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/61-member-live-remove.png?raw=true)

![After reload, no projects](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/62-member-reload-remove.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass62 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #831 (guest edit join works on the local e2e stack)

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/831

**Body:**

Pass 62, local e2e. Throwaway `e2e-p62-owner@example.test`. Walkthu `e3d5943`. Did not use production. No guest URL posted.

This VM’s Kong **does** allow anonymous sign-in (`POST /auth/v1/signup` returns an anonymous JWT). Committed `supabase/config.toml` still has `enable_anonymous_sign_ins = false`.

On that stack, `/guest#token=` → type a name → **Open walkthrough** lands in **P62ZIG307e walk** with **Start**, pin **C**, 402%. Guest edit is usable here. Production that follows config.toml would still hit the original “Guest sign-in is not open” card.

![Guest edit joined and can Start](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass62/shots/57-walk-guest-named.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass62 (`MEASUREMENTS.md`)
