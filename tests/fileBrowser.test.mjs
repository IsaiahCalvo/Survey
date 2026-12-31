// The one window over OneDrive, SharePoint and Google Drive (KAL-1082):
// fileBrowser.js, the lists it keeps (keptLists.js) and the server's places
// (driveSource.js). Owner: the switching was clunky and lists loaded fresh
// every time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { findKept, isLink, mountFileBrowser, shortDate, shortSize, warmPlace } from '../src/home/fileBrowser.js';
import { clearKeptLists, keptLists } from '../src/home/keptLists.js';
import { driveSource } from '../src/home/driveSource.js';

const wait = (ms = 0) => new Promise((done) => { setTimeout(done, ms); });
const settle = async () => { for (let i = 0; i < 8; i += 1) await wait(); };
const problem = (message, kind, more) => Object.assign(new Error(message), { kind, ...more });
const file = (name, more) => ({ id: `d/${name}`, name, kind: 'pdf', open: { name }, ...more });
const folder = (name) => ({ id: name, name, kind: 'folder', step: { folder: name } });
const PLACES = [
  { id: 'mine', name: 'My OneDrive', icon: 'onedrive', drive: 'microsoft' },
  { id: 'shared', name: 'Shared with me', icon: 'shared', drive: 'microsoft', empty: 'Files other people share with you show here.' },
  { id: 'google', name: 'Google Drive', icon: 'google', drive: 'google', more: { label: 'Browse Google Drive', run() {} } },
];

function open(options = {}, lists = {}) {
  const dom = new JSDOM('<div id="body"></div><div id="foot"></div>', { url: 'http://localhost/' });
  globalThis.document = dom.window.document;
  const at = (selector) => dom.window.document.querySelector(selector);
  const answers = { mine: { rows: [folder('Plans'), file('Level 1.pdf')] }, shared: { rows: [] }, google: { rows: [file('Tags.xlsx', { kind: 'excel' })] }, Plans: { rows: [file('Deep.pdf')] }, ...lists };
  const seen = { asked: [], opened: [], closed: 0, busy: [] };
  const kept = options.kept ?? keptLists(dom.window.localStorage, 'me');
  const handle = mountFileBrowser({ body: at('#body'), foot: at('#foot') }, {
    places: PLACES,
    load: async (step) => {
      const key = step.folder || step.id;
      seen.asked.push(key);
      const answer = answers[key];
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer() : answer;
    },
    search: async (text, drive) => { seen.asked.push(`find ${text} ${drive}`); return { rows: [file('Level 1.pdf'), file(`${text} far.pdf`, { where: 'Site › Docs' })] }; },
    link: async () => folder('Linked'),
    open: async (what) => { seen.opened.push(what.name); },
    connect: async () => {},
    drives: { microsoft: { company: 'Microsoft', name: 'OneDrive and SharePoint' }, google: { company: 'Google', name: 'Google Drive' } },
    kinds: 'PDF, Excel or Visio',
    kindWords: { pdf: 'PDF', folder: 'Folder', excel: 'Excel workbook' },
    icons: {},
    note: 'Survey opens a copy.',
    words: (error, fallback) => `${fallback} (${error.message})`,
    close: () => { seen.closed += 1; },
    onBusy: (busy) => seen.busy.push(busy),
    classes: { button: 'b', primary: 'p', field: 'f' },
    ...options,
    kept,
  });
  const rows = () => [...dom.window.document.querySelectorAll('.file-browser__title')].map((node) => node.textContent);
  const press = async (selector) => { const node = typeof selector === 'string' ? at(selector) : selector; assert.ok(node, String(selector)); node.click(); await settle(); };
  const type = (text) => { const box = at('.file-browser__find'); box.value = text; box.dispatchEvent(new dom.window.Event('input')); };
  const said = () => at('.file-browser__said').textContent;
  return { dom, at, rows, press, type, said, seen, kept, handle, answers };
}

test('the frame stays and only the list changes; the other places load ahead, so the next press is instant', async () => {
  const w = open();
  const frame = ['.file-browser__find', '.file-browser__places', '.file-browser__head', '.file-browser__list'].map(w.at);
  assert.equal(w.dom.window.document.querySelectorAll('.file-browser__wait').length, 6);
  await settle();
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  assert.deepEqual(w.seen.asked, ['mine', 'shared', 'google']);
  w.at('[data-place=google]').click();
  assert.deepEqual(w.rows(), ['Tags.xlsx'], 'in the same turn as the press');
  assert.deepEqual(['.file-browser__find', '.file-browser__places', '.file-browser__head', '.file-browser__list'].map(w.at), frame);
  await settle();
  assert.equal(w.seen.asked.length, 3, 'a list this new is not asked for again');
  assert.equal(w.at('[data-place=google]').getAttribute('aria-current'), 'true');
  assert.equal(w.at('.file-browser__more').textContent, 'Browse Google Drive');
  w.handle.destroy();
  assert.equal(w.at('#body').children.length + w.at('#foot').children.length, 0);
});

test('a kept list shows at once on the next visit, and the new answer changes only the rows that changed', async () => {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  let clock = Date.now() - 60 * 60 * 1000;
  const kept = keptLists(dom.window.localStorage, 'me', () => clock);
  kept.put('microsoft/mine', { rows: [file('Gone.pdf'), file('Level 1.pdf')] });
  clock = Date.now();
  const w = open({ kept });
  assert.deepEqual(w.rows(), ['Gone.pdf', 'Level 1.pdf']);
  const row = [...w.dom.window.document.querySelectorAll('.file-browser__row')][1];
  row.focus();
  await settle();
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  assert.equal(w.dom.window.document.activeElement, row, 'the same button, still focused');
  w.handle.destroy();
});

test('folders open, the way back is one press, and keys walk the rows', async () => {
  const w = open();
  await settle();
  await w.press('[data-kind=folder]');
  assert.deepEqual(w.rows(), ['Deep.pdf']);
  assert.equal(w.at('.file-browser__way').textContent, 'My OneDrive›Plans');
  const key = (name) => w.dom.window.document.activeElement.dispatchEvent(new w.dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  w.at('.file-browser__find').focus();
  key('ArrowDown');
  assert.equal(w.dom.window.document.activeElement.dataset.row, 'Deep.pdf');
  key('Backspace');
  await settle();
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  w.handle.destroy();
});

test('Back clears the search, then goes one folder up, and then leaves the window to shut', async () => {
  const w = open();
  await settle();
  await w.press('[data-kind=folder]');
  w.type('far');
  assert.equal(w.handle.back(), true);
  await settle();
  assert.equal(w.at('.file-browser__find').value, '');
  assert.deepEqual(w.rows(), ['Deep.pdf']);
  assert.equal(w.handle.back(), true);
  await settle();
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  assert.equal(w.handle.back(), false);
  assert.equal(w.seen.closed, 0);
  w.handle.destroy();
});

test('typing shows the names known already at once, then what the drive adds; Clear goes back to the place', async () => {
  const w = open();
  await settle();
  w.type('level');
  assert.deepEqual(w.rows(), ['Level 1.pdf']);
  assert.equal(w.at('.file-browser__here').textContent, 'In OneDrive and SharePoint');
  await wait(300);
  assert.deepEqual(w.rows(), ['Level 1.pdf', 'level far.pdf']);
  assert.equal(w.seen.asked.at(-1), 'find level microsoft');
  await w.press('.file-browser__wipe');
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  w.handle.destroy();

  const none = open({ search: async () => ({ rows: [] }) });
  await settle();
  none.type('zzz');
  await wait(300);
  assert.match(none.at('.file-browser__message').textContent, /^You searched for “zzz”\.No PDF, Excel or Visio files match in OneDrive and SharePoint\.Clear search$/);
  none.handle.destroy();
});

test('a pasted link opens its folder under Microsoft, whatever place is up', async () => {
  const w = open({ start: 'google' }, { Linked: { rows: [file('In link.pdf')] } });
  await settle();
  w.type('https://contoso.sharepoint.com/:f:/s/x');
  await wait(300);
  assert.deepEqual(w.rows(), ['Linked']);
  await w.press('.file-browser__row');
  assert.deepEqual(w.rows(), ['In link.pdf']);
  assert.equal(w.at('.file-browser__way').textContent, 'My OneDrive›Linked');
  assert.equal(w.at('.file-browser__find').value, '');
  w.handle.destroy();
});

test('a file opens once, says so, and a failure stays in the window', async () => {
  let answer;
  const w = open({ open: () => new Promise((done, fail) => { answer = { done, fail }; }) });
  await settle();
  await w.press('[data-row="Level 1.pdf"]');
  assert.equal(w.said(), 'Opening Level 1.pdf…');
  await w.press('[data-place=google]');
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf'], 'nothing else moves meanwhile');
  answer.fail(new Error('locked'));
  await settle();
  assert.equal(w.said(), 'Level 1.pdf did not open. Try again. (locked)');
  assert.equal(w.seen.closed, 0);
  await w.press('[data-row="Level 1.pdf"]');
  answer.done();
  await settle();
  assert.equal(w.seen.closed, 1);
  assert.deepEqual(w.seen.busy, [true, false, true, false]);
  w.handle.destroy();
});

test('no sign-in: the ask sits in the list, the places stay, and what was kept of that drive goes', async () => {
  const ended = problem('ended', 'connect', { again: true });
  const w = open({ connect: async () => { Object.assign(w.answers, { mine: { rows: [file('New.pdf')] }, shared: { rows: [] } }); } }, { mine: ended, shared: ended });
  w.kept.put('microsoft/shared', { rows: [file('Old.pdf')] });
  await settle();
  assert.match(w.at('.file-browser__message').textContent, /^Your Microsoft sign-in has ended/);
  assert.equal(w.kept.get('microsoft/shared'), null);
  assert.equal(w.at('[data-place=mine] .file-browser__place-word').textContent, 'Connect');
  await w.press('[data-place=google]');
  assert.deepEqual(w.rows(), ['Tags.xlsx'], 'the other drive still works');
  await w.press('[data-place=mine]');
  await w.press('.file-browser__message button');
  assert.deepEqual(w.rows(), ['New.pdf']);
  assert.equal(w.at('[data-place=mine] .file-browser__place-word').textContent, '');
  w.handle.destroy();
});

test('one place that needs its own yes, or does not exist for this account, leaves the rest alone', async () => {
  const w = open({}, { shared: problem('more', 'connect', { only: true, again: true }) });
  await settle();
  await w.press('[data-place=shared]');
  assert.match(w.at('.file-browser__message').textContent, /^Shared with me needs one more yes/);
  await w.press('[data-place=mine]');
  assert.deepEqual(w.rows(), ['Plans', 'Level 1.pdf']);
  w.answers.shared = problem('SharePoint comes with a work account.', 'none');
  await w.press('[data-place=shared]');
  assert.equal(w.at('.file-browser__message').textContent, 'SharePoint comes with a work account.');
  w.handle.destroy();
});

test('empty, failed with nothing kept, and failed with an old list each say so', async () => {
  const w = open({}, { google: new Error('down') });
  await settle();
  await w.press('[data-place=shared]');
  assert.equal(w.at('.file-browser__message').textContent, 'Nothing here yetFiles other people share with you show here.');
  assert.equal(w.said(), 'Survey opens a copy.');
  await w.press('[data-place=google]');
  assert.match(w.at('.file-browser__message').textContent, /This list did not load\. Try again\. \(down\)/);
  w.answers.google = { rows: [file('Back.pdf')] };
  await w.press('.file-browser__message button');
  assert.deepEqual(w.rows(), ['Back.pdf']);
  w.handle.destroy();

  const dom = new JSDOM('', { url: 'http://localhost/' });
  let clock = Date.now() - 3600e3;
  const kept = keptLists(dom.window.localStorage, 'me', () => clock);
  kept.put('microsoft/mine', { rows: [file('Old.pdf')] });
  clock = Date.now();
  const old = open({ kept }, { mine: new Error('offline') });
  await settle();
  assert.deepEqual(old.rows(), ['Old.pdf']);
  assert.equal(old.said(), 'This list may be old. It did not load again.');
  assert.equal(old.at('.file-browser-foot .file-browser__link').hidden, false);
  old.handle.destroy();
});

test('a slow answer for a place left behind never lands in the one that is up', async () => {
  let late;
  const w = open({}, { mine: () => new Promise((done) => { late = done; }) });
  await wait();
  await w.press('[data-place=google]');
  late({ rows: [file('Late.pdf')] });
  await settle();
  assert.deepEqual(w.rows(), ['Tags.xlsx']);
  assert.deepEqual(w.kept.get('microsoft/mine').rows.map((row) => row.name), ['Late.pdf'], 'but it is kept');
  w.handle.destroy();
});

test('a place warmed before the window opens is asked for once', async () => {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  const kept = keptLists(dom.window.localStorage, 'me');
  let asked = 0;
  const source = { places: PLACES, load: async () => { asked += 1; await wait(5); return { rows: [file('Warm.pdf')] }; }, kept };
  const warm = warmPlace(source, 'mine');
  const w = open({ kept, load: source.load });
  await warm;
  await settle();
  assert.deepEqual(w.rows(), ['Warm.pdf']);
  assert.ok(asked >= 1);
  await warmPlace(source, 'mine');
  await wait(30);
  assert.equal(asked, 3, 'mine once, then the two other places');
  w.handle.destroy();
});

test('kept lists: by account, bounded, dropped with the account, and never in the way when storage is full', () => {
  const { localStorage } = new JSDOM('', { url: 'http://localhost/' }).window;
  let clock = 1000;
  const mine = keptLists(localStorage, 'me', () => clock);
  const other = keptLists(localStorage, 'you', () => clock);
  mine.put('microsoft/a', { rows: Array.from({ length: 300 }, (_, i) => file(`${i}.pdf`)) });
  other.put('microsoft/a', { rows: [file('Yours.pdf')] });
  assert.equal(mine.get('microsoft/a').rows.length, 200);
  assert.equal(mine.get('microsoft/a').more, true);
  for (let i = 0; i < 45; i += 1) mine.put(`google/${i}`, { rows: [] });
  assert.equal(mine.all().length, 40);
  assert.equal(mine.get('microsoft/a'), null, 'the oldest goes first');
  assert.equal(mine.get('toString'), null);
  assert.equal(keptLists(localStorage, 'me', () => clock).all('google/').length, 40);
  clearKeptLists(localStorage, { except: 'you' });
  assert.equal(keptLists(localStorage, 'me', () => clock).all().length, 0);
  assert.equal(other.get('microsoft/a').rows[0].name, 'Yours.pdf');
  clock += 15 * 24 * 3600e3;
  assert.equal(other.get('microsoft/a'), null, 'two weeks is the most');
  clearKeptLists(localStorage);
  assert.equal(localStorage.length, 0);
  localStorage.setItem('kalvoe.file-lists.me', '{broken');
  assert.deepEqual(keptLists(localStorage, 'me').all(), []);
  const full = keptLists({ getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() {} }, 'me');
  full.put('microsoft/a', { rows: [file('This visit.pdf')] });
  assert.equal(full.get('microsoft/a').rows[0].name, 'This visit.pdf');
});

test('the server source turns each answer into rows, and each refusal into what the window can say', async () => {
  const asked = [];
  let answer = {};
  const source = driveSource(async (action, body) => { asked.push([action, body]); return answer; }, { macros: true });
  const [recent, mine, shared, sites, google] = source.places;
  answer = { folder: '', folders: ['Plans 10', 'Plans 2'], places: [{ name: 'Team', folder: '~T' }], files: [{ name: 'A.xlsm', kind: 'xlsm', driveId: 'd', itemId: '1', size: 5, modifiedAt: '2026-12-30T00:00:00Z' }] };
  const { rows } = await source.load(mine);
  assert.deepEqual(rows.map((row) => [row.name, row.kind, row.step?.folder]), [['Plans 2', 'folder', 'Plans 2'], ['Plans 10', 'folder', 'Plans 10'], ['Team', 'folder', '~T'], ['A.xlsm', 'excel', undefined]]);
  assert.deepEqual(rows[3].open, { provider: 'msgraph', driveId: 'd', itemId: '1', name: 'A.xlsm', size: 5 });
  assert.deepEqual(asked[0], ['driveBrowse', { office: true, macros: true, folder: '' }]);
  answer = { folder: '~T', folders: ['Sub'], places: [], files: [] };
  assert.equal((await source.load({ ...mine, folder: '~T' })).rows[0].step.folder, '~T/Sub');
  await source.load(recent); await source.load(shared);
  assert.deepEqual(asked.slice(-2).map(([, body]) => [body.recent, body.shared]), [[true, undefined], [undefined, true]]);
  answer = { sites: [{ id: 's,1', name: 'Jobs' }] };
  assert.deepEqual((await source.load(sites)).rows[0], { id: 's,1', name: 'Jobs', kind: 'site', step: { site: 's,1' } });
  answer = { places: [{ name: 'Documents', folder: '~L' }] };
  assert.equal((await source.load({ ...sites, site: 's,1' })).rows[0].step.folder, '~L');
  answer = { files: [{ name: 'B.pdf', driveId: 'google', itemId: '2' }] };
  assert.equal((await source.load(google)).rows[0].open.provider, 'google');
  await source.search('b', 'google');
  assert.equal(asked.at(-1)[1].provider, 'google');
  answer = { file: { name: 'C.pdf', driveId: 'd', itemId: '3', size: 1 } };
  assert.equal((await source.link('https://1drv.ms/x')).open.itemId, '3');
  await assert.rejects(source.link('https://drive.google.com/file/d/1'), /Google Drive links do not open here/);
  answer = { error: 'no', code: 'not_connected' };
  await assert.rejects(source.load(mine), (err) => err.kind === 'connect' && !err.only && !err.again);
  answer = { error: 'no', code: 'reconnect' };
  await assert.rejects(source.load(sites), (err) => err.kind === 'connect' && err.only);
  answer = { error: 'Work accounts only.', code: 'personal_account' };
  await assert.rejects(source.load(sites), (err) => err.kind === 'none' && err.message === 'Work accounts only.');
  answer = null;
  await assert.rejects(source.load(mine), (err) => !err.kind);
});

test('signed out: the lists go, and an answer still on its way leaves nothing behind', () => {
  const { localStorage } = new JSDOM('', { url: 'http://localhost/' }).window;
  const kept = keptLists(localStorage, 'me');
  kept.put('a', { rows: [file('A.pdf')] });
  assert.equal(localStorage.length, 1);
  kept.end();
  kept.put('b', { rows: [file('B.pdf')] });
  assert.equal(localStorage.length, 0);
});

test('a place’s own button may take its time: false stays, a failure is said, a missing sign-in asks, and done closes', async () => {
  const answers = [false, new Error('Google is busy.'), problem('Connect Google first.', 'connect'), undefined];
  const more = { label: 'Browse Google Drive', run: async () => { const answer = answers.shift(); if (answer instanceof Error) throw answer; return answer; } };
  const w = open({ places: [{ ...PLACES[2], more }] });
  await settle();
  await w.press('.file-browser__more');
  assert.equal(w.seen.closed, 0);
  await w.press('.file-browser__more');
  assert.match(w.said(), /Google is busy/);
  await w.press('.file-browser__more');
  assert.match(w.at('.file-browser__list').textContent, /Connect Google/);
  assert.equal(w.at('.file-browser__more').hidden, true);
  w.handle.connected();
  await settle();
  await w.press('.file-browser__more');
  assert.equal(w.seen.closed, 1);
});

test('small words', () => {
  const now = new Date(2026, 11, 31, 12);
  assert.match(shortDate(new Date(2026, 11, 31, 8, 4), now), /8:04/);
  assert.equal(shortDate(new Date(2026, 11, 30), now), 'Dec 30');
  assert.equal(shortDate(new Date(2025, 11, 30), now), 'Dec 30, 2025');
  assert.equal(shortDate(null, now) + shortDate('nonsense', now), '');
  assert.deepEqual([0, 300, 2048, 2.44 * 1048576, 42.6 * 1048576].map(shortSize), ['', '1 KB', '2 KB', '2.4 MB', '43 MB']);
  assert.deepEqual([' https://a.b/c ', 'a plan', 'http://a b'].map(isLink), [true, false, false]);
  const entries = [{ rows: [file('Level 1 plan.pdf'), { id: 's', name: 'Plan site', kind: 'site' }], way: 'My OneDrive' }, { rows: [file('Level 1 plan.pdf')] }];
  assert.deepEqual(findKept(entries, 'plan lev').map((row) => [row.name, row.where]), [['Level 1 plan.pdf', 'My OneDrive']]);
});
