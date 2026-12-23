# Storage costs: what lives where (KAL-944)

Goal: Survey's Supabase project fits the free plan, which has 1 GB of file
storage and 5 GB of downloads (egress) a month. Measured on 2026-12-16, two
buckets that hold no customer files used 5.1 GB:

| Bucket | Size | What it held | Now |
| --- | --- | --- | --- |
| `app-public` | 2.8 GB | Desktop installers for 0.1.48 and 0.1.49 (about 450 MB each, plus blockmaps), two Android APKs (32 MB each), the two update feeds, `status.json` | Installers, blockmaps and APKs are served from GitHub Releases. Only the feeds and `status.json` (a few KB) stay. |
| `storage-backup` | 2.3 GB | A weekly copy of every bucket, `app-public` included, kept inside Supabase | The weekly backup goes to the private Cloudflare R2 bucket `suite-backups` instead. Emptied 2026-12-23. |

Every desktop download or update used to pull about 450 to 530 MB out of
Supabase, so about ten updates a month used up the whole free egress. Those
downloads now come from GitHub and cost nothing.

## Desktop and Android files: GitHub Releases

The repo is public, so GitHub Releases are free to store and download, with
up to 2 GB a file.

- Desktop: release `vX.Y.Z` (`.github/workflows/release.yml`). electron-builder
  uploads the installers, blockmaps and its own feeds there, as it already
  did. Then `scripts/publish-app-downloads.mjs` checks each file's checksum,
  checks the release holds it, and writes only `desktop/latest.yml` and
  `desktop/latest-mac.yml` into `app-public`, with every file url the
  absolute GitHub download url.
- Installed apps 0.1.48 and later read the feed in `app-public`: their
  `app-update.yml` names it, so it has to stay there. electron-updater's generic
  provider resolves a feed url with `new URL(url, feedBase)`
  (electron-updater 6.8.11, `out/util.js:19`, `newUrlFromBase`, called from
  `out/providers/Provider.js:131`, `resolveFiles`), so an absolute url is used
  as is. Blockmaps are found by adding `.blockmap` to that url and, for the
  installed version, by swapping the version inside it (`Provider.js:22`,
  `getBlockMapFiles`); release tags carry the version, so differential
  updates keep working. Apps up to 0.1.47 read GitHub directly, as before.
- Android: the rolling releases `app-stable` and `app-nightly`
  (`.github/workflows/mobile-app-builds.yml`). Nothing is copied to Supabase
  any more; the publish script does nothing for those tags.
- The website's download buttons (`docs/index.html`) already used GitHub.
- `scripts/lib/public-distribution.mjs` now refuses any path in `app-public`
  but the two feeds and `status.json`, so an installer cannot go back there by
  mistake.

**The repo must stay public, or the files must move to a public repo of their
own.** A private repo's release files need a GitHub sign-in, so downloads and
in-app updates would break. If the source repo goes private, make a public
releases-only repo, publish there, and set `SURVEY_RELEASES_REPO` (owner/repo)
for the release workflow and the scripts. See `docs/PRIVATE-REPO-ROLLOUT.md`.

## Storage backup: Cloudflare R2, incremental

`.github/workflows/storage-backup.yml` runs `scripts/storage-backup.mjs` once
a week (while the repo variable `STORAGE_BACKUP_ENABLED` is `true`).

- It lists every bucket with the service role (size and eTag come with the
  list) and skips `app-public` and the old `storage-backup` bucket.
- A manifest in R2 (`survey/storage/manifest.json`) records each copy's size
  and eTag. Only new or changed files are downloaded from Supabase, so a
  quiet week costs almost no egress. The first run downloads every customer
  file once.
- Copies sit at `survey/storage/objects/<bucket>/<path>` in the bucket named
  by the repo variable `R2_BACKUP_BUCKET` (default `suite-backups`), never the
  PDF mirror's bucket.
- A file removed from its bucket stays 30 days, marked removed, then is
  deleted from R2. Restore: `node scripts/storage-backup.mjs --restore
  <bucket>/<folder or file>` (docs/ROLLBACK.md).
- Every R2 operation is reserved first with `public.r2_reserve`, like the PDF
  mirror (`docs/PDF-R2.md`). The backup's bytes are one row of the same ledger
  (`pdf_r2_copies`, path `_storage-backup`), so the mirror and the backup
  together stay inside Survey's share of R2's free tier (5 GB stored). Past
  it, the run stops and raises the alert issue. On the free plan Supabase
  holds at most 1 GB of files, so the backup stays well under the share.
- The jobs hold no R2 key. They go through the backup Worker (below). If the
  repo variable `BACKUP_WORKER_URL` is missing, the run fails and says so. It
  never falls back to writing into Supabase.
- The weekly "Backup restore drill" also checks that the R2 backup ran in the
  last 8 days and that sampled files are there (`--check`).

## The backup Worker

`cloudflare/survey-backup/worker.mjs` is a small free Cloudflare Worker with
the bucket `suite-backups` bound to it. It is the only way in for the backup
jobs, so there is no R2 key to make, paste or leak.

- A job sends the short-lived identity token GitHub signs for each run. The
  Worker checks the signature, issuer, audience, expiry, repository, owner,
  branch (`main`), event (a schedule or a run started by hand, never a pull
  request) and workflow file. Anything else gets a 401.
- `database-backup.yml` and `storage-backup.yml` may write. `backup-drill.yml`
  may only read. Keys outside `survey/` are refused.
- Renaming one of those workflow files, or the default branch, means changing
  the Worker too.
- Publish it from its folder with `npx wrangler deploy`, signed in to
  Cloudflare, then set the repo variable `BACKUP_WORKER_URL` to the address
  that prints. Take it down with `npx wrangler delete`; the bucket stays.
- Tests: `tests/backupWorker.test.mjs`.

## One-off steps

Do them in this order. None of them is done by the code change itself.
Steps 4 and 5 were done on 2026-12-23: the Worker is published, both backups
ran, the drill restored our own copy (36,366 of 36,366 rows), and then the
1,547 old copies were deleted.

1. **Point the live feeds at GitHub.** Dry run first, then apply:

   ```bash
   npm ci
   node scripts/move-installers-to-github.mjs                 # checks only
   node scripts/move-installers-to-github.mjs --verify-bytes  # optional: hash the GitHub files (free)
   GH_TOKEN=... SUPABASE_ACCESS_TOKEN=... node scripts/move-installers-to-github.mjs --apply
   ```

   On 2026-12-16 release `v0.1.49` already held every installer and blockmap
   and `app-stable` / `app-nightly` held both APKs, so `--apply` copies
   nothing and only rewrites the two feeds. It stops, and changes nothing, if
   a GitHub file's checksum differs from the feed's. It never deletes.
2. **Check an installed app still updates**: read the two feeds at their
   public urls and open each file url in them; when the next release is out,
   check an installed 0.1.48 or 0.1.49 app updates to it. Check the site's
   download buttons too.
3. **Delete the old Supabase copies.** Actions > "Prune old installers": run
   with `dry_run` on, read the list, then run with it off. Tick
   `remove_android` to drop the two APKs too (only deleted when GitHub has
   them). It never deletes the feeds, `status.json`, or anything a feed still
   names. Frees about 2.8 GB.
4. **Set up the R2 backup.** The private R2 bucket `suite-backups` exists.
   Publish the backup Worker (above) and set the repo variable
   `BACKUP_WORKER_URL`. Run "Storage backup" by hand once and check it passes.
5. **Empty the old `storage-backup` bucket** once the R2 backup has run and
   the drill's check passes: Supabase dashboard > Storage > `storage-backup` >
   select all > delete (or delete the bucket). Frees about 2.3 GB. The bucket
   and its `storage_backup_inventory` function can stay; nothing uses them.
6. **Before moving to the free plan:** check Storage usage is under 1 GB, run
   "Database backup" by hand once and check it passes (the free plan keeps no
   daily database backups), then set the repo variable `SUPABASE_DAILY_BACKUPS`
   to `false`: the weekly drill then stops looking for Supabase's. The
   log line of each run says how much it pulled out of Supabase: three nights a
   week at 80 MB is about 1 GB of the free 5 GB a month.

   Two of Free's counts run over the billing month (the 26th to the 26th):
   traffic out adds up, and stored files are averaged, so old copies still
   count until the month ends. On 2026-12-23 that month stood at 5.54 GB out
   and 3.85 GB stored. Switch at the end of a billing month.

## Staying inside Free's 5 GB a month

Past 5 GB out, Supabase refuses every call from all three apps until the next
billing month. It did so on 2026-09-25. 5 GB is about 165 MB a day.

- After KAL-982 and KAL-985 the first 15 hours of 2026-12-23 took about 23 MB,
  the one-time file backup aside. The database backup adds 62 MB on three
  nights a week.
- The danger is a test browser that opens files over and over on the live apps:
  one pulled 1 GB on 2026-12-18. Run such tests on a local stack.
- "Backend alerts" reads which plan we are on and raises the alert issue when
  the last 24 hours, kept up for a month, would pass 80% of its limit.
