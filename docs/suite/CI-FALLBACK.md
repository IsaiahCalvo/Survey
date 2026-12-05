# Free checks for Kal Voe pull requests

1. Check GitHub Actions for the current pull request. Keep a passing run. If
   tests ran and failed, fix the failure. If GitHub stopped the job before it
   ran because of billing, use the next step.
2. For **Plot only**, use CircleCI on its **Free** plan. Start it only when
   GitHub cannot run. If it is not connected, its free credits are gone, or
   it cannot start, run the checks locally. CircleCI can be connected to Plot
   alone; no card, paid upgrade, or production secrets are needed.
3. Check the exact current PR merge commit in a clean checkout. Record the
   PR, tested commit, checks, and result. Recheck if the head or base changes.
   Use the local or CircleCI result as itself. A GitHub-required check only
   passes when GitHub receives the result it requires.

## Plot

The main branch for PRs is `claude/gallant-brahmagupta-12ilw6`. Read
`refs/pull/NUMBER/merge` from GitHub to get the merge SHA. In CircleCI, run the
Plot pipeline by hand and pass `pr_number` and `merge_sha`. Set `full_tests`
to true for a ready-for-review PR or a PR labeled `full tests`. The job
checks the SHA before running, so a changed PR needs a new run. Configure
CircleCI with manual starts only to avoid using credits for duplicate
checks. The configuration and check script live in the Plot repo.

For a local run, use Node 22 and check out that exact merge ref. Run
`npm ci --no-audit --no-fund`, then `bash scripts/verify-pr.sh quick`
for a draft or `bash scripts/verify-pr.sh full` for full checks. If testing
a PR whose merge predates that script, use the commands in Plot's
`.github/workflows/checks.yml`.

## Walkthru and Survey

- Walkthru uses `master`. Run `npm ci` and `npm run verify:lint` on the
  checkout when the GitHub verify job is blocked. Report any separate
  hosted checks that did not run.
- Survey uses `main`. Keep GitHub's free public runners. If they are
  temporarily down, run the relevant checks in `.github/workflows/ci.yml`
  locally while waiting for the required GitHub build gate.

[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
and [CircleCI Free limits](https://circleci.com/docs/guides/plans-pricing/credits/)
explain the included quota. Google Colab is for one-off experiments. It
uses a separate capped runtime allowance and is not part of this check order.
