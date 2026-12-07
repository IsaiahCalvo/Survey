# Pass 7 probes 1–5

Local e2e. Olive / Vera. P12 throwaway. SHAs Survey `ae1e379ef` Plot `85c5d4a` Walkthu `ea1562f`.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Multi-user invite / roles / revoke | Olive Copy Viewer link works. Email Send hung. Signed-in Vera still **Sign in to accept**. P12 never listed for her. Plot has no Invite on home. Walkthru has no Share on the walk list. Cannot revoke a session that never joined. | Olive sign 3772 ms; team 1610; copy 639; send 2854; Vera invite 1254; Sign in to continue 8623 (still gated) | New invite-session issue. #2111 (share does not cross apps) |
| 2 Real-time co-edit | Vera never on P12. Olive PDF 2262 ms, presence OO only, no Live sync chip, no second cursor. Plot/Walkthru still not live two-person. | Olive stroke wait 1320 ms (Vera still on invite card). Prior Olive+Eddie: #2226 16–342 ms | #2226 #2111 |
| 3 Comments / mentions / notifications | No Comment, @mention, or bell on Survey PDF, Plot home, or Walkthru list. Issues click on the drawing opened Draw colors. | Survey comment scan ~4 s; Plot 2200 ms; Walk 2200 ms | #2199 |
| 4 Icon clarity | Survey top groups still unlabeled. Plot bottom dock unlabeled (Wall, Snap, Place, Trim…). Walkthru top rail copies Survey plus Node. Same action, three glyphs. | Catalog Survey editor ~10 s after sign-in; Plot editor; Walk editor (seed opened read-only) | #2166 (Survey). New Plot issue. New Walkthru issue. |
| 5 Competitor collab | Gaps: one invite ≠ three apps; no accept-while-signed-in; no guest markup; no follow-me / session record; no kick-and-keep-ink; Plot not live; comments stay in-app | Public docs scrape only | `competitor.md` (no product bug) |
