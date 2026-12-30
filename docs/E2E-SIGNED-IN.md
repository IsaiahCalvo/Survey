# Signed-in E2E tests (local Supabase)

A real, signed-in end-to-end setup any agent can use: a throwaway local
Supabase stack (every repo migration replayed on a fresh database), seeded test
accounts with known passwords, the app on Vite, and Playwright specs that sign
in through the real sign-in dialog. Nothing touches production: the seed script
refuses non-local hosts, the Playwright config refuses a non-local
`VITE_SUPABASE_URL`, and specs block every non-local request.

## Requirements

- Docker running. In a Claude cloud container: `docker ps` fails, then run
  `(dockerd >/tmp/dockerd.log 2>&1 &)`.
- `npm install` done. The Supabase CLI is used from `PATH` when it is 2.111.0
  (same pin as CI), otherwise through `npx supabase@2.111.0`.
- Chromium: the config uses `/opt/pw-browsers/chromium` when it exists (cloud
  container) or `PW_CHROMIUM_PATH`; otherwise Playwright's own browser. Never
  run `playwright install` in the cloud container.

## One command: stack up and seeded

```bash
npm run e2e:stack:up
```

Starts the stack (first run pulls images, a few minutes; later runs ~1 min),
applies all migrations, writes `.env.e2e` (git-ignored: local URL, anon key,
service-role key) and seeds. Re-seed any time (idempotent, also resets the
sample document's name / lock / archive state):

```bash
npm run e2e:seed
```

Ports are 544xx (API `http://127.0.0.1:54421`, DB `54422`), so it does not
clash with a dev `supabase start` on 543xx. `npm run e2e:stack:status` shows it.

## Test accounts

Password for all of them: `E2e-local-only-123!` (local stack only).

| Key      | Email                     | Plan | Access to the sample document            |
|----------|---------------------------|------|------------------------------------------|
| `free`   | `e2e-free@example.com`    | free | none                                     |
| `pro`    | `e2e-pro@example.com`     | pro  | none                                     |
| `owner`  | `e2e-owner@example.com`   | pro  | owner (owns project + document)          |
| `editor` | `e2e-editor@example.com`  | free | `editor` on the document and the project |
| `viewer` | `e2e-viewer@example.com`  | free | `viewer` on the document and the project |

Seeded data: project **E2E Sample Project** (`e2e00000-0000-4000-8000-000000000001`)
holding document **E2E Sample Drawing.pdf** (`e2e00000-0000-4000-8000-000000000101`,
bytes from `debug/fixtures/clickable-link-test.pdf`, stored at
`<owner id>/<document id>.pdf` in the `documents` bucket). Plans live in
`user_subscriptions.tier`; sharing in `document_collaborators` and
`project_collaborators`. Everything is defined once in
`tests/e2e-signed-in/accounts.mjs`.

### Survey agent: seeded survey and fake Groq

For voice and agent walks (browser, iOS, Android) the owner also has:

- drawing **E2E Survey Agent Drawing.pdf** (`e2e00000-0000-4000-8000-000000000102`) in the same project,
- template **E2E Doors** (`e2e00000-0000-4000-8000-000000000301`), linked to that drawing: module
  **Installation** (`e2e-mod-install`), category **Door** (`e2e-cat-door`), lines Cables Pulled,
  Frame Installed & Prepped, Door Installed & Prepped,
- item **D-1-17** (`surveyMarker-e2e-d117`) on page 1, every line blank (reset on each seed).

The `survey-agent` flag is on for the owner. Every Groq call goes to a fake
(`scripts/e2e-fake-groq.mjs`, served by the stack as the `e2e-fake-groq`
function in its own workdir, never deployed; `GROQ_BASE_URL` points at it):
hearing always returns "D-1-17 is installed", and the model sets every line of
the item named, then says "Done." So a walk that opens the drawing, picks
E2E Doors, taps the mic and speaks anything should see D-1-17 filled in.
`survey-agent-fake-groq.spec.mjs` checks the function reaches the fake.

With `E2E_EDGE_RUNTIME=off`, run the fake on the host
(`node scripts/e2e-fake-groq.mjs 54399`) and serve survey-agent with
`GROQ_API_KEY=e2e-fake-no-calls GROQ_BASE_URL=http://127.0.0.1:54399
SURVEY_AGENT_TESTERS=e2e-owner@example.com SURVEY_AGENT_TTS=off` through
`scripts/e2e-serve-functions.ts survey-agent` (with `--config supabase/functions/deno.json`).

## Run the specs

```bash
npm run test:e2e:signed-in
```

Re-seeds, starts Vite on `http://127.0.0.1:5199` with `--mode e2e` (reuses one
already running there outside CI) and runs `tests/e2e-signed-in/*.spec.mjs`.
One spec: `npx playwright test --config playwright.e2e-signed-in.config.mjs -g "viewer"`.

To click around by hand with the same data:
`npx vite --mode e2e --host 127.0.0.1 --port 5199` and sign in with an account above.

Not part of `npm test` / `scripts/run-node-tests.mjs` (it needs Docker). CI runs
it in `.github/workflows/e2e-signed-in.yml`: by hand, or on a pull request that
is not a draft and touches app, migration or E2E files
(`scripts/ci-browser-tests.mjs` holds the list). "Build and tests" starts it once
its own checks are green, so nothing waits on a machine (KAL-1077). It is
informational: a red one does not hold a merge or a deploy.

GitHub runs 20 jobs at once for Survey, Walkthru and Plot together, and this
suite takes eight of them for about 15 minutes. Keep a pull request a draft until
it is finished, then push once: on Dec 30 a push made while these tests ran threw
away 26 machine hours.

CI splits the specs across eight machines at once (35 minute cap each), each with its own stack, and
the `Signed-in E2E` check turns green only when every shard passed. The split
(`scripts/e2e-signed-in-shard.mjs`) balances shards by the per-spec seconds in
`tests/e2e-signed-in/spec-seconds.json`. A new spec with no entry still runs
(it counts as a median spec). Refresh the seconds now and then from the logs of
a green run's shard jobs:
`node scripts/e2e-signed-in-shard.mjs --record shard1.log shard2.log …`
(see a split: `node scripts/e2e-signed-in-shard.mjs --plan 8`; run one shard
locally: `npm run test:e2e:signed-in -- $(node scripts/e2e-signed-in-shard.mjs 2 8)`).
Because shards each start from a fresh seed, a spec must never count on what
an earlier spec left in the database.

## Write a new spec

Add `tests/e2e-signed-in/<name>.spec.mjs`:

```js
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, openSampleDocument, signIn, test } from './helpers.mjs';

test('editor sees the sample document', async ({ page }) => {
  await signIn(page, E2E_ACCOUNTS.editor);   // real sign-in dialog
  await openSampleDocument(page);
  await expect(page.getByText('View-only access')).toHaveCount(0);
});
```

- Import `test` from `helpers.mjs`, not `@playwright/test`: it blocks
  non-local network requests.
- `clientFromPageSession(page)` gives a Supabase client using the session the
  UI sign-in produced, for server-side checks (RLS, RPCs).
- `adminClient()` (service role) is for setup/teardown only. Undo anything you
  change on the shared seed rows, or create your own rows and delete them.
- Need another account or document? Add it to `accounts.mjs` and to `seed()` in
  `scripts/e2e-local-supabase.mjs`, keeping it idempotent (fixed ids, upserts).

## Database load test

With the stack up, `node scripts/db-load-test.mjs` signs in 200 throwaway
accounts (each with a project, a document and 300 markups), runs them in
steps of 10, 25, 50, 100 and 200 at once with no pause, writes the report to
`.e2e/db-load-test.md`, and deletes the accounts. Tune with `LOAD_STAGES`,
`LOAD_STAGE_SECONDS` and `LOAD_SEED_MARKUPS`. It refuses any host but
127.0.0.1. The stack's per-IP sign-in limit is raised for this, since every
test client shares one IP.

## Tear down

```bash
npm run e2e:stack:down
```

Stops the containers and deletes their data volumes. The next `up` starts from
a fresh database.

## How the fresh database is built

The stack runs from `.e2e/supabase-stack/` (git-ignored), not `supabase/`:
its config is `supabase/config.toml` with its own `project_id`, ports and unused
services off (studio, mail, analytics, pooler). The edge runtime serves a copy
of `supabase/functions/` so account deletion runs through the real
`delete-account` and `export-account` functions. Where its container cannot
start (some sandboxes refuse its file limit), start the stack with
`E2E_EDGE_RUNTIME=off`, serve the functions with
`deno run -A --config supabase/functions/deno.json scripts/e2e-serve-functions.ts`
(with `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from
`.env.e2e`; with no names it serves every function) and set
`E2E_FUNCTIONS_URL=http://127.0.0.1:8000/functions/v1`. Set it before
`node scripts/e2e-local-supabase.mjs up` (or run `... env` again after): it
writes `VITE_SUPABASE_FUNCTIONS_URL` into `.env.e2e`, so the app itself
(Download my data, Delete account, checkout) calls the hand-served functions
too. Without it the app's calls wait on the stack's empty `/functions/v1`
until the browser gives up. Its migrations
are a plain copy of `supabase/migrations/`; that folder alone builds the
database:

1. `20241220000000_baseline.sql` sorts first and recreates what production had
   before the chain began: `projects`, `documents`, `templates`, `spaces`,
   `users` (and the auth.users triggers that fill it), the `documents` and
   `brand` buckets, a few hand-made functions and the old default table grants.
   Production already has all of it; the version was recorded as applied there
   by hand, and `scripts/check-migration-order.mjs` allows this one file to sort
   before the newest migration.
2. Every other migration, unchanged.
3. `20261021140000_fresh_database_parity.sql` records changes production got by
   hand: it puts `search_path = public` back on the functions
   `20260211224035_fix_function_search_path.sql` emptied (with `''` sign-up and
   every project/document insert fail), drops the legacy tables production
   dropped, and codifies the hand-applied `supabase/proposed/` w36 / w54 / w55
   schema changes. On production every statement is a no-op.

Not reproduced: production's pg_cron jobs (no pg_cron locally).
