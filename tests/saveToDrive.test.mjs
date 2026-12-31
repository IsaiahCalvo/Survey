import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { driveFileName, keptPlace, mountSaveToDrive } from '../src/home/saveToDrive.js';

const tick = () => new Promise((done) => setTimeout(done, 0));
const refuse = (kind, more) => Object.assign(new Error(kind), { kind, ...more });
const top = { title: 'OneDrive', id: 'root', save: true };
const own = { title: 'Survey', id: 'survey', save: true };

function open(options = {}) {
  const dom = new JSDOM('<div id="body"></div><div id="foot"></div>', { url: 'http://localhost/' });
  globalThis.document = dom.window.document;
  const at = (selector) => dom.window.document.querySelector(selector);
  const seen = { made: [], saved: [], told: [], closed: 0, busy: [] };
  const handle = mountSaveToDrive({ body: at('#body'), foot: at('#foot') }, {
    drive: 'OneDrive',
    company: 'Microsoft',
    types: [{ id: 'pdf', label: 'PDF', name: 'Plan', ending: '.pdf' }, { id: 'pptx', label: 'PowerPoint', name: 'Plan', ending: '.pptx' }],
    start: [top, own],
    keep: 'survey',
    sources: [
      { id: 'mine', label: 'My files', place: top },
      { id: 'sites', label: 'SharePoint', place: { title: 'SharePoint', id: 'sites', save: false } },
      { id: 'link', label: 'Shared link', link: true },
    ],
    browse: async (place) => (place.id === 'root' ? [own, { title: 'Jobs', id: 'jobs', save: true }] : []),
    connected: async () => true,
    connect: async () => {},
    make: async (type) => { seen.made.push(type); return { type }; },
    save: async (file, to) => { seen.saved.push({ type: file.type, name: to.name, place: to.place.id, taken: to.taken }); return { name: to.name, url: null }; },
    saved: (what) => seen.told.push(what),
    close: () => { seen.closed += 1; },
    words: (error, fallback) => `${fallback} (${error.message})`,
    onBusy: (busy) => seen.busy.push(busy),
    classes: { button: 'b', primary: 'p', field: 'f' },
    storage: dom.window.localStorage,
    ...options,
  });
  const press = async (node) => { assert.ok(node); node.click(); for (let i = 0; i < 6; i += 1) await tick(); };
  const said = () => at('.save-drive__said').textContent;
  const go = () => at('[data-save]');
  const way = () => at('.save-drive__way').textContent;
  const row = (title) => [...dom.window.document.querySelectorAll('.save-drive__row')].find((node) => node.textContent === title);
  return { dom, at, seen, handle, press, said, go, way, row };
}

test('a name keeps one ending and loses what a drive refuses', () => {
  assert.equal(driveFileName('Plan A.pdf', '.pdf'), 'Plan A.pdf');
  assert.equal(driveFileName('Plan A.PDF', '.pdf'), 'Plan A.pdf');
  assert.equal(driveFileName(' a/b: c. ', '.pdf'), 'a-b- c.pdf');
  assert.equal(driveFileName('  ', '.pdf'), null);
  assert.equal(driveFileName('???', '.pdf'), null);
});

test('one press saves in the app’s own folder, and the folder is kept', async () => {
  const w = open();
  await tick();
  assert.equal(w.way(), 'OneDrive › Survey');
  await w.press(w.go());
  assert.deepEqual(w.seen.saved, [{ type: 'pdf', name: 'Plan.pdf', place: 'survey', taken: 'ask' }]);
  assert.deepEqual(w.seen.told, [{ name: 'Plan.pdf', url: null, place: 'Survey' }]);
  assert.deepEqual(w.seen.busy, [true, false], 'the window is held shut only while the file goes');
  assert.deepEqual(keptPlace(w.dom.window.localStorage, 'survey').map((place) => place.id), ['root', 'survey']);
  assert.equal(keptPlace(w.dom.window.localStorage, 'other'), null);
});

test('a taken name is asked about, and the file is made once', async () => {
  let first = true;
  const saved = [];
  const w = open({ save: async (_file, to) => {
    saved.push(to.taken);
    if (first) { first = false; throw refuse('taken'); }
    return { name: 'Plan 1.pdf' };
  } });
  await tick();
  assert.equal(w.at('[data-replace]').hidden, true);
  await w.press(w.go());
  assert.equal(w.said(), 'That name is taken.');
  assert.equal(w.at('[data-replace]').hidden, false);
  assert.equal(w.go().textContent, 'Save a copy');
  await w.press(w.go());
  assert.deepEqual(saved, ['ask', 'copy']);
  assert.deepEqual(w.seen.made, ['pdf']);
  assert.equal(w.seen.told[0].name, 'Plan 1.pdf');
});

test('a name that can’t be overwritten offers a copy only, and a new name clears it', async () => {
  const w = open({ save: async () => { throw refuse('taken', { replace: false }); } });
  await tick();
  await w.press(w.go());
  assert.equal(w.at('[data-replace]').hidden, true);
  const name = w.at('[data-kind="file-name"]');
  name.value = 'Plan B';
  name.dispatchEvent(new w.dom.window.Event('input', { bubbles: true }));
  assert.equal(w.go().textContent, 'Save');
  assert.equal(w.said(), '');
});

test('another folder: walk in, step back, and a list of sites takes no file', async () => {
  const w = open();
  await tick();
  await w.press(w.at('[data-line="place"] button'));
  await w.press(w.at('.save-drive__step'));
  assert.equal(w.way(), 'OneDrive');
  await w.press(w.row('Jobs'));
  assert.equal(w.way(), 'OneDrive › Jobs');
  assert.match(w.at('.save-drive__list').textContent, /No folders in here/);
  await w.press(w.at('[data-source="sites"]'));
  assert.equal(w.go().disabled, true);
  await w.press(w.at('[data-line="place"] > button'));
  assert.equal(w.way(), 'OneDrive › Jobs', 'closing the list goes back to the last folder that takes a file');
  await w.press(w.go());
  assert.equal(w.seen.saved[0].place, 'jobs');
});

test('the app’s own folder not made yet: the list shows what is beside it, and the file still goes there', async () => {
  const w = open({ browse: async (place) => { if (place.id === 'survey') throw refuse('gone'); return place.id === null || place.id === 'top' || place.title === 'OneDrive' ? [{ title: 'Jobs', id: 'jobs', save: true }] : []; } });
  await tick();
  await w.press(w.at('[aria-label="Change folder"]'));
  for (let i = 0; i < 4; i += 1) await tick();
  assert.equal(w.way(), 'OneDrive › Survey', 'looking picks nothing');
  assert.equal(w.at('.save-drive__row').textContent, 'Jobs');
  await w.press(w.at('.save-drive__row'));
  await tick();
  assert.equal(w.way(), 'OneDrive › Jobs');
});

test('words that are no link are answered in the window, and never sent', async () => {
  const asked = [];
  const w = open({ openLink: async (url) => { asked.push(url); return { title: 'Shared', id: 'shared', save: true }; } });
  await tick();
  const field = w.at('[aria-label="Shared folder link"]');
  const go = async (words) => {
    field.value = words;
    field.form.dispatchEvent(new w.dom.window.Event('submit', { bubbles: true, cancelable: true }));
    for (let i = 0; i < 4; i += 1) await tick();
  };
  assert.equal(field.form.noValidate, true, 'the browser shows no bubble of its own');
  await go('the plans folder');
  assert.deepEqual(asked, []);
  assert.equal(w.said(), 'That isn’t a link. Copy it from the folder’s Share menu.');
  await go('1drv.ms/f/abc');
  assert.deepEqual(asked, ['https://1drv.ms/f/abc']);
});

test('not connected: the one button connects, and what was typed stays', async () => {
  let refused = true;
  const w = open({ connected: async () => false, connect: async () => { if (refused) { refused = false; throw new Error('closed'); } } });
  await tick();
  assert.equal(w.go().textContent, 'Connect Microsoft');
  const name = w.at('[data-kind="file-name"]');
  name.value = 'Mine';
  name.dispatchEvent(new w.dom.window.Event('input', { bubbles: true }));
  assert.equal(w.at('[aria-label="Change folder"]').hidden, true, 'no folder can be listed yet');
  await w.press(w.go());
  assert.equal(w.said(), 'Could not connect Microsoft. (closed)');
  await w.press(w.go());
  assert.equal(w.go().textContent, 'Save');
  await w.press(w.go());
  assert.equal(w.seen.saved[0].name, 'Mine.pdf');
});

test('a folder list opened before the sign-in is known fills once it is', async () => {
  let known;
  const w = open({ connected: () => new Promise((done) => { known = done; }) });
  await w.press(w.at('[aria-label="Change folder"]'));
  known(true);
  for (let i = 0; i < 6; i += 1) await tick();
  assert.equal(w.at('.save-drive__note').textContent, 'No folders in here. The file can go here.');
});

test('a folder that has gone falls back to the app’s own, and says so', async () => {
  const w = open({ save: async () => { throw refuse('gone'); } });
  await tick();
  await w.press(w.go());
  assert.equal(w.said(), 'That folder is gone. Save again to use Survey.');
  assert.equal(w.way(), 'OneDrive › Survey');
});

test('an empty name asks for one, and a file the person said no to leaves the window open', async () => {
  const w = open({ make: async () => null });
  await tick();
  await w.press(w.go());
  assert.deepEqual(w.seen.saved, []);
  assert.equal(w.go().disabled, false);
  const name = w.at('[data-kind="file-name"]');
  name.value = ' ';
  await w.press(w.go());
  assert.equal(w.said(), 'Give the file a name.');
});

test('a change to the pages makes the file again', async () => {
  let fail = true;
  const w = open({ save: async () => { if (fail) { fail = false; throw new Error('no network'); } return { name: 'Plan.pdf' }; } });
  await tick();
  await w.press(w.go());
  assert.equal(w.said(), 'Could not save the file. (no network)');
  w.handle.changed();
  await w.press(w.go());
  assert.deepEqual(w.seen.made, ['pdf', 'pdf']);
  w.handle.destroy();
  assert.equal(w.at('#body').childElementCount + w.at('#foot').childElementCount, 0);
});

test('a personal account is never offered SharePoint', async () => {
  let personal = false;
  const w = open({
    sources: [{ id: 'mine', label: 'My files', place: top }, { id: 'sites', label: 'SharePoint', place: { title: 'SharePoint', id: 'sites', save: false }, hidden: () => personal }],
    connected: async () => { personal = true; return true; },
  });
  assert.equal(w.at('[data-source=sites]').hidden, false);
  await tick();
  assert.equal(w.at('[data-source=sites]').hidden, true);
  assert.equal(w.at('[data-source=mine]').hidden, false);
});

test('the list keeps the focus as folders open', async () => {
  const w = open();
  await tick();
  await w.press(w.at('[aria-label="Change folder"]'));
  w.at('.save-drive__step').focus();
  await w.press(w.at('.save-drive__step'));
  assert.equal(w.dom.window.document.activeElement, w.at('.save-drive__list'));
  w.row('Jobs').focus();
  await w.press(w.row('Jobs'));
  assert.equal(w.way(), 'OneDrive › Jobs');
  assert.equal(w.dom.window.document.activeElement, w.at('.save-drive__list'));
});
