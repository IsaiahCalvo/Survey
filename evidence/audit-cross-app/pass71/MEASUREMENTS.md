# Pass 71 — links, Back/Forward, refresh mid-task

Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Kong `:54421`. Throwaway **P71ZIG307e**. Production not written. Live Plot Sign in not opened. P12Pass12Job listed on Plot landing and never opened.

## Address bar vs copied link

| Place | Survey after click or consume | Walkthu | Plot |
| --- | --- | --- | --- |
| Project / job | `/` | `/` (Documents) | `/` |
| Document / walk / sheet | `/` (query stripped) | `/walkthroughs/<id>` stays | `/` with sheet B1 open |
| Issue / pin | `/` | n/a | n/a |
| Zoom | `/` (96% in chrome only) | `/walkthroughs/<id>` (70%) | `/` (20%) |
| Teammate paste of the live bar | Eddie on `/` → Home | same `/walkthroughs/<id>` opens the walk | `/` → landing card |
| Constructed `?project=&doc=` | Olive and Eddie open the sheet, then strip to `/` | n/a | n/a |

Survey `withoutItemLink` + `history.replaceState` is the closed [#2035](https://github.com/IsaiahCalvo/Survey/issues/2035) behavior (“reload stays put”). Click-nav never writes a shareable URL in the first place, so a copied bar is Home.

## Signed out, then sign in

| Link | Signed-out | After Olive signs in |
| --- | --- | --- |
| Survey `/?project=&doc=` | Query kept. Welcome back over Documents | Sheet opens (6 canvases). Query stripped to `/` |
| Walkthu `/walkthroughs/<id>` | `/auth?next=%2Fwalkthroughs%2F<id>` | Path kept; walk opens |
| Plot | No Kal Voe sign-in on local Vite | n/a |

Survey deep-link sign-in lands on the sheet, not Home. Walkthu `next=` is the control.

## Back

| Start | Back | Result |
| --- | --- | --- |
| Survey New issue dialog | 1× | **about:blank** — left Survey |
| Survey open sheet (`/` after consume) | 1× | **dark blank** at `/`, chrome gone, canvas 0 |
| Walkthu open walk | 1× | Documents list. Walk tab stays. URL `/` |
| Plot open job + sheet B1 | 1× | **about:blank** — left Plot |

Walkthu is the only app that stays in the product.

## Refresh (F5)

| Mid-task | Leave warning | After F5 |
| --- | --- | --- |
| Survey unsaved rectangle (dirty tab dot) | none (`beforeunload` defaultPrevented false) | URL `/`. After wait, last sheet restores (6 canvases). Extra red boxes from this session still on the page |
| Survey issue title typed, not saved | none | SQL still original title. Lands on a **different** live project (`P71ZIG307e gone`) |
| Walkthu open walk | none | Path kept. “Opening P71ZIG307e walk…” |
| Plot open job | not measured (Back had already left) | — |

## Two tabs

Same Survey sheet, both address bars `/`. Tab B reload opens the last sheet from session, not from the URL. Unsaved selection UI does not appear on B.

## Bad / old links

| Link | Survey | Walkthu (signed in) |
| --- | --- | --- |
| Deleted project UUID | Opens another live project (`P71ZIG307e proj`). No error. Sister of [#2194](https://github.com/IsaiahCalvo/Survey/issues/2194) (archived → Sample) | n/a |
| `?project=not-a-uuid` | Query stays. Hub shows a live project. No error | `/walkthroughs/not-a-uuid` → **Walkthrough not found** |
| Missing UUID | Query stripped. Hub | **Walkthrough not found**. Go to Home |
| Vera, not a member | Opens **P13 Audit 240566** (a project she can access). No “no access” | n/a |

## Hops

Survey **Open walk** still points at the production ref and was aborted. Direct local `/survey-projects/<pid>/walks/<wid>` from a Survey-only session goes to Walkthu `/auth?next=` with that path kept.

## Plot URL

Created throwaway **P71ZIG307eJob** / **P71ZIG307ePlot**. Address stays `/` on the empty job and on sheet B1. Copied link is the landing card. Back leaves Plot. Did not click P12Pass12Job. Did not click Sign in.
