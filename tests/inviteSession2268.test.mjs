import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

const require = createRequire(import.meta.url);
const reactUrl = (name) => JSON.stringify(pathToFileURL(require.resolve(name)).href);
const AuthContext = React.createContext(null);
const projectId = '11111111-1111-4111-8111-111111111111';
const user = { id: 'invitee', email: 'viewer@example.test' };
const token = 'project-invite-token';

test('invite waits for session restore and opens the project with the signed-in account', async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: `https://survey.kalvoe.com/invite/${token}` });
  const calls = [];
  const destinations = [];
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    inviteFixture: { AuthContext, calls, destinations, projectId },
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.querySelector('#root'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });

  const url = new URL('../src/home/InviteAcceptPage.jsx', import.meta.url);
  const source = (await readFile(url, 'utf8'))
    .replace("from 'react'", `from ${reactUrl('react')}`)
    .replace(/import \{[^}]+\} from '(\.\.\/utils\/[^']+)';/g, (line, path) =>
      line.replace(path, new URL(path + (path.endsWith('.js') ? '' : '.js'), url).href))
    .replace("import { AuthContext } from '../contexts/AuthContext';", 'const { AuthContext, calls, destinations, projectId } = globalThis.inviteFixture;')
    .replace("import { acceptDocumentInvite } from '../services/documentInviteService';", "const acceptDocumentInvite = async () => ({ status: 'invalid' });")
    .replace("import { acceptProjectInvite } from '../services/projectInviteService';", "const acceptProjectInvite = async (token) => { calls.push(token); return { status: 'accepted', projectId, effectiveRole: 'viewer' }; };")
    .replace("import { acceptTemplateInvite } from '../services/templateInviteService';", "const acceptTemplateInvite = async () => { throw new Error('Unexpected template accept'); };")
    .replace("import { supabase } from '../supabaseClient';", "const supabase = { auth: { signOut: () => { calls.push('signOut'); } } };")
    .replace("import { C } from '../uiPalette';", 'const C = {};')
    .replace("import { SUITE_ACCOUNT_NAME } from '../suite/suiteName.js';", "const SUITE_ACCOUNT_NAME = 'Kal Voe account';")
    .replace("import FinishAccountCard from './FinishAccountCard';", 'const FinishAccountCard = () => null;')
    .replace("import { needsAccountFinish } from './finishAccount';", 'const needsAccountFinish = () => false;')
    .replace("import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';", 'const useLoadAgainWhenBack = () => {};')
    .replace("import './lonePage.css';", '');
  const browser = 'const window = { localStorage: globalThis.window.localStorage, location: { ...globalThis.window.location, assign: (url) => destinations.push(url) } };';
  const { code } = await transformWithOxc(source + '\n' + browser, 'InviteAcceptPage.jsx', { lang: 'jsx' });
  const js = code.replaceAll('"react/jsx-runtime"', reactUrl('react/jsx-runtime'));
  const { default: InviteAcceptPage } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const render = (value) => act(async () => {
    root.render(React.createElement(AuthContext.Provider, { value }, React.createElement(InviteAcceptPage)));
  });

  await render({ loading: true, user: null });
  assert.match(dom.window.document.body.textContent, /Checking invite/);
  assert.doesNotMatch(dom.window.document.body.textContent, /Sign in to accept/);
  assert.deepEqual(calls, []);

  await render({ loading: false, restoringStoredSession: true, user });
  assert.match(dom.window.document.body.textContent, /Checking invite/);
  assert.deepEqual(calls, []);

  await render({ loading: false, restoringStoredSession: false, user });
  assert.match(dom.window.document.body.textContent, /You now have viewer access to this project/);
  assert.deepEqual(calls, [token]);
  assert.equal(dom.window.localStorage.getItem('kal31_pending_invite_token'), null);
  await act(async () => {
    [...dom.window.document.querySelectorAll('button')].find((button) => button.textContent === 'Open project').click();
  });
  assert.equal(new URL(destinations[0], dom.window.location.href).searchParams.get('project'), projectId);

  await render({ loading: false, user: null });
  assert.match(dom.window.document.body.textContent, /Sign in to accept this invite/);
  assert.deepEqual(calls, [token]);
});
