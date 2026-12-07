# W2 probe 5 — camera / photo flow parity

Local only. 390×844. Survey Vite `:5199` + e2e Supabase. Walkthru Expo web throwaway `:8099` (never pushed). Made-up E2E drawing / Lobby door. **18277 ms**.

12 MP source: 4032×3024 noise JPEG (not a flat fill). q92 **10,253,780 B**. Do not commit the originals.

## Taps to add a photo

| App | Taps | Where it lands |
| --- | --- | --- |
| Survey `/mobile` | **Insert → Camera** (2). OS file picker (`capture=environment`, `prefersNativeCamera` true). | Page-center **stamp** with handles. Not on a punch item. |
| Walkthru | **Photo or video → Camera** (`Alert.alert`, invisible on Expo web) **→ Take photo**. Plus select a Node first to attach to an item. | `createMediaAsset({ nodeId: selectedNodeId })`. Walk-level if none selected. |

## Permission denied

| App | Path | Copy |
| --- | --- | --- |
| Survey phone (shipping) | Native file input. Cancel / OS deny yields no file, **no in-app message**. | none |
| Survey live dialog (forced here: coarse=false) | `NotAllowedError` | **Survey is not allowed to use the camera. Allow it in the browser, or choose a file.** Cancel / Choose file. |
| Walkthru | `CameraCapture` when `granted` is false | **Walkthru needs the camera to add photos and videos to nodes.** Allow camera / Close. |

## 12 MP size

| Path | Result |
| --- | --- |
| Source 4032×3024 q92 | 9.8 MiB |
| Walkthru analog JPEG 0.85, **no max edge** (`pickPhoto` `manipulateAsync`) | **7.82 MiB** (8,199,167 B) |
| Survey PIL analog max 1600, 700 KiB cap | 1600×1200 q72 **639 KiB** |
| Survey in-page `insertImageFile` caps (this run) | natural 4032×3024 → **1200×900** q0.72, **~483 KiB**, **246 ms** |
| Survey filechooser place | data URL ~483 KiB, stamp visible. After copy: **Live sync is offline**, not Saving… |

Walkthru Take photo (stub) **1571 ms**. No Saving / Uploading. Pending UI already [#873](https://github.com/IsaiahCalvo/Walkthu/issues/873). No-max-edge + thumbs already [#813](https://github.com/IsaiahCalvo/Walkthu/issues/813). Silent video [#791](https://github.com/IsaiahCalvo/Walkthu/issues/791). GPS stamp [#757](https://github.com/IsaiahCalvo/Walkthu/issues/757).
