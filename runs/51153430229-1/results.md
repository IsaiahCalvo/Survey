# iOS simulator run 51153430229-1

- Run: https://github.com/IsaiahCalvo/Survey/actions/runs/51153430229
- PR: #2719
- Commit: e6f39d1fb72309a3632b33931d0521f3c1c59c98
- Device: iPhone 16 / iOS 26.5 (asked for iPhone 16 / iOS latest)
- Maestro: 2.14.0
- Finished: 2026-12-22 20:16 UTC
- Step outcomes: boot=success devserver=success maestro_install=success ready=success expo_install=skipped baseline=success flows=failure expo=skipped
- Timings (s from start): start 0, boot-requested 12, devserver 223, booted 360, baseline 466, flows 979, end 979
- Video: [video.mp4](video.mp4) (1072 KB via ffmpeg, raw 15 MB)

## Flows

### phone-polish: exit 1

Skipped optional steps: none

```

Waiting for flows to complete...
WARNING: GL pipe is running in software mode (Renderer ID=0x1020400)
[Failed] phone-polish (5m 16s) (Element not found: Text matching regex: Try a sample drawing)

1/1 Flow Failed

```

## Screenshots

### base-01-safari-home.jpg

![base-01-safari-home.jpg](shots/base-01-safari-home.jpg)

### base-02-safari-document.jpg

![base-02-safari-document.jpg](shots/base-02-safari-document.jpg)

### phone-polish-polish-01-email.jpg

![phone-polish-polish-01-email.jpg](shots/phone-polish-polish-01-email.jpg)

### phone-polish-polish-02-password.jpg

![phone-polish-polish-02-password.jpg](shots/phone-polish-polish-02-password.jpg)

### phone-polish-step-015-tapOnElement-Try_a_sample_drawing.jpg

![phone-polish-step-015-tapOnElement-Try_a_sample_drawing.jpg](shots/phone-polish-step-015-tapOnElement-Try_a_sample_drawing.jpg)

## Step log

```
Xcode 26.6
Build version 17F113
Booting iPhone 16 on iOS 26.5 (29C65E19-15C6-4BBD-B13D-6A6D410F6FBD)
npm install exit 0
dev server: / -> 200, test pdf -> 200
maestro 2.14.0
booted
shot base-01-safari-home
shot base-02-safari-document
== flow phone-polish
flow phone-polish exit 1
```
