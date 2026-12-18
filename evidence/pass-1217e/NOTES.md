# Pass 1217E: Survey "Oops! Something went wrong" (React error #185) during text markup / comments

Found by: Grok, Dec 17, 2026, about 10:17-10:21 PM ET. Made-up data only (Chain-1217E-*).

- nightly-oops-annotations.png: Survey Nightly (survey-nightly.kalvoe.com), B01 First Floor Plan, error screen right after opening the Annotations panel during a markup sequence (first occurrence).
- nightly-crash-details.png: same screen with Error details expanded: "Error: Minified React error #185".
- nightly-after-recovery-panel-text-lost.png: after recovery, Annotations lists "Chain-1217E-Nightly markup text" and "Chain-1217E-Nightly esc text" but not the third text box "Chain-1217E-Nightly panel text" that was being typed when the crash happened.
- stable-oops.png: Survey Stable (survey.kalvoe.com), same B01 sheet, same error screen during a text markup sequence.

Occurrences:
1. Nightly desktop: Annotations panel opened during markup sequence on B01 -> crash.
2. Nightly desktop: open Annotations while a text box was being edited -> crash (1 of 3 tries).
3. Stable desktop: text markup sequence on B01 -> crash (1 try seen).
4. Nightly desktop: pressing "Page comment" in the Comments panel -> crash (1 of 2 tries).
"Try again" recovered the viewer each time; saved markups stayed.
