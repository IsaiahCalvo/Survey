# Pass 125 GitHub

## New

- Survey [#2604](https://github.com/isaiahcalvo/survey/issues/2604) Renderer crash drops an unsaved Survey rename and New issue title; no restore prompt.
- Plot [#942](https://github.com/IsaiahCalvo/Plot/issues/942) Camera Schedule text is lost if the tab crashes before save; the .plt stays valid.

## Comments

- Survey [#2578](https://github.com/isaiahcalvo/survey/issues/2578#issuecomment-7686033452) F5 on unsaved issue title: renderer crash at 0s drops the same New issue draft (placeholder `Short issue summary`). Create issue then crash/SIGKILL keeps the row; no duplicates.

## Skipped

- Markup lost-on-crash: fixture PDF already had the red/purple shapes; `document_annotations` stayed 0; unique stroke not proven. Not filed.
- Walkthu pin note crash: empty walk, Add plan `Could not prepare this upload`. Not filed.
- Presence ghost: one row for the same person, not a second avatar. Age-out still 2 min. Not filed.
- Plot device crash: survived at 0s/1s/3s/10s, valid JSON, no duplicates. Not filed.
- Survey Create issue crash/SIGKILL: survived, no duplicates. Not filed (#2572 is triple-click, not crash).
- Mid-upload: no orphan storage, no half-written document. Expected loss. Not filed.
- Repeat-only notes on #2602 / #2603 / #1082 / #941 / #940. Nothing new.
