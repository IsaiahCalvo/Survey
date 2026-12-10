# Pass 20 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

---

## New issue — Survey (offline)

**Repo:** IsaiahCalvo/Survey  
**Title:** `[Audit-CrossApp] Offline issue and photo edits toast Failed to fetch and never retry; the other person’s save wins`

**Body:**

Pass 20, local e2e. Olive Owner (online) and Eddie Editor (offline), P13. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Both open P13 Issues. Olive creates ISS-8 `P20 conflict seed`.
2. Take Eddie offline. Olive titles it `P20 OLIVE-ONLINE`. Eddie titles it `P20 EDDIE-OFFLINE`.
3. Bring Eddie back online. Wait, then reload.
4. On Photos: Olive adds a photo while Eddie is offline; Eddie adds one too. Reconnect and reload.

**What went wrong**
Eddie’s title never sticks. Toast **Survey could not save that change. TypeError: Failed to fetch**. Input snaps back to `P20 conflict seed`. SQL is Olive’s title. After reconnect with no reload Eddie still has the old text. Reload shows Olive. One issue row, no duplicate.

Eddie photo: **Survey could not add a photo. Failed to fetch**, **4 of 4**. Olive’s add is SQL 5. Eddie’s add is not queued. Reload shows 5. No extra photo.

`useProjectItems` / `useProjectPhotos` write at once and revert on error. They reload on `visibilitychange` only. Sister of #2454 (two online clients). This one is offline: the disconnected edit is dropped.

**Expected**
Queue the title and the photo until the network is back, or say the change was not saved and keep the field in an error state. Do not silently keep stale text after reconnect.

**Recommended fix**
Same live channel as #2454, plus an outbox for failed fetches. Replay on `online`.

**Severity**
high for field work. The person who was offline loses the edit.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass20 (shots `03-eddie-offline-title.png`, `07-eddie-photo-offline.png`, `05-eddie-reconnect-reload.png`, `MEASUREMENTS.md`)

---

## New issue — Survey (revoke)

**Repo:** IsaiahCalvo/Survey  
**Title:** `[Audit-CrossApp] Removing a viewer does not kick them until reload; linked Walkthru Open walk 404s`

**Body:**

Pass 20, local e2e. Olive and Vera Viewer. Throwaway **P20 Audit Revoke 307e**. Survey `c27c2d7c6`, Walkthu `29e3048e6`.

**Steps**
1. Olive invites Vera by email as Editor. Local mail fails; invite row exists. Vera opens `/invite/<token>` (rewritten off `survey.kalvoe.com`). She gets **Viewer** (free).
2. Vera opens P20. Files lists linked **Untitled walkthrough** with **Open walk**.
3. Vera opens that walk URL in Walkthru.
4. Olive Manage team → **Remove from team**. Vera waits ~6 s with no reload, then reloads.

**What went wrong**
Invite email: **We couldn't confirm the invite email… Copy the invite link**. Accept still works.

Walkthru URL, while Vera is a P20 viewer: **Walkthrough not found**. `private.user_can_read_walkthrough` is owner / org / walk share / guest. It does not use `project_collaborators`. Survey still offers **Open walk**.

After Olive removes her, SQL has only the owner. Vera’s tab still shows P20, **3 projects**, Team still lists Vera, Walkthru card still there. Reload: **2 projects**, P20 gone.

Project hub has no `accessRevoked` path (that flag is Yjs documents). `useProjectItems` does not subscribe.

**Expected**
The removed person loses the project without a reload, or a banner says access ended. **Open walk** should open the walk or say Walkthru sharing is separate.

**Recommended fix**
Poll `user_can_access_project` (or `postgres_changes` on `project_collaborators`) on an open project. Grant walk read from the suite project, or hide **Open walk** when Walkthru would 404.

**Severity**
high. A removed viewer keeps seeing the job until they refresh. A current viewer cannot open the linked walk at all.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass20 (shots `11-invite-email.png`, `13-vera-accept.png`, `17-vera-walk-direct.png`, `21-vera-mid-session.png`, `22-vera-after-reload.png`)

---

## Comment — Walkthu #1012

Pass 20, local. Walkthu `29e3048e6`. Issuer harness used only for the cap imports, then reverted.

Free cap is 2 **active** walks (`deleted_at` and `archived_at` both null).

- Import with **no** harness: **Kal Voe transfers need a shared account.** Active stayed **1**. No new walk.
- Two active walks, harness on: **Free accounts are limited to 2 active documents.** Active stayed **2**. No third walk.
- One active, harness on, Survey transfer: **Could not verify the PDF preview.** Walk `1b835626…` created then `deleted_at`. Active back to **1**.

A failed or rolled-back import **does not** eat the cap. Deleted leftovers from Pass 19/20 also do not. The next product stop after the shared-account gate is still PDF preview attest.

Evidence: `evidence/audit-cross-app/pass20/shots/25-import-no-harness.png`, `26-import-at-cap.png`, `27-import-rollback.png`, `MEASUREMENTS.md`.

---

## Comment — Survey #2454

Pass 20, same P13, Olive online + Eddie **offline**.

Not live, and also not queued. Eddie’s offline title and photo toast **Failed to fetch** and revert. Olive’s online write is what SQL keeps. Reconnect does not replay Eddie. Reload shows Olive. No duplicate rows.

Sister issue filed for the offline path. #2454 stays the two-online-clients case.

Evidence: `evidence/audit-cross-app/pass20/shots/03-eddie-offline-title.png`, `07-eddie-photo-offline.png`.

---

## Comment — Walkthu #743

Pass 20: a Survey project **viewer** sees the linked walk in Survey (**Open walk**) and gets **Walkthrough not found** in Walkthru. Walk RLS ignores `project_collaborators`. That is access, not kvjob schema, but it is the same class of “Survey thought it handed the walk over.” Filed on Survey with the revoke probe.

Evidence: `17-vera-walk-direct.png`, `21-vera-mid-session.png`.
