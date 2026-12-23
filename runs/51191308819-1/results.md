# iOS simulator run 51191308819-1

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/51191308819
- PR: #2719
- Commit: 38afb59d842ec19c38882ab3c92591ef9d0254b6
- Device: iPhone 16 / iOS 26.2 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2026-12-22 23:21 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=failure expo=skipped
- Timings (s from start): start 0, boot-requested 91, devserver 320, booted 368, baseline 493, flows 997, end 997
- Video: [video.mp4](video.mp4) (1056 KB via ffmpeg, raw 11 MB)

## Flows

### polish-drawing: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
[Passed] polish-drawing (1m 18s)

1/1 Flow Passed in 1m 18s

```

### polish-form: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-form (1m 43s) (Assertion is false: "Welcome back" is visible)

1/1 Flow Failed

```

### polish-pages: exit 0

Skipped optional steps: Assertion is false: "never shown, a plain wait" is visible

```

Waiting for flows to complete...
[Passed] polish-pages (1m 26s)

1/1 Flow Passed in 1m 26s

```

### polish-stamp: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
[Passed] polish-stamp (38s)

1/1 Flow Passed in 38s

```

## Screenshots

### base-01-safari-home.jpg

![base-01-safari-home.jpg](shots/base-01-safari-home.jpg)

### base-02-safari-document.jpg

![base-02-safari-document.jpg](shots/base-02-safari-document.jpg)

### polish-drawing-polish-03-open.jpg

![polish-drawing-polish-03-open.jpg](shots/polish-drawing-polish-03-open.jpg)

### polish-drawing-polish-04-open-again.jpg

![polish-drawing-polish-04-open-again.jpg](shots/polish-drawing-polish-04-open-again.jpg)

### polish-drawing-polish-05-open-with-select.jpg

![polish-drawing-polish-05-open-with-select.jpg](shots/polish-drawing-polish-05-open-with-select.jpg)

### polish-drawing-polish-06-line.jpg

![polish-drawing-polish-06-line.jpg](shots/polish-drawing-polish-06-line.jpg)

### polish-drawing-polish-07-erased.jpg

![polish-drawing-polish-07-erased.jpg](shots/polish-drawing-polish-07-erased.jpg)

### polish-form-step-004-assertCondition-Welcome_back.jpg

![polish-form-step-004-assertCondition-Welcome_back.jpg](shots/polish-form-step-004-assertCondition-Welcome_back.jpg)

### polish-pages-polish-09-flicked.jpg

![polish-pages-polish-09-flicked.jpg](shots/polish-pages-polish-09-flicked.jpg)

### polish-pages-polish-10-keyboard-up.jpg

![polish-pages-polish-10-keyboard-up.jpg](shots/polish-pages-polish-10-keyboard-up.jpg)

### polish-pages-polish-11-typed.jpg

![polish-pages-polish-11-typed.jpg](shots/polish-pages-polish-11-typed.jpg)

### polish-pages-polish-12-keyboard-down.jpg

![polish-pages-polish-12-keyboard-down.jpg](shots/polish-pages-polish-12-keyboard-down.jpg)

### polish-pages-step-018-assertCondition-never_shown__a_plain_wai.jpg

![polish-pages-step-018-assertCondition-never_shown__a_plain_wai.jpg](shots/polish-pages-step-018-assertCondition-never_shown__a_plain_wai.jpg)

### polish-stamp-polish-08-stamp-card.jpg

![polish-stamp-polish-08-stamp-card.jpg](shots/polish-stamp-polish-08-stamp-card.jpg)

## Step log

```
Xcode 16.4
Build version 16F6
Booting iPhone 16 on iOS 26.2 (5C2B575E-047C-4947-A397-5AEE213FC24B)
npm install exit 0
dev server: / -> 200, test pdf -> 200
maestro 2.14.0
booted
shot base-01-safari-home
shot base-02-safari-document
== flow polish-drawing
flow polish-drawing exit 0
== flow polish-form
flow polish-form exit 1
== flow polish-stamp
flow polish-stamp exit 0
== flow polish-pages
flow polish-pages exit 0
```
