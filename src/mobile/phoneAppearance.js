// The phone's own parts - its clock and bars, keyboard, share sheet and the
// "Match system" answer - take the app's Light, Dark or Match system
// (Settings -> General -> Appearance, src/appearance.js). The page can't set
// them itself, so it tells the phone app: the Expo shell by message
// (mobile-expo/App.tsx), the store builds through their own small plugin
// (ios/App/App/AppDelegate.swift, android SurveyAppearancePlugin.java). A
// browser, and a phone app from before this, leave it out.
import { APPEARANCE_CHANGED_EVENT, readAppearance } from '../appearance.js';
import { inExpoShell } from './expoShellFiles.js';

export const PHONE_APPEARANCE_MESSAGE = 'survey:appearance';
const PLUGIN = 'SurveyAppearance';

async function capacitorPlugin(cap) {
  if (!cap?.isNativePlatform?.() || !cap.PluginHeaders?.some((h) => h?.name === PLUGIN)) return null;
  const { registerPlugin } = await import('@capacitor/core');
  // Capacitor's plugin object answers every property, `then` too: keep it in a holder.
  return { plugin: registerPlugin(PLUGIN) };
}

export async function tellPhoneAppearance(appearance, win = globalThis, load = capacitorPlugin) {
  try {
    if (inExpoShell(win)) {
      win.ReactNativeWebView.postMessage(JSON.stringify({ type: PHONE_APPEARANCE_MESSAGE, appearance }));
      return;
    }
    const holder = await load(win.Capacitor);
    await holder?.plugin.set({ appearance });
  } catch { /* the page keeps its own colours either way */ }
}

/** Tells the phone the saved choice now, and each change of it. */
export function installPhoneAppearance(win = globalThis, tell = tellPhoneAppearance) {
  win.addEventListener?.(APPEARANCE_CHANGED_EVENT, (event) => { void tell(event.detail?.appearance ?? readAppearance(), win); });
  void tell(readAppearance(win.localStorage), win);
}
