// KAL-1046: words that tell a Free user to upgrade come with a way to do it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isSettingsSection, settingsSectionAsked, settingsSections } from '../src/home/settingsSections.js';
import { seePlansAction, showNeedsPro } from '../src/utils/surveyNeedsPro.js';

const web = () => Object.assign(new EventTarget(), {});
const ios = () => Object.assign(new EventTarget(), { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } });
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('See plans opens Settings on Subscription, and is left out of the phone apps', () => {
  const win = web();
  let tab = null;
  win.addEventListener('survey:open-settings', (event) => { tab = event.detail.tab; });
  seePlansAction(win).onClick();
  assert.equal(tab, 'subscription');
  assert.equal(seePlansAction(ios()), null);
});

test('a Pro tool\'s message carries See plans', (t) => {
  const had = globalThis.window;
  const win = web();
  globalThis.window = win;
  t.after(() => { if (had === undefined) delete globalThis.window; else globalThis.window = had; });
  const shown = [];
  win.addEventListener('app-toast', (event) => shown.push(event.detail));
  showNeedsPro('OneDrive is part of the Pro plan.', win);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].action.label, 'See plans');
});

test('both invite windows show it beside the Free plan words', () => {
  for (const file of ['src/home/ShareModal.jsx', 'src/home/ManageTeamModal.jsx']) {
    assert.match(read(file), /\{!canInvite && <SeePlansLink \/>\}/, file);
  }
});

test('the address Plot sends a Free user to opens Plan and billing', () => {
  const hub = read('src/home/SurveyHub.jsx');
  assert.match(hub, /if \(!want \|\| !isSettingsSection\(want\)\) return;/);
  for (const asked of ['subscription', 'plan', 'company', 'notifications']) assert.equal(isSettingsSection(asked), true, asked);
  assert.equal(isSettingsSection('constructor'), false);
  assert.equal(settingsSectionAsked('subscription', settingsSections('survey', { signedIn: true })), 'plan');
  assert.match(hub, /setSettingsTab\(want\);\s*setSettingsOpen\(true\);/);
});
