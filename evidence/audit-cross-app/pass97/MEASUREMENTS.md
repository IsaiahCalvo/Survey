# Pass 97 — form input limits and validation

Local e2e only. Throwaway users wiped. Vault testers not deleted. P13 Eddie stays editor. P12Pass12Job listed on Plot landing, never opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches. XSS skipped (Pass 60). Locale decimals skipped (Pass 83).

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## UI max vs DB / API (Kong REST with throwaway JWT, no UI)

| Field | UI | DB | Direct API / SQL |
| --- | --- | --- | --- |
| Survey project name | maxlength 255 | varchar(255) | 255 saves. 256 → Postgres `22001` “value too long for type character varying(255)”. Spaces-only `"   "` **saves**. |
| Walkthru project name | maxlength 200 | varchar(255) | Walkthu `/api/suite/projects` 201 and 255 → **400 empty body**. 200 saves. Leading spaces trimmed. |
| Plot job / project name | validatePlotName max 80, no maxlength attr | `plot.jobs` CHECK 1–200 | SQL 80 and 200 insert. 201 and `"   "` fail `jobs_name_check`. |
| Survey project description | maxlength 1000 | `text` unbounded | 1001 and **10000 save**. |
| Survey issue title | maxlength 200 | CHECK ≤200, no min | 200 saves. 201 → `23514` `project_items_title_check`. **Empty and `"   "` save.** |
| Survey issue description | slice 10000 on commit, no maxlength | CHECK ≤10000 | 10000 saves. 10001 → `23514`. |
| Survey comments | maxlength 4000 | CHECK btrim 1–4000 | 4000 saves. 4001 / empty / spaces → `23514`. |
| Walkthru walk name | maxlength 200 | CHECK trim length > 0 only | **201 and 10000 save.** Empty / spaces → `23514`. |
| Walkthru display name | no maxlength | `walkthru.profiles.display_name` text | Settings action slices to 80. REST PATCH **10000 saves**. |
| Company name | maxlength 120 | CHECK 1–120 | (UI matches CHECK; not re-posted) |

## Empty / whitespace / trim

- Survey Create project and New issue: empty and whitespace disable submit. No `role=alert`, no `aria-invalid`.
- Walkthru Create project: same disable, no field message.
- Walkthru Rename document: **“Name cannot be blank.”** in `role=alert` next to the field.
- Plot Create Project: **“Project name is required”** in `.field-error` next to the field (no `aria-invalid`).
- Survey PostgREST still accepts whitespace project names and empty issue titles. Walkthu create-project API rejects blank/over-200 with an empty 400.

## Numbers (Plot)

`parseWorldInches`: `0` / `-1` → “Length must be greater than zero”. `1e9` / `NaN` → “Type a length such as 20' or 10'-6"”. `999999999` → “That length is too large”. `10.5` accepted as feet. Array engine: count &lt; 2 or &gt; 50 throws; `1e9` → “Array stops at 50”. Plot `jobs.sheets` `-1` fails CHECK.

## Dates

- Issue `due_date` is `date` only (no start date, so due-before-start does not apply).
- UI `type=date`: Feb 30 is a browser “Malformed value”. `1800-01-01` and `9999-12-31` save.
- API: Feb 30 → Postgres `22008` “date/time field value out of range”. `not-a-date` rejected. Far past/future save.

## Paste / maxlength bypass

- Survey Create project is a controlled input: a native 256-character set did not stick; React kept the typed name.
- Walkthru Project name native-set **201 characters** (UI max 200) and Create became enabled.
- Survey New issue native-set reported length 201; comment native-set 4001. Submit of those bypasses was not completed in the follow-up (item-new click missed).

## Field errors and read-aloud

No `aria-invalid` / `aria-errormessage` on the fields checked. Plot and Walkthru rename put a visible message next to the field (`role=alert` on rename). Survey and Walkthru create disable the button with no spoken error.

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
