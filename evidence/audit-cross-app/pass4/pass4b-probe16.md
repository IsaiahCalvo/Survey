# Pass 4b probe 16 — app switcher, project keep, timings

Local e2e, 2026-12-07 08:58 UTC. Olive. Throwaway **P12 Survey 292665** open (`e9a208d7-646b-4b24-b4e2-9152e096f871`). No production sign-in.

## Is there a switcher?

| App | Switcher | Href | Keeps project? |
| --- | --- | --- | --- |
| Survey account menu | **Open Walkthru** (no Open Plot) | `https://walkthru-nightly.kalvoe.com` | **no** |
| Walkthru account menu | **Open Survey** (no Open Plot) | `https://survey-nightly.kalvoe.com` | **no** |
| Walkthru file row | **Open in Survey** | `https://survey.kalvoe.com/?project=e9a208d7-…&doc=19726118-…` | **yes** (project + doc) |
| Plot | none (email, Sign out, Open…, New Project) | — | Plot row click uses `?project=` on Plot itself |

## Timings

- Survey **Open Walkthru** popup **2448 ms** → `https://walkthru-nightly.kalvoe.com/` marketing Sign in. This local Caddy does not map `*-nightly`. Did not sign in there. Href is still product: Nightly → Nightly host, no project query.
- File **Open in Survey** href is complete; click did not open a popup in this run (8002 ms wait). Href is the keep-project proof.

JSON: `pass4b-probe16-switcher.json`. Screenshots: `p16b-*.png`.
