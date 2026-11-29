# Survey #1837: [Tester] kalvoe.com: “Buy one app” in the footer always goes to Survey, including on Walkthru and Plot pages

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1837
State when backfilled: open

## Steps taken

1. Open https://kalvoe.com/walkthru or https://kalvoe.com/plot signed out.
2. In the footer Buy column, click "Buy one app" (or inspect the href).

## What went wrong

On both /walkthru and /plot, footer "Buy one app" is `/buy?app=survey`. Opening it pre-selects Survey on the Buy page, not the app you were just reading about.

This is hardcoded in the shared footer in `scripts/build-suite-site.mjs` (`<a href="/buy?app=survey">Buy one app</a>`), so the same Survey href is baked into every generated page, including the suite home and Pricing.

Left open. Screenshots described, not uploaded (the Buy page with Plot selected was reached via the correct "Buy Plot" control, not this footer link). Pass 251.

## What it should do

"Buy one app" on a Walkthru page goes to Walkthru (or to a neutral /buy). On a Plot page it goes to Plot (or /buy). The page's own "Buy Walkthru" / "Buy Plot" buttons already do this correctly (`/buy?app=walkthru` and `/buy?app=plot`).

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.

## Recapture review

These Pass 251 shots were not named in the original issue. d-buy-survey-yearly.webp shows the Buy page with Survey pre-selected; d-buy-plot.webp is the same page with Plot selected from the correct “Buy Plot” control, for contrast. No secrets.
