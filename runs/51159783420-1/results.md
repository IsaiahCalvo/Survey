# iOS simulator run 51159783420-1

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/51159783420
- PR: #2719
- Commit: 040127dbbf961cfbe3814f63d70d015b220210a8
- Device: iPhone 16 / iOS 26.5 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2026-12-22 20:38 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=failure expo=skipped
- Timings (s from start): start 0, boot-requested 9, devserver 192, booted 304, baseline 412, flows 1084, end 1084
- Video: [video.mp4](video.mp4) (1253 KB via ffmpeg, raw 27 MB)

## Flows

### polish-drawing: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Failed] polish-drawing (1m 58s) (Element not found: Text matching regex: Sample floor plan.*)

1/1 Flow Failed

```

### polish-form: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-form (1m 25s)

1/1 Flow Passed in 1m 25s

```

### polish-pages: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-pages (1m 19s) (Assertion is false: "Insert" is visible)

1/1 Flow Failed

```

### polish-stamp: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-stamp (1m 56s) (Assertion is false: "Continue without an account|Try a sample drawing|Sample floor plan.*" is visible)

1/1 Flow Failed

```

## Screenshots

### base-01-safari-home.jpg

![base-01-safari-home.jpg](shots/base-01-safari-home.jpg)

### base-02-safari-document.jpg

![base-02-safari-document.jpg](shots/base-02-safari-document.jpg)

### polish-drawing-polish-03-open.jpg

![polish-drawing-polish-03-open.jpg](shots/polish-drawing-polish-03-open.jpg)

### polish-drawing-step-014-tapOnElement-Sample_floor_plan.jpg

![polish-drawing-step-014-tapOnElement-Sample_floor_plan.jpg](shots/polish-drawing-step-014-tapOnElement-Sample_floor_plan.jpg)

### polish-form-polish-01-email.jpg

![polish-form-polish-01-email.jpg](shots/polish-form-polish-01-email.jpg)

### polish-form-polish-02-password.jpg

![polish-form-polish-02-password.jpg](shots/polish-form-polish-02-password.jpg)

### polish-pages-step-004-assertCondition-Insert.jpg

![polish-pages-step-004-assertCondition-Insert.jpg](shots/polish-pages-step-004-assertCondition-Insert.jpg)

### polish-stamp-step-004-assertCondition-Continue_without_an_acco.jpg

![polish-stamp-step-004-assertCondition-Continue_without_an_acco.jpg](shots/polish-stamp-step-004-assertCondition-Continue_without_an_acco.jpg)

## Step log

```
Xcode 26.6
Build version 17F113
Booting iPhone 16 on iOS 26.5 (037C2F99-D6DF-43A7-B93D-C1B3DBDAB736)
npm install exit 0
dev server: / -> 200, test pdf -> 200
maestro 2.14.0
booted
shot base-01-safari-home
shot base-02-safari-document
== flow polish-form
flow polish-form exit 0
== flow polish-drawing
flow polish-drawing exit 1
== flow polish-stamp
flow polish-stamp exit 1
== flow polish-pages
flow polish-pages exit 1
```
