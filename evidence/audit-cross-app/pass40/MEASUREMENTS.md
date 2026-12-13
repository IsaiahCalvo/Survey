# Pass 40 — keyboard-only and screen-reader

Local e2e only. Olive Owner. Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live branch not opened. Kong `:54421`. Throwaway **P40ZIG307e**. Production not written. Live Plot Sign in not opened.

## Keyboard journeys

| Step | Survey | Walkthu | Plot (`:5174`) |
| --- | --- | --- | --- |
| Sign in | **1064 ms**, Olive Owner | **365 ms** | no Sign in (not used) |
| Open project / walk | **21 s** of Tab; stayed on Documents | goto walk **2350 ms** (keys after load) | Tab hits **New Project** |
| Markup / pin | never reached the PDF viewer | **Node tool** focused; no key to drop a pin | — |
| Share | Documents **Share** → access dialog; trap **escaped=0** | **Share or export** menu; ArrowDown to Send to Plot/Survey | — |
| Sign out | still Olive; **Mine** filter on; 0 files | Welcome back | — |
| Escape | Share / Manage team / New issue close; focus returns to the opener | Share menu and account menu close | Create Project closes |
| Focus ring | 2 px outline on Share, Invite, account rows | 2 px on Node tool and menu rows | 2 px on New Project / Open… |

Welcome back trap **escaped=0** (12 Tabs wrap: password → Forgot → Sign in → Google → Terms → Privacy → SSO → Create → Continue without → Close → username → password). Manage team **0**. New issue **0**. Walkthu `/auth` is not a dialog (**escaped=7** onto Privacy/Terms). Plot Create Project **escaped=5** onto New Project / Open… behind the card.

## axe-core

| Screen | n | ids |
| --- | ---: | --- |
| Survey Welcome back | 3 | html-has-lang, landmark-unique, meta-viewport |
| Survey hub | 4 | + label-content-name-mismatch |
| Survey Files / viewer / Share / Manage team | 5 | + nested-interactive |
| Walkthu `/auth` | 1 | meta-viewport |
| Walkthu hub | 3 | landmark-one-main, meta-viewport, page-has-heading-one |
| Walkthu viewer / Share | 3 | label-content-name-mismatch, meta-viewport, region |
| Plot home | 1 | region |

Survey `<html>` has no `lang`. Viewport `maximum-scale=1.0, user-scalable=no`. Walkthu has `lang=en` and the same zoom lock. Plot has `lang=en` and `width=device-width, initial-scale=1` (zoom allowed).

Unlabeled icon buttons: Survey hub **3** (loading skeleton + `documents-desktop-new` / `documents-desktop-upload`). Sign-in, Files, viewer, Walkthu, Plot home **0**.

## 200% (CSS zoom)

Survey Projects at 200% still readable (New issue focused). Walkthu Documents clips Project / Size / Select. Plot home card is pushed off the bottom of the viewport.

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P40ZIG307e` projects **0**.
