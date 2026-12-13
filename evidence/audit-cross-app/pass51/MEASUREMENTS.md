# Pass 51 — a brand-new user's first ten minutes

Local e2e only. Fresh throwaway **e2e-p51-fresh@example.com** (Fay First), created via Survey `/?signup=1`. Vault testers were not the subject. Olive Owner used only as a Walkthu upload control, then left at 4 walks. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on `:5174`. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Did not write production. Harness patches were not applied. Kong `:54421`. Protected projects untouched. Throwaway user/projects/walks 0 at the end.

No onboarding tour in any app.

## Timings

| Event | ms |
| --- | --- |
| Survey signed-out first paint (blank chrome) | 951 |
| Survey signed-out after 2.5 s (Welcome back) | 2500 |
| Walkthu signed-out Welcome back | 1276 |
| Plot landing | 1299 |
| Survey Create account (terms ticked) | 256 / 2254 |
| Walkthu Sign in with the new account | 1315 |
| Try a sample drawing → canvas | 3563 |
| Create project + first PDF | 5912 |
| First issue (New issue dialog → SQL row) | 3453 |
| Walkthu first PNG upload (fails) | 3590 / 4562 |
| Walkthu first PDF upload (fails) | 5158 / 6032 |
| Olive PNG upload control (also fails) | 5062 |

## What worked

- Terms gate: Create account without the box shows **Tick the box to agree to the Terms of Service and Privacy Policy.** After tick, account exists. Chip **Fay First · Synced · Free**.
- Empty Survey Documents: **No documents yet**, **New / Import**, **Try a sample drawing**. No Sample / P13 listed. Projects **No projects yet**. Archive **Nothing in Archive**.
- Sample drawing opens **Sample floor plan.pdf** in **3563 ms** (canvas on page 1). SQL name matches.
- First project **P51ZIG307e first** + `clickable-link-test.pdf` in **5912 ms**. Files tab lists the PDF. Team: Fay First Owner.
- First issue: empty copy **No issues yet** + **New issue**. Dialog **New issue** / **Create issue**. SQL `P51ZIG307e first issue` in **3453 ms**. ISS-1 Draft, Unassigned.

## Dead ends / confusion

- Survey first **951 ms**: blank dark chrome, no Sign in, no empty copy (`00-survey-signed-out.png`). At **2.5 s**: **Welcome back** over an empty Documents table; Sign in is also a small rail button (`00b`).
- Signup copy: **One free Kal Voe account for Survey, Walkthru and Plot**. Walkthu Sign in: **Welcome back** (first visit) and **The same Kal Voe account works in Walkthru, Survey and Plot**. Plot has **no Sign in** and lists **P12Pass12Job · P12Pass12Plot.plt**.
- Walkthu chip is **e2e-p51-fresh**, not Fay First. Home **Documents** is walks. Empty copy: **Drop a floor plan here to start** / **A PDF, JPG, PNG or HEIC** / **New document**.
- Survey Templates on Free: **Templates are part of Pro**, **Saving needs Pro**, gold **New template** still offered.
- First share: Manage team **Find a teammate…** plus **+ Invite**. Typing Olive's email filters the list to empty; still **1 member**. SQL collaborators stay **1 owner**. No token shown.
- Walkthu first floor plan: PNG **and** PDF both toast **Could not prepare this upload. Retry**. Console `code: server`. SQL walks **0**. Same toast for Olive adding another PNG (Olive already has seeded walks, so testers skip this empty path). No pin. No walk viewer.
- Send to Plot / Send to Walkthru sit on the first project before any walk exists.

## SQL / cleanup

New user: `organization_members` **0** (Olive also **0**). `public.users` **1**. `user_subscriptions` **1** on the last signup. `public.walkthroughs` relation does not exist; walks live in `walkthru.walkthroughs`.

After wipe: leftover user **0**, leftover `P51%` projects **0**, leftover walks **0**. Sample `arch=false`. P13 Eddie `editor`. P19 `P19 Camera pin`. Olive email intact. Olive walks **4**. Olive `clickable-link-test.pdf` intact.

## Caption check (do not use these as something else)

`52-walk-viewer.png` and `53-first-pin.png` are the **failed empty Walkthu home** (same toast), not a viewer or a pin. `65-invite-after.png` matches `64-invite-type.png`. `70-walk-pdf.png` matches `51-first-walk.png`. Comments below do not attach those four.
