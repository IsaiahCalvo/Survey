// The phone's own clock, bars and sheets take the app's Light, Dark or Match
// system (src/mobile/phoneAppearance.js), in the Expo shell and the store builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APPEARANCE_CHANGED_EVENT, APPEARANCE_KEY } from '../src/appearance.js';
import { installPhoneAppearance, tellPhoneAppearance } from '../src/mobile/phoneAppearance.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the Expo shell hears the saved choice, then each change', () => {
  const heard = [];
  const win = new EventTarget();
  win.localStorage = { getItem: (key) => (key === APPEARANCE_KEY ? 'light' : null) };
  win.ReactNativeWebView = { postMessage: (raw) => heard.push(JSON.parse(raw)) };
  installPhoneAppearance(win);
  win.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED_EVENT, { detail: { appearance: 'system' } }));
  assert.deepEqual(heard, [
    { type: 'survey:appearance', appearance: 'light' },
    { type: 'survey:appearance', appearance: 'system' },
  ]);
});

test('a store build hears it through its plugin; a browser and an older build are left alone', async () => {
  const set = [];
  await tellPhoneAppearance('light', {}, async () => ({ plugin: { set: (value) => set.push(value) } }));
  assert.deepEqual(set, [{ appearance: 'light' }]);
  await tellPhoneAppearance('light', {});
  await tellPhoneAppearance('light', { Capacitor: { isNativePlatform: () => true, PluginHeaders: [] } });
});

test('no phone app pins one mode any more', () => {
  const plist = read('../ios/App/App/Info.plist');
  assert.doesNotMatch(plist, /<key>UIUserInterfaceStyle<\/key>/);
  assert.match(plist, /<key>UIViewControllerBasedStatusBarAppearance<\/key>\s*<true\/>/);
  assert.match(read('../ios/App/App/Base.lproj/Main.storyboard'), /customClass="SurveyViewController" customModule="App"/);
  assert.match(read('../android/app/src/main/java/com/kalvoe/survey/MainActivity.java'), /registerPlugin\(SurveyAppearancePlugin\.class\);\s*super\.onCreate/);
  // On Android the page asks the phone's own mode for Match system: only the bars take the choice.
  assert.doesNotMatch(read('../android/app/src/main/java/com/kalvoe/survey/SurveyAppearancePlugin.java'), /setDefaultNightMode/);
  assert.match(read('../mobile-expo/App.tsx'), /if \(Platform\.OS === 'ios'\) Appearance\.setColorScheme/);
  assert.equal(JSON.parse(read('../mobile-expo/app.json')).expo.userInterfaceStyle, 'automatic');
  assert.match(read('../mobile-expo/App.tsx'), /<StatusBar style=\{theme === 'light' \? 'dark' : 'light'\} \/>/);
});
