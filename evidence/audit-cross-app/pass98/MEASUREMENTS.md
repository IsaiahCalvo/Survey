# Pass 98 — role changes while the person is actively working

Local e2e only. Throwaway A owner / B editor (`P98ZIG307e`). Vault testers not used or altered. P13 Eddie stays editor. P12Pass12Job listed on Plot landing, never opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches. Static permission matrices skipped (#2492 / #2539 era).

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## Mid-session Survey (B tab open on ISS-1, unsent comment)

| Step | UI without reload | REST with B’s still-valid JWT | SQL |
| --- | --- | --- | --- |
| B editor baseline | Send enabled; draft `P98 in-flight comment as editor` | GET items 200 (1). PATCH title 200 with row. POST comment 201. | title saved. comments 1. role editor |
| A PATCH collaborator → viewer | Send still visible and enabled. No role banner. New / Import and Manage team still there | POST comment **403** `42501` RLS. PATCH title **200 []**. | role viewer. title unchanged. in-flight comment not inserted |
| B clicks Send | Toast **Survey could not send that comment. Try again.** Draft kept | (UI used the same comment insert) | comments still `1\|P98 B editor comment` |
| A DELETE collaborator | ISS-1, Send, New issue still on screen. No kick-out | GET items **200 []**. GET project **200 []**. POST comment **403** | collab row gone |
| A inserts a new issue | Overlay still ISS-1. New title not shown | GET items still **200 []** | A’s insert 201 |
| A re-adds B as editor (SQL; REST INSERT 403 grant) | Send still offered. No “you’re back” toast | POST comment **201**. PATCH title **200** with row | title `P98 B editor again` |
| A PATCH role → owner | No owner chrome change | POST `project_invites` **201**. `projects.user_id` still A | role owner, user_id A |

B’s JWT `expires_in` stayed **3600** for the whole session.

## Walkthru after a Survey role change

- Direct `/walkthroughs/<id>` as Survey editor: **Walkthrough not found** (walk owned by A; Walkthru read is owner / share, not `project_collaborators`). Same as #2458 / Pass 25.
- After Survey demote, Walkthu `POST /api/suite/projects` `{op:new-walk}` → **403** `{error:"You need edit access to this project."}`. Writes follow the Survey role without a Walkthu reload.
- Walk rename PATCH `walkthru.walkthroughs` as B: **200 []**. Node PATCH as editor also **200 []**. Title stayed `Stop 1`.
- After Survey remove, Walkthu Projects (no reload) still listed the hub and the linked walk. REST GET walk **200 []**.

## Upload / Plot

- B opened **Review the sheet before upload** as editor. After demote, documents in the hub stayed **0** (no half-saved row).
- Plot local landing only. `P12Pass12Job` listed, not opened. No live Sign in. `plot` schema is not exposed on Kong (`PGRST106`).

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
