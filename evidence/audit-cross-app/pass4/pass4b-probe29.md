# Pass 4b probe 29 — bad `?project=` URLs

2026-12-07 ~10:40 UTC. Olive Owner. Official local e2e. HEADs Survey `ae1e379ef` / Plot `85c5d4a` / Walkthu `ea1562f`.

Garbage `?project=not-a-uuid` and missing `?project=11111111-1111-4111-8111-111111111111`. No page errors.

- Survey garbage: stays on Documents, query kept, **3180 ms**. Does not open a wrong project as selected.
- Survey missing: query stripped to `/`, **Projects** opens with **P12** selected (**3075 ms**). Same last-project fallback as #2194.
- Plot garbage: full project list, ignores non-UUID (**7275 ms**).
- Plot missing: “This account doesn't have access to this shared project.” Query kept (**6978 ms**). Correct.
- Walkthru both: walk list, ignores query (**3524 / 3240 ms**). Same as #2217.

No new issue.
