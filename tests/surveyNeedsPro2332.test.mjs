// #2332: a Free user who presses Survey gets one toast with one way forward,
// and the Survey panel (whose empty picker offered New template) stays shut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { surveyNeedsProToast, SURVEY_NEEDS_PRO_TOAST_ID } from '../src/utils/surveyNeedsPro.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('web: one message with See plans, one id so presses never stack', () => {
  const events = [];
  const win = { dispatchEvent: (e) => events.push(e) };
  const { message, options } = surveyNeedsProToast(win);
  assert.equal(message, 'Survey templates are part of Pro. Upgrade to use them.');
  assert.equal(options.id, SURVEY_NEEDS_PRO_TOAST_ID);
  assert.equal(options.action.label, 'See plans');
  options.action.onClick();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'survey:open-settings');
  assert.deepEqual(events[0].detail, { tab: 'subscription' });
});

test('store apps: no upgrade words and no plans link', () => {
  const win = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' }, dispatchEvent() {} };
  const { message, options } = surveyNeedsProToast(win);
  assert.equal(message, 'Survey templates are part of Pro.');
  assert.equal(options.action, undefined);
});

test('the viewer, the desktop rail and the phone dock keep Survey shut on Free', () => {
  const viewer = read('../src/PDFViewer.jsx');
  // Free opens Survey only on a walk a Pro account shared to it (#2226, sharedWalkOnFree2226.test.mjs),
  // or to look at devices that wait for a Category (KAL-1005, waitingDevices1005.test.mjs).
  assert.match(viewer, /if \(!features\?\.advancedSurvey && !sharedWalkOpenRef\.current && !waitingOnlyRef\.current\) \{\s*showSurveyNeedsPro\(\);\s*return;/);
  const rail = read('../src/SurveySpacesRail.jsx');
  assert.match(rail, /if \(isSurveyPanelCollapsed && !showSurveyPanel && !features\?\.advancedSurvey\) \{\s*handleSurveyToggle\(\);\s*return;\s*\}\s*setRailIconHover\(null\);/);
  const shell = read('../src/AppShell.jsx');
  assert.equal((shell.match(/!rightRailApi\.features\.advancedSurvey/g) || []).length, 2);
});
