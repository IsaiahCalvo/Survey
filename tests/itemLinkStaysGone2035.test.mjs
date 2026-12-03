// #2035: the "assigned to you" email link (?project=&item=&kind=) came back
// into the address after it opened the item, on desktop and the Android app.
// The sign-in dialog owns a home history entry (installHomeBack). SurveyHub
// drops the link from that top entry once signed in; when the dialog closed,
// the entry came off with a quiet back and the entry below, still holding
// the link, was shown again. The address set on our entry now carries down.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  installHomeBack, installViewerBack, pushBackLayer, resetBackNavigationForTests,
} from '../src/utils/backNavigation.js';
import { readItemLink, withoutItemLink } from '../src/projectItems/itemLink.js';

const ORIGIN = 'https://surveytool.app';
const LINK = `${ORIGIN}/?project=11111111-1111-4111-8111-111111111111&item=22222222-2222-4222-8222-222222222222&kind=issue`;

// A browser-like window: each entry keeps its own address; back lands later.
function fakeWindow(href) {
  const entries = [{ state: null, href }];
  let index = 0;
  let pending = 0;
  const listeners = [];
  const resolve = (url) => (url ? new URL(url, entries[index].href).href : entries[index].href);
  const win = {
    location: { get href() { return entries[index].href; } },
    history: {
      get state() { return entries[index].state; },
      pushState(state, _t, url) { const next = resolve(url); entries.splice(index + 1); entries.push({ state, href: next }); index += 1; pending = index; },
      replaceState(state, _t, url) { entries[index] = { state, href: resolve(url) }; },
      back() {
        pending -= 1;
        const target = pending;
        setTimeout(() => {
          if (target < 0) { win.left = true; return; }
          index = target;
          let stopped = false;
          const event = { stopImmediatePropagation() { stopped = true; } };
          for (const l of [...listeners.filter((x) => x.capture), ...listeners.filter((x) => !x.capture)]) {
            if (stopped) break;
            l.fn(event);
          }
        }, 0);
      },
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    addEventListener(type, fn, capture) { if (type === 'popstate') listeners.push({ fn, capture: !!capture }); },
    removeEventListener(type, fn) { const i = listeners.findIndex((x) => x.fn === fn); if (i !== -1) listeners.splice(i, 1); },
    get depth() { return index; },
    left: false,
  };
  return win;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('#2035: the email link stays gone after the sign-in dialog closes', async () => {
  resetBackNavigationForTests();
  const win = fakeWindow(LINK);
  const removeHome = installHomeBack(win);
  const closeSignIn = pushBackLayer(() => {});
  assert.equal(win.depth, 1, 'the sign-in dialog owns an entry');
  // Signed in: SurveyHub reads the link and drops it from the address.
  assert.ok(readItemLink(win.location.href));
  win.history.replaceState(win.history.state, '', withoutItemLink(win.location.href));
  closeSignIn();
  await wait(400); // the home entry comes off 300ms later, then back lands
  assert.equal(win.depth, 0, 'the dialog entry came off');
  assert.equal(win.left, false, 'still in Survey');
  assert.equal(readItemLink(win.location.href), null, 'the link did not come back');
  assert.equal(new URL(win.location.href).searchParams.has('item'), false);
  removeHome();
  resetBackNavigationForTests();
});

test('#2035: a quiet back that changed nothing leaves the entry below as it was', async () => {
  resetBackNavigationForTests();
  const start = `${ORIGIN}/?mobileNav=tabs`;
  const win = fakeWindow(start);
  const removeViewer = installViewerBack(win, () => {});
  assert.equal(win.depth, 1);
  removeViewer();
  await wait(5);
  assert.equal(win.depth, 0);
  assert.equal(win.location.href, start);
  resetBackNavigationForTests();
});

test('#2035: the viewer closing carries an address change down too', async () => {
  resetBackNavigationForTests();
  const win = fakeWindow(`${ORIGIN}/?docId=abc`);
  const removeViewer = installViewerBack(win, () => {});
  win.history.replaceState(win.history.state, '', '/');
  removeViewer();
  await wait(5);
  assert.equal(win.depth, 0);
  assert.equal(win.location.href, `${ORIGIN}/`);
  resetBackNavigationForTests();
});
