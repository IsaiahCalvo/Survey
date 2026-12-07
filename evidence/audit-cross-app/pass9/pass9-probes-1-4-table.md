# Pass 9 probes 1–4 (17:34–17:41 UTC 2026-12-07)

Running HEADs unchanged: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f`.

| Probe | Result | Time | Issue |
| --- | --- | --- | --- |
| 1 Same PDF, three viewers | Survey opens `P15-once` in 1944 ms. Plot never shows that PDF (job `P14LiveWrite` in 2224 ms). Walkthru upload of it fails; seed PNG opens in 12070 ms. Survey 400% readable; 2063% white void. Walk thru caps 1400%. Memory Survey 155 / Plot 251 / Walk 62 MB. | paint 1944 / 2224 / 12070 ms; Walk upload fail 2521 ms | [#2174](https://github.com/IsaiahCalvo/Survey/issues/2174) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110) |
| 2 Pens / handles / zoom | Survey: P/H/E in shortcuts, Draw group unlabeled. Plot: CAD dock (Wall/Trim/…), HL not H, M=Move. Walkthru: Survey-like groups + Node. Same PDF not drawable in Plot/Walk. Ctrl-wheel zooms Survey+Plot; Walk +/− to 1400%. | Draw click ~350 ms; Plot job 2224 ms | [#2166](https://github.com/IsaiahCalvo/Survey/issues/2166) [#2269](https://github.com/IsaiahCalvo/Survey/issues/2269) [#2270](https://github.com/IsaiahCalvo/Survey/issues/2270) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110) |
| 3 Shared UI language | Shortcut letters differ (M Pan vs Move). Empty copy differs. Errors: upload fail / file-store / Preparing. No shared toast. | shortcut sheet instant; upload 2521 ms | [#2107](https://github.com/IsaiahCalvo/Survey/issues/2107) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110) |
| 4 App switcher / clicks | No three-app switcher. Survey menu: Open Walkthru (2 clicks), no Open Plot. Walkthru P12: Open in Survey / Open in Plot (3 from home). Plot: no Open Survey/Walkthru. Open Walkthru drops the project. | menu 300 ms; Walk P12 800 ms | [#2107](https://github.com/IsaiahCalvo/Survey/issues/2107) [#2202](https://github.com/IsaiahCalvo/Survey/issues/2202) [#2217](https://github.com/IsaiahCalvo/Survey/issues/2217) |
