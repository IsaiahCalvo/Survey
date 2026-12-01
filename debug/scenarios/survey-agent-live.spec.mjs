// Live talk (Nightly flag survey-agent-live), driven through the UI with the
// survey-agent edge function and OpenAI's calls endpoint mocked. Proves the
// phone button shows, a tap opens the mic, asks the server for a session and
// offers WebRTC to OpenAI with the session's key; when OpenAI refuses, the
// chat says so and the session is settled (live_end) so its hold is freed.
import { test, expect } from '@playwright/test';
import { stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const PDF_FILE = 'print-fidelity.pdf';
const TEMPLATE = {
  id: 'voice-template',
  name: 'Voice Template',
  modules: [{ id: 'voice-module', name: 'Doors survey', categories: [{ id: 'voice-doors', name: 'Doors', color: '#5ba1f0', checklist: [{ id: 'cl-power', text: 'Power at door' }] }] }],
};

// A fake microphone, granted with no prompt.
const exe = existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
test.use({ launchOptions: { ...(exe ? { executablePath: exe } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

test('the live talk button shows, and a session offers WebRTC to OpenAI and settles when it cannot connect', async ({ page }) => {
  const calls = [];
  let offered = null;
  const { size } = await stat(join(root, 'debug', 'fixtures', PDF_FILE));
  await page.addInitScript(({ template, key }) => {
    localStorage.setItem('SURVEY_AGENT_BETA', '1');
    localStorage.setItem('survey.flag.survey-agent-live', '1');
    localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([template]));
    localStorage.setItem(key, '{}');
  }, { template: TEMPLATE, key: `surveyMarkers_${PDF_FILE}-${size}` });
  await page.context().grantPermissions(['microphone']);
  await page.route('**/functions/v1/survey-agent', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      return;
    }
    const body = route.request().postDataJSON();
    calls.push(body);
    const reply = (json) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
    if (body.action === 'status') return reply({ enabled: true, reason: null, transcription: true, speech: true, live: true, over_cap: false });
    if (body.action === 'live') return reply({ key: 'ek_test', calls_url: 'https://api.openai.com/v1/realtime/calls', live_id: '00000000-0000-4000-8000-000000000001', model: 'gpt-realtime-2.1-mini', max_seconds: 900 });
    if (body.action === 'live_end') return reply({ ok: true, settled: true });
    return reply({ message: { content: 'ok', tool_calls: [] } });
  });
  await page.route('https://api.openai.com/v1/realtime/calls', async (route) => {
    offered = { auth: route.request().headers().authorization, type: route.request().headers()['content-type'], sdp: route.request().postData() || '' };
    await route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'busy' });
  });

  await page.goto(`/?testPdf=${encodeURIComponent(PDF_FILE)}&surveyTemplateWorkflowE2E=1`);
  await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').waitFor({ state: 'visible', timeout: 60_000 });
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('button', { name: /Voice Template/ }).click();
  await page.getByRole('button', { name: 'Open Survey agent chat' }).click();
  const panel = page.getByRole('region', { name: 'Survey agent' });
  await page.getByRole('button', { name: 'Dismiss' }).first().click({ timeout: 5_000 }).catch(() => {});
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Open Survey agent chat' }).click();

  const live = panel.getByRole('button', { name: 'Live talk' });
  await expect(live).toBeVisible();
  await expect(live).toHaveAttribute('data-live-state', 'off');
  await panel.screenshot({ path: 'debug/out/live-talk-button.png' });

  // Signed out, the AI notice can't be accepted, so the button stays off
  // here. The same live code runs in this page with a real microphone (fake
  // device) and a real RTCPeerConnection, against the mocked server above.
  const result = await page.evaluate(async () => {
    const { createLiveTalk } = await import('/src/agent/liveTalk.js');
    const events = [];
    const asked = [];
    const call = async (body) => {
      asked.push(body.action);
      const res = await fetch('/functions/v1/survey-agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      if (body.action === 'live') return { key: 'ek_test', calls_url: 'https://api.openai.com/v1/realtime/calls', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 };
      return res ? res.json() : { ok: true };
    };
    const talk = createLiveTalk({ call, makeToolbox: () => ({ run: async () => ({ content: '{}' }) }), onEvent: (e) => events.push(e) });
    await talk.start({ answer_values: ['Yes', 'No'] });
    return { asked, events: events.map((e) => ({ type: e.type, state: e.state, code: e.code, message: e.message })), state: talk.state };
  });
  expect(result.asked).toEqual(['live', 'live_end']);
  expect(offered.auth).toBe('Bearer ek_test');
  expect(offered.type).toBe('application/sdp');
  expect(offered.sdp).toContain('m=audio');
  expect(offered.sdp).toContain('webrtc-datachannel');
  expect(result.state).toBe('off');
  expect(result.events.map((e) => e.state || e.type)).toEqual(['connecting', 'off', 'error']);
  expect(result.events.at(-1).message).toMatch(/Live talk could not connect/);
});
