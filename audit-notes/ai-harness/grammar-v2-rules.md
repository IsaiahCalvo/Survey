# Scratch rules to take Survey no-model from 24/48 toward 40+/48

Notes only. Not product code. Implemented in `grammar-v2.mjs`. The app’s `planOfflineTurn` stays untouched; this script **normalizes the sentence first**, then calls it, then applies a few leftovers the current grammar refuses.

Pass 2 baseline: **24/48** handled. Target: **40+/48** on the same gold transcripts.

## 1. Spoken-tag normalization

`snapItemNames` only joins **five** words, so “three ten H R fourteen oh nine” (seven) never becomes 310H-R1409.

Scratch rules, in order:

1. Number words already in `normalizeItemName` (`fourteen` → 14, `oh` → 0).
2. **`point` between numbers** is a decimal: “four point two” → `4.2` (Door 4.2).
3. **Single spelled letters** next to a number stay in the span: “H R” in “three ten H R fourteen oh nine”.
4. Snap span **eight words**, not five.
5. If still no name, a **unique digit tail** of a known tag (1409 → 310H-R1409; “reader 1409” the same). Never when two tags share those digits.

## 2. Implied yes

A line with no answer is refused today (“Camera twelve is mounted” snaps to CAM-12, then dies because `mounted` has no Y/N).

Scratch:

- If the rest is exactly one checklist line, treat it as **that line = Y** (“is mounted” → mounted yes).
- **`missing` / `broken` / `gone`** after a line = N (“horn strobe missing”).
- A **lone yes/no** after the item name = all lines (“D-117 yes”).

## 3. Filler and “Rev. A”

`readItemTurn` fails if any non-filler word sits **before** the tag (`Um, D-118…`, `Rev. A, D-117…`).

Scratch strips, then parses:

- Speech fillers: `um`, `uh`, `erm`, `ah`, `like`, `kind of`, `sort of`, `you know`.
- Drawing noise: `Rev. A/B/C…`, `Revision A`, `Revisión A`.
- `like the kind of <word>` (so “like the kind of reader, yes” → “yes”).

## 4. Spanish yes/no lexicon

The cloud prompt already replies in Spanish; the grammar does not.

Scratch map (site words only, not a translator):

| Said | Treated as |
| --- | --- |
| sí / si | yes |
| no | no |
| n/a, no aplica | N/A |
| lector | card reader |
| cables jalados / jalados | cables pulled |
| puerta | (category “Door”, same as English “door”) |
| montado | mounted |
| en | filler |
| cuatro punto dos | 4.2 |

**Name at the end** (“cables jalados sí en D-117”): if the tag is last, the words before it are the command.

## 5. Small leftovers on the same path

Not in the four headlines, but they are the same “read what was said” idea:

- Unique **prefix of a line** (“lock yes” → Lock installed = Y; “cables no” → Cables pulled = N).
- `complete` / `done` / `finished` **without** “is” still asks which entity (same ask as “is finished”).
- Unmatched rest after a known item becomes a **note** (“Cam five, no power”) instead of a model turn.

## What we still leave for a model

Walk notes that are not Survey commands (p41–p46), a described item that needs the plan toolbox (“smoke detector 4 third floor”) when digits are ambiguous, and a spoken number that is not on the job (“D one twenty nine” with no D-129).
