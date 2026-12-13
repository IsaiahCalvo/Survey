# Pass 57 — time zones, dates, locales

Local e2e only. Throwaway **`e2e-p57-owner@example.test`** (`c57f0000-0000-4000-8000-000000000001`). Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p57%` auth **0**, `P57ZIG307e` projects **0**, storage leftovers **0**). Did not post tokens or invite links. Token `P57ZIG307e`. JWT 3600. Playwright Chromium `channel: chrome`, 1440×900.

Frozen clock **`2026-12-13T10:30:00.000Z`**.

| Browser | Time zone | Locale | Local clock |
| --- | --- | --- | --- |
| ny | America/New_York | en-US | Sun Dec 13 2026 **05:30** EST |
| tyo | Asia/Tokyo | en-GB | Sun Dec 13 2026 **19:30** JST |
| kir | Pacific/Kiritimati | de-DE | Mon Dec 14 2026 **00:30** LINT |
| es | America/New_York | es-ES | Sun Dec 13 2026 **05:30** EST |
| de | Europe/Berlin | de-DE | Sun Dec 13 2026 **11:30** CET |

Seed: project `P57ZIG307e job`. Issues due `2026-01-01`, `2026-03-08` (US spring DST), `2026-11-01` (US fall DST), `2026-12-12`, `2026-12-13`. Photo JPEG EXIF DateTimeOriginal **`2026:03:08 01:30:00`**. Document + walk `created_at`/`updated_at` **`2026-12-01T23:30:00Z`**. Mailpit `:8025` was down.

## Overdue (same due date, different device day)

Due dates are stored as `YYYY-MM-DD`. `isOverdue` compares that to `localDay()` (device calendar).

| Zone | localDay | Overdue count | ISS-1 due 2026-12-13 |
| --- | --- | --- | --- |
| NY / Tokyo / es-ES | 2026-12-13 | **4** (Jan 1, Mar 8, Nov 1, Dec 12) | **yellow** Due soon |
| Kiritimati | 2026-12-14 | **5** | **red** Overdue |

NY Overdue filter lists four rows and drops Dec 13. Kiritimati Overdue filter lists all five, including Dec 13. Due labels stay English `Jan 1` / `Mar 8` / `Dec 13` in en-US, en-GB, es-ES, and de-DE (`formatDue` hardcodes English months).

DST Mar 8 / Nov 1 did **not** shift: the date input on ISS-3 is `03/08/2026` and the list still says **Mar 8** in NY and Tokyo. Calendar dues, not instants.

Due column sort is chronological: Jan 1, Mar 8, Nov 1, Dec 12, Dec 13.

## Last edited (same instant, three apps)

First-run Documents / Walkthu Home for `2026-12-01T23:30:00Z` (Walkthu Home uses `fmtLongDate` / `fmtEditedTime`, local zone, **hardcoded `en-US`**). Survey Documents uses `toLocaleDateString(undefined)` (follows locale).

| App / zone | Last edited shown |
| --- | --- |
| Survey NY en-US | **6:30 PM Dec 1, 2026** |
| Walkthu NY en-US | **6:30 PM Dec 1, 2026** |
| Survey Tokyo en-GB | **8:30 2 Dec 2026** |
| Walkthu Tokyo en-GB | **8:30 AM Dec 2, 2026** |
| Walkthu Kiritimati de-DE | **1:30 PM Dec 2, 2026** |
| Walkthu NY es-ES | **6:30 PM Dec 1, 2026** (still US English) |
| Survey NY es-ES | **18:30 1 dic 2026** |
| Survey Kiritimati de-DE Created | **2. Dez. 2026** |

Calendar **day** now agrees across Survey and Walkthu Home (#1027 UTC split is gone on Home). **Format** still disagrees: Walkthu always `Dec 2, 2026` / `8:30 AM`. Survey follows the browser locale.

Later opens bumped Survey `updated_at` (~09:49Z). Kiritimati Survey Last edited became **23:49 13. Dez. 2026**; Berlin **10:49 13. Dez. 2026**. Walkthu Home shots still show the stale instant. Do not pair those later Survey shots with the Walkthu stale ones.

Plot landing has **no dates**. P12 listed, not opened. No suite item to compare.

## Activity and photos

| Zone | Activity heading | Photo group | Uploaded on |
| --- | --- | --- | --- |
| NY | **Today, 4:45 AM** | **Today** | **12/13/2026 at 4:46 AM** |
| Tokyo en-GB | **Today, 18:45** | Today | **12/13/2026 at 6:46 PM** |
| Kiritimati de-DE | **Yesterday, 23:45** | **Yesterday** | **12/13/2026 at 11:46 PM** |
| es-ES (NY) | Today, 4:45 | Today | **12/13/2026 at 4:46 AM** |

Photo `created_at` is the upload instant (~09:46Z), not EXIF `2026:03:08 01:30:00`. `uploadedOn` hardcodes `MM/DD/YYYY` + 12h AM/PM. Group headings **Today** / **Yesterday** stay English in de-DE. Relative **43 mins ago** is the frozen clock vs real insert — harness, not a product bug.

## CSV / PDF / numbers

Issues ⋮ **Export CSV**:

- Due date column is **ISO `YYYY-MM-DD`** (same in NY and Kiritimati). Created/updated are UTC minutes.
- Filename uses the device clock: NY `… 2026-12-13 05-30.csv`, Kiritimati `… 2026-12-14 00-30.csv`.

Documents **Export list**:

- Filename `Drawing list 2026-12-13.csv` (NY) vs `Drawing list 2026-12-14.csv` (Kiritimati).
- Uploaded `isoDay` is **device local**: same `created_at` **2026-12-01** in NY, **2026-12-02** in Kiritimati and Berlin.

No decimal-comma quantities on this job (Open items `0`, size `862 B`). `measureFormat` is hardcoded `en-US`. No due-date email (Mailpit not running). No punch PDF with due dates (#2240).

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p57%` users **0**. `P57ZIG307e` projects **0**. Storage leftovers **0**.
