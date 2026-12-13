# Pass 57 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p57-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped Survey #2497 (word/date mix already on that ticket; locale split is on Walkthu #1027). Skipped Plot #897 (P12 listed, not opened). Skipped #2539 / #2525. Skipped due-date email (Mailpit down, nothing to attach). DST Mar 8 / Nov 1 stayed calendar dates in every zone — expected, not a ticket.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Same due date is overdue in Kiritimati and due soon in New York; due labels and photo times stay US English`

**Body:**

Pass 57, local e2e. Throwaway Pro user only (`e2e-p57-owner@example.test`). Survey `ea0896ff0`. Did not use production. Did not touch Vault testers. Did not run Stripe.

Clock frozen at `2026-12-13T10:30:00.000Z`. Two browsers, same project `P57ZIG307e job`.

**Steps**
1. America/New_York + en-US: open Issues, Overdue, Photos, Documents, Export CSV, Export list.
2. Pacific/Kiritimati + de-DE: same screens.
3. Asia/Tokyo + en-GB, and New York + es-ES, for labels and Last edited.
4. Photo JPEG has EXIF DateTimeOriginal `2026:03:08 01:30:00`.

**What went wrong**

Due dates are plain `YYYY-MM-DD`. Overdue uses the **device’s calendar day**.

- New York (local day Dec 13): **4** overdue. ISS-1 due **2026-12-13** is **yellow** Due soon.
- Kiritimati (local day Dec 14, 00:30): **5** overdue. The **same** ISS-1 is **red**. Overdue filter keeps it.

A New York tech and a Line Islands tech on the same job disagree on whether today is late.

Due chips stay English **Jan 1 / Mar 8 / Dec 13** in es-ES and de-DE (`formatDue` hardcodes English months). Documents Last edited on the same machine **does** follow locale (`18:30 1 dic 2026`, `13. Dez. 2026`).

Photos ignore EXIF. Uploaded on is `created_at` in **`MM/DD/YYYY` + AM/PM** even in en-GB, es-ES, and de-DE (`12/13/2026 at 6:46 PM` in Tokyo; `12/13/2026 at 11:46 PM` in Kiritimati). Grouping is device-local: **Today** in New York, **Yesterday** in Kiritimati, English headings in de-DE.

Documents CSV `Uploaded` uses `getFullYear/getMonth/getDate`, so the same instant is **2026-12-01** in New York and **2026-12-02** in Kiritimati / Berlin. Issues CSV due dates stay ISO (good). The Issues filename still follows the device clock (`2026-12-13 05-30` vs `2026-12-14 00-30`).

Activity is the same split: New York **Today, 4:45 AM**; Kiritimati **Yesterday, 23:45**. US spring/fall DST dues (Mar 8 / Nov 1) did not shift — they are calendar dates, as stored.

Plot has no dated suite item on the landing. No due-date email to inspect (local Mailpit down).

**Expected**
Teammates on one project see the same overdue state for the same due date (project timezone, or “calendar date in the job’s zone”). Due labels and photo times should follow the browser locale, or say they are US English. Photo “taken” should use EXIF when present, or the copy should say Uploaded. Drawing-list CSV dates should be UTC days or labeled with the zone.

**Recommended fix**
Keep `due_date` as `YYYY-MM-DD`, but compute overdue from one project (or company) timezone, not `localDay()`. Point `formatDue` and `uploadedOn` at `toLocaleDateString`. Read DateTimeOriginal when grouping photos. Use UTC (or an explicit zone) in `isoDay` for Export list.

**Severity**
high for mixed-zone crews. Locale/EXIF is medium.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass57 (`MEASUREMENTS.md`)

![NY Issues: Dec 13 yellow, four red](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/10-ny-issues.png?raw=true)

![Kiritimati Issues: Dec 13 red, five overdue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/10-kir-issues.png?raw=true)

![NY Overdue filter drops Dec 13](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/11-ny-overdue-filter.png?raw=true)

![Kiritimati Overdue filter keeps Dec 13](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/11-kir-overdue-filter.png?raw=true)

![es-ES still English Jan / Mar / Dec](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/10-es-issues.png?raw=true)

![NY photo Today, Uploaded on 12/13/2026 4:46 AM, not EXIF Mar 8](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/15-ny-photo-meta.png?raw=true)

![Kiritimati photo Yesterday, Uploaded on still US 12/13/2026 11:46 PM](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/15-kir-photo-meta.png?raw=true)

![Tokyo en-GB photo still 12/13/2026 at 6:46 PM](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/15-tyo-photo-meta.png?raw=true)

---

## Comment — Walkthu #1027

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/1027

**Body:**

Pass 57, local e2e. Throwaway `e2e-p57-owner@example.test`. Walkthu `e3d5943`, Survey `ea0896ff0`. Clock `2026-12-13T10:30:00.000Z`. Same stale instant `2026-12-01T23:30:00Z`. Did not use production.

Home Last edited **calendar day now matches Survey** (this is new vs Pass 24). `fmtLongDate` / `fmtEditedTime` use the browser zone, no `timeZone: "UTC"`.

| Zone | Survey Documents | Walkthu Home |
| --- | --- | --- |
| America/New_York en-US | 6:30 PM Dec 1, 2026 | 6:30 PM Dec 1, 2026 |
| Asia/Tokyo en-GB | 8:30 2 Dec 2026 | 8:30 AM Dec 2, 2026 |
| Pacific/Kiritimati de-DE | Created 2. Dez. 2026 | 1:30 PM Dec 2, 2026 |
| New York es-ES | 18:30 1 dic 2026 | 6:30 PM Dec 1, 2026 |

The UTC-day bug on Home is gone. What is left: Walkthu is still **hardcoded `en-US`** (`Dec 2, 2026` / `8:30 AM`) in en-GB, es-ES, and de-DE. Survey Documents follows the locale. `fmtUpdated` still has `timeZone: "UTC"`; Home cards do not call it.

Kiritimati Survey Issues also flips overdue for a Dec 13 due date (local day Dec 14). That is a Survey overdue ticket, not this Last-edited one.

![Survey NY 6:30 PM Dec 1, 2026](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/16-ny-documents.png?raw=true)

![Walkthu NY 6:30 PM Dec 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/20-ny-walkthu.png?raw=true)

![Walkthu Tokyo 8:30 AM Dec 2, still US format in en-GB](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/20-tyo-walkthu.png?raw=true)

![Walkthu Kiritimati 1:30 PM Dec 2, still US format in de-DE](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/20-kir-walkthu.png?raw=true)

![Survey Tokyo 8:30 2 Dec 2026](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/16-tyo-documents.png?raw=true)

![Survey es-ES 18:30 1 dic 2026](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/16-es-documents.png?raw=true)

![Walkthu es-ES still 6:30 PM Dec 1, 2026](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass57/shots/20-es-walkthu.png?raw=true)
