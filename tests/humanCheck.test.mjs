// KAL-1086: the "are you a person?" check works from every address, and only
// when the sign-in server asks for it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { onRequest } from '../functions/_middleware.js';
import { APP_CSP, TEAMS_CSP } from '../functions/_lib/securityHeaders.js';
import { DEFAULT_TURNSTILE_SITE_KEY } from '../src/components/turnstileConfig.js';
import { authAnswerWithin, authErrorMessage } from '../src/components/authFlow.js';
import { askHuman, withHumanCheck } from '../src/utils/humanCheck.js';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const refused = { data: { session: null }, error: { code: 'captcha_failed', message: 'captcha protection: request disallowed (no captcha_token found)' } };

test('nobody is asked until the server asks, then every call brings a pass', async () => {
  const passes = [];
  const call = (on) => async (pass) => { passes.push(pass); return on && !pass ? refused : { data: 'in', error: null }; };
  let asked = 0;
  const ask = async () => { asked += 1; return `pass-${asked}`; };
  assert.equal((await withHumanCheck(call(false), { ask })).data, 'in');
  assert.equal(asked, 0);
  assert.equal((await withHumanCheck(call(true), { ask })).data, 'in');
  assert.equal((await withHumanCheck(call(true), { ask })).data, 'in');
  assert.deepEqual(passes, ['', '', 'pass-1', 'pass-2']);
  // A check that did not finish says so, and the server is not asked again.
  const stopped = await withHumanCheck(call(true), { ask: async () => '' });
  assert.equal(stopped.error.code, 'human_check_failed');
  assert.match(authErrorMessage(stopped.error), /did not finish/);
  assert.equal(passes.length, 4);
  // Another refusal is the server's own answer.
  const wrong = { data: null, error: { code: 'invalid_credentials' } };
  assert.equal(await withHumanCheck(async () => wrong, { pass: 'x', ask }), wrong);
});

test('a wait for the server waits for the person at the check', async () => {
  const slow = withHumanCheck(async (pass) => (pass ? { data: 'in' } : refused), {
    ask: () => new Promise((resolve) => { setTimeout(() => resolve('p'), 60); }),
  });
  assert.equal((await authAnswerWithin(slow, 20)).data, 'in');
  await assert.rejects(authAnswerWithin(new Promise(() => {}), 20), { name: 'AuthTimeoutError' });
});

test('the check hides until a press is wanted, and takes answers from its own frame only', async () => {
  const { window } = new JSDOM('<!doctype html><html data-theme="light"><body></body></html>', { url: 'https://survey.kalvoe.com/' });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const passed = askHuman({ action: 'login', win: window });
  const box = window.document.querySelector('[data-human-check]');
  const frame = box.querySelector('iframe');
  assert.equal(frame.src, 'https://accounts.kalvoe.com/check?action=login&theme=light');
  assert.equal(box.style.opacity, '0');
  const say = (data, more = {}) => {
    const event = new window.MessageEvent('message', { data: { kalvoe: 'human-check', ...data }, origin: 'https://accounts.kalvoe.com', source: frame.contentWindow, ...more });
    window.dispatchEvent(event);
  };
  say({ pass: 'forged' }, { origin: 'https://evil.test' });
  say({ pass: 'forged' }, { source: window });
  say({ show: true });
  assert.equal(box.open, true);
  assert.equal(box.style.opacity, '');
  say({ pass: 'real' });
  assert.equal(await passed, 'real');
  assert.equal(window.document.querySelector('[data-human-check]'), null);

  const stopped = askHuman({ win: window });
  window.document.querySelector('[data-human-check] button').click();
  assert.equal(await stopped, '');
});

test('the check page may stand in our apps\' frames, and has nothing else in it', async () => {
  const env = { ASSETS: { fetch: async (request) => (new URL(request.url).pathname === '/human-check'
    ? new Response('CHECK', { headers: { 'content-type': 'text/html', 'x-frame-options': 'DENY' } }) : new Response('', { status: 404 })) } };
  const answer = await onRequest({ request: new Request('https://accounts.kalvoe.com/check?action=login'), env, params: {}, waitUntil() {}, next: async () => new Response('', { status: 404 }) });
  assert.equal(await answer.text(), 'CHECK');
  assert.equal(answer.headers.get('x-frame-options'), null);
  const csp = answer.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors [^;]*https:\/\/\*\.kalvoe\.com[^;]* file:/);
  for (const policy of [APP_CSP, TEAMS_CSP]) assert.match(policy, /frame-src [^;]*https:\/\/accounts\.kalvoe\.com/);
  assert.ok(read('../public/human-check.js').includes(DEFAULT_TURNSTILE_SITE_KEY));
  assert.doesNotMatch(read('../public/human-check.html'), /<script>|onload=/);
});
