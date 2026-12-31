import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { transformWithOxc } from 'vite';

// Real form, simulated session and single-use challenges. No network or email.
async function setup(t, captcha = true, accountsPage = false) {
  const dom = new JSDOM('<main></main>', { url: 'https://local.invalid/' });
  const calls = [];
  const auth = {
    user: { id: 'A' },
    signIn: async (...args) => calls.push(['login', ...args]),
    resetPassword: async (...args) => calls.push(['reset', ...args]),
  };
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true, recoveryAuth: auth };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else delete globalThis[key];
    }
  });
  const source = readFileSync(new URL('../src/components/collab/ReSignInModal.jsx', import.meta.url), 'utf8')
    .replace(/^import .*? from '(?!react'|\.\.\/authFlow).*';$/gm, '')
    .replace(/^import '.*\.css';$/gm, '')
    .replace("from 'react'", "from '" + import.meta.resolve('react') + "'")
    .replace(/from '\.\.\/authFlow(?:\.js)?'/, "from '" + import.meta.resolve('../src/components/authFlow.js') + "'");
  const fake = `
    const useFocusTrap = () => {}, useAuth = () => globalThis.recoveryAuth;
    const TURNSTILE_ENABLED = ${captcha};
    const usesAccountsPage = () => ${accountsPage}, openAccountsWindow = () => { globalThis.recoveryAuth.openWindow(); return true; };
    // What a person hears while it works (the real one also keeps the width).
    const BusyLabel = ({ busy, doing, children }) => <span>{busy ? doing : children}</span>;
    function TurnstileWidget({onToken, action}) {
      return <button type="button" onClick={() => onToken(action + '-token')}>{action}</button>;
    }
  `;
  const { code } = await transformWithOxc(fake + source, 'ReSignInModal.jsx', { lang: 'jsx' });
  const js = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  const Modal = (await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))).default;
  const props = { isOpen: true, prefillEmail: 'a@example.invalid', onSignedIn: () => calls.push(['success']), onCloseDocument: () => calls.push(['exit']) };
  const render = async extra => act(async () => root.render(React.createElement(Modal, { ...props, ...extra })));
  const button = text => {
    const el = [...document.querySelectorAll('button,a')].find(b => b.textContent.trim() === text);
    assert.ok(el, 'Missing ' + text);
    return el;
  };
  const click = async text => act(async () => button(text).click());
  const type = async (field, value) => act(async () => {
    const input = document.querySelector('input[type="' + field + '"]');
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await render();
  return { auth, calls, click, type, button, render };
}

test('inline recovery requires a fresh challenge, keeps the document open and returns to sign-in', async t => {
  const { calls, click, type } = await setup(t);
  await click('resignin');
  await click('Forgot password?');
  assert.equal(document.activeElement.type, 'email');
  assert.equal(document.querySelector('input[type="password"]'), null);
  await click('Send reset link');
  assert.match(document.querySelector('[role=alert]').textContent, /human/);
  assert.deepEqual(calls, []);
  await click('recover');
  await click('Send reset link');
  assert.deepEqual(calls, [['reset', 'a@example.invalid', 'recover-token']]);
  assert.match(document.querySelector('[role=status]').textContent, /If an account exists.*a@example.invalid/);
  assert.ok(document.querySelector('button[type=submit]').disabled);
  await click('Back to sign in');
  await click('Forgot password?');
  assert.ok(document.querySelector('button[type=submit]').disabled, 'switching modes must not bypass the cooldown');
  await click('Back to sign in');
  await type('password', 'sample');
  await click('Sign in');
  assert.equal(calls.length, 1);
  await click('resignin');
  await click('Sign in');
  assert.deepEqual(calls.slice(1), [['login','a@example.invalid','sample','resignin-token'], ['success']]);
});

test('reset retries require a fresh token after failure and ignore repeated submit during a request', async t => {
  const { auth, click, button } = await setup(t);
  let count = 0, reject;
  auth.resetPassword = () => { count++; return new Promise((_, fail) => { reject = fail; }); };
  await click('Forgot password?');
  await click('recover');
  await click('Send reset link');
  assert.ok(button('Sending…').disabled);
  await act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles:true, cancelable:true })));
  assert.equal(count, 1);
  await act(async () => reject(new Error('network failure')));
  assert.match(document.querySelector('[role=alert]').textContent, /connection/);
  await click('Send reset link');
  assert.equal(count, 1);
  auth.resetPassword = async () => { count++; throw new Error('private backend detail'); };
  await click('recover');
  await click('Send reset link');
  assert.equal(count, 2);
  assert.doesNotMatch(document.body.textContent, /private backend detail|password don't match/);
  assert.match(document.querySelector('[role=alert]').textContent, /reset link/);
});

test('a late reset result cannot follow an account switch, closing, or a different document', async t => {
  const { auth, calls, click, render } = await setup(t, false);
  let finish;
  auth.resetPassword = () => new Promise(resolve => { finish = resolve; });
  await click('Forgot password?');
  await click('Send reset link');
  auth.user = { id: 'B' };
  await render();
  await act(async () => finish());
  assert.ok(!document.querySelector('[role=status]'));
  assert.ok(document.querySelector('input[type=password]'));
  await render({prefillEmail:'b@example.invalid'});
  await click('Forgot password?');
  await click('Send reset link');
  await render({isOpen:false});
  await render({prefillEmail:'c@example.invalid'});
  await act(async () => finish());
  assert.equal(document.querySelector('input[type=email]').value, 'c@example.invalid');
  assert.ok(!document.querySelector('[role=status]'));
  await click('Use Google, Microsoft or another account');
  assert.deepEqual(calls, [['exit']]);
});

test('a blank email cannot send, and a sent link can be requested again after the shared cooldown', async t => {
  const { click, type, button, calls } = await setup(t, false);
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 123456 });
  await click('Forgot password?');
  await type('email', '');
  assert.ok(button('Send reset link').disabled);
  await type('email', 'b@example.invalid');
  await click('Send reset link');
  assert.deepEqual(calls, [['reset', 'b@example.invalid', '']]);
  await act(async () => t.mock.timers.tick(29000));
  assert.ok(button('Resend available in 1s').disabled);
  await act(async () => t.mock.timers.tick(1000));
  await click('Send reset link');
  assert.equal(calls.length, 2);
});

test('a matching session change during sign-in still completes the original sign-in', async t => {
  const { auth, click, type, render, calls } = await setup(t, false);
  let finish;
  auth.signIn = () => new Promise(resolve => { finish = resolve; });
  await type('password', 'sample');
  await click('Sign in');
  auth.user = { id: 'B' };
  await render();
  await act(async () => finish({ user: auth.user }));
  assert.deepEqual(calls, [['success']]);
});

test('on an app\'s kalvoe.com address the password goes in on the one sign-in page, in its own window', async t => {
  const { auth, calls, click } = await setup(t, true, true);
  auth.openWindow = () => calls.push(['window']);
  assert.equal(document.querySelector('input'), null, 'no password is typed on the app');
  await click('Sign in');
  assert.deepEqual(calls, [['window']]);
  assert.match(document.querySelector('[role="dialog"]').textContent, /small window/);
  await click('Open the window again');
  await click('Close the document');
  assert.deepEqual(calls, [['window'], ['window'], ['exit']]);
});
