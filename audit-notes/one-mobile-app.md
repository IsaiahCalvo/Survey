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
