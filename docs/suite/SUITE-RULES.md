# Kal Voe suite rules

Walkthru, Plot and Survey are one suite. Many Claude sessions build in these
three repos at once, from different projects, and they can't see each other.
This file is how they stay in step. The same text sits at
`docs/suite/SUITE-RULES.md` in all three repos. Change it in all three in the
same round, or not at all.

Last checked against the code: 2026-11-25.

## Before you build anything

Do these in order, every time.

1. **Find the ticket.** All work is a Linear ticket on team Kal Voe (`KAL`),
   in the app's own project (Survey, Walkthru or Plot). Work that touches two
   or more apps goes in project Kal Voe Suite. No ticket? Make one first.
2. **Check nobody has it.** Look at the ticket's status and assignee. Then look
   for open PRs and branches that name the ticket id (for example `KAL-587`).
   If it is In Progress or In Review, or a PR already exists, stop. Don't
   build it a second time. Say so in your thread instead.
3. **Claim it.** Set it to In Progress and put the ticket id in your branch
   name or PR title. Now it is yours. One ticket has one owner.
4. **Start from the newest code.** Fetch the default branch (table below) and
   branch from it. Read what merged since the ticket was written
   (`git log`), so you don't redo or undo it.
5. **Stay in your lane.** Don't change files another open ticket is changing.
   If you must, say so on that ticket first.
6. **Before you merge,** rebase on the newest default branch again and re-run
   the checks.
7. **When done,** comment on the ticket with the PR link and move it on.
   Code written is not Done: tests and checks must pass first.
8. **Then archive it.** Once a ticket is Done and its work is merged, archive
   it in Linear (archive, never delete). Linear's free plan caps open tickets.
9. **Mind the line.** GitHub runs 20 jobs at once for the three repos
   together, and one ready PR takes 4 to 12 of them (KAL-1077, 2026-12-30).
   - Keep a PR a draft until you are finished: a draft gets the quick checks
     only. Then rebase once (step 6), mark it ready, and stop pushing. A push
     while the long tests run throws them away and starts them again.
   - When several finished PRs of one repo wait, join them into one PR and
     test that once. Ask their owners first.
   - A cancelled Survey run can hold on to its line. If the newer push stays
     "pending", force-cancel your own old run (`…/actions/runs/<id>/force-cancel`).

| Repo | Default branch | Checks |
| --- | --- | --- |
| Survey | `main` | GitHub checks run. Merging to `main` also pushes new database migrations to the live database on the next production deploy. |
| Walkthru | `master` | GitHub runs `verify` on each PR and on `master`. The phone checks start with a label (`ios-sim`, `android-sim`, `ios-fingers`): add it once the PR is finished, since each push runs them again. |
| Plot | `claude/gallant-brahmagupta-12ilw6` | `main` is stale (since 2026-09-30). PRs target the live branch. |

## Where the plan lives

- Spec: Linear KAL-584 ("one suite from Walkthru to Plot to Survey").
- Map and decisions: KAL-549, with decisions on KAL-550 to KAL-575.
- Build tickets: KAL-585 to KAL-597.
- First hand-off to build and prove: Walkthru to Survey, on the Collier NYC
  walk (KAL-594 to KAL-597).

## Signing in as an agent

Agents test the live apps as their own account,
`kalvoe-claude@agentmail.to`, never as the owner. Don't ask the owner to sign
you in. The account has no password, and no password or token for it is kept
anywhere. You sign in with a one-time link mailed to the agents' AgentMail
inbox (KAL-928):

1. Open `https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/agent-sign-in-link?app=walkthru`
   in your browser (GET), or POST to it. It answers
   `{"sent":true,...}` and never shows the link. It sends at most one link a
   minute across all agents; a 429 means wait a minute.
2. Read the newest mail in the `kalvoe-claude@agentmail.to` inbox with the
   AgentMail tools. Its subject is "Walkthru sign-in link for the agent test
   account".
3. Open the link in your browser. It goes to the app's
   `/auth/callback?token_hash=…&type=magiclink` and you land signed in.
   A link works once, stops working after an hour, and stops working when
   a newer link is sent, so always use the newest mail.

One link signs you in to all three apps. Walkthru (walkthru.kalvoe.com),
Survey (survey.kalvoe.com) and Plot (plot.kalvoe.com) share one sign-in on
kalvoe.com, so after Walkthru's link opens, the other two open signed in as
the same account (checked 2026-12-12). Ask with `app=walkthru` whichever app
you are testing. Sign out when you are done.

Never write the link, a token or a password into a repo, a PR, Linear, Slack
or a chat. The Walkthru and Plot repos are public.

## One account, one sign-in page

Owner, 2026-12-30 (KAL-1057): "I just want one account... you just create one,
and it works everywhere", as Google, Microsoft and Adobe do it.

- **One page:** `accounts.kalvoe.com`. In a browser on kalvoe.com, every "Sign
  in", "Create account", "Forgot password" and "Change password" in the three
  apps and their Nightlies opens it, and it sends the person back to the page
  they came from. No app shows a password field of its own there, so a password
  manager keeps one entry.
- **One sign-in:** it is kept in the cookie `kv_sb_auth.*` on `.kalvoe.com`.
  Signed in to one app is signed in to all of them, and signing out is the same.
- **Who keeps the app's own form:** the desktop apps, the phone apps, Teams, a
  browser with no connection, and any address off kalvoe.com.
- **Where it lives:** Survey (`accounts/`, `src/accounts/`,
  `functions/_middleware.js`). `src/utils/kalvoeAccounts.js` in Survey is the
  source of who goes there and the way back; Walkthru and Plot carry it byte for
  byte. A new address is added to `SUITE_APP_HOSTS` there and to
  `scripts/supabase-auth-settings.mjs`.
- The page wears no app's accent: its main button is ink on the shared greys.
- **The address a person sees is Kal Voe's** (owner 2026-12-30, KAL-1059). A
  sign-in with Google or Microsoft, and every link in an account email, starts
  on `accounts.kalvoe.com/auth/v1/…`, which answers for the sign-in server
  (Survey `functions/_lib/accountsAuth.js`). On a phone or in a browser open
  `kalvoeSignInStart(url)`, never the `supabase.co` address. A desktop window
  has no address bar and goes direct.
- Never build a second sign-in form, account table or account list.

### Passkeys, two-step sign-in and the bot check

Owner, 2026-12-31 (KAL-1086).

- **Sign-in and security** (`accounts.kalvoe.com/security`) is the one place to
  add or remove a passkey and to turn two-step sign-in on or off. Each app's
  Settings has a section of the same name (KAL-1088) that shows what is on and
  opens that page to change it.
- **Two-step sign-in:** after the password (or Google, or Microsoft) the person
  enters a code from an authenticator app. Until then the sign-in is nobody's:
  the database, files, live updates and server functions refuse it, and every
  app reads it as signed out. The rule is one file, `secondStep.js`. Every new
  server route that reads a token asks it too. One recovery code, shown once,
  gets in after a lost phone and turns the second step off.
- **A passkey** is a whole sign-in by itself. It belongs to kalvoe.com, so only
  the accounts page asks for one. The desktop and phone apps open
  `accounts.kalvoe.com/passkey` in the person's browser and get the sign-in
  back locked (`passkeyHandOver.js`). Never change the server's
  `webauthn_rp_id`: it ends every passkey there is.
- **The bot check** is Cloudflare's, on one page, `accounts.kalvoe.com/check`.
  A call to the sign-in server goes through `withHumanCheck()`
  (`humanCheck.js`): only when the server answers `captcha_failed` does the
  check run, out of sight unless Cloudflare wants a press, and the call goes
  again with the pass. Any new sign-in, sign-up, reset or guest call does the
  same, or it breaks the day the check is turned on.
- **The bot check stays off until the owner says so** (owner 2026-12-31: secure,
  but "I still want it to be agent native"). People point their own AI agents at
  the apps. An agent comes in by the person's own Allow (Survey `public/auth.md`:
  read only or make changes, Remove ends it at once), which never meets the
  check or the second step. Keep it so. With the check on, an agent that types a
  password or opens an account is stopped, and so is a Survey desktop app older
  than 0.1.64.
- Survey holds the source of all three files (`src/utils/`). Walkthru and Plot
  carry them byte for byte.
- An agent never adds a passkey or a second step to a real person's account.

## Standing rules

- Each app can be bought and used alone. Every app works offline and syncs
  later.
- Suite parts in Survey and Walkthru are on for everyone (owner 2026-12-22,
  KAL-978). The `suite` flag can still turn them off. Plot needs no flag.
- Database changes that add things are fine. Never lose customer data.
- **A migration goes live by merge.** All three apps share Survey's
  database, so a new migration reaches it only as a file merged into
  Survey's `supabase/migrations` (Deploy production applies it). If you
  apply one by hand (MCP `apply_migration`, the SQL editor), commit its
  file to Survey's repo the same day under the version the database
  recorded (`supabase_migrations.schema_migrations`), not the one you
  wrote: the two differ. On 2026-12-16 two hand-applied ones stopped every
  Survey deploy for hours. Survey's deploy now steps round such a file, and
  its hourly monitor keeps an `alert` issue open until the repo has it
  (KAL-947).
- Use each app's real words (below). Matching is plain rules, never a best
  guess: library id first, else an exact name the user confirms.

## One look for every control

Owner, 2026-11-16: hover, press, drag and drop must look and act the same in
all three apps (KAL-657). The colours come from the colour set below: shared
greys, and each app's own accent. The steps, the timing and the cursors
below are the same everywhere. A control that skips a step is a bug.

### The states

| State | When | Look | Cursor |
| --- | --- | --- | --- |
| Rest | Nothing is happening. | The control's own fill. | `default` |
| Hover | A mouse is over it. Never on touch. | One step lighter than rest on a dark app, one step darker on a light app. Always the app's one hover colour. | `pointer` on anything you can click, `text` in a field, `grab` on anything you can drag |
| Pressed | Mouse down, or a finger down. | Dark app: darker than rest. Light app: darker than hover. It must never look the same as hover. | same as hover |
| Released | Mouse up. | Back to hover if the mouse is still over it, else to rest. The click runs on mouse up, not on mouse down. Letting go off the control cancels the click. | same as hover |
| Selected | It is the chosen tab, row or tool. | The app's one selected fill. Hover does not repaint it. A press still shows. | `default` |
| Keyboard focus | Reached with Tab. | A 2px ring, on `:focus-visible` only. Never on a mouse click. | no change |
| Disabled | It can't be used now. | Dimmed ink. No hover, no press. | `not-allowed` |
| Busy | The app is working on it. | A spinner in or beside the control. The control keeps its size. | `progress` |

- A coloured button (the app's accent one, a red delete) has its own
  three steps: rest, hover, pressed. It never falls back to the grey ones.
- A colour swatch never gets a hover or pressed fill over it. Its colour is
  the user's choice. Give it a ring instead.
- One hover colour and one pressed colour per app. No one-off hex colours in
  a component.

### Timing

| What | Time | Curve |
| --- | --- | --- |
| Hover in, hover out, pressed back to hover, selected | 150ms | ease out |
| Pressed, on mouse down | at once | none |
| A dragged item's neighbours opening a gap, and the dropped item settling | 200ms | ease out |
| Tooltip | waits once, then the next ones show at once | none |

Ease out is `cubic-bezier(0.33, 1, 0.68, 1)`. "Reduce motion" in the system
settings sets every one of these to 0.

### Motion

Owner, 2026-11-17: every app must feel right, motion included (KAL-819).
Everything that moves takes one of these times, by its shared name. A new
kind of motion is added here first, in all three repos.

| Name | What | Time | Curve |
| --- | --- | --- | --- |
| `--motion-state` | Hover, press back to hover, selected (the table above) | 150ms | ease out |
| `--motion-menu`, `--motion-menu-exit` | A menu or popover opens, closes. It slides 8px from the side it opens on. | 100ms, 80ms | ease out, ease in |
| `--motion-dialog`, `--motion-dialog-exit` | A dialog and its scrim open, close. Fade and grow from 0.98. | 150ms, 120ms | ease out, ease in |
| `--motion-toast`, `--motion-toast-exit` | A toast comes in, goes. It slides 8px. | 150ms, 120ms | ease out, ease in |
| `--motion-panel` | A side panel or a second toolbar row opens or closes | 200ms | ease out |
| `--motion-collapse` | A section folds open or shut | 300ms | ease out |
| `--motion-drag` | Drag and drop (above) | 200ms | ease out |
| `--motion-screen`, `--motion-screen-exit` | On a phone, a screen opens over the one before it (Home to a document or a walk) and goes back. It slides in from the right while the one under it drifts left and dims; back slides it out to the right (KAL-963, as Drawboard). Back takes longer than open here, as on an iPhone: timed from films of Drawboard on a phone | 280ms, 380ms | ease out |
| set in code (Survey: `src/utils/zoomGlide.js`, `src/utils/pageScrollGlide.js`) | The view glides to a page, a mark or a zoom step | 220ms to 250ms | ease out |
| set in code (Survey: `KEYBOARD_MOTION_MS` in `src/mobile/keyboardViewport.js`; Walkthru: `apps/web/src/lib/keyboard-reveal.ts`) | What makes room for the phone keyboard moves with it, up and back down (see "The phone keyboard" below) | 500ms | `cubic-bezier(0.38, 0.7, 0.125, 1)` |

Ease in is `cubic-bezier(0.32, 0, 0.67, 0)`. Leaving is a little faster than
coming in, so a closed thing gets out of the way. The phone screen
slide is the one exception: it copies the iPhone, where back is slower.

- **One motion, never hold then snap.** When a panel opens or closes, the
  page beside it moves to its new place at the same time, in one glide. It
  never waits for the panel and then jumps.
- **Nothing jumps.** A hover, a press or a load never changes a thing's
  width, height or place. Animate colour, opacity and transform only, never
  `all`, `width`, `height`, `top` or `left`.
- **Show the frame at once.** The window's frame (the top bar, the rails)
  shows on the first paint, before the app's code runs. A list that is
  still loading shows grey placeholder rows of the real rows' size, never a
  blank space that the rows pop into.
- **The rails never load.** (Owner 2026-12-24, KAL-999: "built into the app".)
  The rails, the tab strip and the tool bar stand in the first frame of a start
  and of a document that opens, as they last looked on this device, until the
  real ones are up. `public/rail-paint.js` draws them; the page's tag names the
  parts. Survey holds the source, Walkthru and Plot carry it byte for byte. A
  part that moves or takes a new selector is changed in the tag too. Signing out
  empties what is kept. Home's list stands there too, as grey bars in its real
  columns, with none of its words kept (`bars`), and the drawing stays over a
  part until the app has filled it (`busy`).
- **Keyboard focus always shows.** Every control reached with Tab shows the
  2px ring. A field whose input draws no outline puts the ring on the box
  around it.
- "Reduce motion" sets every time here to 0.

### The phone keyboard

Owner, 2026-12-21 (KAL-970): the keyboard must never cover what you type,
on the page or anywhere else. What you type moves out of its way, the way
Apple's guide says (Human Interface Guidelines: Virtual keyboards, Scroll
views; WWDC23 "Keep up with the keyboard"):

1. **The field stays in view, and so does its button.** The field you type
   in sits fully above the keyboard, with the button that finishes it (Sign
   in, Save, the tick) when they fit together. A field in a form keeps the
   form's button in view.
2. **The keyboard slides over the app.** The app never shrinks to the strip
   above the keys: bars and rails stay put, and the plan keeps its zoom.
3. **Only what holds the field moves, and only as much as it must.** A list
   scrolls, a sheet stands on the keyboard, the page pans. A text box low on
   a page pans the page up until the box sits 12 to 16px above the keys.
4. **It moves with the keyboard.** 500ms on `cubic-bezier(0.38, 0.7, 0.125,
   1)`, the real speed of the iPhone keyboard, starting when the field takes
   focus. When typing ends, the page pans back down by what it took.
5. **Nothing jumps or flickers.** On an iPhone a field takes focus without
   the browser's own scroll (`preventScroll`), or WebKit pans the whole app,
   header and all, then snaps back.
6. **A hardware keyboard moves nothing** (an iPad with its keyboard).
7. **Check every new field** at phone size with the keyboard up: low on the
   screen, low on a page, and on a small phone (375 by 667).

Survey: `src/mobile/keyboardViewport.js` does all of it. Walkthru:
`apps/web/src/lib/keyboard-reveal.ts`, `components/app-viewport.tsx` and
`components/viewer/use-keyboard-pan.ts`; it does not yet take over iPhone
taps on fields for step 5 the way Survey does. Plot has no phone typing.

### No phone browser version

Owner, 2026-12-23 (KAL-991): there is no phone web version. A phone installs
the app; a computer uses the web or the desktop app. A tablet keeps the web.

- `phone-gate.js`, the first script in each app's page, sends a phone's
  browser (the phone rule: the screen's short side is under 600px and a finger
  is its main pointer, or nothing on it hovers, for a phone with a pen, or it is
  a touch screen of 9:5 or longer, for a phone with a mouse; so an enlarged laptop is never a phone, KAL-1056) to
  `get-app.html`, which goes straight on to the App Store or Google Play.
  Nobody is told to copy a link or find a computer (owner 2026-12-23). The
  page shows itself only if the store doesn't open or the browser holds work
  that isn't saved online yet. Plot has no phone app, so its page says to use
  a computer. Survey holds the source of `phone-gate.js` and `get-app.js`;
  Walkthru and Plot carry them byte for byte.
- **The installed app opens by itself** when a link is tapped in a mail, a
  message or on kalvoe.com. The pages it opens for are listed three times and
  must match: `.well-known/apple-app-site-association` (iPhone), the Android
  manifest (Walkthru: `intentFilters` in `apps/mobile/app.json`), and the app's
  own link code. Android also needs `.well-known/assetlinks.json` with the
  store's signing key. Survey's holds the upload key; Walkthru has none yet.
- **It is off** until the owner says so. The switch is `data-on` on the tag:
  Survey `index.html`, Walkthru `apps/web/index.html`, Plot `site.html`. The
  store pages go in `phone-gate.js` (`appStore`, `googlePlay`). While one is
  empty, that phone keeps the web even with the switch on. Open any page with
  `?phoneGate=1` on a phone to see it while it is off.
- The Survey and Walkthru phone apps show the web screens, so the phone
  layouts stay and are still checked. Test them as the app: add
  `?nativeShell=expo` to the address.
- Still open in a phone's browser: sign-in returns, password reset, email
  confirmation, `/sign/`, the agent pages, Teams, and the legal and account
  deletion pages. A new page that must open there goes in the list in
  `phone-gate.js`.
- A new store in the browser that holds work before it syncs goes in the list
  in `get-app.js`, so nobody loses work on a phone.

### The desktop app

Owner, 2026-12-23 (KAL-993): a computer uses each app on the web or installs
it. The installed app opens, works and keeps its work with no internet, and
sends the work when the internet is back.

- **Where a person gets it:** "Get the desktop app" in the account menu opens
  `/desktop-app.html`. The row shows in a Mac or Windows browser only, never
  in the desktop app or on a phone or tablet. Survey holds the source of
  `desktop-app.js`; Walkthru and Plot carry it byte for byte.
- **The files:** `<App>-mac-arm64.dmg`, `<App>-mac-x64.dmg` and
  `<App>-windows.exe` on the repo's latest GitHub release. The names never
  change, so the page's links always give the newest one.
- **Walkthru and Plot** (`desktop/`, the same text in both but for
  `app.config.cjs`, `package.json`, the icons and Walkthru's
  `worker-data.js`): a window on the live site, plus a worker that keeps the
  site's files on the computer. A site deploy updates the app. A change in
  `desktop/` needs a higher version in `desktop/package.json`, then a
  run by hand of `.github/workflows/desktop.yml` on the live branch, which makes
  the tag and the release (owner 2026-12-30, KAL-1078: from GitHub, from now on).
- **Survey** carries its own files (`src/electron-main.js`): each new version
  is a release (Survey `docs/RELEASE_PROCESS.md`).
- **The Mac apps have no Apple signature** (no paid Apple account). The first
  open needs System Settings, Privacy & Security, Open Anyway. They can't
  update themselves: they offer the download.
- A new feature that saves to the server must also work, or say in words that
  it needs a connection, with the network off in the desktop app.

### Drag and drop

1. **Can be dragged:** the cursor is `grab` on the item or on its handle.
2. **Picked up:** the cursor is `grabbing` for the whole drag, over anything.
   The item lifts: one solid fill edge to edge (the app's selected fill), a
   soft shadow, 6px corners. No see-through copy, no dashed outline, no ring,
   no scale. Its text stays where it was.
3. **Moving in a list, a tab row or a grid:** the items it passes slide apart
   to open the gap it will land in. No drop line.
4. **Over something that takes it** (a folder, a file drop area): that target
   shows the selected fill and a 2px accent outline, and nothing else changes.
5. **Over something that can't take it:** no change on that thing, and the
   cursor is `not-allowed`.
6. **Dropped:** the item glides into its gap. It never jumps.
7. **Cancelled** (Escape, or dropped where it can't go): the item glides back
   to where it started.
8. Dragging near an edge of a list that scrolls, scrolls it.

Things on the plan itself (a Node, a Block, a Survey Marker, a drawn mark)
follow steps 1 and 2 for the cursor, then move with the pointer with no lift.

### Menu text and save status

Owner, 2026-11-25: where the apps differ on the same thing, copy Survey,
unless another app's way is clearly better. Plot moves away from copying
Rayon exactly over time.

- **Menu rows:** 13px words, 16px line, 10px side inset, 10px gap between
  icon and words, in every action menu and popover list (Survey's
  `--menu-font`, `--menu-item-pad-x`, `--menu-item-gap`). Every other chrome word is
  13px too, Plot's as well (KAL-1001).
- **Long menus** (KAL-1076): a thin line between kinds of job, on a phone too.
  Each thing is said once: a project's menu has Manage team and Share, never
  Add member or Get link beside them. A menu taller than the screen ends in the
  middle of a row, so a finger sees there is more (`src/utils/menuCut.js`).
- **Home lists** (KAL-1076): a file's name takes two lines before it is cut. A
  page's count stands once, by its name, and My library's says how many
  Categories. An empty page says so once, with its button. On a phone an open
  project's name is in the header only, and one row over its files holds the
  count, Open all (Survey), Manage team and the project's menu.
- **Save status:** owner 2026-12-08: no separate sync chip or "Saved" word
  in any app, on a desk or a phone. The dot on your own picture is the save
  status, on its edge at 4:30, with a ring of the bar's own fill. A click
  on the dot opens the details (the words, the sentence, Retry now); its
  tooltip is the word. On a phone the dot is not a button of its own: the
  picture opens Active users, which shows the words and Retry now. Its
  words where the meaning is the same: "Up to date", "Saving...",
  "Offline", "Not saved". Each app keeps its own `ok`, `warn` and `danger`
  colours. Survey: `src/components/SyncStatusChip.jsx` (`badge`), on the
  face from `src/components/PresenceAvatars.jsx` (`ownBadge`).

### Five versions of every screen

Owner, 2026-12-24 (KAL-1003, from the video "The UI Screens You Forgot to
Design"): a screen that loads anything has five versions, and each one is
built and looked at before it ships: loading, empty, failed, too much, and
the normal one.

1. **Loading.** Keep the page and swap only the box that waits. Show grey
   placeholder rows of the real size (see Motion). A spinner waits 500ms
   before it shows, then stays at least 200ms, so it never flashes. A long
   wait says what is happening and how far it has got. On a refresh the old
   rows stay on screen.
2. **Empty.** Three reasons, three sets of words. Nothing made yet: a short
   headline, one sentence, one button. Nothing matches: "You searched for
   “…”." and a Clear search button. All done: say so. A list that has not
   loaded, or failed to load, is not an empty list and never says "yet".
3. **Failed.** Say what failed in plain words, and whose fault it is when we
   know (their connection, or us), then give a Try again button. Never show
   a raw error, a code name or a status number. Break only the box that
   broke. If some items worked and some didn't, say how many failed.
   A crash screen gives a code to copy.
4. **Saving.** The button keeps its width, shows a spinner and ignores more
   clicks. If it fails, everything typed stays. A small switch may change at
   once and go back with a message if the save fails; a payment or a delete
   never does.
5. **Too much.** Long names wrap or end in "…" and never push the layout. A
   long word with no spaces breaks. "1 file", "2 files", never "1 files".
   Never print "undefined", "null" or "NaN". A missing picture falls back to
   an icon.

The words for a failure come from one file, `failureWords.js`: Survey holds
the source (`src/utils/failureWords.js`), Walkthru
(`apps/web/src/vendor/survey-home/`) and Plot (`src/vendor/survey-feel/`)
carry it byte for byte. Clear search: Survey
`src/components/ClearSearch.jsx`, Walkthru
`apps/web/src/components/clear-search.tsx`, Plot `searchedFor` in
`src/shell/home-docs.ts`.

### Test reports on looks

Owner, 2026-11-25: a tester (person or bot) may report two apps, or two
screens, doing the same thing differently only with proof the fix is right:
Survey, Rayon or another real app does it that way, or two things collide
or overlap when they shouldn't. Nobody invents new UI from a report. A
report with no proof is closed.

### Where each app keeps it

| | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| Hover | `--hover` | `--state-hover` (a light tint, so it works over any fill) | `--fill` |
| Pressed | `--pressed` | `--state-pressed` (a dark tint, for the same reason) | `--pressed` |
| Selected | `--surface-3` | `--bg-elev-3` (raised-2, as Survey, since KAL-797); a chosen tool icon is coral with no fill | `--accent-wash` |
| Coloured button: hover, pressed | `--accent-light`, `--accent-press` | `--accent-hover`, `--accent-pressed` (coral); `--ink-hover`, `--ink-pressed` (light); `--danger-hover`, `--danger-pressed` (red) | `--accent-hover`, `--accent-press` (blue); `--error-hover`, `--error-press` (red) |
| Focus ring | `--focus`, 2px | `--focus`, 2px; `src/lib/focus-ring-source.ts` | `--focus-ring`, 2px |
| State time | `--motion-state` | `--motion-state`, `--ease-state` | `--motion-state` |
| Motion times (the Motion table) | all, in `src/styles/tokens.css`; JS copy `src/utils/motion.js`; `--state-time`, `--state-ease`, `--state-all` under the suite look | all, in `apps/web/src/app/globals.css` (`--motion-menu-open` is the old name for the menu time) | all, in `src/styles/tokens.css`; Plot's older steps point at them: `--dur-fade` (menus), `--dur-window` (windows over the desk), `--dur-grow` (strips and the Schedule dock) |
| Drag | `--drag-lift-*`, `--motion-drag`, `src/reorder/dragMotion.js` | `--drag-lift-*`, `--motion-drag`, `[data-drag-lifted]`; `src/lib/drag-motion.ts` | `--drag-lift-*`, `--drop-outline`, `--motion-drag` |
| Files | `src/styles/tokens.css`, `src/styles/states.css` | `apps/web/src/app/globals.css` | `src/styles/tokens.css`, `src/styles/states.css`, `DESIGN.md` |

Survey has the full set today and is the one to copy the behaviour from.
"To add" means the app has no shared colour or rule for it yet: add one
token, then use it everywhere. When an app adds one, fill it in here.

## One colour set: shared greys, one accent per app

Owner, 2026-11-23: all three apps use the same greys. Only the accent
differs, one per app. Owner, 2026-12-17: all three have a light mode and a
dark mode, picked in Appearance (see "Light and dark").

- **Plot: blue**, close to Rayon's.
- **Walkthru: coral**, as it has always been.
- **Survey: gold**, its own gold from before 2026-11-16 (owner 2026-11-24:
  not green, not blue). On for everyone.

This replaces the 2026-11-16 rule that put coral on all three (KAL-663). Each
app's logo, app icon, tab icon, loading mark and emails wear its own accent.
Green is never an accent: in every app it only says "done" or "synced".
Gold is Survey's accent alone.

The light greys are Plot's own. The dark greys are Walkthru's own. Each
accent has a bright tone with dark words for dark mode and a deeper tone with
white words for light mode, because a bright accent is too pale to read on
white. Light mode, public web pages and emails use the light rows.

### The colours

| Name | Job | Dark | Light |
| --- | --- | --- | --- |
| ground | Behind everything, and round the page | `#131315` | `#f4f4f6` |
| panel | Bars, rails, sheets, cards, dialogs | `#1c1c1e` | `#ffffff` |
| raised | A field, a well, a menu, a raised card | `#242426` | `#f5f5f5` |
| raised-2 | One step past raised | `#2c2c2f` | `#ebebeb` |
| pressed-2 | Press on a control that rests on raised, such as a grey button | `#131315` | `#e0e0e0` |
| ground-hover | Hover on a control that rests on ground, such as an idle tab | `#242426` | `#ebebeb` |
| ground-pressed | Press on a control that rests on ground | `#0b0b0c` | `#e0e0e0` |
| line | A thin line between things | `#2c2c2f` | `#ececec` |
| line-strong | A frame, a firmer divider | `#3f3f43` | `#d4d4d4` |
| edge | The only thing that shows a control is there (an empty field, a ghost button, a checkbox) | `#737378` | `#8a8a8f` |
| text | Headings, the row you are reading | `#e8e7e2` | `#131313` |
| text-2 | Body | `#d2d1cc` | `#4b4b4b` |
| text-3 | Captions, quiet icons | `#9a9a97` | `#666666` |
| text-off | Disabled. Too faint to read, on purpose | `#5c5c5a` | `#a3a3a3` |
| danger | A delete icon, a red fill | `#ef4444` | `#d92d20` |
| danger-text | The word "Delete" | `#f87171` | `#b42318` |
| ok | Done, synced. A dot or a tick, never a button | `#63be7b` | `#107c41` |
| warn | A caution | `#ffeb84` | `#9c5700` |

Green, yellow and red are Excel's own (owner 2026-12-31, KAL-1079: the muted
ones were "like a super dark grayish green"). A dot or a word takes the row
above. A chip that says an answer or a state on its own fill takes Excel's
preset cell, the same in dark and light, with a 1px line inside its edge:

| Chip | Fill | Words | Line |
| --- | --- | --- | --- |
| Good (Y, Pass) | `#c6efce` | `#006100` | `#006100` |
| Bad (N, Fail) | `#ffc7ce` | `#9c0006` | `#9c0006` |
| Caution | `#ffeb9c` | `#9c5700` | `#9c5700` |
| Doesn't count (N/A) | `#f2f2f2` | `#3f3f3f` | `#7f7f7f` |

An answer that is not picked has no fill and no line. Survey:
`--success-plate`, `--danger-plate` and `--neutral-plate` in
`src/styles/tokens.css`. The workbook Survey writes uses the same green and
red. Walkthru and Plot show no answers today.

### The accents

| App | Mode | accent | accent-hover | accent-pressed | on-accent | accent-wash |
| --- | --- | --- | --- | --- | --- | --- |
| Plot (blue) | Dark | `#5b9cff` | `#7aafff` | `#3f86f0` | `#131315` | `#5b9cff26` |
| Plot (blue) | Light | `#0062e6` | `#0054c7` | `#0046a6` | `#ffffff` | `#0062e61a` |
| Walkthru (coral) | Dark | `#e07a5e` | `#e89179` | `#c7634a` | `#131315` | `#e07a5e26` |
| Walkthru (coral) | Light | `#ba4f2c` | `#a64525` | `#8f3a1e` | `#ffffff` | `#ba4f2c1a` |
| Survey (gold) | Dark | `#d8a84e` | `#edc26d` | `#b6904a` | `#131315` | `#d8a84e26` |
| Survey (gold) | Light | `#8b6500` | `#775600` | `#634800` | `#ffffff` | `#8b65001a` |

accent is the main button, an ON switch, a chosen icon and a link.
accent-hover and accent-pressed are that button's hover and press.
on-accent is words and icons on an accent fill. accent-wash is a soft tint
of the accent: 15% in dark, 10% in light.

Hover and pressed fills come from the states table above: hover is `raised`
on a panel; pressed is `ground` in dark and `raised-2` in light. A control
that already rests on `raised` (a grey button) hovers to `raised-2` and
presses to `pressed-2`, so a press never matches its hover. A control that
rests on `ground` (an idle tab in the top bar) hovers to `ground-hover` and
presses to `ground-pressed`: in dark, ground is already the pressed grey, and
in light, raised is one level off ground, too close to see.

Checked for contrast (WCAG 2.1). Text, text-2 and text-3 pass 4.5:1 on
ground, panel, raised and raised-2 in both modes. Every accent passes 4.5:1
as words on ground, panel and raised, in both modes. On-accent passes 4.5:1
on accent, accent-hover and accent-pressed. Edge passes 3:1 on ground, panel
and raised. Line and line-strong are below 3:1 on purpose: they never stand
alone.

- In dark mode an accent button has dark words, never white: white on the
  bright tones measures under 3:1. In light mode the accent is deeper and
  the words are white.
- In light mode, coral words on raised-2 measure 4.2:1 and gold 4.4:1. Put
  an accent link or a chosen icon on ground, panel or raised, not on
  raised-2.
- Walkthru's coral sits close to danger red. Never put a coral button beside
  a red one without a word on each.
- Survey's gold sits close to warn. In Survey, show a caution with an icon
  and a word, never by colour alone.
- Plot's blue sits close to the selection blue. Selection keeps its handles
  and marquee, so it reads by shape, not by colour.
- No app adds a grey or an accent of its own. Need a new step? Add it here
  first, in all three repos.

### What the theme never paints

- The paper a page, a thumbnail or a print preview is drawn on.
- Ink the user picked: mark colours, swatches, Category colours, Node and
  Block colours.
- Selection handles and the marquee on the plan. They stay the one
  selection blue (`#4a90e2`) in every app, so they stand off coloured marks
  and red clouds.
- Other makers' logos (Microsoft, Google, Apple).
- A person's own colour (live cursors, avatars).

### Light and dark

- Owner, 2026-12-17 (KAL-907): the theme choices match across all three
  apps. Each has one setting, **Appearance**, in Settings > General: Light,
  Dark, or Match system, as a segmented control.
- It is saved on the device, not on the account, under the one localStorage
  key `kalvoe.appearance` (`"light"`, `"dark"` or `"system"`). Until the user
  picks, every app opens dark. Plot reads its older `plot.appearance` once
  and moves it to the shared key.
- The choice sits on `<html>` as `data-theme="light"` or
  `data-theme="dark"`, with `color-scheme` set to match. Colour names take
  their values from that one attribute. A component never asks which mode
  it is in.
- The mode is set before the first paint, so the app never flashes the
  wrong one. Match system follows `prefers-color-scheme` while the app is
  open, not only at launch.
- Light uses the Light column above and each app's light accent row, so the
  three apps look the same in Light, each with its own accent.
- Shadows are lighter in light mode. A floating thing in light mode also
  takes a `line` hairline, since a shadow alone is weak on white.
- A control that rests on ground hovers to `ground-hover` and presses to
  `ground-pressed`: in light, `raised` is too close to ground to see.
- Every screen is checked on screen in both modes before it ships.

### One font

Geist for every word in the chrome, Geist Mono for numbers that line up.
All three apps have it (Survey: KAL-663, PR 1512).
Words drawn on a page keep the font their mark picked.

### Where each app keeps the colours

| Name | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| ground | `--surface-0`, `--surface-1` | `--bg-canvas-deep`, `--paper-deep` | `--desk` |
| panel | `--surface-2`, `--panel-bg` | `--bg-canvas`, `--bg-elev-1`, `--paper` | `--chrome`, `--panel` |
| raised | `--hover` (raised-2 is `--surface-3`) | `--bg-elev-2` (raised-2 is `--bg-elev-3`) | `--fill` |
| line, line-strong | `--border` | `--border-1`, `--border-2`, `--rule`, `--rule-strong` | `--hairline-mid`, `--hairline-strong` |
| edge | `--border-strong` | `--edge` | `--edge` |
| text, text-2, text-3 | `--text-1`, `--text-2`, `--text-3` | `--text-primary`, `--text-secondary`, `--text-muted`, `--ink`, `--ink-soft`, `--ink-muted` | `--ink`, `--ink-body`, `--ink-muted` |
| text-off | `--text-disabled` | `--text-off` | `--ink-off` |
| ground-hover, ground-pressed | `--hover-ground`, `--pressed-ground` | `--hover-ground`, `--pressed-ground` (the side menu, Settings tabs, an idle tab); `--state-hover` and `--state-pressed` are tints, so they show over ground too | `--hover-ground`, `--pressed-ground` |
| accent | `--accent` (hover `--accent-light`, pressed `--accent-press`) | `--accent` (`--accent-hover`, `--accent-pressed`) | `--accent` (`--accent-hover`, `--accent-press`) |
| on-accent | `--accent-text` | `--on-accent` | `--ink-inverse` |
| accent-wash | `--accent-soft` | `--accent-bg` | `--accent-wash` |
| danger | `--danger`, `--danger-text` | `--destructive`, `--danger-text`; words on a red fill `--on-destructive` | `--error`, `--error-text` |
| ok, warn | `--success`, `--warning` | `--ok`, `--warn` | `--ok`, `--warn` |
| scrim, floating shadow | to add | `--scrim`; `--shadow-float` with `--float-hairline` | to add |
| Files | `src/styles/tokens.css`, `src/suiteLook.js` | `apps/web/src/app/globals.css` | `src/styles/tokens.css` |

The new colours are on for everyone in all three apps. When an app fills a
"to add" cell, write it here.

Survey: built (KAL-663, PR 1505), gold, on for everyone. The tab icon, public
pages and emails are gold too.
Light mode and the Appearance setting came back on 2026-12-17 (KAL-907):
`src/appearance.js`, the light values in `src/styles/tokens.css` under
`html[data-theme="light"]`, dark until the user picks.

Walkthru: built (KAL-663, PR 218). Light mode came back on 2026-12-17
(KAL-907), on the web and the phone, with no flag: Appearance in Settings >
General, key `kalvoe.appearance`, values in `apps/web/src/app/globals.css`
under `html[data-theme="light"]` and `apps/mobile/src/theme.ts`.

Plot: built and shipped, no flag (KAL-663, PR 420). It opens dark until the
user picks (light until 2026-12-16). Its accent went back to blue on
2026-11-23, tab icon too.

## Where things sit

Owner, 2026-11-23: when two apps have the same control, it sits in the same
spot in both. Survey is the one to copy. A new shared control is added here
first, in all three repos.

| Thing | Where | Survey | Walkthru | Plot |
| --- | --- | --- | --- | --- |
| Share, with Export inside it | Top bar, right side, one button. On a phone, at the foot of the left tool rail, above More (owner 2026-12-08) | Built. Phone: the rail foot, where the hand button was; the hand's choices (Annotate with, Hold to shape) are in More | Built | Built. At the right end of the tab strip across the top (KAL-908), with Issue inside it (KAL-1071). File's Export… keeps the format picker. |
| Pinned tools: show or hide the pinned bar | Top bar, right side, left of Share. The pin icon below. | Built | Built | No pinned tools |
| Pin a tool | A + at the end of the pinned bar | Built: "Pin a tool" opens a picker of every tool | Built: Survey's own bar and picker (KAL-990), with the same tools (KAL-1076) and Walkthru's Node tool under Insert | No pinned tools |
| A pin's own icons: Duplicate, Unpin, Settings (KAL-1066) | Press and hold a pin, or right-click it: one row of small icons beside the bar. A press only picks the pin. Hold, then move, changes the order (a mouse just drags). Duplicate leaves the row on the copy. Settings picks the pin and opens its tool's own settings: the drawer on a phone, the settings row on a computer. What is changed there is kept by that pin alone. | Built (`PinRow` in `PinnedToolsDock.jsx`) | Built: Survey's own bar | No pinned tools |
| Your picture and account menu | Only at the bottom left: the foot of Home's rail and the foot of an open document's left rail. Never at the top right, in any app (owner 2026-12-24, KAL-999). | Built | Built | Built |
| Toolbars: show or hide the tool bar, make it compact, Workspaces | Left rail, at the foot, over Keyboard shortcuts (owner 2026-12-24, KAL-999) | Built (`ToolbarsMenu.jsx`) | Built: Survey's own card | Built (`src/shell/rail-foot.ts`) |
| Keyboard shortcuts | Left rail, at the foot, under Toolbars | Built | Built | Built |
| A document's left rail (KAL-1070) | One button for one job. Never a Home button: the Home tab does that. | Built | Built | Built. Panels that are two sides of one job share a button, with a tab for each in the panel: Blocks and Typicals, Closets and Links, Keynotes and Annotations. |
| Home: the rail | Left: Documents, Projects, Templates; Archive and your picture at the foot. Your picture opens Survey's account menu: picture, name and email on top, then one row per place with its icon (Settings / Account, Connected services, Sign out). | Built | Built (KAL-917) | Built (KAL-917). Plot's Blocks and Typicals are tabs on its Templates page, beside Job templates. |
| Get the desktop app (KAL-993) | The account menu, after Connected services, in a computer's browser only. It opens `/desktop-app.html`. | Built | Built | Built |
| Home: make one | A "New" button at the top of each list card (New project, New template) | Built | New project (KAL-917) | New project, New template (KAL-917). A Block or Typical is still made inside a job. |
| App switch (Survey / Walkthru / Plot tabs) | None, in any app (owner 2026-12-08, KAL-917). An app's own links to another app stay where the work goes there (Send to Survey). | None | None | None |
| Properties panel: opens on a pick, Collapse menu, Pin to side panel | Floats on the right of the viewer; a pick opens it, Collapse menu shuts it until Expand menu, the pin docks it | Built | Node side panel | Docked beside a strip of icons at the right edge, as Survey's and Walkthru's right rails (KAL-908, `src/shell/props-fold.ts`). The strip's Properties button opens and shuts it, and is the only Collapse button (owner 2026-12-24: never two); the selection bar's Expand menu opens it; a pick never does. Shut, only the strip shows and the plan takes the room. |
| Sync status | The dot on your picture (see "Save status" above). No chip of its own. | On the face at the left rail foot; phone: the face at the rail foot | On the face at the left rail foot; phone: the face at the rail foot | On the face at the left rail foot |
| History | Left rail, at the foot, over your picture. With a panel open, one band across the rail and the panel holds the picture at its left and History at its right. | Built | Built (KAL-999): database triggers write `drawing_history_events` | Built: the steps of this visit, each one a press to go back to |
| View tools (Page fit, Paper, Grid, Dark pages, Full screen) | The Page fit button on the right rail opens one View card: fit, page layout, then the view buttons | Built: Page fit opens the View card (Fit, Pages, Scroll, then Paper, Thin PDF lines, Page grid, Snapping, Dark pages, Hide marks). Full screen stays on the rail. | Built: Page fit opens the same View card as Survey (Fit, Pages, Scroll, then Paper, Thin PDF lines, Page grid, Dark pages, Hide marks). Snapping shows in it on a phone only. Full screen stays on the rail. | Built (KAL-1001, `src/shell/view-card.ts`): the right strip's View button opens the same card (Fit, Pages, Columns, Scroll, then Paper, Thin PDF lines, Page grid, Dark pages, Hide marks). Full screen stays on the strip. |
| Page comment (KAL-1001) | Insert tools, before Image, and the Comments panel's +. Shift+N in both apps that have it. | Built. N works too. | Built. N places a Node. | No comments: a mark's Note does that job, listed under Annotations. |
| Library of saved marks (KAL-1001) | Left rail, after Layers | Built | Built, with no Project tab. Text highlights and links can't be saved. | Blocks and Typicals do that job |
| Fill in a PDF's form fields (KAL-1001) | On the page itself | Built | Built. Page thumbnails, share links and the phone app don't show what was typed yet. | None: a Plot page is not a PDF form |
| Template page: lined, grid, dots (KAL-1001) | A page's menu in the Pages panel: "Template page below" | Built | Built. The phone app shows the page without its lines. | None: a new Plot page is a sheet with its title block |
| Text alignment, across and up and down (KAL-1024) | One button with nine dots, in the bar over a picked Text box or Callout, while you type, and in the text tool's settings. It opens a card of nine spots. On a phone: two rows, Align and Vertical. | Built (`TextAlignGrid.jsx`, the source) | Built: Survey's own card | Built (`src/shell/text-align-card.ts`), and in the Properties panel |

### The sizes of the bars and rails

Owner, 2026-12-27 (KAL-1023): the bars and rails of a document are the same
size in all three apps, on a computer. Nobody types these numbers by hand.
`scripts/build-suite-tokens.mjs` in Survey turns this table into
`--kv-size-<name>` in `suite-tokens.css`, and Walkthru and Plot copy that
file. A new shared size is added here first.

| Name | What | Size |
| --- | --- | --- |
| `tab-strip` | The tab strip across the top, with a 1px line under it | 32px |
| `tab-text` | The words on a tab | 13px |
| `tool-bar` | The tool bar and each settings row under it, line included | 36px |
| `tool-bar-pad` | From the window's edge to the first button in the bar | 10px |
| `tool-button` | A button in the bar, square | 28px |
| `tool-icon` | Its icon | 16px |
| `tool-gap` | Between two buttons in the bar | 6px |
| `corner` | The corners of a bar or rail button | 6px |
| `rail` | The left and right rails, with the 1px line on the page's side | 48px |
| `rail-pad` | Round the rail's buttons | 8px |
| `rail-item` | A rail button's height. It is as wide as the pad leaves | 40px |
| `rail-gap` | Between two rail buttons | 4px |
| `rail-icon` | A rail button's icon | 18px |
| `rail-foot-button` | History, at the left rail's foot, with a `tool-icon` in it | 28px |
| `rail-foot-gap` | Over History, and between History and your picture | 10px |
| `rail-foot-pad` | Under your picture | 8px |
| `rail-picture` | Your picture | 24px |
| `rail-small` | The View and Full screen buttons at the right rail's foot | 24px |
| `rail-small-icon` | Their icon | 14px |

- No lines between groups in a rail, but the one over History.
- A panel that opens moves no icon in its rail. Your picture stays put too;
  only History goes to the panel's right end.
- Undo and Redo draw at 14px: their arrowheads are solid, so they look level
  with the 16px icons.

### The drawers

Owner, 2026-12-30 and 31 (KAL-1064), from his notes on a page with every drawer.
A tool's settings on a phone open in one drawer:

- **It takes the whole width of the screen** and stands on the bar below, its two
  top corners round (24px). This replaces the card that floated 8px in (KAL-969).
- **One height per drawer**, whatever tab or switch is pressed, and all of them
  near the same height. Nothing scrolls, nothing flickers. A change that can't
  keep the height is one smooth move.
- **The sample** is the mark itself on the drawer, with no white box and no plan
  behind it. Words say "Text". Every length, area and volume shows the same size.
  It fades out with the opacity.
- **Nothing jumps.** A new ending, line style, hatch or bump glides into the next
  one (Survey `src/utils/sampleMorph.js`). Tabs slide: the line under them and
  what they show (`src/mobile/tabSlide.js`).
- **The color row:** the presets, always the same and in the same places, then the
  last colors you picked yourself, on a sideways swipe. Every tool shares them.
  The custom color's button stays at the row's end. It always keeps its rainbow
  ring and its plus; a custom color fills its middle. The color picker takes over
  the drawer and Done goes back. Never a drawer on a drawer.
- **A color picker wherever a color is chosen** (his words: "anywhere where the
  user is allowed to select a color"): the rainbow button at the right end of the
  row, on a computer too. Survey `src/components/AnyColorSwatch.jsx`, Walkthru
  the same file, Plot `dotRowHtml` in `src/shell/note-dialog.ts`.
- **The rows:** slim fields, a slider of one even height, a chosen segment on a
  raised grey, never the accent. Ten line endings, once each, in two even rows.
  Curve sits in Style. Bump sits between Style and Hatch when the style is Cloud.
- **Pen and Highlighter** have two types, Basic and Pressure.
- **Lasso** kinds are Window, Crossing and Fence, with an i that says what each
  one does.
- **Counts:** each keeps its own color, size and number. The list of counts takes
  over the drawer. A row has a grip to move it, its name, then rename, duplicate
  and delete. There is no Edit button.
- **A signature** takes any color, and has a slider and a field for its width
  (drawn) or its size (typed).
- The title is the tool's name alone, with no close X.
- **Where:** Survey holds the source (`src/mobile/ToolDrawer.jsx`,
  `phoneDrawers.css`, `MobileToolSheetControls.jsx`); Walkthru carries them byte
  for byte. Plot has no phone app: its style row, line card and panel tabs follow
  the same rules on a computer.

### The bar over a picked mark

Its icons are 16px and its line samples 18px (18 and 20 under a finger), and
the bar is 36px tall.

### The Move and Rotate handles

Owner, 2026-12-30 (KAL-1063): "the move and rotate handles need to be next to
each other always". Under a finger a picked mark has a Move handle and a
Rotate handle. They are one pair: the same size, on one line, 40px from middle
to middle, below the mark. When a bar covers that spot, or it is off the
screen, both go to the next free spot together, never one alone. A mark that
can't turn (a line, a polygon, a Callout) has Move alone, in the middle. A
mouse drags the mark itself, so it sees Rotate alone. Plot has no Move handle.
Survey holds the source of the spots (`src/utils/moveGripRoom.js`); Walkthru
carries it byte for byte.

### Text alignment

- A Text box with no saved choice starts at the top left. A new
  Callout's words start in the middle. Walkthru's and Plot's older Callouts
  with no saved choice stay at the top, where they have always been drawn.
- Words at the top or the bottom keep 6 from the border, as at the sides. In a
  box too snug for that, the gap is even above and below.
- A box that fits its words has nowhere to move them, so the card dims the
  other two rows. A pick is one undo step and never changes the box's size.
- The screen, the typing box, the print and the exported PDF agree.

### Arrowheads

Owner, 2026-12-30 (KAL-1060): the head stays in proportion to the line as the
line is resized.

- A head takes its size from the line's thickness, and never takes more than
  3/8 of the line's length. A short arrow has a small head that grows as you
  pull the line out, then holds. Two heads leave a quarter of the line between
  them. It is the same for every kind of end.
- The length is the whole line, along its bends. A callout uses the leg its
  head sits on.
- There is no separate head size setting. Line thickness sets it.
- A picker's small sample shows the head at full size.
- The screen, the hover outline, the print and the exported PDF agree.
- The number is `HEAD_LENGTH_SHARE`: Survey `src/utils/lineRenderHelpers.js`
  (the source), Walkthru's copy of that file, Plot
  `src/document/drawing-geometry.ts`.

### A Callout's bend

KAL-1069, as Drawboard: a short leg leaves the middle of the side of the box
that faces the tip, straight out, then one straight line runs to the tip.

- The leg is 18pt, shorter when the tip is close in front of it. Beside a
  corner it stays long, so the line never runs along the box.
- The bend follows the box and the tip: as the box fits its words, moves or
  changes size, and as the tip moves.
- A bend a person drags somewhere else stays where they put it. So does the
  bend of every older Callout.
- The rule is one file, `calloutBend.js`: Survey holds the source
  (`src/utils/calloutBend.js`), Walkthru
  (`apps/web/src/vendor/survey-viewer/src/utils/`) and Plot
  (`src/vendor/survey-feel/`) carry it byte for byte.

### Hatches

Owner, 2026-12-30 (KAL-1064): a hatch must look made for its shape, "not just
like the shape I put over and it masked it out".

- Lines are laid out from the shape's own border: the gap at each edge is the
  gap between two lines, near 6pt. They turn with the shape, stop at its
  outline, and run into a cloud's bumps.
- The screen, the print and the exported PDF agree. The hatch icons are drawn
  by the same rule.
- The rule is one file, `hatchLines.js`: Survey holds the source
  (`src/utils/hatchLines.js`), Walkthru
  (`apps/web/src/vendor/survey-viewer/src/utils/`) carries it byte for byte.
- Plot's fills are CAD patterns. They hold to the page, as in AutoCAD, so two
  areas side by side line up. Its Fill type tiles are centred.

### Dotted lines

KAL-1076, from Isaiah's note on a dotted callout: a dotted line is round, close
dots right up to the arrowhead, on the screen, in print and in the PDF, in all
three apps. A PDF's own dash setting (`/BS /D`) still says 2 on, 4 off.

### Hold to shape

Draw with the Pen or Highlighter, keep holding for 450ms, and the sketch turns
into a clean shape (KAL-1062). Keep holding and drag to size and turn it.

- One reader for all three apps, from Survey: `src/utils/shapeReader.js` (what
  the sketch is), `holdToShape.js` (when the pen rests) and
  `heldShapeAdjust.js` (the drag after). Plain geometry, a few KB, works
  offline. Walkthru and Plot carry them byte for byte.
- It reads a line, an arrow, a box, an oval, a triangle, a diamond and figures
  of five and six sides, at any turn. What it can't read stays ink.
- A change to the reader keeps the scores in Survey's
  `tests/shapeReader.test.mjs`: real strokes by 160 people.

### Size sliders

Owner, 2026-12-30 (KAL-1064): the numbers under a slider stand at even gaps,
as in Drawboard, and the knob on a number gives that number. Survey's
`src/utils/annotationSize.js` holds the scale for every width and size slider;
Walkthru and Plot carry it byte for byte. The marks on any other slider are
even too. On a computer as on a phone (KAL-1076) the track is one even height,
with one round knob, and an opacity track fades from clear to the color.

### Icons come from one file

Survey's `scripts/build-suite-icons.mjs` draws every icon in `src/Icons.jsx`
into `src/utils/suiteIcons.js`, one export each (`iconPan`). Walkthru
(`apps/web/src/vendor/survey-look/`) and Plot (`src/vendor/survey-feel/`)
carry that file byte for byte and draw the icons they share from it. Never
type a shared icon's path into Walkthru or Plot. Change it in Survey, run the
script, copy the file.

### Pan and Select

The same two tools in every app: the closed hand is **Pan** (M), the round
arrow is **Rectangle Select** (V). Space held down pans from any tool, with
the open hand cursor, then the closed hand while it drags. Rectangle Select
has the plain arrow cursor over the page.

### Square and circle snap

Owner, 2026-12-30 (KAL-1061), after a recording of Drawboard: a shape should
help you make a perfect square or circle, but never force it.

- While you draw or resize a Rectangle, an Ellipse or a Cloud (a Survey Marker
  too), and its sides come close to equal, it settles on the longer side. A
  thin blue line from corner to corner shows while it is held. Pull on and it
  lets go.
- Close is 10 screen px with a mouse and 16 with a finger or a pen, and never
  more than a tenth of the longer side. Zoom in for finer control.
- A shape you left a little off square stays that way, and a side grabber pulls
  a square free at once.
- Alt draws freely, and the snapping switch (Shift+S) turns it off. Shift still
  holds a hard square.
- Lining up with another mark's edge wins. The free side then follows it.

The rule and its numbers live in one file, `squareSnap.js`: Survey holds the
source (`src/utils/squareSnap.js`), Walkthru
(`apps/web/src/vendor/survey-viewer/src/utils/`) and Plot
(`src/vendor/survey-feel/`) carry it byte for byte.

### The Share menu

One order in all three apps (KAL-1001), a thin line between the groups. An app
leaves out a row it has no use for, never moves one:

1. Invite people or copy link…
2. Send to Survey, Send to Walkthru, Send to Plot (never the app you are in)
3. Plot only: Issue Revision N…, the final PDF with its revision marked. Then
   Export PDF…, Print…, then the app's other files, in this order: PowerPoint,
   Excel, Visio and CAD (Plot only), Survey's survey report, then the lists
   (CSV, XFDF, ZIP)
4. Save to OneDrive…, Save to Google Drive…
5. Save a copy of this job (Plot, a .plt file), Save a copy of this document
   (Survey and Walkthru, a .kvjob file)

The word is "Export", never "Download". Row 5 says what the file is for (owner
2026-12-30, on "Download job file" and "Save backup": what are they for?). It is
one row, never two, and the file opens again in the app that saved it.

- **Row 1** says what it does (owner 2026-12-30, KAL-1071: he pressed "Share…"
  and looked for Google Drive there). It opens Document access: people by email
  with a role, then guest links with an end date and an optional password. In
  Plot a job is shared through its Project; New project… in that window shares
  one job on its own.
- **Send** opens one window: the file, what to send (this document or the whole
  project; Plot leaves it out, a job is always one document), its Project
  ("No project" first, then yours, then New project…), Cancel and Send. It says
  "Sending…" in the button and shows a failure in the window. A file sent with
  no project is its sender's alone. In Plot the window also has "No internet?
  Save a file" (a .kvjob), since Survey and Walkthru can't open a .plt.
- **Someone who can only view** (an invite as Viewer, or a public link) gets
  Export PDF… and Print…, and with an invite the other files too. Share, Send
  and the saved copy stay with the people who can edit.
- **Export PDF…** opens one window: which pages, and Annotated, Flattened or
  Original where the app has them. It ends with the toast "Exported <file>". A copy
  with marks on a PDF the person brought is `X-annotated.pdf` (Survey,
  Walkthru); one with no marks, and every Plot file, is `X.pdf`.
- **On Home and on a document's tab** a document's rows say the same: "Invite
  people or copy link…" and "Export PDF", which saves the PDF with its marks at
  once ("Export PDFs" for two or more). Walkthru's Home saves the plan file as
  it came, with no marks, so its row says "Export original". The short buttons
  on the Select bar and under a swipe say "Share". A Project's and a
  Template's row stay "Share".
- **The live Excel list** is one row, "Sync Excel workbook" (Walkthru, Plot),
  with the rows that save to a drive. With no workbook yet, it asks which one,
  or where to keep a new one. Survey's goes to Google too, so its row is "Sync
  Excel or Google Sheets…"; it opens Survey with the live sync panel up.
- **Share shows every file the app can make** (owner 2026-12-30: Survey's Excel
  export was not there). Excel is in all three. Visio and CAD are Plot's only:
  Walkthru and Survey mark up a PDF, they don't draw a plan. A row never hides
  because a mode is off. When Survey's file would be empty, the row stays,
  dimmed, and says why ("Add a survey item to export"). An empty list from
  Walkthru or Plot keeps its headings, to fill in. A list that follows a
  panel's own filters stays in that panel. With no account, Export PDF, Print
  and PowerPoint still work.

### The New / Import window

Owner, 2026-12-30 (KAL-1067): "optimize this for what theoretically is going to
be used the most". One small window, 400px wide on a computer, never the whole
screen on a phone:

- **New document** (Survey, Walkthru): the page size and a button that turns
  the page, then Blank, Notebook, Grid and Dots. One press makes the paper and
  opens it. **More** holds every other paper, the name and the number of pages.
  The size and turn picked last are kept on the device. Plot has one New
  document row: its pages are print sheets.
- **Import**: one row each for Choose a file, OneDrive / SharePoint and Google
  Drive. A file can be dropped anywhere on the window.
- **Another app is a row only when the account has work there**: a document,
  a walk, or a Plot job in a Project. Never a tab or a box that says there is
  nothing. Its files open as a list in the same window, with the transfer link
  under them.
- New project is on the Projects page, not here.
- **An app's list shows at once** (KAL-1082), as it was last time, and is read
  again behind it. It is read as the window opens, before the row is pressed.
  All Projects are one question to the database (`plot_list_jobs`,
  `suite_list_walks`, `suite_list_transfers`), never one for each Project.
- Survey holds the source: `src/home/newImport.js` and `newImport.css`.
  Walkthru (`apps/web/src/vendor/survey-home/`) and Plot
  (`src/vendor/survey-feel/home/`) carry them byte for byte.

### The file window

Owner, 2026-12-31 (KAL-1082): moving between places was "clunky", lists "load
fresh every single time", and "I want this stuff to be instant". Opening a file
from OneDrive, SharePoint or Google Drive is one window, 720px wide, the same in
all three apps:

- **Places** at the left, along the top on a phone: Recent, My OneDrive, Shared
  with me, SharePoint, Google Drive. A press changes the list alone. The rest of
  the window never blanks.
- **One box** over the list. Words search. A pasted link opens what it points to.
- **A list seen before shows at once** and is asked for again behind it. The
  other places load ahead, and so does a folder the mouse rests on. A first
  load shows grey rows.
- **Back** (Android's or the browser's) clears a search first, then goes one
  folder up, then shuts the window.
- What is kept on the device is names and places of files, for each account
  apart, never a token or what a file holds. Signing out empties it.
- A drive that isn't connected says so in its own place, with its button. The
  other drive still works.
- Google shows an app only the files it made or you picked, so that list ends
  with Browse Google Drive, which opens Google's own window.
- Survey holds the source: `src/home/fileBrowser.js`, `fileBrowser.css`,
  `keptLists.js` and `driveSource.js` (Survey and Walkthru; Plot reads OneDrive
  itself). Walkthru (`apps/web/src/vendor/survey-home/`) and Plot
  (`src/vendor/survey-feel/`) carry them byte for byte.

### The save windows

Owner, 2026-12-30 (KAL-1073): Save to OneDrive… and Save to Google Drive… open
one small window, 420px wide, the same in all three apps:

- The kind of file (PDF, PowerPoint…), the name with its ending beside it,
  the pages where the app has a choice, and the folder: OneDrive › Survey. Save
  works at once. Change opens the folders in the same window.
- The folder picked last is kept on the device. SharePoint shows for a work
  account only.
- Not connected: the button connects, and what was typed stays. A Microsoft or
  Google sign-in opens in its own tab, so the page and the window stay (KAL-1076).
  Only a browser that blocks the tab leaves the page. The Microsoft tab is
  `src/home/signInTab.js` and `public/sign-in-answer.js`: Survey holds the
  source, Plot carries them byte for byte.
- A problem, or a name that is taken, shows beside the buttons.
- The Pages row holds Export PDF's own choices, folded away. A file that always
  holds the same thing (Excel, Visio, CAD) says what goes in, with no Change.
- OneDrive asks about a taken name (Save a copy, Overwrite). Google Drive
  numbers it.
- Send to Survey, Walkthru and Plot is 420px wide too, with its problem beside
  the buttons and no empty gap.
- Survey holds the source: `src/home/saveToDrive.js` and `saveToDrive.css`.
  Walkthru (`apps/web/src/vendor/survey-home/`) and Plot
  (`src/vendor/survey-feel/`) carry them byte for byte.

### Recording sound

Owner, 2026-12-31 (KAL-1080, KAL-1081). One set of controls wherever an app
records sound: **Pause** (Resume while paused), then a red **End recording**.
"End" stops and keeps the take. The words are never "Stop" or "Stop & save".

- The clock stops during a pause, and the pause is left out of the file.
- On a phone's walk (Walkthru) Record is at the right of the bottom bar, and
  notes, media and the summary at the left. The first press starts. A press
  while it records unfolds two buttons over it, one after the other: Pause out
  of the bar, then a red End from behind Pause, 225ms in all. They are stacked
  and no wider than the Record pill, so End shows its short word (its name for
  a screen reader stays "End recording"). A tap outside or Back folds them away
  and leaves the take running.
- On a computer the two buttons stand in the open, one press away.
- Closing the window, the panel or the walk never throws a take away. Only a
  button that says Cancel does.
- Survey: `SurveyAudioRecorderBar` in `src/components/SurveyMediaCapture.jsx`.
  Walkthru: `recording-dock-control.tsx`, `recording-toggle-view.tsx`, and
  Survey's own file for New audio note. Plot records no sound.

### Dialogs

The cover behind a dialog is plain dark with no blur. The card has one line
round it, never a line and a ring.

### Settings

Owner, 2027-01-01 and 02 (KAL-1088): "I should be able to see all settings tabs
at once without scrolling", nobody should "click around aimlessly", and search
should take plain words. One window, the same in all three apps.

- **Twelve sections, in this order,** in four groups set apart by a gap. An app
  leaves out what it has no use for and never moves one.
  1. Account, Sign-in and security, Notifications, Plan and billing
  2. General, Annotations (Nodes in it: a Node is a kind of annotation), Photos
     and audio (not Plot)
  3. Connected services, Sync and storage, Company (always there when signed in)
  4. Privacy and data, Help and about (crash reports in it)
- **With no account:** Account (with Sign in), General, Annotations, Connected
  services, Privacy and data, Help and about.
- **Signing in and files are two things.** "Sign in with Google" and "Sign in with
  Microsoft" are in Sign-in and security, with Add and Remove. OneDrive and
  SharePoint, and Google Drive, are in Connected services, with Connect and
  Disconnect. A search for "link" finds both.
- **Sign-in and security** also holds the password, passkeys, two-step sign-in
  and Sign out everywhere else. Passkeys and two-step sign-in show their state
  here and change on `accounts.kalvoe.com/security`.
- **Connected services** also holds the files that save back to a drive (how
  often, or Off), live Excel and Google lists, and AI agents with access. Its icon
  is a plug.
- **Sync and storage:** the save status in words, and what this device keeps for
  no internet. There is no switch that stops all syncing: work on one device
  alone is lost with it.
- **Account choices** (which emails to get) are kept with the account, in
  `user_metadata`. Everything else is this device's own.
- **A computer and a tablet:** a dialog over Home or the open document, 960 by 680,
  with one fixed height: a 232px column, search on top, then the page's title, one
  plain line and cards of rows. **An upright phone:** the sections fill the screen
  and a press slides the page in. **A phone on its side:** three columns. Every
  section is in view with no scrolling at every size.
- **A row** has a name, then what it is set to or one plain line, then one
  control. Never a setting with no row, and never a row the search can't find:
  each row carries `data-setting` with its id from the list.
- **Search** reads names, other words for them and typing slips, and lands on the
  setting itself. It runs on the device. Every setting has its other words in the
  list; a new one brings its own. Things people look for that stand outside Settings
  (Dark pages, Share) are in the list too, with where they are.
- A Kal Voe account wears the Kal Voe logo, never an app's dot. A drive link the
  server holds is the one that counts: a browser sign-in that ran out never shows
  over it. The last way to sign in can't be removed, and the row says why.
- **Survey holds the source** in `src/home/`: `settingsSections.js` (sections,
  settings, their words), `settingsSearch.js`, `settingsWindow.js` and `.css` (the
  window and every row's look), `settingsSecurity.js`, `settingsConnected.js` and
  `settingsSync.js` (the words and the rules). Walkthru
  (`apps/web/src/vendor/survey-home/`) and Plot (`src/vendor/survey-feel/`) carry
  them byte for byte. A new setting goes in `settingsSections.js` first.

## One icon for one thing

Owner, 2026-11-23: one thing has one icon in all three apps, and two things
never share an icon. Change an icon in one app, change it in all three in the
same round. Survey's icon wins unless another app's is clearly better.

| Thing | Icon | Survey | Walkthru | Plot |
| --- | --- | --- | --- | --- |
| Annotations | A list led by a circle, a square and a triangle | `annotations` in `src/Icons.jsx` | `markups` in `floor-rail-icons.tsx` | `annotations` in `src/shell/icons.ts` |
| Summary | Three lines and a spark | none | `actions` in `global-workspace-rail.tsx` | none |
| Notes, media, sound and summary of a walk: the button that opens them | Lucide `gallery-vertical-end`: a stack | none | `workspace` in `global-workspace-rail.tsx` | none |
| Notes of a walk | Lucide `notebook-text` | none | `notes` in `global-workspace-rail.tsx` | none |
| Pinned tools | Lucide `pin` | Built | `PinIcon` in `pinned-tools-toggle.tsx` | none |
| Settings of a pinned tool | A box with a drawer at its foot and an arrow up | `openDrawer` in `src/Icons.jsx` | Survey's own | none |
| Line, Arrow, Polyline, Polygon, Rectangle, Circle, Cloud | Survey's own tool glyphs | Survey's own | `public/survey-icons/tools/` | `src/shell/icons.ts` |
| Share (with Export) | Lucide `share-2`: three dots joined by two lines | Built | Built | `share` in `src/shell/icons.ts` |
| Expand menu: open the picked thing's full panel on the right | A box with a column of three short lines on its right. The word is "Expand menu" | `expandMenu` in `src/Icons.jsx`, on the selection quick bar and the marker tap card | `ExpandMenuIcon` in `popup-header.tsx`, on the Node pop-up (opens the Node's side panel) | `expandMenu` in `src/shell/icons.ts`, at the end of the selection bar while the panel is shut. The strip's Properties button is `panelRight` |
| Toolbars | A window with its bar at the top | `ToolbarsGlyph` in `src/components/ToolbarsMenu.jsx` | Survey's own | `toolbars` in `src/shell/icons.ts` |
| The sections of Settings (KAL-1088) | Account a person, Sign-in and security a shield with a tick, Notifications a bell, Plan and billing a card, Photos and audio a camera, Connected services a plug, Sync and storage two arrows in a round, Company a building, Help and about a question mark | `account`, `shieldCheck`, `bell`, `creditCard`, `camera`, `plug`, `sync`, `company`, `help` in `src/Icons.jsx` | Survey's own | Survey's own |
| Kal Voe account | The Kal Voe logo, in the theme's ink | `logoKalVoe` in `src/utils/brandLogos.js` | Survey's own | Survey's own |
| Passkey | Lucide `key-round`: a key | `passkey` in `src/Icons.jsx` | Survey's own | `passkey` in `src/shell/suite-icons.ts` |
| Text alignment | Nine dots, with the spot in force in the accent (none when the picked marks differ) | `TextAlignGlyph` in `src/components/TextAlignGrid.jsx` | Survey's own | `src/shell/text-align-card.ts` |
| Arrange: what sits over what on the page | Two overlapping boxes, one brought to the front (Lucide `bring-to-front`). Never the Layers stack, which means Layers and Move to layer | `arrange` in `src/Icons.jsx`, on the mark menu | Survey's own | `bringFront` in `src/shell/menu-icons.ts` |
| Pages | An open book | `pages` in `src/Icons.jsx` | Survey's own | `pages` in `src/shell/icons.ts` |
| Get the desktop app | Lucide `monitor-down`: a screen with an arrow down | `monitorDown` in `src/Icons.jsx` | `monitorDown` in `home-icons.tsx` | `sMonitorDown` in `src/shell/icons.ts` |
| Move to project, Copy to project | Two sheets with an arrow into the front one. The back sheet is dashed for Move, solid for Copy: the one you copy stays | `moveTo`, `copyTo` in `src/Icons.jsx` | Survey's own | `sMoveTo`, `sCopyTo` in `src/shell/suite-icons.ts` |
| Save a copy of this document or job | A package | `package` in `src/Icons.jsx` | Survey's own | `package` in `src/shell/suite-icons.ts` |
| Opacity | A disc, half of it filled | Survey's own | Survey's own | Survey's own |
| Survey, Walkthru, Plot: wherever an app is named beside an icon (Send to…, New / Import, a project's files) | That app's own mark, as on its tab icon. Never a clipboard, footprints or a compass | `surveyApp`, `walkthruApp`, `plotApp` in `src/Icons.jsx` | `SurveyAppRowIcon` and the rest in `share-menu-icons.tsx`; `home-icons.tsx` | `surveyApp`, `walkthruApp` in `src/shell/suite-icons.ts` |
| OneDrive, Google Drive, Google Sheets, Excel, PowerPoint, Visio, Google, Microsoft | The maker's own logo | `oneDrive`, `googleDrive`, `excel` and the rest in `src/Icons.jsx` | `BrandLogo` | `SUITE_LOGOS` in `src/shell/suite-icons.ts` |
| A PDF, CAD or CSV file | Our own page with a band: PDF red, CAD indigo, CSV green | `filePdf`, `fileCsv` | `FilePdfRowIcon`, `CsvRowIcon` | `filePdf`, `fileCad`, `fileCsv` |

### Logos

Owner, 2026-12-30 (KAL-1072): "it needs to be the right icon for Survey, Plot,
same thing for Walkthru, in all three apps", and one icon for each kind of file.

- Every logo comes from one file, `src/utils/brandLogos.js`. Survey holds the
  source: `brand/logos/` has each maker's own file, with where it came from and
  its rules of use in the README there. `scripts/build-brand-logos.mjs` makes
  the file; Walkthru (`apps/web/src/vendor/survey-look/`) and Plot
  (`src/vendor/survey-feel/`) carry it byte for byte.
- Never redraw, recolour, crop or turn a maker's logo, and never type one in by
  hand. A new maker: get the file from the maker's own site first.
- Adobe's PDF mark and Autodesk's marks need a licence, so PDF and CAD wear our
  own page. Don't put theirs in.
- A logo is drawn 2px over the icons beside it (16 in a 14 slot) and takes the
  same room. It fades when its row is off.
- Two rows for one maker share its logo (Export Excel, Sync Excel workbook).

## Shared words

| Walkthru | Plot | Survey | Meaning |
| --- | --- | --- | --- |
| Company, My library, Company library | same | same | The account a team shares, and its shared list of Categories. |
| Template | Template | Template, Module | A reusable set of Categories. Module is Survey only. |
| Category, Category Type | same | same | A kind of thing (Camera), and an optional kind under it (PTZ). Walkthru's old "Node type" is Category. |
| Node | Block | Survey Marker | Anything dropped on the plan. Never "Pin" in Walkthru. Settings lists a Node under Annotations. |
| Default node | Block with no Category | none | Stays in its own app. Doesn't travel. |
| Tag | Tag | Tag | The device's name, such as C-1-01. |
| Annotation | Annotation | Annotation | Drawn marks that aren't devices. |
| Page | Page | Page | One page of a drawing. |
| Building, Wing, Floor, Location | same | same | Where a device is. |
| Media | Media | Media | Photo, Video, Audio recording, Transcript, Note. |
| | Schedule, Riser | Schedule, Riser (read only) | Made in Plot, read elsewhere. |

App-only words: Keynote, Typical, Layout (Plot). Module, Checklist Item,
Entity, Counter Pin, Labels, Paper (Survey). Each app's `CONTEXT.md` has its
full list and the old code names.

## One device, one shared id

A Node, Block or Survey Marker **with a Category** is a tracked device. It
carries a shared id, its Tag, and Building, Wing, Floor and Location from app
to app.

The shared id:
- is the item's own id the first time an app makes it a tracked device;
- never changes;
- is kept by every copy, duplicate and import, so one real camera never
  splits into two;
- is never written by an Excel import.

| | Shared id | Building, Wing, Floor, Location | Library link | State |
| --- | --- | --- | --- | --- |
| Walkthru | `nodes.suite_device_id`, set by a database trigger the first time a node has a Category | Building, Wing and Floor are set per page in `page_locations` and copied onto `nodes.building`, `nodes.wing`, `nodes.floor_label`. Location is per node: `nodes.location`. Apps can't write the copied ones. | Not yet (KAL-593) | Merged (PR 166, KAL-587). The Walkthru tables are also copied into Survey's database under the `walkthru` schema (KAL-579). Check which project the app points at before a database change. |
| Survey | `suiteId` on the marker record (live-editing doc and `annotation_data`). Old markers fall back to their own id. Code: `src/survey/suiteMarkerFields.js` | `building`, `wing`, `floor`, `location` on the marker | `libraryEntryId`, `libraryTypeEntryId`. Library table: `library_entries` | Merged (PR 1463, KAL-585, KAL-588). The library table goes live with Survey's next production deploy. |
| Plot | `Device.suiteId` in the `.plt` file | `Sheet.building`, `Sheet.buildingFloor` (already there), plus new `Sheet.wing` and `Device.wing` | `Category.libraryEntryId`, `Block.libraryEntryId` | Being built (KAL-589). Plot's parser drops fields it doesn't know, so it must learn these before any import writes them. |

## Hand-offs

- One shared database: Survey's Supabase Pro project. Survey is the sign-in
  server for the suite.
- Inside the shared database, a hand-off writes straight into the Project.
  The `.kvjob` file (`package.json`, `pages/*.pdf`, `media/*`,
  `library.json`) is for offline moves and for Plot until it joins.
- **Walkthru to Survey:** the user picks the Template and Module once. A
  linked Category in that Module gets the device as a Survey Marker (a dot
  where sales dropped it) with its checklist. A Category missing from the
  Module is listed under "Not in this Module" and counted, never dropped.
  Default nodes stay in the Walkthru tab of the Project.
- **Plot owns** each device's Tag and spot. Field changes come back to Plot as
  suggestions the designer accepts or rejects.
