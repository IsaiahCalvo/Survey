# Survey in the app stores

How Survey's phone and tablet app gets into Google Play and the App Store.
Section 1 holds for Walkthru too; the rest of Walkthru's steps are in its own
`docs/STORE-RELEASE.md`. Store rules last checked 2026-12-24.

The app is the Capacitor shell in `android/` and `ios/`. It bundles the same Vite
build as the web app (`dist/`), so a store build is "web build, `cap sync`, native
build". App id on both stores: `com.kalvoe.survey`. It can never change after the
first upload.

## 1. Accounts (owner only; one of each serves Survey and Walkthru)

| Step | Google Play | Apple |
|---|---|---|
| Who sells the app | Kal Voe LLC | Kal Voe LLC |
| D-U-N-S number (free, from Dun & Bradstreet) | needed for an organization account | needed for an organization membership |
| Developer account | play.google.com/console/signup, "organization", $25 once, ID check | developer.apple.com/programs/enroll, organization, $99 a year |
| App record | Play Console > Create app (app, free) | App Store Connect > New app, bundle id `com.kalvoe.survey` |

Without a D-U-N-S number there is a second way, with limits:

- **Apple, as a person:** same $99 a year. The store shows the owner's own name
  as the seller. It can be changed to the company later.
- **Google, as a person:** same $25. A new personal account must first run a
  closed test with 12 real testers for 14 days in a row. Made-up testers break
  Play's rules and risk a ban.

## 2. Build

Actions > **Store build** > Run workflow, on `main`
(`.github/workflows/store-build.yml`). It makes:

- `google-play-signed-…`: the bundle (`.aab`) to upload in the Play Console.
- the iPhone archive. Tick "Send the iPhone build" and it goes to App Store
  Connect, where TestFlight and the store page pick it up. The workflow
  publishes nothing: the last step is always a person's, in the store.

`scripts/check-store-build.mjs` stops a build with the wrong app id, an old
system target, a permission the app never uses, or pages loaded from elsewhere.

Keys go in the repo's Actions secrets, never in a file here (this repo is
public). With no keys the workflow still runs, as a check.

| Secret | What it is |
|---|---|
| `SURVEY_UPLOAD_KEYSTORE`, `SURVEY_UPLOAD_PASSWORD` | Google's upload key (`survey-upload.jks` as base64) and its password. The owner has both. |
| `APP_STORE_CONNECT_KEY`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID` | An App Store Connect API key with the Admin role. It lets the workflow make Apple's certificates by itself. |

`DEVELOPMENT_TEAM` in `ios/App/App.xcodeproj` is a free team's. Put the paid
team's id there and in `public/.well-known/apple-app-site-association` before
the first upload; the two must match, or links won't open the app.

- **Version.** `versionName` is `package.json` "version". `versionCode` (Android)
  and `CURRENT_PROJECT_VERSION` (iOS) are the number of commits on `main`, so every
  later build from main is higher. Both stores refuse an upload whose build number
  is not higher than the last one. `scripts/native-version.mjs` sets both; don't commit the files it changes.
- **Signing.** The Google key is the **upload key** (alias `upload`, SHA-256
  `37:E1:67:71:81:E4:58:2A:92:9B:2F:75:B5:96:68:A0:3E:AF:07:DB:BF:E8:35:3D:CE:33:5F:11:33:22:DC:1D`).
  Google holds the real app signing key, so a lost upload key can be reset
  through Play support. `android/app/build.gradle` signs when the four
  `SURVEY_UPLOAD_*` variables (or `android/keystore.properties`, git-ignored)
  are set.
- **App links.** The app opens links to `/`, `/mobile` and `/invite/...` on
  survey.kalvoe.com and surveytool.app, kalvoe.com's buttons among them.
  `public/.well-known/assetlinks.json` lists the certificates allowed to open
  them on Android; it holds the upload key today. After the Play
  app exists, add the **app signing key** SHA-256 from Play Console > Test and
  release > App integrity (the Play-installed app is signed with that one, not
  the upload key). Apple: `public/.well-known/apple-app-site-association`.
- **Phones without the app.** Once the app is in a store, put its store page in
  `public/phone-gate.js` (`appStore`, `googlePlay`; the same file goes into
  Walkthru and Plot). Then set `data-on="yes"` in `index.html`, on the owner's
  word, and that phone goes straight to its store (KAL-991).

## 3. Store listing

Text in the fastlane layout, for a person or an upload robot:
`fastlane/metadata/en-US/` (Apple) and `fastlane/metadata/android/en-US/`
(Google). `tests/storeRelease.test.mjs` holds the length limits.

Rules for the text: no prices, no plan names, neither store's page names the
other's phones, and no beta features (only what a stable build shows; flags with
`stage: 'beta'` never count).

Pictures are in the project's files under `store/survey/`:

| Picture | Google Play | Apple |
|---|---|---|
| Icon | 512x512 | in the build (`ios/App/App/Assets.xcassets`) |
| Feature graphic | 1024x500 | none |
| Phone shots | 1080x1920, 2 to 8 | iPhone 6.9", 1320x2868, and 6.3", 1206x2622 |
| Tablet shots | 7" 1200x1920, 10" 1600x2560 | iPad 13", 2064x2752 |

Play turns down a shot whose long side is more than twice the short side.

Category: Productivity. Website: https://kalvoe.com/survey. Support:
https://kalvoe.com/support. Privacy policy: https://kalvoe.com/privacy. Both
stores show a contact email to everyone; use a company address there.

## 4. Policy answers

**Payments, Android.** The app sells nothing and links to no checkout. Settings,
plan-limit messages and the Pro lock prompt hide every price, Upgrade button and
billing link when `isPurchaseUiHidden()` is true (`src/utils/accountPlatform.js`,
guarded by `tests/nativeStorePurchaseUi.test.mjs`). People buy on the web and
sign in to the app. Play: "Does the app offer in-app purchases?" No.

**Payments, iPhone** (KAL-1087, owner 2026-12-31). Settings > Subscription sells
Pro and the Suite at the price of our own site, two ways: on our website and with
Apple. Our button shows in the United States only, where guideline 3.1.1(a) allows
it. Apple's shows everywhere: 3.1.3(b) lets an app open for a plan bought on the
web only if the app sells the plan too. The rules it must keep:

- The two buttons are the same size, font and colour, one each, ours first. A
  court (9th Circuit, Dec 11, 2025) lets Apple refuse a button of ours that is
  bigger, bolder, more often or in a better place than its own. Two tests hold this.
- Outside the United States nothing says a plan can be bought elsewhere.
- Until the App Store has all four products, the page shows the plan by name.
- `APPLE_SITE_BUTTON=off` (a secret on the Supabase project) takes our button away
  in every app at once, should Apple's fee or the ruling change. Supreme Court
  hearing: Jan 11, 2027.

What to set up in App Store Connect, for each app (Survey here; Walkthru the same
under `com.kalvoe.walkthrough`):

1. Sign the Paid Apps agreement and join the Small Business Program (15%).
2. One subscription group, "Kal Voe plans". In it, the Suite at level 1 and Pro at
   level 2, so moving to the Suite counts as an upgrade:

   | Product id | Name | Price (US) |
   | --- | --- | --- |
   | `com.kalvoe.survey.pro.monthly` | Survey Pro, monthly | $12 |
   | `com.kalvoe.survey.pro.yearly` | Survey Pro, yearly | $120 |
   | `com.kalvoe.survey.suite.monthly` | Kal Voe Suite, monthly | $24 |
   | `com.kalvoe.survey.suite.yearly` | Kal Voe Suite, yearly | $240 |

   Apple lists whole dollars as well as .99 prices; pick the whole ones. Give each
   a free trial of one week for new subscribers.
3. App Information > App Store Server Notifications: version 2, both the
   production and the sandbox address
   `https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/apple-notices`. Press
   Request a test notification and look for "TEST" in the function's log.
4. Send the first products in with the app's first version. Apple reviews them
   together, and buys one in its sandbox: those count on the live server too
   (`APPLE_SANDBOX_PLANS=off` stops them once the app is out).
5. Still unproven until then: a purchase signed by the real App Store. The server
   checks Apple's signature against its root certificate
   (`supabase/functions/_shared/appleSigned.js`); buy each product once in
   TestFlight and see Pro turn on.

How it works: the phone buys (`ios/App/App/KalvoeStore.swift`), the page sends what
Apple signed to `apple-plan`, and Apple tells `apple-notices` of each renewal, end
and refund. Both record it in `suite_entitlements` with source `apple`, beside the
plans bought on our site.

**Sign-in.** Email and password, plus SSO. Google sign-in is hidden in both store
apps (`isGoogleSignInHidden`): on iOS it would need Sign in with Apple, and on
Android the OAuth round trip can't come back into the app yet (needs a Custom
Tab + app-link callback). SSO has the same Android gap; it is Enterprise-only.

**Account deletion** (both stores require it): Settings > General > Delete
account, type DELETE, confirm. Web link for Play's form:
https://survey.kalvoe.com/delete-account/ (built by `scripts/build-marketing.mjs`,
checked by `scripts/prod-smoke.mjs`). What it removes:
`supabase/functions/delete-account`.

**App access** (review login): reviewers need a working account with a sample
project. Make one on production and paste the email and password into Play
Console > App content > App access (Apple: App Review notes).

**Content rating (IARC questionnaire):** category "All other app types";
violence, fear, sexuality, language, drugs, crude humour, gambling: No. Users
interact or share content: Yes (share documents with people they invite; no chat,
no public posting). Shares location: No. Digital purchases: No. Expected:
Everyone / PEGI 3. Apple: 4+.

**Target audience:** 18 and over. Not designed for children. Ads: No.
Government, financial, health, news app: No.

**Data safety** (Play) / App Privacy (Apple):

- Collects required user data: Yes. Encrypted in transit: Yes. Users can ask for
  deletion: Yes (in app and the web link above). Shared with third parties: No
  (Supabase, Cloudflare, Vercel, the payment provider and the analytics host act for us,
  which Play does not count as sharing).

| Data type | Collected | Optional | Purpose |
|---|---|---|---|
| Personal info: email address | Yes | Required | Account management, app functionality |
| Personal info: name | Yes | Optional | Account management, app functionality |
| Personal info: user IDs | Yes | Required | Account management, app functionality |
| Financial info: purchase history (plan status) | Yes | Optional | App functionality |
| Photos and videos | Yes | Optional | App functionality (marker photos/videos) |
| Audio: voice or sound recordings | Yes | Optional | App functionality (voice notes) |
| Files and docs | Yes | Required | App functionality (PDFs, markups) |
| App activity: app interactions | Yes | Required | Analytics (no user id attached) |
| App info and performance: crash logs, diagnostics | Yes | Required | Analytics, app functionality |
| Device or other IDs (Play only: Google's on-device model library sends Google an id per install, with diagnostics) | Yes | Required | Analytics |
| Location, contacts, messages, health, browsing, ad IDs, card details | No | | |

Analytics and crash reports have no opt-out in the app, so they are "required".
Apple's list is also in `ios/App/App/PrivacyInfo.xcprivacy`; keep the two the same.
If a beta feature that sends data elsewhere (AI agent, sheet sync) graduates to
stable, update this table and the privacy policy first.

**Permissions:** CAMERA and RECORD_AUDIO are used only when someone adds a photo,
video or voice note to a marker, or talks to voice input. Google's on-device model
library adds ACCESS_NETWORK_STATE and its own BIND_SERVICE; neither asks the person
anything ([what it collects](https://developers.google.com/ml-kit/android-data-disclosure)). No location, no
contacts, no storage permission (files go through the system picker).

## 5. Tracks and release

1. **Internal testing** first (up to 100 testers by email, no review wait): upload
   the AAB, install from the opt-in link on a real phone, walk sign-in, open a
   drawing, mark up, survey, export, delete a test account.
2. **Production**: create a release from the same bundle, release notes from the
   changelog file, staged rollout 20% then 100%.
3. The first upload of a new app must go through the Play Console by hand. Later
   ones can go through the Play Developer API with the service account.

Every later release: bump `package.json` version if the change is user-facing,
build from a green `main` commit, write `changelogs/<versionCode>.txt`, upload,
roll out. The web app keeps shipping on its own; the store app only needs a new
build when native code, `capacitor.config.ts` or offline-bundled behaviour changes,
but ship one at least monthly so the bundled web code stays close to the site.

## 6. Still open

- The accounts and the D-U-N-S number (section 1).
- A reviewer's login on the live app, with a made-up sample project.
- A company email address for the store pages and the site.
- Play's app signing SHA-256 into `assetlinks.json` once the app exists.
- Google sign-in and SSO on Android (Custom Tab + app-link return).
- Apple's products and notices (section 4, once the developer account exists).
