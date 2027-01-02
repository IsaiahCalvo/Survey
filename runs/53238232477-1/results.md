# iOS simulator run 53238232477-1

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/53238232477
- PR: #3021
- Commit: 637603b90192c8aef204badce68e6a340f95aa10
- Device: iPhone 16 / iOS 26.2 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2027-01-02 03:22 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=failure expo=skipped
- Timings (s from start): start 0, boot-requested 64, devserver 380, booted 437, baseline 580, flows 1584, end 1585
- Video: [video.mp4](video.mp4) (1697 KB via ffmpeg, raw 20 MB)

## Flows

### polish-drawing: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
[Passed] polish-drawing (2m 7s)

1/1 Flow Passed in 2m 8s

```

### polish-form: exit 0

Skipped optional steps: Assertion is false: "never shown, a plain wait" is visible; Assertion is false: "never shown, a plain wait" is visible; Assertion is false: "never shown, a plain wait" is visible

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-form (2m 50s)

1/1 Flow Passed in 2m 51s

```

### polish-pages: exit 0

Skipped optional steps: Assertion is false: "never shown, a plain wait" is visible

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-pages (2m 17s)

1/1 Flow Passed in 2m 17s

```

### polish-stamp: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-stamp (2m 57s) (Assertion is false: "Insert" is visible)

1/1 Flow Failed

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

### polish-form-polish-01-email.jpg

![polish-form-polish-01-email.jpg](shots/polish-form-polish-01-email.jpg)

### polish-form-polish-02-password.jpg

![polish-form-polish-02-password.jpg](shots/polish-form-polish-02-password.jpg)

### polish-form-polish-02b-next-arrow.jpg

![polish-form-polish-02b-next-arrow.jpg](shots/polish-form-polish-02b-next-arrow.jpg)

### polish-form-step-011-assertCondition-never_shown__a_plain_wai.jpg

![polish-form-step-011-assertCondition-never_shown__a_plain_wai.jpg](shots/polish-form-step-011-assertCondition-never_shown__a_plain_wai.jpg)

### polish-form-step-013-assertCondition-never_shown__a_plain_wai.jpg

![polish-form-step-013-assertCondition-never_shown__a_plain_wai.jpg](shots/polish-form-step-013-assertCondition-never_shown__a_plain_wai.jpg)

### polish-form-step-015-assertCondition-never_shown__a_plain_wai.jpg

![polish-form-step-015-assertCondition-never_shown__a_plain_wai.jpg](shots/polish-form-step-015-assertCondition-never_shown__a_plain_wai.jpg)

### polish-pages-polish-09-flicked.jpg

![polish-pages-polish-09-flicked.jpg](shots/polish-pages-polish-09-flicked.jpg)

### polish-pages-polish-10-keyboard-up.jpg

![polish-pages-polish-10-keyboard-up.jpg](shots/polish-pages-polish-10-keyboard-up.jpg)

### polish-pages-polish-11-typed.jpg

![polish-pages-polish-11-typed.jpg](shots/polish-pages-polish-11-typed.jpg)

### polish-pages-polish-12-keyboard-down.jpg

![polish-pages-polish-12-keyboard-down.jpg](shots/polish-pages-polish-12-keyboard-down.jpg)

### polish-pages-step-015-assertCondition-never_shown__a_plain_wai.jpg

![polish-pages-step-015-assertCondition-never_shown__a_plain_wai.jpg](shots/polish-pages-step-015-assertCondition-never_shown__a_plain_wai.jpg)

### polish-stamp-step-007-assertCondition-Insert.jpg

![polish-stamp-step-007-assertCondition-Insert.jpg](shots/polish-stamp-step-007-assertCondition-Insert.jpg)

## Step log

```
Xcode 16.4
Build version 16F6
Booting iPhone 16 on iOS 26.2 (F56F81A1-B1AD-43F6-B4A6-B583E9635C30)
npm install exit 0
dev server: / -> 200, test pdf -> 200
maestro 2.14.0
booted
shot base-01-safari-home
shot base-02-safari-document
== flow polish-form
flow polish-form exit 0
== flow polish-drawing
flow polish-drawing exit 0
== flow polish-stamp
flow polish-stamp exit 1
== flow polish-pages
flow polish-pages exit 0
```
