# Pass 4b probe 20 — concurrent two-app edits

Local e2e, 2026-12-07 09:18–09:19 UTC. Olive. Throwaway **P12 Survey 292665**. Seed untouched. Name restored.

## Race 1 — Survey rename + Walkthru Send import

Survey Save rename to **P20 Conc 292665** in **59 ms**. Walkthru **Send from Survey to import** returned in **34007 ms** with no import (button still there). Reload: Survey kept P20 Conc; Walkthru title updated to P20 Conc; P15-once still “Send from Survey to import”. No second file. Restored to P12.

## Race 2 — both clicks in 2 s

Walkthru **New Walkthrough in Project** click **35 ms** → **Could not save to the project. Try again.** (same local scaffold gap as probe 12; not filed). Survey Save was not stable (dialog). Reload: still P12, no walk created, nothing overwritten.

No silent loss of Survey data. Walkthru create is local. No new issue.
