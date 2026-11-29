# Survey #1844: [Tester] kalvoe.com/buy: at 390 the order card and “Continue to checkout” are clipped, and the page scrolls sideways

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1844
State when backfilled: open

## Steps taken

1. Open https://kalvoe.com/buy?app=survey signed out.
2. Set the viewport to 390×844 (Chrome DevTools device mode is enough).
3. Look at the “Your order” card on the right, including the “Continue to checkout” button, without scrolling sideways.

## What went wrong

The order card is clipped on the right, and the page has a horizontal scrollbar. In the 390 view, the product name is cut off as “Su”, the price shows as “$12” with the rest cut off, and the button reads “Continue to checkou” — the last letter and the right edge of the button sit past the visible area. The fine print under the button is clipped the same way (“You’ll pay on a secure Stripe checko”).

This is not only a tight wrap. The primary checkout control is partly offscreen, so it is a usability bug, not a Lens-only layout note.

Pass 251 at 390 had a milder Lens note (Buy product cards wrapping; a ~9 px overflow on the /pricing compare block) and recorded /buy itself as 390-wide with no wider sections. The clip on the order card and checkout button was seen in Pass 257 after #1840, on the Survey Pro checkout-ready state.

Desktop 1280×800 is fine: the same card shows “Survey Pro”, “$12 / month”, and a full “Continue to checkout” button.

No existing open issue turned up for this clip. Not the same as #1837 (footer “Buy one app” href).

Pass 257. Found by: Grok. Screenshot described, not uploaded (buy-390-survey-checkout-clipped.webp).

## What it should do

The order card, the price, and the full “Continue to checkout” label fit in the 390-wide view. The page does not scroll sideways.

## Files

- `buy-390-survey-checkout-clipped.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
