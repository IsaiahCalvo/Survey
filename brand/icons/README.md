# Suite app icons: one source

The icons for Survey, Walkthru and Plot come from one file,
[`icons.mjs`](icons.mjs): the drawings, the tile, and every colour. Change it
there and run:

```
npm run brand:icons
```

That writes every copy (KAL-915). Commit what it changed, then merge.

## Where each copy goes, and when it changes

| Place | Comes from | Changes |
| --- | --- | --- |
| Hosted set, `public/kal-voe/brand/icons/<app>/` | written here | when Survey deploys: `https://kalvoe.com/kal-voe/brand/icons/<app>/` |
| Emails (Survey, Walkthru, Plot invites) | link the hosted `icon-192.png` | as soon as Survey deploys, even in old emails |
| Survey tabs, install icon, touch icon | `public/favicon.*`, `logo192/512`, `apple-touch-icon.png`, `maskable-512.png` | when Survey deploys |
| Kal Voe site app tiles | `public/kal-voe/static/<app>.svg` | when Survey deploys |
| Kal Voe share image | `public/kal-voe/static/og.png` (the three tiles drawn over their spots) | when Survey deploys; sites that already cached the preview keep the old one for a while |
| Survey's welcome page share image | `public/welcome/og.jpg`, swapped by hand on 2026-12-07 (a photo-style picture the script can't redraw) | redo by hand if the Survey mark changes |
| Walkthru and Plot tabs and install icons | each repo's `brand:sync` pulls the hosted set before its build | on that app's next deploy |
| Survey desktop app | `build/icon.png`, `build/icon.icns` | next desktop release |
| Survey iOS and Android (Capacitor) | `ios/…/AppIcon-512@2x.png`, splash, `android/…/mipmap-*`, splash | next store build |
| Survey and Walkthru Expo apps | `mobile-expo/assets/*`, Walkthru `apps/mobile/assets/*` (synced) | next store build |
| Teams tab | `teams-app/color.png`, `outline.png` | next Teams package upload |
| Mail sender avatar (BIMI, Apple Branded Mail) | `docs/brand/bimi-logo.svg`, `apple-branded-mail-1024.png` | when uploaded again by hand (`docs/brand/sender-identity.md`) |

Store apps, the desktop app and Teams carry their own copy inside the
package, so they can only change with a new build. Nothing here submits one.

## The files in each hosted set

`favicon.svg` (tab icon: light tile in a light browser, dark in a dark one),
`light.svg` and `dark.svg` (full tiles), `favicon.ico` and `favicon-16/32/48.png`,
`icon-64/192/512.png` and `-light` versions (rounded tile, see-through corners),
`apple-touch-icon.png` and `store-1024.png` (square, no see-through: the system
cuts the corners), `maskable-512.png` (Android install icon), and
`adaptive-foreground-1024.png` / `adaptive-monochrome-1024.png` (Android
launcher layers). `index.json` lists every file with its hash and the hash of
`icons.mjs` it was made from; `tests/brandIcons.test.mjs` fails if they drift.

Survey's light gold for the icon (`#c99a00`) is brighter than Survey's light
accent for words and buttons (`#8b6500`), which stays deeper so text reads.
