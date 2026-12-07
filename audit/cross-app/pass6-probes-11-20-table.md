# Pass 6 probes 11–20 (14:04–17:04 UTC 2026-12-07)

Running HEADs unchanged: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f`.

| Probe | Result | Time | Issue |
| --- | --- | --- | --- |
| 11 | Survey Delete=archive (Undo, 30-day); forever then others drop on reload. Plot job creates but has no suite Delete. Walkthru create local-fail; seed not deleted. | archive 2028 ms; forever 5477 ms; Plot create 6254 ms; Walk create 4029 ms | [#2222](https://github.com/IsaiahCalvo/Survey/issues/2222) [#2247](https://github.com/IsaiahCalvo/Survey/issues/2247) |
| 12 | Viewer Duplicate/Move/Copy still on; Plot New Project; inside view-only; Walkthru tester gate | Vera 3793 ms; Plot home 4309 ms; Walk 5340 ms | [#2233](https://github.com/IsaiahCalvo/Survey/issues/2233) [#2201](https://github.com/IsaiahCalvo/Survey/issues/2201) |
| 13 | Cannot rename the same record from two apps. Survey file + Plot job within 5 s; live Walkthru stale; reload both names; no data loss | Survey 3774 ms; Plot 856 ms; gap 2918 ms | [#2213](https://github.com/IsaiahCalvo/Survey/issues/2213) |
| 14 | Sign out clears cookies; live Plot still local-writes; live Walkthru fails closed; Survey save after Plot sign-out blanks Files 0 | Survey out 3469 ms; Plot write 1579 ms; Survey write 2112 ms | [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180) [#2227](https://github.com/IsaiahCalvo/Survey/issues/2227) |
| 15 | Survey switch Olive→Vera 2290 ms. Live Plot still Olive email + P12. Live Walkthru still E2E Sample Walk. Reload Plot is Vera; Walkthru tester gate. No write. Olive restored. | Vera in 2290 ms; Plot reload ~8.7 s | [#2254](https://github.com/IsaiahCalvo/Survey/issues/2254) [#2180](https://github.com/IsaiahCalvo/Survey/issues/2180) |
| 16 | Survey Activity is Survey-only. Plot/Walkthru have no bell. Live others keep old name. Walkthru reload lists new filename. Restore ok. | rename 5341 ms; restore 5292 ms | [#2256](https://github.com/IsaiahCalvo/Survey/issues/2256) [#2213](https://github.com/IsaiahCalvo/Survey/issues/2213) [#2239](https://github.com/IsaiahCalvo/Survey/issues/2239) |
| 17 | Walkthru-only offline. New Walkthrough Failed to fetch; no queue. Reconnect toast stays. Survey/Plot never see it. | offline 2524 ms; reconnect 4003 ms; Survey reload 4285 ms | [#2208](https://github.com/IsaiahCalvo/Survey/issues/2208) |
| 18 | Projects=folder all three. Files vs Documents vs Survey documents. Plot job=Document vs Plot drawings. Issues only Survey; Nodes only Walkthru. | Survey 11062 ms; Plot 6162 ms; Walk 1922 ms | [#2212](https://github.com/IsaiahCalvo/Survey/issues/2212) |
| 19 | Annotated PDF keeps flattened marks (835 ms). ISS-1/tags/notes/photos stay in Survey. Send to Plot/Walkthru 503. Walkthru PDF upload and Plot Place Floor Plan fail local. | export 835 ms; Send Walkthru 7529 ms; Walk upload 5213 ms | [#2239](https://github.com/IsaiahCalvo/Survey/issues/2239) [#2186](https://github.com/IsaiahCalvo/Survey/issues/2186) |
| 20 | | | |
