# Pass 30 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P30ZIG307e** removed.

Skip comments that would only say “not retested” (Plot #897, Survey #2474 / #2475, Walkthu #1015–#1018).

---

## New issue — Survey + Walkthu (editor silent 200 []; linked walk not found)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Viewer writes return 200 []; Survey editor cannot open or rename the linked Walkthru walk`

**Body:**

Pass 30, local e2e. Olive Owner, Eddie Editor, Vera Viewer on **P30ZIG307e proj**. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production. Vault testers only.

**Steps**
1. Share a project: Olive owner, Eddie editor, Vera viewer. Link a Walkthu walk Olive owns.
2. In Survey as Vera, try New issue, edit title, New / Import, Manage team Invite, open the PDF.
3. As Eddie, edit the issue, Invite, open `/walkthroughs/<id>` in Walkthu.
4. PATCH/POST the same writes with each person’s JWT (`Prefer: return=representation`).

**What went wrong**

Survey UI for Vera hid **New issue** and **New / Import**, disabled title and description, and Manage team said **Only the owner can invite**. The PDF opened with **View-only access**. Status / assignee / due still look like live dropdowns.

REST does not match that UI:

- Vera `PATCH project_items` title → **200 []** (row unchanged). Insert → **403**. Project rename / walk rename / pin patch → **200 []**.
- Eddie issue title and insert → **200 / 201**. Invite → **403**. Walk rename and pin patch → **200 []**.
- Eddie `DELETE walkthroughs` (first run) → **200 []**. Olive’s DELETE actually removed the row.

Eddie is an editor on the Survey project. Walkthu still says **Walkthrough not found** on the linked walk. Olive opens the same URL. Survey Files still shows **Open walk** for Vera.

Eddie can `PATCH` the **project name** (200 with the row). Vera cannot (200 []). Storage `POST project-photos` as Eddie or Vera is **403**.

The client never sees an error on the empty 200s.

![Vera issues, no New issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/10-vera-issues-no-new.png?raw=true)

![Vera issue fields look live, title disabled](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/61-vera-fields.png?raw=true)

![Vera view-only PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/63-vera-viewer.png?raw=true)

![Vera Manage team, owner-only invite](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/14-vera-manage.png?raw=true)

![Eddie issue + New / Import](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/30-eddie-issue.png?raw=true)

![Eddie Walkthu: not found](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/73-eddie-p30-walk.png?raw=true)

**Expected**
A refused write is **403** (or 401), never **200 []**. A Survey editor/viewer who can see **Open walk** can open that walk in Walkthu, or the button is gone. View-only fields should look disabled, not like dropdowns.

**Recommended fix**
Return 403 when RLS matches zero rows on PATCH/DELETE (or check `Content-Range` in the client and toast). Grant Walkthu read (and editor write, if that is the product rule) from `project_collaborators`. Dim the issue status controls for viewers the same way as the title.

**Severity**
high. Editors think a walk rename or pin move saved. Viewers can look like they are editing. The suite project and the walk are not the same permission.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass30 (`MEASUREMENTS.md`, `result.json` `matrixFixed`, shots `10`, `14`, `30`, `35`, `61`–`64`, `72`–`73`)

---

## New issue — Survey (signed URL is enough; mint denied as not_found; three TTLs)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Anyone with a signed storage URL can GET another project’s photo; non-members get 400 not_found when minting`

**Body:**

Pass 30, local e2e. Olive, Eddie, Vera. Survey `2790cd579`. Did not use production.

**Steps**
1. Olive `createSignedUrl` on a P13 PDF (`expiresIn` 3600 and 600), a P13 project photo (3600), a P20 photo Eddie and Vera are not on (3600), and a Walkthu asset (900).
2. GET each signed URL with no Authorization.
3. Eddie and Vera try to mint the P20 photo and the walk asset themselves.
4. GET `/storage/v1/object/public/documents/<olive-path>`.

**What went wrong**
Olive’s signatures all **200**. JWT claim TTL matches the asked lifetime: **3600**, **600**, **900** seconds. GET of those URLs with **no JWT** returned **200** (P13 PDF **1854 B** in **2 ms**; P20 photo **1949 B** in **5 ms**). Eddie and Vera can mint P13 files they are members of. They **cannot** mint P20 or the walk asset: **400 not_found**, not 403. The public documents path is **400** JSON (bucket is not public). Eddie/Vera `POST` into `project-photos` is **403**.

So a leaked Olive signed URL is enough to read another project’s photo. A non-member cannot mint their own. The error for mint is **not_found**, which looks like a missing file. Three different TTLs are still in play (Survey photos 1 h, PDF stream 10 min, Walkthu 15 min — same split as #2476).

**Expected**
Minting a file you cannot read is **403**. A signed GET from a non-member either fails after revoke or the TTL is short and one number. Do not call a permission miss `not_found`.

**Recommended fix**
Keep signed GET as a capability URL if that is the contract, and say so. Align TTL. Map storage RLS denials to 403. Do not reuse `not_found` for “you are not on this project.”

**Severity**
high for a forwarded URL. Medium for the TTL split (already on #2476).

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass30 (`MEASUREMENTS.md` storage table, `result.json` `storage`)

---

## New issue — Survey (rename not live in the other app)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Project, walk, and document renames do not show in the other app until reload`

**Body:**

Pass 30, local e2e. Eddie had Walkthu and Survey open. Olive’s rows were renamed in SQL (same as a saved UI rename). Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production.

**Steps**
1. Eddie opens **P30ZIG307e proj** in Walkthu. Rename the project. Wait 8 s without reload, then reload.
2. Eddie opens the same project’s Files tab in Survey. Rename the linked walk. Wait 8 s, then reload.
3. Rename **Untitled walkthrough.pdf** on P13. Open P13 in Walkthu Survey documents.

**What went wrong**
Walkthu kept **P30ZIG307e proj** for **8,000 ms**. Reload **3,910 ms** then showed **P30ZIG307e renamed**.

Survey Files kept the old walk name for **8,000 ms**. Reload then showed **P30ZIG307e walk-renamed**.

Walkthu Survey documents listed **P30ZIG307e doc-renamed.pdf** after the P13 project was opened (reload path). The name was restored after the shot.

No live channel for `projects.name`, `walkthroughs.name`, or `documents.name` across the two apps. Same class of bug as issue titles (#2454 / #2490): the other surface is stale until reload.

![Walkthu still old name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/51-eddie-walk-live-rename.png?raw=true)

![Walkthu after reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/52-eddie-walk-reload-rename.png?raw=true)

![Survey Files after reload, walk-renamed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/76-eddie-survey-walk-reload.png?raw=true)

![Walkthu lists the renamed PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass30/shots/56-eddie-walk-p13-doc.png?raw=true)

**Expected**
The other app shows the new name without a full reload, or it says names update on refresh.

**Recommended fix**
`postgres_changes` (or a short poll) on `projects`, `walkthroughs`, and `documents` names for open project views.

**Severity**
medium. People work with two apps on one project and keep the old name.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass30 (`MEASUREMENTS.md`, shots `51`, `52`, `56`, `74`–`76`)

---

## Comment — Survey #2476 (TTL split still there; signed GET needs no JWT)

Pass 30. Olive `createSignedUrl` claim TTL: Survey photo **3600 s**, PDF **600 s**, Walkthu asset **900 s**. GET of Olive’s signed **P20** photo (Eddie and Vera are not members) with **no Authorization** was **200 / 1949 bytes / 5 ms**. Eddie/Vera mint of that same path is **400 not_found**. Public `/object/public/documents/...` is 400. Confirms the 1 h vs 15 min split and adds: the URL itself is enough.

---

## Comment — Survey #2490 (renames also wait for reload)

Pass 30. Same “not live until reload” as issue titles, now on names: Walkthu missed a project rename for **8 s**, then showed it after **3,910 ms** reload. Survey Files missed a walk rename for **8 s**, then showed **walk-renamed** after reload.
