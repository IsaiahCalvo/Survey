# One mobile app — target spec

Canonical copy: Walkthru `audit/mobile` [`audit-notes/one-mobile-app.md`](https://github.com/IsaiahCalvo/Walkthu/blob/audit/mobile/audit-notes/one-mobile-app.md).

Pictures and the pass-3 profile live on Walkthru `qa-evidence`:
https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/

Field criterion: gloves, one hand, ladder, sun, offline. That spec is what Claude should converge **this** `/mobile` and Walkthru’s phone onto.

Short version for Survey:

- Pinch must match Walkthru ~40 FPS. Today 22–33 FPS with a 650–884 ms hitch. Frame time is React `setLiveZoom` / `setLiveGestureFrame`, not paint. See pass-3 `pinch-profile.json` and the pass-2 gesture video.
- Markup rail must be ≥44×44 (Walkthru already). Today Draw/Pan/Shapes are **28×28** on the left, out of right-thumb reach.
- Dark paper in the sun. Cream Documents / Welcome-back wash out.
- Keep the offline “keep working” + reconnect sync path. It already works.
- Owner (7 Dec, Walkthru PR 732): Settings from the avatar, as in Survey; 28 px + New in the header stays on that PR. Field size leftovers are Survey #2168 / Walkthru #823, not a restack of KAL-906.

Pass 4 (phone 390 + tablet 820, Walkthru `qa-evidence` `1e6bfde3`):

- **`/mobile` on 820×1180 is the desktop app** (`phoneMedia: false`). The phone product must stay the phone product on an iPad. [#2191](https://github.com/IsaiahCalvo/Survey/issues/2191). Spec: Documents tabs + Record + 44 px hits, not the sidebar table.
- **6× CPU pinch is 9.6 FPS / 683 ms hitch** vs Walkthru 60 FPS. Comment on [#2170](https://github.com/IsaiahCalvo/Survey/issues/2170).
- **PWA:** `manifest.json` exists, `index.html` never links it, `/sw.js` is HTML. [#2192](https://github.com/IsaiahCalvo/Survey/issues/2192).
- Palm rejection already works (80 px contact did not ink). Keep that; Walkthru is [#841](https://github.com/IsaiahCalvo/Walkthu/issues/841).
- Camera lives on Insert. Take / Retake / Insert is the field dialog to copy onto Walkthru.

Canonical spec with every row and picture: Walkthru `audit-notes/one-mobile-app.md`.
