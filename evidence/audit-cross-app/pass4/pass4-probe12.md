# Pass 4 probe 12 — Survey Send to Plot

Local e2e 2026-12-07 08:40 UTC. Olive Owner. E2E Sample Project (14 files). No production. Did not reopen #2172.

## What we clicked

Survey Projects → E2E Sample Project → **Send to Plot**.

Toast **Preparing the project for Plot…** at 33 ms. Then 154,344 ms later, toast **The project transfer could not be completed.** Still on `survey.kalvoe.com`. `POST /functions/v1/suite-transfer` HTTP **504**.

A first click in the same watch downloaded all 14 PDFs from storage then `suite-transfer` **503**. Plot home still **E2E Sample Project · 0 documents**. Walkthru still the seed walk only.

## Line

`src/Dashboard.jsx` `sendProjectTransfer` → `exportSurveyJob` → `uploadSuiteTransfer` → `client.functions.invoke('suite-transfer')` (`src/suite/suiteTransfer.js`). Same local Edge worker boot/timeout as closed #2172. No hosted/TLS-trusted proof, so not reopened.

This is the slowest cross-app **UI** step on this stack (~154 s), not From a job file preview (probe 11, 44–98 ms).
