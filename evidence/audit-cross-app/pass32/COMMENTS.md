# Pass 32 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P32ZIG307e** removed.

Skip comments that would only say “not retested.”

---

## Comment — Survey #2481 (offline issues still drop; other person’s online write wins)

Pass 32, local e2e. Olive Survey offline, Eddie Survey online, same issue on **P32ZIG307e proj**. Survey `2790cd579`. Did not use production.

Walkthu still has no issue editor, so the asked “edit the same issue in Walkthru online” path does not exist. Closest conflict: Olive offline vs Eddie online in Survey.

Olive’s foot went **Offline · Pro**. Title Enter toasted **Survey could not save that change. TypeError: Failed to fetch**. SQL stayed `P32ZIG307e issue`. The summary in the panel rolled back. Eddie’s online save took **932 ms**; SQL became `P32ZIG307e eddie-online`. After Olive came back (**1 ms** to set online), **8 s** of live wait did not show Eddie’s title and there was **no conflict toast**. Reload showed Eddie. Olive’s offline text was never stored.

Same as this ticket: Issues are not queued. New: a second person online at the same time is the silent winner.

![Olive offline, Failed to fetch](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/11-olive-offline-edit.png?raw=true)

![Eddie online title saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/13-eddie-online-edit.png?raw=true)

![Olive reload, Eddie won](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/15-olive-reload-winner.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass32 (`MEASUREMENTS.md` §1)

---

## Comment — Survey #2490 (Walkthu still has no issue list; cross-app issue conflict is impossible)

Pass 32, local e2e. Eddie on Walkthu **P32ZIG307e proj**. Walkthu `d16d60b`. Did not use production.

Asked path: Olive edits an issue offline in Survey, Eddie edits the **same issue** in Walkthu online, then Olive reconnects.

Eddie can open the project and see the linked walk. There is still **no issue list, no ISS-1, no summary field**. The conflict cannot happen across apps. The only write that raced Olive was Eddie’s **Survey** Issues tab.

![Eddie Walkthu project, walk only](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/12-eddie-walkthu-no-issue.png?raw=true)

---

## New issue — Survey (no public project view; PDF guest works; revoke is immediate)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] No view-only project link; PDF guest works signed-out once guest-links is on; revoke is immediate`

**Body:**

Pass 32, local e2e. Olive Owner, Vera Viewer, signed-out guest. Throwaway **P32ZIG307e**. Survey `2790cd579`. Did not use production.

**Steps**
1. Olive `create_guest_link` on `clickable-link-test.pdf` (viewer, 1 day). Open `/?guest=<token>` signed-out. Open it again as Vera (already a P13 member).
2. Open Survey Manage team on the throwaway project. Open Walkthu **Share / Members** on the same project.
3. Olive `revoke_guest_link`. Open the same `/?guest=` URL at once.

**What went wrong**
There is **no public view-only link for a project**. Survey Manage team is members and invites only. Walkthu **Share / Members** is **Copy project link** and **Manage members in Survey**. A PDF can be shared with `/?guest=`. That card only appeared after `survey.flag.guest-links=1` (rollout flag, no `defaultOn` in this build). Signed-out join took **4563 ms**, opened **clickable-link-test.pdf** with **View-only access** and badge **Guest: P32 guest**. Vera, already a member, opened the same PDF as herself. Revoke RPC **79 ms**. Next open **1914 ms**: **This guest link has ended or was turned off**. The anonymous guest session stayed signed in with **0 files**.

![Signed-out guest, view-only PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/20-anon-guest-pdf.png?raw=true)

![Guest link revoked at once](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/24-anon-guest-revoked.png?raw=true)

![Survey Manage team, no public link](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/27-survey-manage-team-no-public-link.png?raw=true)

![Walkthu Share / Members, copy project link](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/26-walk-project-share-members.png?raw=true)

**Expected**
A view-only project (or an honest “projects are not public; share a PDF or a walk”). Guest-links on for the testers who need it, or the Share UI hidden when the flag is off. Revoke staying immediate.

**Recommended fix**
Ship one public surface and name it (PDF guest, walk share, or neither). Do not leave Share / Members looking like a public project view. Keep revoke on the next request.

**Severity**
medium. People looking for “share this job with the GC, no account” cannot share the project, only a PDF after a hidden flag, or a Walkthu walk link.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass32 (`MEASUREMENTS.md` §2, shots `20`, `21`, `24`, `26`, `27`)

---

## New issue — Walkthu (public share is read-only, empty walk still offers Add plan)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Signed-out /shared link works and revoke 404s at once, but an empty walk still shows Add plan`

**Body:**

Pass 32, local e2e. Signed-out and Vera. Throwaway **P32ZIG307e walk**. Walkthu `d16d60b`. Did not use production.

**Steps**
1. Insert a live `walkthru.share_links` row for the throwaway walk. Open `/shared/<token>` signed-out, then as Vera.
2. Set `revoked_at` and open the same URL at once.

**What went wrong**
Signed-out open **3271 ms**: pill **Read-only share view. Shared 12/10/2026, expires in 7 days**. The walk is empty, and the card still says **Add a floor plan to get started, or delete this walkthrough from Home** with **Add plan**. Vera saw the same. Revoke **79 ms**. Next open **2213 ms**: **This page isn't here**. Revoke is correct. The empty-state copy is owner copy on a public, read-only URL.

Sister of Walkthu #417 (empty walk invites delete) on the **public** path.

![Signed-out share, Add plan](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/22-anon-walk-share.png?raw=true)

![Share revoked](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/25-anon-walk-revoked.png?raw=true)

**Expected**
Public share stays read-only. Empty copy is “This walk has no plan yet,” no Add plan, no delete-from-Home. Revoke stays a 404 on the next open.

**Recommended fix**
In `PublicShareViewer` / empty state, hide owner actions when `mode="readonly"`. Keep `resolve_share_link` fail-closed on `revoked_at`.

**Severity**
medium. A GC with a view link is offered to add a plan and told they can delete the walk.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass32 (`MEASUREMENTS.md` §2, shots `22`, `23`, `25`)

---

## Comment — Survey #2458 (editor remove is instant on the API, open tabs until reload)

Pass 32, local e2e. Olive removed **Eddie Editor** from throwaway **P32ZIG307e** (not P13). Survey `2790cd579`, Walkthu `d16d60b`. Did not use production.

Olive **More** → **Remove from team**. Status **Removed e2e-editor@example.com.** Modal **2 members** (Olive, Vera). SQL collab row gone in the same click (**1427 ms** including wait). P13 Eddie left as editor.

Eddie’s **open Survey tab** still showed P32, 3 chips, the PDF, the walk, and Eddie on the Team rail. No toast. Walkthu open tab still listed P32. `PATCH` of the issue **16 ms**, `200 []`. `GET` of the project `[]`. Reload Survey **1633 ms**: P32 gone, P13 + Sample remain. Walkthu reload: P32 gone.

Server yes, open tabs no — same as this ticket, now on an **editor**, both apps.

![Remove from team](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/50-eddie-remove-menu.png?raw=true)

![Olive after remove](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/51-after-ui-remove.png?raw=true)

![Eddie open tab still on P32](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/52-eddie-survey-open-tab.png?raw=true)

![Eddie reload, P32 gone](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass32/shots/54-eddie-survey-reload.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass32 (`MEASUREMENTS.md` §3)

---

## Comment — Survey #2493 (signed URL still GETs after Olive removes Eddie)

Pass 32, local e2e. P32-only PDF `P32ZIG307e sheet.pdf` (not a P13 file). Survey `2790cd579`. Did not use production.

Eddie minted a signed URL **before** remove: **200**, GET **200 / 23183 B / 7 ms**. After Olive removed him: mint **400 not_found** (same wrong status as this ticket). GET of the **old** signed URL, no JWT, still **200 / 23183 B / 5 ms**.

Removing a member does not kill a URL that was already minted. It lives until TTL.

Evidence: `p32c-result.json` `remove.signAfter` / `getOldSigned` in https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass32
