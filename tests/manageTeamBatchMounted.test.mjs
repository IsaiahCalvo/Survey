import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { transformWithOxc } from 'vite';

// Exercise the real member list, permissions, search and toolbar. No service
// modules are loaded, and no invitations, emails or role updates leave this test.
async function setup(t) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' });
  const calls = [];
  const api = {
    people: ['Ali', 'Bo', 'Cam'].map(name => ({ user_id: name, name, email: name + '@example.invalid', role: 'viewer' })),
    fail: '',
    closed: 0,
    invites: [{ id: 'i1', target_email: 'zed@example.invalid', role: 'viewer' }, { id: 'i2', target_email: null, role: 'viewer' }],
    write: async (_project, id, role) => {
      calls.push([id, role]);
      if (id === api.fail) return { success: false, error: 'Request refused' };
      if (role) api.people.find(p => p.user_id === id).role = role;
      else api.people = api.people.filter(p => p.user_id !== id);
      return { success: true };
    },
  };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true, teamMock: api };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  });
  const src = readFileSync(new URL('../src/home/ManageTeamModal.jsx', import.meta.url), 'utf8')
    .replace(/^import [^;]+;$/gm, '');
  const mocks = `
    import React from '${import.meta.resolve('react')}';
    import {useVisibleProjectSelection} from '${import.meta.resolve('../src/home/useVisibleProjectSelection.js')}';
    import {menuAtButton,menuRowHeight} from '${import.meta.resolve('../src/utils/menuItems.js')}';
    import {failureWords} from '${import.meta.resolve('../src/utils/failureWords.js')}';
    import useLoadAgainWhenBack from '${import.meta.resolve('../src/hooks/useLoadAgainWhenBack.js')}';
    const api = globalThis.teamMock, C = {}, AuthContext = React.createContext({ user: { id:'owner' } });
    const getProjectCollaborators = async () => ({data: api.people}), listProjectInvites = async () => ({data:[]});
    const removeProjectCollaborator = api.write, updateProjectCollaboratorRole = api.write;
    const sendPermissionChangedEmail = async () => {}, sendAccessRemovedEmail = async () => {};
    const SortArrow = () => null, MotionPresence = ({children}) => children, Icon = () => null, DismissBarrier = Icon, searchBoxPasses = () => '';
    const useDialogGrow = () => {}, useFocusTrap = (_ref, open, opts) => { if (open && opts?.avoidTextFields) api.escape = opts.onEscape; }, isFeatureOn = () => false, useWalkthruPlan = () => false, visibleOpenInvites = () => api.invites || [];
    const buildInviteUrl = (inv) => inv.id;
    const useTooltip = () => () => ({}), roleNamesHighToLow = () => ['Owner', 'Editor', 'Viewer'];
    const keyboardControlProps = () => ({}), checkboxProps = (v) => ({role:'checkbox', 'aria-checked':v});
    const USER_INITIALS_INK = '#000', userColorFill = () => '#fff', presenceInitials = name => name[0];
  `;
  const { code } = await transformWithOxc(mocks+src, 'ManageTeamModal.jsx', {lang:'jsx'});
  const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  const Modal = (await import('data:text/javascript;base64,' + Buffer.from(built + '\n// ' + t.name).toString('base64'))).default;
  await act(async () => root.render(React.createElement(Modal, {
    open: true, onClose: () => { api.closed += 1; }, project: { id: 'test', name: 'Test' }, members: [{ id: 'owner', role: 'Owner', name: 'Owner' }],
  })));
  const click = label => act(async () => [...document.querySelectorAll('button')].find(b =>
    b.textContent === label || b.getAttribute('aria-label') === label).click());
  const search = text => act(async () => {
    const input = document.querySelector('input[placeholder^="Find a teammate"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', {bubbles:true}));
  });
  await click('Select');
  await click('All');
  return {api, calls, click, search};
}

test('filtered team removal drops hidden people permanently when search is cleared', async t => {
  const {calls, click, search} = await setup(t);
  await search('Cam');
  assert.equal(document.querySelectorAll('[data-kal31-project-member]').length, 1);
  await search('');
  await click('Remove from team');
  assert.deepEqual(calls, [['Cam', undefined]]);
});

test('a refused role update stops the batch, preserves the error and leaves only unfinished rows to retry', async t => {
  const {api, calls, click} = await setup(t);
  api.fail = 'Bo';
  await click('Change role');
  await click('Editor');
  assert.deepEqual(calls, [['Ali','editor'], ['Bo','editor']]);
  assert.match(document.body.textContent, /Request refused/);
  assert.equal(document.querySelectorAll('[aria-checked=true]').length, 2);
  api.fail = '';
  await click('Change role');
  await click('Editor');
  assert.deepEqual(calls.slice(2), [['Bo','editor'], ['Cam','editor']]);
});

test('failed removal stops after the first refusal without losing the remaining selection', async t => {
  const {api, calls, click} = await setup(t);
  api.fail = 'Bo';
  await click('Remove from team');
  assert.deepEqual(calls, [['Ali', undefined], ['Bo', undefined]]);
  assert.match(document.body.textContent, /Removed 1 person.*Request refused/);
  assert.equal(document.querySelectorAll('[aria-checked=true]').length, 2);
  api.fail = '';
  await click('Remove from team');
  assert.deepEqual(calls.slice(2), [['Bo', undefined], ['Cam', undefined]]);
  assert.equal(document.querySelectorAll('[data-kal31-project-member]').length, 1);
});

test('Find a teammate narrows the Pending rows too (#2606)', async t => {
  const {search} = await setup(t);
  const rows = () => [...document.querySelectorAll('[data-kal31-project-invite]')].map((el) => el.dataset.kal31ProjectInvite);
  assert.deepEqual(rows(), ['i1', 'i2']);
  await search('Cam');
  assert.deepEqual(rows(), []);
  await search('zed@');
  assert.deepEqual(rows(), ['i1']);
  await search('');
  assert.deepEqual(rows(), ['i1', 'i2']);
});

test('Escape ends typing in the search box first, then closes the dialog (#2603)', async t => {
  const {api} = await setup(t);
  const input = document.querySelector('input[placeholder^="Find a teammate"]');
  await act(async () => input.focus());
  await act(async () => api.escape());
  assert.notEqual(document.activeElement, input);
  assert.equal(api.closed, 0);
  await act(async () => api.escape());
  assert.equal(api.closed, 1);
});
