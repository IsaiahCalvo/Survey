# Survey evals

Checks that open the real app in a browser and give a score per area: does it
work, how fast is it, how does it look and move. Every fault found by hand goes
in here, so it can't come back unseen.

## Run

They use the LOCAL test stack only (`.env.e2e`), never the live site.

```
npx vite build --mode e2e --outDir dist-qa
npx vite preview --config scripts/e2e-preview.config.mjs --mode e2e --outDir dist-qa --port 5199
node scripts/evals/run.mjs                 # all areas
node scripts/evals/run.mjs marks look      # some areas
ONLY="offline|reload" node scripts/evals/run.mjs offline   # some cases, by name
EVAL_ENGINE=webkit node scripts/evals/run.mjs marks        # Safari's engine (or firefox)
```

Safari's and Firefox's engines need more of Linux than a small machine has, so
they run in Playwright's own container, with this repo's Playwright:
`docker run -d --network host -v <node_modules/playwright-core>:/pwc mcr.microsoft.com/playwright:v<its version>-noble node /pwc/cli.js run-server --port 7801 --host 127.0.0.1`
(`EVAL_WS` names another address). Speed numbers count in Chromium only.

Results and pictures land in `test-results/evals`. Take speed numbers with
nothing else running on the machine.

| Area | What it holds |
| --- | --- |
| `marks` | drawing, moving, undo, copies, pen speed |
| `use` | every mark in use, on a phone and a computer: picked in the middle and at each edge, at full page and four times, dragged, sized, turned; arrowheads, near squares, every drawer, one press with each menu open. Its rules (`use-look.mjs`) take another app's selectors too |
| `keys` | every tool key, focus ring, menus by keyboard |
| `look` | sizes, contrast, overlap, light and dark, two window sizes |
| `states` | every button shows its hover and its press, in both looks |
| `motion` | panels, menus and tool rows: no flash, no jump, no slow frame |
| `steady` | handles, buttons and readings keep one size in a zoom, the bar goes with its mark, a screen at rest costs nothing |
| `pins` | the pinned bar by mouse and by finger: a pin copied, its own settings, order, Unpin, a reload; hold to shape with the Pen and the Highlighter |
| `snap` | every button pressed in Documents, Projects, Templates and an open file, filmed: nothing that stays may jump. Judge it in Chromium: Safari and Firefox lose frames on a test machine, and a lost frame reads as a jump |
| `menus` | any menu, then another, in a document and in Home: the first one goes and only the second stands open |
| `fingers` | two fingers zoom and change nothing else, with every tool, wherever the first one lands, at tablet and phone size , and a held finger opens the menu a right click opens; every tool works with no keyboard (real touches, Chromium only) |
| `home` | lists, search, sort, 300 files |
| `viewer` | open, scroll, zoom, find, pages, a 36-sheet set |
| `files` | PDF, Word, Excel and other exports, read back |
| `survey` | markers, answers, the workbook |
| `offline` | work with no internet, restart, send later |
| `together` | two people in one file |
| `access` | roles, access taken away, a sign-in that ends, a full device |
| `handoff` | Send to Plot and Walkthru, a job from Plot coming in |
| `much` | long lists: 300 projects, 400 issues, 2,000 history lines, eight plan sets in tabs |
| `wander` | a person who tries things in any order: after each of 45 steps the window must be whole, the rails still, no fault in the console; then undo, redo and a reload give the same page. `SEED=7` runs one walk again |
| `clash` | Every tool, pick and side panel together in three window sizes: nothing covers a button or a grabber, and no bar or notice leaves the window |

`handoff` also needs the server functions on port 8000, started with
`SUITE_TRANSFER_R2_ENDPOINT=https://qa-eval.r2.cloudflarestorage.com`,
`SUITE_TRANSFER_R2_SERVER_ENDPOINT=http://127.0.0.1:9100`,
`SUITE_TRANSFER_R2_BUCKET=qa` and any made-up key id and secret. The eval is the
file store itself.

## Scores

A `works` or `look` case scores the share of its checks that passed. A `speed`
case scores 100 at its goal or better and 0 at its limit, in a straight line
between them. A case under 100 runs twice and takes the mean of the two; both
notes are shown.

## Add a case

A file in `areas/` exports a list of `{ name, kind, run(t) }`. `t` holds the
tools in `lib.mjs`: make a person, a document and a window, draw, read the
marks, take a picture.
