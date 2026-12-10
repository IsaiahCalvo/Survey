# Pass 32 — offline conflict, share links, member removal

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P32ZIG307e**. No production writes. Survey `2790cd579`, Walkthu `d16d60b`, Plot `2671aee1f`.

Cleanup: P32 rows 0, leftover storage objects 0, vault 5, E2E Sample Project intact, P13 Eddie still editor.

## 1. Offline and conflicts

Walkthu has **no issue editor**. The requested Survey-offline vs Walkthu-online issue conflict cannot happen. Closest path: Olive Survey offline vs Eddie Survey online on the same issue, plus a Walkthu walk rename that Survey Files can see.

| Step | ms | Result |
| --- | ---: | --- |
| Olive `setOffline(true)` | 2 | Foot **Offline · Pro** |
| Olive title Enter while offline | — | Toast **Survey could not save that change. TypeError: Failed to fetch**. SQL still `P32ZIG307e issue`. UI rolled the summary back. |
| Eddie Survey title save (online) | 932 | SQL `P32ZIG307e eddie-online`. No toast. |
| Eddie Walkthu project | — | Walk listed. **No issue list.** Survey documents 0 until a PDF was added later. |
| Olive `setOffline(false)` | 1 | Foot **Synced · Pro** |
| Olive live wait for Eddie’s title | 8000 | Miss. No conflict toast. Panel still showed the old summary. |
| Olive reload | — | List shows **P32ZIG307e eddie-online**. Olive’s offline text was never stored. |
| Walk name `walk-online` on Files | — | Visible after Olive’s reload (`16-olive-files-walk-name.png`). |

Winner: **Eddie (the online Survey write)**. Olive is told the save failed, then not told that Eddie won. Nothing of Olive’s offline title remains.

## 2. Share links and public views

`guest-links` is a rollout flag **without** `defaultOn`. The signed-out guest card only opened after `localStorage survey.flag.guest-links=1`. No public **project** view-only link in Survey (Manage team is members only) or Walkthu (**Copy project link** / **Manage members in Survey**).

| Path | Who | ms | Result |
| --- | --- | ---: | --- |
| Survey `/?guest=<token>` | signed-out | 4563 | Join as guest → **clickable-link-test.pdf**, banner **View-only access**, badge **Guest: P32 guest**. |
| Same guest | Vera (P13 member) | — | Opens the PDF as Vera (already a member). |
| Walkthu `/shared/<token>` | signed-out | 3271 | **Read-only share view.** Empty walk. **Add plan** still shown. |
| Same share | Vera | — | Same read-only empty walk + **Add plan**. |
| Revoke guest RPC + share `revoked_at` | Olive | 79 | |
| Guest URL again | signed-out guest session | 1914 | **This guest link has ended or was turned off**. |
| `/shared/<token>` again | signed-out | 2213 | **This page isn't here**. |

Revoke is immediate on the next open (guest ~1.9 s, walk share ~2.2 s including page load).

## 3. Removing a member (Olive removes Eddie from P32)

UI: Eddie’s **More** → **Remove from team**. Status **Removed e2e-editor@example.com.** Modal **2 members**. SQL collab row gone in the same click (**1427 ms** including the wait). P13 Eddie left as editor.

| Surface | Until | After reload |
| --- | --- | --- |
| Eddie Survey open tab | Still shows P32, 3 chips, PDF, walk, Team rail still lists Eddie. No toast. | P32 gone (**1633 ms** reload). P13 + Sample remain. |
| Eddie Walkthu open tab | Still shows P32. | P32 gone. P13 + Sample remain. |
| Eddie `PATCH project_items` | **16 ms**, `200 []` (RLS deny, no write). Title unchanged. | — |
| Eddie `GET projects?id=` | `[]` immediately. | — |
| Eddie mint signed URL for P32 PDF | Before: **200**, GET **200 / 23183 B / 7 ms**. After: **400 not_found**. | — |
| GET of the **old** signed URL (no JWT) | Still **200 / 23183 B / 5 ms** after removal. | Lives until TTL. |
| Plot | No suite collab. Removing Eddie from a Survey project does not touch a `.plt`. | — |

Server access dies at once. Open tabs and a pre-minted signed URL do not.
