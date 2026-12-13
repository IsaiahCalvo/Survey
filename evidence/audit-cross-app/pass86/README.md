# Pass 86 — Drag and drop

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P86 Alpha** / **P86 Vera** (viewer) on **P86ZIG307e**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p86.mjs` plus `/tmp/p86b.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Survey Documents overlay **Drop PDFs to upload**; drag-leave and Escape (2 s quiet reset) clear it. `notes.txt` toast **Only PDFs can be added**. A dropped PDF opens **Review the sheet before upload**; Upload writes `P86ZIG307e-b.pdf`.
- Phone Survey: no file-drop overlay.
- Dragging a document row onto **P86ZIG307e other** in the rail moved it (SQL `project_id` = other). Viewer on the first job then saw **No files in this project yet**.
- Pages rail lifts a page card. New / Import is the pointer alternative to dropping PDFs (WCAG 2.5.7). Pages use dnd-kit Space/arrows.
- Walkthru Documents gets an orange drop outline. Unsupported `.txt` says **That file type isn't supported**. New / Import is the picker alternative.
- Walkthru signed-in viewer: **View only. Ask the owner if you need to edit.**
- Plot: PDF drop places the underlay; stencil drag places **C-1-01**; Enter on a tile then click also places; **Saved**. Place floor plan is the picker alternative. P12 listed, not opened. No Sign in.

## Filed

- Survey [#2573](https://github.com/IsaiahCalvo/Survey/issues/2573) — viewer still sees **Drop to add to P86ZIG307e job**.
- Walkthu [#1068](https://github.com/IsaiahCalvo/Walkthu/issues/1068) — Documents orange outline stays after Escape (Survey’s overlay does not).

## Not filed / comments

- Walkthu [#1054](https://github.com/IsaiahCalvo/Walkthu/issues/1054#issuecomment-7675707631) — PNG drop **Could not prepare this upload**.
- Walkthu [#1034](https://github.com/IsaiahCalvo/Walkthu/issues/1034#issuecomment-7675707622) — empty walk **Add plan** for a signed-in viewer.
- Plot sheet tabs are not draggable (no reorder). Layers have hide/lock, not drag reorder.
