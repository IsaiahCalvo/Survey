# Production release process

Production releases are intentionally ordered:

1. GitHub CI tests the exact commit.
2. Pending Supabase database migrations are applied.
3. Every local Supabase Edge Function is deployed. This includes Stripe checkout,
   customer portal, and webhook code.
4. The release-integrity check confirms migration history, active functions,
   JWT settings, required Stripe secrets, CORS preflights, and Stripe webhook
   signature enforcement.
5. Only then does a project-scoped Vercel deploy hook build the tested `main`
   revision.
6. `surveytool.app/release.json` must report that exact Git commit before the
   workflow succeeds.

Vercel Git auto-deploy is disabled in `vercel.json`. Do not re-enable it: an
independent frontend deploy can put code into production before its required
database or functions. GitHub stores only the project deploy hook, not a broad
Vercel account token.

Run the same checks locally:

```bash
node scripts/release-integrity.mjs --static
supabase db push --linked --dry-run
node scripts/release-integrity.mjs --remote --project-ref cvamwtpsuvxvjdnotbeg
```

The `Deploy production` GitHub workflow runs automatically after CI succeeds on
`main`. It can also be started manually for recovery. A failed backend step
stops the workflow before Vercel is touched.

## Desktop and Android app files

Desktop installers, blockmaps and Android APKs are served from GitHub
Releases, not Supabase Storage (KAL-944; why and what it saves:
`docs/STORAGE-COSTS.md`).

1. Bump `version` in `package.json` and push the tag `vX.Y.Z` (or run the
   Release workflow on `main`). `.github/workflows/release.yml` builds on
   macOS and Windows, installs each app and starts it without and with the
   internet (`scripts/check-desktop-app.mjs`), then uploads the installers, blockmaps
   and feeds to the GitHub release `vX.Y.Z`. The release becomes "latest" only
   once it holds every file. The names never change (`Survey-mac-arm64.dmg`,
   `Survey-mac-x64.dmg`, `Survey-windows.exe`), so
   `releases/latest/download/<name>`, which `/desktop-app.html` links, always
   gives the newest one. The Mac apps carry no Apple developer signature: the
   first open needs System Settings > Privacy & Security > Open Anyway.
   To check what is out now, run "Published desktop app check": it downloads
   the public files and starts each one.
2. The same workflow then runs `scripts/publish-app-downloads.mjs`. It checks
   each installer's SHA-512 and size against electron-builder's feed, checks
   the GitHub release holds the file at that size, and only then writes
   `desktop/latest.yml` / `desktop/latest-mac.yml` into Supabase's
   `app-public` bucket with every file url pointing at the release. It
   refuses to replace a newer feed. Installed apps (0.1.48 and later) read
   that feed; nothing big is downloaded from Supabase.
3. Android: `.github/workflows/mobile-app-builds.yml` uploads
   `survey-stable.apk` / `survey-nightly.apk` to the rolling releases
   `app-stable` / `app-nightly` after each production or Nightly deploy.
   Download links: `https://github.com/IsaiahCalvo/Survey/releases/download/app-stable/survey-stable.apk`
   and the same with `nightly`.
4. Old installers stay on GitHub (free). Supabase copies left from before
   KAL-944 are removed with Actions > "Prune old installers", which never
   deletes a file a live feed names.

The repo must stay public for these downloads to work without a sign-in; see
`docs/STORAGE-COSTS.md` before changing its visibility.
