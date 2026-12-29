// Back from Stripe's checkout. The address says ?billing=success or
// ?billing=cancelled; read it once and take it off, so a reload or a copied
// link does not say it again. Then tell the buyer what they have: without it
// nothing in the app says that the trial or the plan started.
const WAIT_MS = 3000;
const TRIES = 7; // Stripe's notice can land some seconds after the buyer does

export function takeCheckoutReturn(win = typeof window === 'undefined' ? null : window) {
  if (!win?.location) return null;
  const url = new URL(win.location.href);
  const result = url.searchParams.get('billing');
  if (result !== 'success' && result !== 'cancelled') return null;
  url.searchParams.delete('billing');
  win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  return result;
}

const planWord = (tier) => (tier === 'enterprise' ? 'Enterprise' : 'Pro');

/** What to say for a user_subscriptions row, or null while it is not on yet. */
export function planStartedText(row) {
  if (!row || !row.tier || row.tier === 'free') return null;
  if (row.status === 'trialing') return `Your ${planWord(row.tier)} trial has started. We emailed you the details.`;
  if (row.status === 'active') return `Your ${planWord(row.tier)} plan is on.`;
  return null;
}

export async function announcePlan({ readPlan, refreshTier, say, isCancelled = () => false, wait = (ms) => new Promise((done) => { setTimeout(done, ms); }) }) {
  for (let i = 0; i < TRIES; i += 1) {
    if (i > 0) await wait(WAIT_MS);
    if (isCancelled()) return;
    const text = planStartedText(await readPlan().catch(() => null));
    if (isCancelled()) return;
    if (text) {
      await refreshTier();
      say(text, 'success');
      return;
    }
  }
  say('Checkout is done. Your plan turns on in a few minutes.', 'info');
}
