# iOS simulator run 53236988355-1

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/53236988355
- PR: #3021
- Commit: ee63504fda2f9abf02113f5a4d7475f90451c963
- Device: iPhone 16 / iOS 26.2 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2027-01-02 02:53 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=cancelled expo=skipped
- Timings (s from start): start 0, boot-requested 26, devserver 293, booted 354, baseline 481, end 736
- Video: [video.mp4](video.mp4) (519 KB via ffmpeg, raw 11 MB)

## Flows

### polish-form: exit did not run

Skipped optional steps: none

```

Waiting for flows to complete...
[Failed] polish-form (2m 30s) (Assertion is false: "Welcome back" is visible)

1/1 Flow Failed

```

## Screenshots

### base-01-safari-home.jpg

![base-01-safari-home.jpg](shots/base-01-safari-home.jpg)

### base-02-safari-document.jpg

![base-02-safari-document.jpg](shots/base-02-safari-document.jpg)

### polish-form-step-004-assertCondition-Welcome_back.jpg

![polish-form-step-004-assertCondition-Welcome_back.jpg](shots/polish-form-step-004-assertCondition-Welcome_back.jpg)

## Step log

```
Xcode 16.4
Build version 16F6
Booting iPhone 16 on iOS 26.2 (0B953864-ADCE-4709-B8D2-8BAE49C2C28C)
npm install exit 0
dev server: / -> 200, test pdf -> 200
maestro 2.14.0
booted
shot base-01-safari-home
shot base-02-safari-document
== flow polish-form
```
