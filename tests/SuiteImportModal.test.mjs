import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

let vite;
let SuiteImportModal;
let closeTopBackLayer;
let dom;

before(async () => {
  dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    Node: window.Node, Element: window.Element, NodeFilter: window.NodeFilter,
    CustomEvent: window.CustomEvent, KeyboardEvent: window.KeyboardEvent, MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  vite = await createServer({ configFile: false, appType: 'custom', envDir: false, server: { middlewareMode: true, hmr: false } });
  ({ default: SuiteImportModal } = await vite.ssrLoadModule('/src/home/SuiteImportModal.jsx'));
  ({ closeTopBackLayer } = await vite.ssrLoadModule('/src/utils/backNavigation.js'));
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
  window.localStorage.clear();
  const props = {
    signedIn: true, work: { Walkthru: true, Plot: true }, accept: 'application/pdf,.kvjob', onClose: () => calls.push('close'),
    existingNames: ['Grid paper.pdf'],
    onCreate: async (file) => { calls.push(file.name); },
    onMorePapers: (start) => calls.push(start),
    loadAccount: async (app) => ({ rows: app === 'Plot' ? [transfer, live, draft] : [walk] }),
    loadDrives: async () => ({ microsoft: { connected: true }, google: { connected: false } }),
    onWalk: async (row) => { calls.push(row); },
    onPlot: async (row) => { calls.push(row); },
    onTransfer: async (row) => { calls.push(row); },
    onLocal: async (file) => { calls.push(file); },
    onMicrosoft: () => calls.push('microsoft'),
    onGoogle: async () => { calls.push('google'); },
    ...overrides,
  };
  const root = createRoot(document.getElementById('root'));
  const render = (extra = {}) => act(async () => root.render(React.createElement(SuiteImportModal, { ...props, ...extra })));
  const dialog = () => document.querySelector('[role="dialog"]:not([aria-hidden="true"] *)');
  const nameOf = (node) => node.getAttribute('aria-label') || (node.querySelector('.new-import__words') || node).firstChild?.textContent.trim();
  const button = (label) => [...dialog().querySelectorAll('button')].find((node) => nameOf(node) === label);
  const click = async (label) => {
    const target = button(label);
    assert.ok(target, `Missing button: ${label}`);
    await act(async () => target.click());
  };
  const rows = () => [...dialog().querySelectorAll('.new-import__main .new-import__row')].map(nameOf);
  const files = () => [...dialog().querySelectorAll('.new-import__files li')].map((node) => nameOf(node.firstChild));
  const alert = () => dialog().querySelector('[role="alert"]')?.textContent;
  try {
    await render();
    await visit({ calls, button, click, dialog, render, rows, files, alert });
  } finally {
    await act(async () => root.unmount());
  }
}

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
async function until(done) {
  for (let i = 0; i < 200 && !done(); i += 1) await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 10); }); });
  assert.ok(done(), 'it never came');
}

test('the window holds one row of papers and one row for each place a file can come from', async () => {
  await withModal({}, async ({ dialog, rows }) => {
    assert.equal(dialog().getAttribute('aria-label'), 'New / Import');
    assert.deepEqual([...dialog().querySelectorAll('.new-import__paper')].map((node) => node.getAttribute('aria-label')),
      ['Blank document', 'Notebook paper', 'Grid paper', 'Dot paper', 'More papers']);
    assert.deepEqual(rows(), ['Choose a file', 'OneDrive / SharePoint', 'Connect Google Drive', 'Walkthru', 'Plot']);
    assert.equal(dialog().querySelector('input[type=url]'), null, 'the transfer link waits in an app’s list');
    assert.equal(dialog().querySelector('input[type=file]').accept, 'application/pdf,.kvjob');
  });
});

test('Walkthru and Plot are offered only when the account has work there', async () => {
  for (const [work, want] of [[null, []], [{ Walkthru: false, Plot: false }, []], [{ Walkthru: true, Plot: false }, ['Walkthru']], [{ Plot: true }, ['Plot']]]) {
    await withModal({ work }, async ({ rows }) => assert.deepEqual(rows().slice(3), want));
  }
  await withModal({ signedIn: false }, async ({ rows }) => assert.deepEqual(rows().slice(3), []));
  // The answer can come after the window opened.
  await withModal({ work: null }, async ({ rows, render }) => {
    await render({ work: { Walkthru: true, Plot: false } });
    assert.deepEqual(rows().slice(3), ['Walkthru']);
  });
});

test('one press makes a paper in the picked size and turn, and both are kept for next time', async () => {
  await withModal({}, async ({ calls, click, button, dialog, render }) => {
    assert.equal(button('Landscape').getAttribute('aria-pressed'), 'false');
    await click('Landscape');
    assert.equal(button('Landscape').getAttribute('aria-pressed'), 'true');
    const sheet = dialog().querySelector('.new-import__sheet svg');
    assert.ok(Number(sheet.getAttribute('width')) > Number(sheet.getAttribute('height')), 'the small sheets turn too');
    assert.deepEqual(JSON.parse(window.localStorage.getItem('kalvoe.new-paper')), { sizeId: 'letter', orientation: 'landscape' });
    let made;
    await render({ onCreate: async (file, { open }) => { made = { name: file.name, pdf: await file.arrayBuffer(), open: open() }; } });
    await click('Grid paper');
    await until(() => calls.length);
    assert.equal(made.name, 'Grid paper 2.pdf', 'a taken name gets a number');
    assert.equal(made.open, true);
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.load(made.pdf);
    assert.equal(pdf.getPageCount(), 1);
    assert.deepEqual(pdf.getPage(0).getSize(), { width: 792, height: 612 });
    assert.deepEqual(calls, ['close']);
  });
});

test('More hands the picked size and turn on', async () => {
  await withModal({}, async ({ calls, click }) => {
    await click('Landscape');
    await click('More papers');
    assert.deepEqual(calls, ['close', { sizeId: 'letter', orientation: 'landscape' }]);
  });
});

test('a paper that can’t be made says why and leaves the window up', async () => {
  await withModal({ onCreate: async () => { throw new Error('You have reached your plan’s limit.'); } }, async ({ calls, click, alert, button }) => {
    await click('Blank document');
    await until(alert);
    assert.match(alert(), /plan’s limit/);
    assert.deepEqual(calls, []);
    assert.equal(button('Blank document').disabled, false);
  });
});

test('closed while a paper is being made: it is made, and does not open', async () => {
  let open;
  let finish;
  await withModal({ onCreate: (file, options) => { open = options.open; return new Promise((resolve) => { finish = resolve; }); } }, async ({ calls, click }) => {
    await click('Blank document');
    await until(() => finish);
    assert.equal(open(), true);
    await click('Close');
    assert.deepEqual(calls, ['close']);
    assert.equal(open(), false);
    await act(async () => finish());
    assert.deepEqual(calls, ['close'], 'it does not close a window opened since');
  });
});

test('an app’s files load when its list opens, and shown rows keep their place (#2480)', async () => {
  const asked = [];
  let more;
  let finish;
  const loadAccount = (app, onRows) => {
    asked.push(app);
    if (app === 'Walkthru') return Promise.resolve({ rows: [walk] });
    more = onRows;
    return new Promise((resolve) => { finish = resolve; });
  };
  await withModal({ loadAccount }, async ({ click, dialog, files }) => {
    assert.deepEqual(asked, []);
    await click('Plot');
    assert.match(dialog().textContent, /Loading Plot files…/);
    await act(async () => more([transfer]));
    assert.deepEqual(files(), ['Sent job']);
    assert.equal(document.activeElement.className, 'new-import__back');
    await act(async () => document.activeElement.click());
    assert.equal(dialog().querySelector('.new-import__list'), null);
    assert.equal(document.activeElement.textContent, 'Plot', 'focus goes back to the row');
    await act(async () => finish({ rows: [live, transfer], error: false }));
    await click('Plot');
    assert.deepEqual(files(), ['Sent job', 'Live job']);
    assert.doesNotMatch(dialog().textContent, /Loading/);
    assert.deepEqual(asked, ['Plot']);
  });
});

test('Android’s Back goes out of an app’s list first, then out of the window (KAL-1018)', async () => {
  await withModal({}, async ({ calls, click, dialog }) => {
    await click('Walkthru');
    assert.ok(dialog().querySelector('.new-import__list'));
    await act(async () => closeTopBackLayer());
    assert.equal(dialog().querySelector('.new-import__list'), null);
    assert.deepEqual(calls, []);
    await act(async () => closeTopBackLayer());
    assert.deepEqual(calls, ['close']);
  });
});

test('Connected Storage holds the two clouds and asks for nothing else', async () => {
  await withModal({ storageOnly: true, loadAccount: async () => assert.fail('no list loads') }, async ({ calls, click, dialog, rows }) => {
    assert.equal(dialog().getAttribute('aria-label'), 'Connected Storage');
    assert.deepEqual(rows(), ['OneDrive / SharePoint', 'Connect Google Drive']);
    assert.equal(dialog().querySelector('input[type=file], .new-import__paper'), null);
    await click('OneDrive / SharePoint');
    assert.deepEqual(calls, ['close', 'microsoft']);
  });
});

test('a press on a walk imports it and closes', async () => {
  await withModal({}, async ({ calls, click }) => {
    await click('Walkthru');
    await click('Walked floor');
    assert.deepEqual(calls, [walk, 'close']);
  });
});

test('Plot shows sent, live and export-only jobs and sends the right row for import', async () => {
  for (const [label, expected] of [['Sent job', transfer], ['Live job', live]]) {
    await withModal({}, async ({ calls, click, dialog, files }) => {
      await click('Plot');
      assert.deepEqual(files(), ['Sent job', 'Live job', 'Offline draft']);
      const [, liveRow, offlineRow] = dialog().querySelectorAll('li');
      assert.match(liveRow.textContent, /Original plans only/);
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

test('a transfer link goes in at the foot of an app’s list', async () => {
  await withModal({}, async ({ calls, click, button, dialog, alert }) => {
    await click('Walkthru');
    assert.equal(button('Import link').disabled, true);
    const input = dialog().querySelector('input[type=url]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, 'https://example.com/');
      // React loaded before the page did, so it reads a field on key presses.
      input.focus();
      input.dispatchEvent(new dom.window.Event('keyup', { bubbles: true }));
    });
    await click('Import link');
    assert.equal(alert(), 'Enter a valid Kal Voe transfer link.');
    assert.deepEqual(calls, []);
  });
});

test('a cloud row says when it still needs connecting or signing in', async () => {
  const side = (node) => node.querySelector('.new-import__side')?.textContent;
  await withModal({}, async ({ button }) => {
    await settle();
    assert.equal(side(button('OneDrive / SharePoint')), undefined);
    assert.equal(side(button('Connect Google Drive')), 'Connect');
  });
  await withModal({ signedIn: false, onGoogle: null, onSignIn: () => {} }, async ({ button, click, calls }) => {
    assert.equal(side(button('Google Drive')), 'Sign in');
    await click('Google Drive');
    assert.deepEqual(calls, ['close']);
  });
});

test('Google stays off without a Picker key and says so on its row', async () => {
  await withModal({ onGoogle: null }, async ({ calls, button, click, dialog }) => {
    assert.equal(button('Google Drive').disabled, true);
    assert.match(button('Google Drive').textContent, /Not in this build/);
    await click('Google Drive');
    assert.ok(dialog());
    assert.deepEqual(calls, []);
  });
});

test('Google cancel and errors keep the window, and success closes it', async () => {
  const answers = [() => false, () => { throw new Error('Google denied this request.'); }, () => true];
  await withModal({ onGoogle: async () => answers.shift()() }, async ({ calls, click, dialog, alert, render }) => {
    await click('Connect Google Drive');
    assert.deepEqual(calls, []);
    await click('Connect Google Drive');
    assert.equal(alert(), 'Google denied this request.');
    await render({ suspended: true });
    assert.equal(dialog(), null);
    await render();
    assert.equal(alert(), 'Google denied this request.');
    await click('Connect Google Drive');
    assert.deepEqual(calls, ['close']);
  });
});

test('the file picker and a drop anywhere on the window share the checks, and close after success', async () => {
  let attempts = 0;
  let received;
  let complete;
  const valid = new dom.window.File(['%PDF'], 'valid.pdf', { type: 'application/pdf' });
  await withModal({ onLocal: async (file) => {
    received = file;
    if (++attempts === 1) throw new Error('Only PDFs can be added.');
    await new Promise((resolve) => { complete = resolve; });
  } }, async ({ calls, dialog, button, alert }) => {
    const input = dialog().querySelector('input[type=file]');
    assert.equal(input.hidden, true);
    const bad = new dom.window.File(['bad'], 'bad.txt');
    Object.defineProperty(input, 'files', { value: [bad] });
    await act(async () => input.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    assert.equal(received, bad);
    assert.equal(alert(), 'Only PDFs can be added.');
    const drag = async (type, files) => {
      const event = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
      await act(async () => dialog().querySelector('.new-import__paper').dispatchEvent(event));
      assert.equal(event.defaultPrevented, true);
    };
    await drag('dragenter', []);
    assert.equal(button('Choose a file').dataset.dragging, 'true');
    await drag('drop', [valid, valid]);
    assert.equal(alert(), 'Choose one file at a time.');
    assert.equal(button('Choose a file').dataset.dragging, 'false');
    await drag('drop', [valid]);
    assert.equal(received, valid);
    assert.deepEqual(calls, []);
    assert.equal(button('Choose a file').disabled, true);
    await act(async () => complete());
    assert.deepEqual(calls, ['close']);
  });
});

test('a list that failed says so and Try again loads it', async () => {
  let tries = 0;
  await withModal({ loadAccount: async () => { tries += 1; return tries === 1 ? { rows: [], error: true } : { rows: [walk] }; } }, async ({ dialog, click, files }) => {
    await click('Walkthru');
    assert.match(dialog().textContent, /Your Walkthru files could not be loaded\./);
    assert.doesNotMatch(dialog().textContent, /No Walkthru documents yet/);
    await click('Try again');
    assert.deepEqual(files(), ['Walked floor']);
    assert.doesNotMatch(dialog().textContent, /could not be loaded/);
  });
});
