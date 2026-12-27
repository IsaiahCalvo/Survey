import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

let vite;
let SuiteImportModal;
let dom;

before(async () => {
  dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    Node: window.Node, Element: window.Element, NodeFilter: window.NodeFilter,
    CustomEvent: window.CustomEvent, MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  vite = await createServer({ configFile: false, appType: 'custom', envDir: false, server: { middlewareMode: true, hmr: false } });
  ({ default: SuiteImportModal } = await vite.ssrLoadModule('/src/home/SuiteImportModal.jsx'));
});

after(async () => {
  await vite?.close();
  dom?.window.close();
});

const walk = { id: 'walk', name: 'Walked floor' };
const transfer = { id: 'job:sent', jobId: 'sent', projectId: 'north', projectName: 'North', name: 'Sent job', transferId: 'transfer-id', hasFile: false };
const live = { id: 'job:live', jobId: 'live', projectId: 'south', projectName: 'South', name: 'Live job', fileName: 'job.plt', hasFile: true, sheets: 1 };
const draft = { id: 'job:draft', jobId: 'draft', projectId: 'north', name: 'Offline draft', hasFile: false };

async function withModal(overrides, visit) {
  const calls = [];
  const props = {
    actions: [], signedIn: true, accept: 'application/pdf,.kvjob', onClose: () => calls.push('close'),
    loadAccount: async (app) => ({ rows: app === 'Plot' ? [transfer, live, draft] : [walk] }),
    loadDrives: async () => ({ microsoft: { connected: true }, google: { connected: false } }),
    onWalk: async (row) => { calls.push(row); },
    onPlot: async (row) => { calls.push(row); },
    onTransfer: async (row) => { calls.push(row); },
    onLocal: async (file) => { calls.push(file); },
    onMicrosoft: () => calls.push('microsoft'),
    onLinkMicrosoft: () => calls.push('link'),
    onGoogle: async () => { calls.push('google'); },
    ...overrides,
  };
  const root = createRoot(document.getElementById('root'));
  const render = (extra = {}) => act(async () => root.render(React.createElement(SuiteImportModal, { ...props, ...extra })));
  const dialog = () => document.querySelector('[role="dialog"]:not([aria-hidden="true"] *)');
  const button = (label) => [...dialog().querySelectorAll('button')].find((node) => node.textContent.trim() === label);
  const click = async (label) => {
    const target = button(label);
    assert.ok(target, `Missing button: ${label}`);
    await act(async () => target.click());
  };
  try {
    await render();
    await visit({ calls, button, click, dialog, render });
  } finally {
    await act(async () => root.unmount());
  }
}

test('Plot files load when the Plot tab shows, and shown rows keep their place (#2480)', async () => {
  const asked = [];
  let more;
  let finish;
  const loadAccount = (app, onRows) => {
    asked.push(app);
    if (app === 'Walkthru') return Promise.resolve({ rows: [walk] });
    more = onRows;
    return new Promise((resolve) => { finish = resolve; });
  };
  await withModal({ loadAccount }, async ({ click, dialog }) => {
    const names = () => [...dialog().querySelectorAll('.suite-import-list li > span')].map((node) => node.firstChild.textContent);
    assert.deepEqual(asked, ['Walkthru']);
    await click('Plot');
    assert.match(dialog().textContent, /Loading Plot files…/);
    await act(async () => more([transfer]));
    assert.deepEqual(names(), ['Sent job']);
    await click('Walkthru');
    await act(async () => finish({ rows: [live, transfer], error: false }));
    await click('Plot');
    assert.deepEqual(names(), ['Sent job', 'Live job']);
    assert.doesNotMatch(dialog().textContent, /Loading/);
    assert.deepEqual(asked, ['Walkthru', 'Plot']);
  });
});

test('New / Import lists create, account, cloud, then local files without scrolling on open', async () => {
  const actions = [{ key: 'blank', label: 'New document' }, { key: 'project', label: 'New project' }];
  await withModal({ actions }, async ({ dialog }) => {
    assert.equal(dialog().getAttribute('aria-label'), 'New / Import');
    const [create, account, cloud, local] = dialog().querySelectorAll('.suite-import > section');
    assert.deepEqual([...create.querySelectorAll('button')].map((node) => node.textContent), ['New document', 'New project']);
    assert.equal(account.querySelector('h3').textContent, 'From your Kal Voe account');
    assert.ok(account.querySelector('form input[type=url]'));
    assert.equal(cloud.querySelector('h3').textContent, 'From Cloud Storage');
    assert.deepEqual([...cloud.querySelectorAll('button')].map((node) => node.textContent),
      ['OneDrive / SharePoint', 'Connect Google Drive', 'Link PDF from OneDrive']);
    assert.equal(local.querySelector('h3').textContent, 'From this device');
    assert.equal(local.querySelector('input[type=file]').accept, 'application/pdf,.kvjob');
    assert.equal(local.contains(document.activeElement), false);
  });
});

test('Connected Storage uses the cloud controls and skips loading the account catalog', async () => {
  let accountLoads = 0;
  await withModal({ storageOnly: true, loadAccount: async () => { accountLoads++; } }, async ({ calls, click, dialog }) => {
    assert.equal(dialog().getAttribute('aria-label'), 'Connected Storage');
    assert.deepEqual([...dialog().querySelectorAll('h3')].map((node) => node.textContent), ['From Cloud Storage']);
    assert.equal(accountLoads, 0);
    assert.equal(dialog().querySelector('input[type=file]'), null);
    await click('OneDrive / SharePoint');
    assert.deepEqual(calls, ['close', 'microsoft']);
  });
});

test('Walkthru opens the selected walk and closes after import', async () => {
  await withModal({}, async ({ calls, click, dialog }) => {
    assert.match(dialog().textContent, /Walked floor/);
    await click('Import into Survey');
    assert.deepEqual(calls, [walk, 'close']);
  });
});

test('Plot shows sent, live and export-only jobs and sends the right row for import', async () => {
  for (const [label, expected] of [['Import job', transfer], ['Import source PDFs', live]]) {
    await withModal({}, async ({ calls, click, dialog }) => {
      await click('Plot');
      assert.match(dialog().textContent, /Sent job.*Live job.*Offline draft/);
      const [sentRow, liveRow, offlineRow] = dialog().querySelectorAll('li');
      assert.equal(sentRow.querySelector('a'), null);
      assert.equal(liveRow.querySelector('a'), null);
      assert.equal(offlineRow.querySelector('button'), null);
      assert.equal(offlineRow.querySelector('a').textContent, 'Open in Plot to export');
      const url = new URL(offlineRow.querySelector('a').href);
      assert.equal(url.searchParams.get('job'), 'draft');
      assert.equal(url.searchParams.get('project'), 'north');
      await click(label);
      assert.deepEqual(calls, [expected, 'close']);
    });
  }
});

test('OneDrive can connect, browse, or open the linked PDF picker', async () => {
  await withModal({ loadDrives: async () => ({ microsoft: { connected: false } }) }, async ({ calls, click, button }) => {
    assert.equal(button('Link PDF from OneDrive'), undefined);
    await click('Connect OneDrive / SharePoint');
    assert.deepEqual(calls, ['close', 'microsoft']);
  });
  await withModal({}, async ({ calls, click }) => {
    await click('OneDrive / SharePoint');
    await click('Link PDF from OneDrive');
    assert.deepEqual(calls, ['close', 'microsoft', 'close', 'link']);
  });
});

test('Google stays disabled without a Picker key and shows why inside the dialog', async () => {
  await withModal({ onGoogle: null }, async ({ calls, button, click, dialog }) => {
    const google = button('Google Drive');
    assert.equal(google.disabled, true);
    assert.match(document.getElementById(google.getAttribute('aria-describedby')).textContent, /unavailable in this build/);
    await click('Google Drive');
    assert.ok(dialog());
    assert.deepEqual(calls, []);
  });
});

test('Google cancel and errors keep the picker, and success closes it', async () => {
  const answers = [() => false, () => { throw new Error('Google denied this request.'); }, () => true];
  await withModal({ onGoogle: async () => answers.shift()() }, async ({ calls, click, dialog, render }) => {
    await click('Connect Google Drive');
    assert.deepEqual(calls, []);
    await click('Connect Google Drive');
    assert.equal(dialog().querySelector('[role="alert"]').textContent, 'Google denied this request.');
    await render({ suspended: true });
    assert.equal(dialog(), null);
    await render();
    assert.equal(dialog().querySelector('[role="alert"]').textContent, 'Google denied this request.');
    await click('Connect Google Drive');
    assert.deepEqual(calls, ['close']);
  });
});

test('the local picker and drop zone share validation, preserve errors and close after success', async () => {
  let attempts = 0;
  let received;
  let complete;
  const valid = new dom.window.File(['%PDF'], 'valid.pdf', { type: 'application/pdf' });
  await withModal({ onLocal: async (file) => {
    received = file;
    if (++attempts === 1) throw new Error('Only PDFs can be added.');
    await new Promise((resolve) => { complete = resolve; });
  } }, async ({ calls, dialog }) => {
    const input = dialog().querySelector('input[type=file]');
    assert.equal(input.hidden, true);
    assert.equal(dialog().querySelector('select'), null);
    const bad = new dom.window.File(['bad'], 'bad.txt');
    Object.defineProperty(input, 'files', { value: [bad] });
    await act(async () => input.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    assert.equal(received, bad);
    assert.equal(dialog().querySelector('[role="alert"]').textContent, 'Only PDFs can be added.');
    const drop = dialog().querySelector('.suite-import-drop');
    const event = new dom.window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [valid], types: ['Files'] } });
    await act(async () => drop.dispatchEvent(event));
    assert.equal(event.defaultPrevented, true);
    assert.equal(received, valid);
    assert.deepEqual(calls, []);
    assert.equal(drop.disabled, true);
    await act(async () => complete());
    assert.deepEqual(calls, ['close']);
  });
});

test('a list that failed says so and Try again loads it', async () => {
  let tries = 0;
  await withModal({ loadAccount: async () => { tries += 1; return tries === 1 ? { rows: [], error: true } : { rows: [walk] }; } }, async ({ dialog, click }) => {
    assert.match(dialog().textContent, /Your Walkthru files could not be loaded\./);
    assert.doesNotMatch(dialog().textContent, /No Walkthru documents yet/);
    await click('Try again');
    assert.match(dialog().textContent, /Walked floor/);
    assert.doesNotMatch(dialog().textContent, /could not be loaded/);
  });
});
