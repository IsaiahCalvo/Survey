# Pass 3 probe 5 — delete a project, check the other two

2026-12-07 ~08:06 UTC. Official local e2e. Olive Owner. Throwaway project `Probe5 Delete Me` (`85346bce-b321-4b60-8546-6835251210b3`). E2E Sample Project left intact. No production.

Throwaway Walkthru walk insert failed (`23502` NOT NULL, local schema). `public.project_walkthroughs` is not in the local schema cache (`PGRST205`). Those are stack, not product.

## Before

Survey, Plot, and Walkthru Projects all list **Probe5 Delete Me**. Survey `?project=<id>` opens that project. Plot `?project=<id>` opens it with “No Plot documents in this project yet.”

## Survey Delete (Archive)

Toast: **Project moved to Archive**. Survey list drops it. `plot_my_projects` then only returns E2E Sample Project. `user_archived_at` set.

| Surface | No reload | After reload |
| --- | --- | --- |
| Plot home list | still **Probe5 Delete Me** | gone |
| Walkthru Projects | still **Probe5 Delete Me** | gone |

Same live-tab gap as #2183, now with Walkthru signed in.

## Deep links after archive

| URL | What you see |
| --- | --- |
| Survey `?project=<archived-id>` | **E2E Sample Project** opens. No 404, no “archived”, no error. |
| Plot `?project=<archived-id>` | “This account doesn't have access to this shared project.” Owner archived it; copy is access-denied, not archived. |
| Walkthru `/api/suite/projects?project=<id>` | HTTP 200, empty `{walks,documents,drawings}` |

Survey silently swaps in another live project. Plot at least stops, but the sentence is wrong for the owner.
