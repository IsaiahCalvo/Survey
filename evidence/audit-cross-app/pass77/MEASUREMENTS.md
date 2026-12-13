# Pass 77 measurements

Local e2e. Throwaways A/B only. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

Token counts are `total|revoked|active` on `auth.refresh_tokens`.

| Probe | Result | Time |
| --- | --- | --- |
| Survey Sign out vs Walkthu (`127.0.0.1` separate origins) | Survey → Welcome back, 0 projects. Logout `scope=global` **204**. Tokens **2\|0\|2 → 0\|0\|0**, sessions **2 → 0**. Walk no reload still A. Walk **after reload** still A. | Survey Sign out 883 ms; section 18986 ms |
| Survey two tabs + Back | Tab 2 Sign out. Tab 1 → Welcome back, 0 projects, not A. Back does not restore A's job (blank then `/`). | Sign out 901 ms; section 21235 ms |
| A then B same browser Survey | B hub is only B's sheet/job. No A email/job in UI. `localStorage` leftover: `survey.home.extras.{A id}`, `p77-marker=ALPHA`. `lastKnownTier` rewritten to B. IndexedDB had **no** A's document id. | 8988 ms |
| Walk two tabs + A then B | Tab 2 → Welcome back. Tab 1 still A's walk. B then sees only B's walk. | Sign out 1460 ms; section 11895 ms |
| Offline edit as A, then B | Typed into description while Offline. Sign out while offline → Chrome dinosaur. B online: only B's job. A's **title** still `P77ZIG307e A issue`. | 13444 ms |
| Refresh rotation | Same-browser tabs shared the refresh token. Tab 1 refresh **200**. Tab 2 after 11 s also **200** (storage update / 10 s reuse window). | — |
| `logout?scope=global` other browser | **204**. Tokens 0, sessions 0. Other context still A, remain **3582 s**, A's job still open. Same-browser tab 2 (API only, no UI Sign out) also still A. | — |
| JWT 45 s mid-edit | Sign-in remain **44 s**. After 55 s remain **17 s**, 16× refresh **200**, still A, no Welcome back, no expiry copy. Title unchanged. JWT restored to **3600**. | 126813 ms first (invalid sign-in); follow ~60 s |

Plot landing had no Sign in. Did not click it. Did not open P12Pass12Job.

No case where B's UI showed or saved A's projects, walks, or issue titles.
