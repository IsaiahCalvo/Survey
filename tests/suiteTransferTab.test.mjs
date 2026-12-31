// #2484: Send to Plot / Send to Walkthru uploads the transfer and opens the
// other app in a new tab. Survey's own tab never navigates.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { openSuiteTransferTab, sendToSuiteApp } from '../src/suite/suiteTransferTab.js';

const plotUrl = 'https://plot.kalvoe.com/?project=p&transfer=t';

function fakeBrowser({ block = false } = {}) {
  const calls = [];
  const tabs = [];
  const browser = {
    calls,
    tabs,
    location: { assign: () => assert.fail('Survey navigated its own tab'), replace: () => assert.fail('Survey navigated its own tab') },
    open(url, target, features) {
      calls.push({ url, target, features, order: calls.length });
      if (block) return null;
      const tab = {
        closed: false,
        opener: browser,
        document: { title: '', body: { style: {}, textContent: '' } },
        location: { replaced: null, replace(next) { tab.location.replaced = next; } },
        close() { tab.closed = true; },
      };
      tabs.push(tab);
      return tab;
    },
  };
  return browser;
}

test('web: the tab opens before the upload starts, then goes to the app once the transfer is ready', async () => {
  const browser = fakeBrowser();
  const notes = [];
  let openedBeforeUpload = false;
  const url = await sendToSuiteApp({
    browser,
    kind: 'web',
    appName: 'Plot',
    notify: (message, options) => notes.push({ message, options }),
    upload: async () => {
      openedBeforeUpload = browser.calls.length === 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return plotUrl;
    },
  });
  assert.equal(url, plotUrl);
  assert.ok(openedBeforeUpload, 'the tab must open inside the click, before any wait');
  assert.deepEqual(browser.calls.map((c) => [c.url, c.target]), [['', '_blank']]);
  const [tab] = browser.tabs;
  assert.equal(tab.opener, null);
  assert.equal(tab.location.replaced, plotUrl);
  assert.equal(tab.closed, false);
  assert.equal(notes.length, 1);
  assert.match(notes[0].message, /Sent to Plot/);
  assert.equal(notes[0].options, undefined);
});

test('web: a blocked tab still sends, and the toast offers the link', async () => {
  const browser = fakeBrowser({ block: true });
  const notes = [];
  await sendToSuiteApp({
    browser, kind: 'web', appName: 'Plot',
    notify: (message, options) => notes.push({ message, options }),
    upload: async () => plotUrl,
  });
  assert.equal(notes.length, 1);
  assert.match(notes[0].message, /Sent to Plot/);
  assert.equal(notes[0].options.action.label, 'Open Plot');
  browser.calls.length = 0;
  notes[0].options.action.onClick();
  assert.deepEqual(browser.calls.map((c) => [c.url, c.target, c.features]), [[plotUrl, '_blank', 'noopener,noreferrer']]);
});

test('web: a tab the user closed while waiting counts as not opened', async () => {
  const browser = fakeBrowser();
  const notes = [];
  await sendToSuiteApp({
    browser, kind: 'web', appName: 'Walkthru',
    notify: (message, options) => notes.push({ message, options }),
    upload: async () => { browser.tabs[0].closed = true; return plotUrl; },
  });
  assert.equal(browser.tabs[0].location.replaced, null);
  assert.equal(notes[0].options.action.label, 'Open Walkthru');
});

test('a failed upload closes the waiting tab and throws', async () => {
  const browser = fakeBrowser();
  const notes = [];
  await assert.rejects(sendToSuiteApp({
    browser, kind: 'web', appName: 'Plot',
    notify: (message) => notes.push(message),
    upload: async () => { throw new Error('The job file could not be uploaded.'); },
  }), /could not be uploaded/);
  assert.equal(browser.tabs[0].closed, true);
  assert.equal(browser.tabs[0].location.replaced, null);
  assert.deepEqual(notes, []);
});

test('desktop and phone: nothing opens until the address is known, then the system browser opens it', async () => {
  for (const kind of ['desktop', 'phone']) {
    const browser = fakeBrowser();
    const notes = [];
    await sendToSuiteApp({
      browser, kind, appName: 'Plot',
      notify: (message, options) => notes.push({ message, options }),
      upload: async () => {
        assert.equal(browser.calls.length, 0);
        return plotUrl;
      },
    });
    assert.deepEqual(browser.calls.map((c) => [c.url, c.target, c.features]), [[plotUrl, '_blank', 'noopener']]);
    assert.equal(notes[0].options, undefined);
  }
});

test('a browser that throws on open is treated as blocked', () => {
  const browser = { open() { throw new Error('blocked'); } };
  const tab = openSuiteTransferTab({ browser, kind: 'web', appName: 'Plot' });
  assert.equal(tab.open(plotUrl), false);
  tab.cancel();
});

test('Dashboard sends through the new tab and never navigates Survey itself', () => {
  const source = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('const sendProjectTransfer = async');
  const end = source.indexOf('const sendDocumentTransfer = async');
  assert.ok(start > 0 && end > start);
  const send = source.slice(start, end);
  assert.match(send, /sendToSuiteApp\(/);
  assert.doesNotMatch(send, /location\.(assign|replace|href\s*=)/);
});

// KAL-1053: Survey closed while the file was still going left "Sending to Plot…" there for good.
test('web: when Survey goes first, the waiting tab says so; one that went on is left alone', async () => {
  const browser = fakeBrowser();
  const leave = [];
  browser.addEventListener = (type, listener) => { if (type === 'pagehide') leave.push(listener); };
  openSuiteTransferTab({ browser, appName: 'Plot' });
  openSuiteTransferTab({ browser, appName: 'Plot' });
  const [waiting, went] = browser.tabs;
  waiting.location.href = 'about:blank';
  went.location.href = plotUrl;
  leave.forEach((listener) => listener());
  assert.match(waiting.document.body.textContent, /^This stopped, because Survey was closed/);
  assert.equal(went.document.body.textContent, 'Sending to Plot…');
});
