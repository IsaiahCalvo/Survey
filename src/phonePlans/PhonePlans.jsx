/**
 * PhonePlans.jsx — the plans in the iPhone apps' Settings > Subscription
 * (KAL-1087). The rules and the steps are in planRules.js.
 *
 * The two ways to pay are one button each, the same size, font and fill, ours
 * first. Apple may refuse an app whose own button is bigger, bolder or in a
 * better place than its purchase, so never style one apart from the other.
 *
 * Props: app 'survey' | 'walkthru'; store and api (planRules.js); features
 * { pro: [...], suite: [...] }, each app's own words; covered, the app's own word
 * that this person has a paid plan; onChanged, called when their plan may have
 * changed; current, the plan they have by name, for when there is nothing to sell.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import BusyLabel from '../components/BusyLabel.jsx';
import ButtonGroup from '../components/ButtonGroup.jsx';
import { failureWords } from '../utils/failureWords.js';
import {
  buyOnSite, buyWithApple, choiceName, heldName, heldWords, loadPhonePlans, managePlan,
  priceOf, PRIVACY_URL, restorePurchases, TERMS_URL, termsWords,
} from './planRules.js';
import './PhonePlans.css';

const CYCLE_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: <>Annual<em className="phone-plans__save">Save 17%</em></> },
];

const LOOKS = 5;
const LOOK_AGAIN_MS = 2000;

export default function PhonePlans({ app, store, api, features, onChanged, covered = false, current = null }) {
  const [loaded, setLoaded] = useState(null); // { accountId, email, view }
  const [failed, setFailed] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [choice, setChoice] = useState('pro');
  const [busy, setBusy] = useState(null); // 'site' | 'apple' | 'restore' | 'manage'
  const [said, setSaid] = useState(null); // { text, bad }
  const inBrowser = useRef(false);
  const run = useRef(0);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  // Read when the page loads; a plan bought here turns it on, and must not start the page over.
  const paid = useRef(covered);
  paid.current = covered;

  const load = useCallback(async ({ quiet = false } = {}) => {
    const mine = ++run.current;
    if (!quiet) { setLoaded(null); setFailed(''); }
    try {
      const next = await loadPhonePlans({ app, store, api, covered: paid.current });
      if (mine !== run.current) return null;
      setLoaded(next);
      return next;
    } catch (error) {
      if (mine === run.current && !quiet) setFailed(failureWords('Couldn’t load the plans', error));
      return null;
    }
  }, [app, store, api]);

  useEffect(() => {
    void load();
    return () => { run.current += 1; };
  }, [load]);

  // Back from our site or from Apple's own sheet: look again, with the page as it is.
  useEffect(() => {
    let left = false;
    let looking = false;
    const look = async () => {
      if (looking || document.visibilityState === 'hidden' || !inBrowser.current) return;
      looking = true;
      // Word of a payment on our site can take a few seconds to reach our server.
      for (let i = 0; i < LOOKS && !left; i += 1) {
        if (i) await new Promise((resolve) => { setTimeout(resolve, LOOK_AGAIN_MS); });
        const next = left ? null : await load({ quiet: true });
        if (next?.view.mode !== 'held') continue;
        inBrowser.current = false;
        setSaid(null);
        changed.current?.();
        break;
      }
      looking = false;
    };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    const stop = store.onChange?.(() => { inBrowser.current = true; void look(); });
    return () => {
      left = true;
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      stop?.();
    };
  }, [load, store]);

  const act = async (name, what, work) => {
    if (busy) return;
    setBusy(name);
    setSaid(null);
    try {
      const answer = await work();
      if (answer?.words) setSaid({ text: answer.words });
      if (answer?.done) {
        await load({ quiet: true });
        changed.current?.();
      }
    } catch (error) {
      setSaid({ text: failureWords(what, error), bad: true });
    } finally {
      setBusy(null);
    }
  };

  if (failed) {
    return (
      <div className="phone-plans">
        {current}
        <p className="phone-plans__said" role="alert">{failed}</p>
        <button type="button" className="phone-plans__quiet" onClick={() => load()}>Try again</button>
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="phone-plans" aria-busy="true">
        {covered && current}
        <span className="phone-plans__heard" role="status">Loading the plans</span>
        <div className="phone-plans__bone phone-plans__bone--cycle" />
        <div className="phone-plans__cards"><div className="phone-plans__bone" /><div className="phone-plans__bone" /></div>
        <div className="phone-plans__bone phone-plans__bone--button" />
        <div className="phone-plans__bone phone-plans__bone--button" />
      </div>
    );
  }

  const { view, accountId, email } = loaded;
  const words = said && <p className={`phone-plans__said${said.bad ? ' is-bad' : ''}`} role={said.bad ? 'alert' : 'status'}>{said.text}</p>;
  const restore = (
    <button
      type="button" className="phone-plans__quiet" disabled={Boolean(busy)}
      onClick={() => act('restore', 'Couldn’t restore your purchase', () => restorePurchases({ store, api }))}
    >
      <BusyLabel busy={busy === 'restore'} doing="Restoring…">Restore purchase</BusyLabel>
    </button>
  );

  if (view.mode === 'none') return current;
  if (view.mode === 'confirm') {
    return (
      <div className="phone-plans">
        <p className="phone-plans__said">Confirm your email to pick a plan. The link is in the mail we sent you when you made your account.</p>
        {restore}
      </div>
    );
  }
  if (view.mode === 'held') {
    // Outside the United States Apple lets an app say nothing of paying elsewhere.
    const canManage = view.held.source === 'apple' || view.inUs;
    return (
      <div className="phone-plans">
        {current}
        <p className="phone-plans__terms">{[`${heldName(view.held)}.`, heldWords(view.held)].join(' ')}</p>
        {words}
        {canManage && (
          <button
            type="button" className="phone-plans__quiet is-framed" disabled={Boolean(busy)}
            onClick={() => act('manage', 'Couldn’t open your plan', async () => {
              inBrowser.current = true;
              await managePlan({ held: view.held, store, api });
            })}
          >
            <BusyLabel busy={busy === 'manage'} doing="Opening…">{view.held.source === 'apple' ? 'Manage with Apple' : 'Manage billing on our website'}</BusyLabel>
          </button>
        )}
      </div>
    );
  }

  const choices = view.mode === 'app' ? ['pro'] : ['pro', 'suite'];
  const picked = choices.includes(choice) ? choice : 'pro';
  return (
    <div className="phone-plans">
      {/* One line, not the plan's card: both ways to pay must come into sight together. */}
      <p className="phone-plans__terms">
        {view.mode === 'app' ? `You have ${heldName(view.held)}. ${choiceName(app, 'pro')} is a plan of its own beside it.` : 'You’re on the Free plan.'}
      </p>
      <div className="phone-plans__cycle"><ButtonGroup label="Billing period" value={cycle} onChange={setCycle} options={CYCLE_OPTIONS} /></div>
      <div className="phone-plans__cards" role={choices.length > 1 ? 'radiogroup' : undefined} aria-label={choices.length > 1 ? 'Plan' : undefined}>
        {choices.map((key) => {
          const { price, per } = priceOf(view, key, cycle);
          const on = key === picked;
          return (
            <button
              key={key} type="button" className="phone-plans__card" disabled={Boolean(busy)}
              role={choices.length > 1 ? 'radio' : undefined} aria-checked={choices.length > 1 ? on : undefined}
              data-on={on || undefined} onClick={() => setChoice(key)}
            >
              <span className="phone-plans__name">{choiceName(app, key)}</span>
              <span className="phone-plans__price"><b>{price}</b>{per}</span>
              <span className="phone-plans__features">{(features?.[key] ?? []).map((line) => <span key={line}>{line}</span>)}</span>
            </button>
          );
        })}
      </div>
      <div className="phone-plans__pay">
        {view.siteButton && (
          <button
            type="button" className="phone-plans__buy" disabled={Boolean(busy)}
            onClick={() => act('site', 'Couldn’t open checkout', async () => {
              await buyOnSite({ app, choice: picked, cycle, email, store, api });
              inBrowser.current = true;
              return { words: 'Pay in your browser, then come back here. Your plan turns on by itself.' };
            })}
          >
            <BusyLabel busy={busy === 'site'} doing="Opening checkout…">Subscribe on our website</BusyLabel>
          </button>
        )}
        <button
          type="button" className="phone-plans__buy" disabled={Boolean(busy)}
          onClick={() => act('apple', 'Couldn’t reach the App Store', () => buyWithApple({ app, choice: picked, cycle, accountId, store, api }))}
        >
          <BusyLabel busy={busy === 'apple'} doing="Waiting for Apple…">Subscribe with Apple</BusyLabel>
        </button>
      </div>
      {words}
      <p className="phone-plans__terms">{termsWords(view, picked, cycle)}</p>
      <div className="phone-plans__foot">
        {restore}
        <button type="button" className="phone-plans__quiet" onClick={() => store.call('open', { url: TERMS_URL })}>Terms</button>
        <button type="button" className="phone-plans__quiet" onClick={() => store.call('open', { url: PRIVACY_URL })}>Privacy</button>
      </div>
    </div>
  );
}
