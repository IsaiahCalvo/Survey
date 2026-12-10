# Pass 31 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P31ZIG307e** removed.

Skip comments that would only say “not retested.”

---

## New issue — Survey (one suite, three vocabularies)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Same things use different words, dates, empty copy, account menus and sign-in across Survey, Walkthu and Plot`

**Body:**

Pass 31, local e2e. Olive. Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Did not use production. Vault testers only.

**Steps**
1. Open the sign-in screen in Survey and Walkthu, and Plot’s start card.
2. Sign in as Olive. Open the account menu, Templates, Archive, an empty project Files tab, Documents, and Manage team.
3. Compare the words for project, walk, document, issue and node/pin, the date strings, and the empty copy.

**What went wrong**
The suite rules ask for one word per thing. The three apps still disagree:

| Thing | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| Shared folder | Project | Project | Button **New Project**, line says **job** and `.plt` |
| PDF | Document / File | **Survey documents** on the project. Home **Documents** is walks | — |
| Walk | **Open walk**, Files heading **Walkthru**, `0 nodes` | Home **Documents**, tab **Walkthrough**, **Nodes** | — |
| Issue | **Issue** | none | none |
| Dates | `Today, 7:15 AM` + `Just now`; team `Dec 10, 2026`; files `7:21 AM` and `19 mins ago`; due `mm/dd/yyyy` | `just now` / `1h ago` | — |
| Account | **Olive Owner**, Keyboard shortcuts, **Synced · Pro** | **e2e-owner**, no shortcuts, **Synced · Free** | none |
| Sign-in | Modal over the hub. Google, **company SSO**, Continue without an account | Full page. **company's sign-in**, no Google | No Kal Voe sign-in |
| Empty | `No files in this project yet` / `Nothing in Archive` | `None linked yet.` / `No templates yet` | RECENT list only |

Olive is one Kal Voe account. Survey’s chip says **Pro**. Walkthu’s says **Free**. Sign-in shares “Welcome back” / “Kal Voe account”, then the rest splits (Google vs not, SSO wording, guest continue). Plot never asks for that account.

![Survey sign-in modal](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/01-survey-signin.png?raw=true)

![Walkthu sign-in page](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/02-walkthu-signin.png?raw=true)

![Plot start, job / .plt](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/03-plot-home.png?raw=true)

![Survey account + Open walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/11-survey-account.png?raw=true)

![Walkthu account, Free, Documents are walks](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/21-walkthu-account.png?raw=true)

![Survey dates mixed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/14-survey-documents.png?raw=true)

![Team Added Dec 10, 2026](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/18-survey-manage-dates.png?raw=true)

![Walkthu empty templates](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/22-walkthu-templates.png?raw=true)

![Survey empty Archive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/13-survey-archive.png?raw=true)

**Expected**
One word per thing (Project, walk, document, issue, node). One date style. One empty sentence. One account menu. Sign-in that is the same card, or Plot says it is local-only. The plan chip is the same on Olive in every app.

**Recommended fix**
Take the Survey hub words and the Walkthu “same Kal Voe account” line, and use them in all three. Map Home Documents in Walkthu to walks in the label (`Walks`) so it does not collide with Survey documents. Show Olive’s real name and one tier.

**Severity**
medium. People in the suite think a Document, a walk and a Project are different objects, then Plot calls the folder a job.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass31 (`MEASUREMENTS.md` table, shots `01`–`03`, `11`–`14`, `18`, `21`–`23`)

---

## New issue — Survey (Eddie edits, Olive is not told)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Editor title change writes project_item_events but Olive sees no activity, email or bell`

**Body:**

Pass 31, local e2e. Olive Owner and Eddie Editor on **P31ZIG307e proj**. Survey `2790cd579`. Did not use production.

**Steps**
1. Olive opens the project **Activity** tab.
2. Eddie changes ISS-1’s title to `P31ZIG307e eddie-edit` and waits.
3. Olive waits 8 s, reloads Activity, opens the issue Activity tab, checks Walkthu, mail, and `email_send_events`.

**What went wrong**
Eddie’s save took **937 ms**. `project_item_events` stored `title` with Eddie’s user id. `project_events` did not get a title row.

Olive’s project Activity stayed **Someone created the issue ISS-1** (and member/project created). Live wait **8,000 ms miss**. Reload still no Eddie and no new title. The issue panel Activity tab stayed **No comments yet**. No bell. `email_send_events` **0**. Mailpit **0**. Walkthu showed nothing.

SQL-seeded rows also print **Someone** / **SO**, not Olive.

![Eddie saved the new title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/51-eddie-edited-issue.png?raw=true)

![Olive Activity after reload, still Someone created](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/53-olive-activity-reload.png?raw=true)

![Olive issue Activity empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/61-olive-issue-activity.png?raw=true)

**Expected**
Olive sees “Eddie renamed ISS-1” on project Activity (live or on reload), or a mail/in-app notice. The actor is Eddie’s name, not Someone.

**Recommended fix**
Write `project_events` on item title (or read `project_item_events` on the project Activity tab). Map `actor_id` to the display name. Do not leave the only record in a table the UI does not show.

**Severity**
high for a shared project. The owner has no feed that an editor changed the work.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass31 (`MEASUREMENTS.md` activity, shots `17`, `51`–`53`, `61`–`62`)

---

## New issue — Survey (search does not cross apps)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Survey search cannot find a walk; Walkthu Documents search cannot find a Survey PDF`

**Body:**

Pass 31, local e2e. Olive. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production.

**Steps**
1. In Survey Projects / Ctrl+K, search `clickable-link-test` (a P13 PDF).
2. In Survey Documents, search `Untitled walkthrough`.
3. In Walkthu Documents, search `clickable-link-test`.
4. Open P13 in Walkthu and look at **Survey documents**.

**What went wrong**
Survey Ctrl+K is project-name search. `clickable-link-test` → **No projects match your search.** Opened in **514 ms**.

Survey Documents finds **Untitled walkthrough.pdf** (a Survey file). It does not list the Walkthu walk of the same name. Walks only show on a project Files card as **Open walk**.

Walkthu Documents search for `clickable-link-test` → **No documents match.** That list is walks. The same PDF is on P13 under **Survey documents** once you already opened the project.

There is no suite-wide search. Each app’s search box only sees its own table.

![Survey Ctrl+K, no PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/72-survey-ctrlk-pdf.png?raw=true)

![Survey Documents finds the PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/73-survey-docs-untitled.png?raw=true)

![Walkthu Documents miss the PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/74-walkthu-docs-search-pdf.png?raw=true)

![Walkthu P13 lists Survey documents after you open the project](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass31/shots/25-walkthu-p13.png?raw=true)

**Expected**
A search in one app finds the other app’s linked rows, or the empty state says it only searches this app. Walkthu Home Documents and Survey Documents should not share the word if they are different lists.

**Recommended fix**
Either search `project_walkthroughs` / `documents` from both Home boxes, or label Walkthu’s list **Walks** and Survey’s **Files**, and say “this app only” in the empty copy.

**Severity**
medium. People look for a walk in Survey search and a PDF in Walkthu search and get a blank.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass31 (`MEASUREMENTS.md` search, shots `25`, `72`–`74`)

---

## Comment — Survey #2490 (activity is the same “reload or never”)

Pass 31. Eddie renamed an issue. Olive’s project Activity missed it live (**8 s**) and after reload. `project_item_events` had the title row; the Activity tab did not. Same class as issue titles not showing in the other surface until reload.
