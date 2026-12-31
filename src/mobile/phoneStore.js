// The App Store in Survey's iPhone app (KAL-1087). The page reaches it through
// the app's own small plugin (ios/App/App/KalvoeStore.swift); the shared plans
// page and its steps are in src/phonePlans. A browser, an Android phone and an
// iPhone app from before this have no plugin, and show a plan by its name alone.
import { setPhonePlansOpen, buildBillingReturnUrl } from '../utils/accountPlatform.js';
import { followPhoneStore, plansApi } from '../phonePlans/planRules.js';

const PLUGIN = 'KalvoeStore';

export const hasPhoneStore = (win = typeof window === 'undefined' ? null : window) => {
  const cap = win?.Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap.PluginHeaders?.some((header) => header?.name === PLUGIN));
};

/** The store, as planRules.js asks for it, over the plugin `load` finds. */
export function makePhoneStore(load) {
  let holder = null;
  const plugin = () => { holder ??= load(); return holder; };
  return {
    call: async (method, args = {}) => (await plugin()).plugin.run({ method, args }),
    onChange: (listener) => {
      let stopped = false;
      const handle = plugin().then(({ plugin: found }) => found.addListener('change', () => { if (!stopped) listener(); }));
      handle.catch(() => {});
      return () => { stopped = true; handle.then((h) => h.remove(), () => {}); };
    },
  };
}

export const phoneStore = makePhoneStore(async () => {
  const { registerPlugin } = await import('@capacitor/core');
  // Capacitor's plugin object answers every property, `then` too: keep it in a holder.
  return { plugin: registerPlugin(PLUGIN) };
});

/** Our server, as planRules.js asks for it. */
export const surveyPlansApi = (supabase) => {
  const api = plansApi(supabase, async () => {
    const { url } = await api.invoke('create-portal-session', { returnUrl: buildBillingReturnUrl() });
    if (!url) throw new Error('No billing address.');
    return url;
  });
  return api;
};

/** For a signed-in person on an iPhone (planRules.js). Returns a function that stops. */
export const followSurveyStore = ({ store = phoneStore, api, onPlan }) => (
  followPhoneStore({ app: 'survey', store, api, onPlan, onOpen: setPhonePlansOpen })
);
