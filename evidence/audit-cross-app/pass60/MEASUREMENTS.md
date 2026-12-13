# Pass 60 — hostile text input (local, harmless markers)

Local e2e only. Throwaway **`e2e-p60-owner@example.test`** (`c60f0000-0000-4000-8000-000000000001`) and editor **`e2e-p60-ed@example.test`**. Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p60%` auth **0**, `P60ZIG307e` projects **0**, storage leftovers **0**, Plot job folder removed). Did not post tokens or invite links. Token `P60ZIG307e`. JWT 3600.

Playwright Chromium `channel: chrome`. Harmless payloads only (`console.log('P60XSS-*')` markers, no external callbacks). Probe: live `<script>` nodes with `P60XSS`, `[onerror]/[onload]`, `javascript:` links, `page.on('dialog')`, console hits matching `P60XSS`. Mailpit HTTP **18025** / SMTP **11025**: **0** messages.

## Seed

Throwaway project name **IMG** (`<img src=x onerror="console.log('P60XSS-img')">`). Document **SVG**.pdf. Issues: ISS-1 markdown title + 220-W description; ISS-2 SQL-ish title + U+202E `desrever` description. Comment `@P60ZIG307e Editor` + RLO. Owner `full_name` **NAME** (`<script>console.log('P60XSS-name')</script>`). Photo caption ZW (U+200B/200C/200D). Walk name **SQL**. Floor name RLO. Node 1 IMG, node 2 MD. Plot UI reject `<>` then RTL project name + sheet B1.

## XSS probe (no execution)

| Surface | liveScript | liveOnerror | javascript: links | dialogs |
| --- | ---: | --- | --- | --- |
| Survey Issues | 0 | [] | [] | [] |
| Survey issue detail | 0 | [] | [] | [] |
| Survey Photos | 0 | [] | [] | [] |
| Survey viewer | 0 | [] | [] | [] |
| Walkthu home | 0 | [] | [] | [] |
| Walkthu walk | 0 | [] | [] | [] |
| Plot desk | 0 | [] | [] | [] |
| Plot sheet | 0 | [] | [] | [] |

Markdown title ISS-1 is **text**, not a link (`mdIsLink: false`). Console “P60XSS” lines are OpenTiming logs that **quote the SVG filename**, not `console.log('P60XSS-svg')` from the payload. `document.title` stays `Survey` / `Walkthru` / `Plot`. Walk chrome tab shows the SQL walk name.

## Surfaces

| Place | What showed | Execution / layout / spoof |
| --- | --- | --- |
| Survey hub chip | Literal `<script>console.log('P60XSS-name')</script>` wraps over Archive + Synced · Pro | **Broken layout.** No XSS. |
| Survey Documents / Team | SVG filename truncated; Team shows script `full_name` as text | Text only. |
| Survey project header | IMG payload ellipsis `…onerror="console….` | Truncation. Hover tooltip not proven — skipped as a ticket. |
| Survey Issues | SQL + markdown titles as text | No link, no XSS. |
| Survey ISS-1 detail | 220 W’s wrap in Description. Comment displays **`@P60ZIG307e Editor P60ZIG307e reversed`** | **U+202E spoof** (`desrever` → `reversed`). |
| Survey Photos grid | Green tile, **no caption** on the card | ZW caption not visible here. |
| Survey viewer tab | SVG filename as text; native hover box on truncated tab | Text. Native `title` not filed. |
| Walkthu home chip | **`e2e-p60-owner`** (email local-part), not `full_name` | No overflow. SQL walk name + IMG project as text. |
| Walkthu walk | Tab `P60ZIG307e'; DROP TABLE projects;--`. Two Camera pins. | Text. |
| Plot Create | `<>` blocked: **Project name cannot use these characters: <>:"/\\|?*** | Intended. |
| Plot desk / sheet | Title bar **`P60ZIG307e reversed`** | **U+202E spoof.** Sign in count **0**. |
| Mailpit | 0 messages | No email XSS this pass. |
| Issues CSV | 845 B, UTF-8 BOM, CRLF. Suggested name strips `<>`. Created by = script `full_name` as text. Comment cell holds U+202E. | No formula. No execution. |
| Walk CSV | 384 B, BOM. Filename keeps SQL-ish walk name. Node titles IMG/MD as quoted text. | No execution. |

## Skipped (nothing new / caption-unsafe)

Did not caption `20-issues.png` (first grab was still Files). Did not use blank `50-plot-landing.png`. Did not file “no XSS”. Did not file CSV payload filenames. Did not reopen Survey #2487 (closed 255-char DB). Did not comment #2497 / #2211 (account words / plan mismatch; this pass is layout + bidi). Did not post invite links.

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p60%` users **0**. `P60ZIG307e` projects **0**. Walks **0**. Storage leftovers **0**. Plot `P60ZIG307eJob` removed. P19 pin id already **0** on this stack (not this wipe).
