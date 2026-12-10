# Pass 31 measurements — local e2e only

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P31ZIG307e** removed. Did not use production.

## Shared words (same thing, three apps)

| Thing | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| The shared folder | Project | Project | **Project** button, copy says **job** and `.plt` |
| A PDF | Document / File (`Documents`, `Files`) | **Survey documents** on the project; Home **Documents** is walks | — |
| A walk | **Open walk**, Files card `Walkthru`, `0 nodes` | Home **Documents** (the walk), tab **Walkthrough**, **Nodes** | — |
| An issue | **Issue** / ISS-1 | none | none |
| A pin | walk card **node** | **Nodes** (suite: never Pin) | **Block** (not opened this pass) |
| Empty files | `No files in this project yet` | `None linked yet.` | RECENT list, no empty card |
| Empty archive | `Nothing in Archive` | (not captured) | — |
| Empty templates | has E2E Doors | `No templates yet` / `Create a template to get started.` | — |
| Account menu | Olive Owner, Settings / Account, Connected Storage, **Keyboard shortcuts**, Sign out, version | **e2e-owner** (email), Settings / Account, Connected Storage, Sign out. No shortcuts. **Synced · Free** | none (no Kal Voe sign-in) |
| Sign-in | Modal **Welcome back** over the hub. Google, **company SSO**, Continue without an account | Full page **Welcome back**. **company's sign-in**, no Google. Footer: same account works in Walkthru, Survey and Plot | **New Project** / Open… local `.plt` |
| Dates | Activity `Today, 7:15 AM` + `Just now` / `1 min ago`. Team `Dec 10, 2026`. Documents `7:21 AM` + `Dec 10, 2026` + `19 mins ago`. Due `mm/dd/yyyy` | `just now` / `1h ago` | — |
| Plan chip | Olive **Synced · Pro** | Olive **Synced · Free** | — |

## Activity / notice (Eddie edits Olive’s issue)

Eddie changed ISS-1 title to `P31ZIG307e eddie-edit` (**937 ms** save). SQL `project_item_events` wrote `title` with Eddie’s user id. `project_events` had no title row.

| Surface | Result |
| --- | --- |
| Olive project Activity, 8 s live | **miss** |
| Olive project Activity after reload | still only “Someone created the issue…”, no Eddie, no new title |
| Olive issue Activity tab | still **No comments yet** |
| Bell / in-app notice | **0** |
| `email_send_events` | **0** |
| Mailpit | **0** messages |
| Walkthu after the edit | no notice |

Actors on Activity are **Someone** / **SO** for SQL-seeded create/member rows.

## Search

| Query | App | Result | Time |
| --- | --- | --- | --- |
| `clickable-link-test` (Ctrl+K / project search) | Survey | **No projects match your search.** | **514 ms** to open Ctrl+K |
| `Untitled walkthrough` | Survey Documents | finds **Untitled walkthrough.pdf** | <1 s |
| `clickable-link-test` | Walkthu Documents | **No documents match.** (Survey PDF is not a Walkthu document) | ~800 ms |
| Survey PDFs on P13 | Walkthu project details | listed under **Survey documents** without search | — |
| Walks in Survey | Survey Files on a project | **Open walk** card; project search does not list walks | — |

## Cleanup

P31 count **0**. Sample **E2E Sample Project**. Vault **5**. P13 **P13 Audit 240566**.
