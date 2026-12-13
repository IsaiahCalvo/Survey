# Pass 35 — cross-app role change (editor → viewer → remove)

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Throwaways **P35ZIG307e** and **P35bZIG307e** (none left). No production writes. No product patches. Survey `ea0896ff0` (`main`), Walkthu `e3d5943` (`master`), Plot `2671aee1f` (`main`). Plot live branch `claude/gallant-brahmagupta-12ilw6` is `57fab2eec` on this remote; this VM’s Plot server is still `main`. Did not sign Plot into the hosted suite (that path uses the production ref).

Protected: E2E Sample Project intact. P13 Eddie still **editor**. Vault testers left intact.

## Retest map

Same SHAs as Pass 34 for Survey and Walkthu. Skip comments that would only say “not retested.” Fresh ground is role change.

Open tickets this pass comments on (duplicates, not new issues): Survey #2458, Survey #2492, Walkthu #1017, Survey #2201.

## 1. Downgrade Eddie editor → viewer

Olive Manage team → Change role → Viewer on **P35ZIG307e proj**.

| Step | Time | What happened |
| --- | --- | --- |
| Olive UI downgrade | **2387 ms** | Status **Updated e2e-editor@example.com to Viewer.** |
| SQL `project_collaborators.role` | **248 ms** | `editor` → `viewer` |
| `project_events` | same click | `member_role` `editor` → `viewer` |
| Eddie open Survey tab, 6 s, no reload | miss | Still **New / Import**, **Send to Plot / Walkthru**. Team rail **Eddie Editor · Editor**. |
| P35b Issues, 6 s | — | **New issue** still there. Click opens **New issue** dialog. SQL issue count stayed **1**. |
| REST PATCH issue as Eddie | **23 ms** | **200 []**. Title unchanged. |
| REST POST new issue | **7 ms** | **403** RLS. |
| GET project | **8 ms** | **200** with the row. |
| Walkthu claimed editor share | — | Still `editor`, `revoked_at` null. Walk URL still **Add plan**. |
| Olive Activity, live 5 s | miss | Still **Someone created the issue**. No role line. |
| Olive Activity after reload | — | **You changed a teammate from editor to viewer**. |
| Eddie Survey reload | **1488 ms** | **New / Import** gone. Team **Eddie Editor · Viewer**. **Open walk** still there. P35b **New issue** count **0**. |
| Mailpit / `email_send_events` | — | **0**. Permission-changed mail did not land. |

Plot start card unchanged: **New Project**, local `.plt`. No P35 row.

## 2. Remove Eddie

Olive **Remove from team** (already viewer).

| Step | Time | What happened |
| --- | --- | --- |
| Olive UI remove | **105 ms** (P35) / **107 ms** (P35b) | Status **Removed e2e-editor@example.com.** Modal **2 members**. |
| SQL collab row | **74 ms** | Gone. Owner + Vera remain. `member_removed`. |
| Olive Team rail (same tab) | — | Still lists **Eddie Editor · Editor** behind the modal. |
| Eddie open Survey tab, 6 s | miss | P35 still in the list (**3 projects**). Photos empty state still on screen. |
| REST GET project | **3 ms** | **200 []**. |
| REST PATCH issue | **28 ms** | **200 []**. Title unchanged. |
| Walk GET / share | **3–7 ms** | Walk **200** with the row. Share still **editor**, not revoked. |
| Eddie Survey reload | **2088 ms** | P35 gone. **2 projects**: P13 + E2E Sample. P13 Team still **Eddie · Editor**. |
| Walkthu URL, live and after reload | **1639 ms** reload | Still **Add plan**. Home still lists **P35ZIG307e walk**. |
| Olive Activity after reload | — | **You removed a teammate** + the earlier role line. |

## 3. Photos / docs / Plot

No photo row seeded (path check). Eddie’s Photos tab as a stale editor still offered add; after reload as viewer the Files/Photos chrome lost **New / Import**. Walkthu never showed Survey Photos tiles (same two stores as #2239). Plot never listed the Survey project.

## Cleanup

P35 / P35b projects **0**. P13 Eddie **editor**. Sample Eddie **editor**. Vault 5 testers.
