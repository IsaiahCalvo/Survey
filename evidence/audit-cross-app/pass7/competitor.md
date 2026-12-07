# Pass 7 probe 5 — collaboration vs Bluebeam / Procore / Autodesk Build

Public docs only. Firecrawl 2026-12-07. Conversation `2aeddf32-d21e-4898-a3e9-c4c17fe76065`.

## Same five flows

| Flow | Kal Voe (Pass 7, local) | Bluebeam Studio Sessions | Procore | PlanGrid / Autodesk Build (Forma Data Management) |
| --- | --- | --- | --- | --- |
| Invite + roles | Survey: Copy link (Viewer) 639 ms; email Send hung. Signed-in Vera still **Sign in to accept**. Plot: Share-in-project on New Document, no email form on home. Walkthru: no Share on walk list. One Survey invite does not open Plot/Walkthru (#2111). | Email or Session ID. Host sets default permissions, Allowed/Block, Full Control. Invitees without Revu can still mark up. Reminders for Not Joined. | Project-level None / Read Only / Standard / Admin plus granular perms. Mentions need Read Only+ on that tool. | Members tool: email list, Company, Role, access level (member vs admin), **product access** (Build, Cost, Design Collaboration, …). Invites expire in 7 days unless they already use the hub. |
| Live co-edit | Survey has live cursors + Yjs on a shared drawing when both are in (#2226). Plot does not live-edit. Walkthru 409 conflict. Vera never joined P12 this pass. | **All attendee markups instantly visible.** Follow Attendee. Session Record of markups, comments, chat. | Documents: private **My Markups** vs public **Shared Markups**. Read Only can draw private; Standard publishes. Not the same as live cursors. Drawings tool has personal vs published layers. | Docs talk about sharing markups, issues, and real-time drawing review in marketing; member admin is the documented invite path. |
| Comments / @ / notify | No Comment control on Survey PDF chrome this pass. No bell. Plot none. Walkthru none on list. Mentions exist in Walkthru email code, not in the UI we opened. | Markup replies + statuses (Action Required, In Review). Session email notifications can be toggled. Chat in Session. Report of comments. | @mention in Coordination Issues (Read Only+). Markup comments live on the drawing/document. Filters by author/company. | Issues + markup on files. Email notification settings in Project Admin. |
| Kick someone mid-session | Survey Manage team **Remove from team**. Not proven live this pass (Vera never in). | Block attendee; option to lock or reassign their markups. Finish Session removes files from Studio. | Remove from project / tool perms. | Remove member from Members tool (or they Leave project). Turning off Data Management removes them from all products. |
| Presence | Survey OO/EE initials + named cursor (#2226). Plot/Walkthru: none seen. | Attendees list, Follow Attendee, Joined / Not Joined. | Markup activity feed. No live named cursor in the docs scraped. | Member status Active / Invited / Not invited. |

## Gaps vs those products

1. **One invite, one project.** Bluebeam Sessions and Autodesk Members are the collaboration unit. Kal Voe still shares Survey, Plot, and Walkthru as three grants (#2111). Vera on E2E Sample (Survey Viewer) does not get a Plot job or a Walkthru walk from that.
2. **Accept while already signed in.** Bluebeam Join from the Studio panel uses the current BBID. Survey `/invite/` remounts a second AuthProvider and stayed on **Sign in to accept this invite** with Vera already on `survey.kalvoe.com`.
3. **Instant markup for guests.** Bluebeam lets people without Revu mark up in a Session. Survey Free invitees are forced Viewer until upgrade (copy on the Invite modal).
4. **Kick + keep their ink.** Bluebeam can lock or reassign markups when you Block someone. Survey Remove from team has no “keep / transfer marks” step in the UI we opened.
5. **Follow me / session record.** Bluebeam Follow Attendee + Session Report. Survey has presence chips, not follow-view, not a session transcript. Plot and Walkthru have neither.
6. **Private vs published layers.** Procore Read Only can still draw privately. Survey Viewer should not mutate; Pass 6 still saw Duplicate/Move/Copy enabled (#2233, closed Done, SHA unchanged — not re-clicked on seed).
7. **Comments that leave the sheet.** Procore @mentions and Autodesk issues notify. Kal Voe comments do not cross Survey ↔ Walkthru ↔ Plot (#2199). No notification bell on the three homes this pass.
8. **Plot live edit.** Documented missing. Bluebeam Sessions are built for that; Plot is one person on a local job (`P14LiveWrite`, “Not shared, only on this computer”) plus a 503 to the online store.

Sources:

- https://support.bluebeam.com/studio/how-to/studio-sessions-guide-for-revu.html
- https://support.bluebeam.com/studio/how-to/send-and-accept-invitations.html
- https://support.bluebeam.com/studio/how-to/collaborate-with-teammates-who-dont-own-revu.html
- https://v2.support.procore.com/product-manuals/documents-project/tutorials/create-and-manage-private-and-public-markup-layers-in-the-documents-tool/
- https://v2.support.procore.com/product-manuals/drawings-project/permissions
- https://help.autodesk.com/view/DOCS/ENU/?guid=Manage_Project_Members
