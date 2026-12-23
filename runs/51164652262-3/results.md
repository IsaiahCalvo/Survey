# iOS simulator run 51164652262-3

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/51164652262
- PR: #2719
- Commit: 38124fa97d7d5b3cb3ae01dd933d4ca468e61def
- Device: iPhone 16 / iOS 26.5 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2026-12-22 21:45 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=failure expo=skipped
- Timings (s from start): start 0, boot-requested 11, devserver 249, booted 369, baseline 495, flows 1364, end 1364
- Video: [video.mp4](video.mp4) (1657 KB via ffmpeg, raw 35 MB)

## Flows

### polish-drawing: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-drawing (1m 44s)

1/1 Flow Failed

```

### polish-form: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-form (1m 38s)

1/1 Flow Passed in 1m 39s

```

### polish-pages: exit 0

Skipped optional steps: Assertion is false: "never shown, a plain wait" is visible

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-pages (2m 41s)

1/1 Flow Passed in 2m 41s

```

### polish-stamp: exit 0

Skipped optional steps: none

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Passed] polish-stamp (1m 30s)

1/1 Flow Passed in 1m 30s

```

## Screenshots

### base-01-safari-home.jpg

![base-01-safari-home.jpg](shots/base-01-safari-home.jpg)

### base-02-safari-document.jpg

![base-02-safari-document.jpg](shots/base-02-safari-document.jpg)

### polish-drawing-step-003-openLink-_HOME_URL.jpg

![polish-drawing-step-003-openLink-_HOME_URL.jpg](shots/polish-drawing-step-003-openLink-_HOME_URL.jpg)

### polish-form-polish-01-email.jpg

![polish-form-polish-01-email.jpg](shots/polish-form-polish-01-email.jpg)

### polish-form-polish-02-password.jpg

![polish-form-polish-02-password.jpg](shots/polish-form-polish-02-password.jpg)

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
Xcode 26.6
Build version 17F113
Booting iPhone 16 on iOS 26.5 (A2E925B0-DD6F-4BF8-A7EC-5603844C633F)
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
flow polish-stamp exit 0
== flow polish-pages
flow polish-pages exit 0
```
