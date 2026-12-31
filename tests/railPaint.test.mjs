// KAL-999: the rails, the tab strip and the tool bar stand in the very first
// frame, drawn from how they last looked on this device, until the app's own
// are up. public/rail-paint.js is Survey's file; Walkthru and Plot carry it byte
// for byte (their tests pin its sum: change it here first, then copy it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const html = read('index.html');
const paint = read('public/rail-paint.js');
const bootPage = read('public/boot-page.js');
const REGIONS = JSON.stringify([
  { page: 'home', name: 'side', at: '.home-rail', only: true, live: '.status' },
  { page: 'home', name: 'list', at: '.list-card', bars: true, busy: '.filling' },
  { page: 'doc', name: 'left', at: '.left-rail', only: true, foot: '.foot', skip: '.panel', live: '.save-dot' },
  { page: 'doc', name: 'right', at: '.right-rail', mute: true },
]);
const KEY = 'kalvoe.railPaint.v1:survey:doc:dark';
const DOC = `
  <nav class="left-rail" data-box="0 40 48 800" style="background-color: rgb(28, 28, 30)">
    <button data-box="4 50 40 40"><svg data-box="14 60 20 20" viewBox="0 0 24 24"><path d="M1 1h22"></path></svg></button>
    <div class="panel" data-box="0 100 48 100"><svg data-box="4 110 20 20"><path d="M9 9h9"></path></svg></div>
    <div class="foot" data-box="0 780 48 60"><svg data-box="14 800 20 20"><circle cx="5" cy="5" r="4"></circle></svg></div>
  </nav>
  <nav class="right-rail" data-box="1392 40 48 800"><svg data-box="1400 60 20 20"><path d="M2 2h2"></path></svg><b data-box="1400 90 20 14">Page 7</b></nav>`;
const HOME = `
  <aside class="home-rail" data-box="0 40 240 800">
    <i data-box="10 50 6 6" style="background-color: rgb(139, 101, 0)"></i>
    <label data-box="10 70 200 30"><svg data-box="14 76 16 16" style="position: absolute"><path d="M1 1h9"></path></svg><input data-box="10 70 200 30" style="background-color: rgb(255, 255, 255); font-size: 13px; padding: 0 0 0 24px; border: 0 solid" placeholder="Search documents" value="secret job"></label>
    <span data-box="10 110 40 14" style="text-transform: capitalize"> pro </span>
    <button data-box="10 130 100 30" style="overflow-x: hidden"><em data-box="20 138 180 14">A long drawing name</em></button>
  </aside>`;

// A small browser: jsdom lays nothing out, so each thing says its own box (x y w h).
function browser({ stored = {}, page = null, body = '<div id="root"></div>', width = 1440, height = 900, path = '/', finger = Math.min(width, height) < 600 } = {}) {
  const dom = new JSDOM(`<!doctype html><html${page ? ` data-boot-page="${page}"` : ''}><head></head><body>${body}</body></html>`, {
    url: `https://survey.kalvoe.com${path}`, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const { window } = dom;
  open.push(window);
  const rect = (el) => {
    const [x, y, w, h] = (el?.dataset?.box || '0 0 0 0').split(' ').map(Number);
    return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h };
  };
  window.Element.prototype.getBoundingClientRect = function box() { return rect(this); };
  window.Range.prototype.getBoundingClientRect = function box() { return rect(this.startContainer.parentElement); };
  // jsdom leaves an unset opacity, shadow and transform empty where a browser says 1 and none.
  const computed = window.getComputedStyle.bind(window);
  const unset = { opacity: '1', boxShadow: 'none', transform: 'none', letterSpacing: 'normal', textTransform: 'none', position: 'static', borderTopLeftRadius: '0px' };
  window.getComputedStyle = (el) => new Proxy(computed(el), { // no ::placeholder in jsdom
    get: (look, name) => { const value = look[name]; return typeof value === 'function' ? value.bind(look) : value || unset[name] || value; },
  });
  window.document.elementFromPoint = (x, y) => [...window.document.querySelectorAll('nav')].reverse()
    .find((el) => { const b = rect(el); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; }) || null;
  Object.defineProperty(window, 'innerWidth', { value: width });
  Object.defineProperty(window, 'innerHeight', { value: height });
  Object.defineProperty(window, 'screen', { value: { width, height } });
  window.matchMedia = (query) => ({ matches: /pointer: coarse/.test(query) ? finger : false });
  Object.entries(stored).forEach(([key, value]) => window.localStorage.setItem(key, value));
  const tag = { getAttribute: (name) => ({ 'data-app': 'survey', 'data-regions': REGIONS })[name] ?? null };
  Object.defineProperty(window.document, 'currentScript', { value: tag, configurable: true });
  window.eval(paint);
  const drawn = () => window.document.querySelector('[data-rail-paint]');
  const parts = () => [...window.document.querySelectorAll('[data-rail-paint-region]')].map((el) => el.dataset.railPaintRegion);
  return { window, document: window.document, drawn, parts };
}
// Its timers would keep the test process alive.
const open = [];
test.afterEach(() => { open.splice(0).forEach((window) => { window.railPaint?.hide(); window.close(); }); });
const settle = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });

function kept() {
  const b = browser({ body: DOC });
  assert.equal(b.window.railPaint.keep('doc'), true);
  const text = b.window.localStorage.getItem(KEY);
  return text;
}

test('the page loads it in the head, after the look and the gate, from its own address', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  const gate = head.indexOf('/phone-gate.js');
  const boot = head.indexOf('<script src="/boot-page.js">');
  const tag = head.indexOf('<script src="/rail-paint.js" data-app="survey"');
  assert.ok(gate > 0 && boot > gate && tag > boot);
  const regions = JSON.parse(/data-regions='([^']+)'/.exec(head.slice(tag))[1]);
  assert.deepEqual(regions.filter((each) => each.only).map((each) => each.page), ['home', 'doc']);
  // The desktop app opens from a folder: its build turns "/x.js" into "./x.js" only without vite-ignore.
  assert.ok(!/(boot-page|rail-paint)\.js"[^>]*vite-ignore/.test(head));
});

test('a kept drawing holds icons and places, and no words where a number changes', () => {
  const { regions } = JSON.parse(kept());
  assert.deepEqual(regions.map((each) => each.name), ['left', 'right']);
  const [left, right] = regions;
  assert.equal(left.fill, 'rgb(28, 28, 30)');
  assert.equal(left.items.filter((item) => item.k === 'i').length, 2, 'the open panel\'s own list is left out');
  assert.equal(left.items.find((item) => item.b).y, 20, 'the foot hangs from the bottom');
  assert.ok(!JSON.stringify(right).includes('Page 7'));
});

test('a kept drawing has the gold, the hint in a search box under its icon, and never what was typed', () => {
  const b = browser({ body: HOME });
  assert.equal(b.window.railPaint.keep('home'), true);
  const text = b.window.localStorage.getItem('kalvoe.railPaint.v1:survey:home:dark');
  const { items } = JSON.parse(text).regions[0];
  assert.ok(items.some((item) => item.c === 'rgb(139, 101, 0)'), 'a colour that ends in 0 is not clear');
  const at = (want) => items.findIndex(want);
  assert.ok(at((item) => item.k === 'i') > at((item) => item.c === 'rgb(255, 255, 255)'), 'the icon is painted over the box');
  assert.ok(at((item) => item.v === 'Search documents') >= 0);
  assert.ok(!text.includes('secret job'));
  assert.equal(items.find((item) => item.v === 'pro').u, 'capitalize');
});

test('a long name is cut where its tab cuts it, from the first frame', () => {
  const { window } = browser({ body: HOME });
  assert.equal(window.railPaint.keep('home'), true);
  const { items } = JSON.parse(window.localStorage.getItem(KEY.replace(':doc:', ':home:'))).regions[0];
  const name = items.find((item) => item.v === 'A long drawing name');
  assert.deepEqual([name.x, name.w, name.cut], [20, 90, 1]);
  assert.equal(items.find((item) => item.v === 'pro').cut, undefined);
});

test('a start paints the drawing before the app is there, and the real rail takes its place', async () => {
  const b = browser({ page: 'doc', stored: { [KEY]: kept() } });
  assert.deepEqual(b.parts(), ['left', 'right']);
  assert.equal(b.drawn().style.pointerEvents, 'none');
  assert.equal(b.drawn().getAttribute('aria-hidden'), 'true');
  b.document.getElementById('root').innerHTML = DOC;
  await settle();
  assert.equal(b.drawn(), null, 'nothing drawn is left over the real rails');
});

test('a rail that is there but empty stays covered until its icons come', async () => {
  const b = browser({ page: 'doc', stored: { [KEY]: kept() } });
  b.document.getElementById('root').innerHTML = '<nav class="left-rail" data-box="0 40 48 800"></nav>';
  await settle();
  assert.deepEqual(b.parts(), ['left', 'right']);
});

const LIST = `<section class="list-card" data-box="250 80 1180 700"><b data-box="300 100 120 14">Secret job.pdf</b><svg data-box="1400 100 12 12"><path d="M1 1h1"></path></svg></section>`;
const HOME_KEY = KEY.replace(':doc:', ':home:');

test('a list is kept as grey bars, with none of its words', () => {
  const { window } = browser({ body: HOME + LIST });
  assert.equal(window.railPaint.keep('home'), true);
  const text = window.localStorage.getItem(HOME_KEY);
  assert.ok(!text.includes('Secret job'));
  const list = JSON.parse(text).regions.find((each) => each.name === 'list');
  const bar = list.items.find((item) => item.r === '3px');
  assert.deepEqual([bar.k, bar.x, bar.y, bar.w, bar.h], ['b', 50, 22, 120, 10]);
});

test('rows scrolled out of sight are not drawn, and nothing in them is asked for its place', () => {
  const row = (top, name) => `<div class="row" data-box="240 ${top} 900 50"><span class="${name}" data-box="260 ${top + 10} 90 14">${name}</span></div>`;
  const b = browser({ body: `${HOME}<main class="list-card" data-box="240 100 900 200">${row(120, 'seen')}${row(400, 'below')}</main>` });
  const asked = [];
  const real = b.window.getComputedStyle;
  b.window.getComputedStyle = (el, part) => { asked.push(el.className); return real(el, part); };
  assert.equal(b.window.railPaint.keep('home'), true);
  const list = JSON.parse(b.window.localStorage.getItem(KEY.replace('doc', 'home'))).regions.find((each) => each.name === 'list');
  assert.equal(list.items.length, 1);
  assert.ok(asked.includes('seen'));
  assert.ok(!asked.includes('below'));
});

test('the drawing stays over a part that is still filling, and a half filled one is never kept', async () => {
  const first = browser({ body: HOME + LIST });
  first.window.railPaint.keep('home');
  const stored = { [HOME_KEY]: first.window.localStorage.getItem(HOME_KEY) };
  const b = browser({ page: 'home', stored });
  assert.deepEqual(b.parts(), ['side', 'list']);
  b.document.getElementById('root').innerHTML = `${HOME}<p class="filling"></p>${LIST}`;
  await settle();
  assert.deepEqual(b.parts(), ['list']);
  b.document.querySelector('.filling').remove();
  await settle();
  assert.equal(b.drawn(), null);
  const half = browser({ body: `${HOME}<p class="filling"></p>${LIST}` });
  assert.equal(half.window.railPaint.keep('home'), false);
});

test('a list that is not on the page any more goes, once the page is filled', async () => {
  const from = browser({ body: `${HOME}${LIST}` });
  assert.equal(from.window.railPaint.keep('home'), true);
  const key = KEY.replace('doc', 'home');
  const b = browser({ page: 'home', stored: { [key]: from.window.localStorage.getItem(key) } });
  b.document.getElementById('root').innerHTML = HOME;
  await settle();
  assert.deepEqual(b.parts(), ['list']);
  await settle(1000);
  assert.equal(b.drawn(), null);
});

test('a screen with no left rail never writes over the good drawing', () => {
  const good = kept();
  const b = browser({ body: DOC.slice(DOC.indexOf('<nav class="right-rail"')), stored: { [KEY]: good } });
  assert.equal(b.window.railPaint.keep('doc'), false);
  assert.equal(b.window.localStorage.getItem(KEY), good);
});

test('a tab that glides open is covered until it stands', async () => {
  const b = browser({ page: 'doc', stored: { [KEY]: kept() } });
  let state = 'running';
  b.window.Element.prototype.getAnimations = () => [{ get playState() { return state; }, effect: { getComputedTiming: () => ({ endTime: 200 }) } }];
  b.document.getElementById('root').innerHTML = DOC;
  await settle();
  assert.deepEqual(b.parts(), ['left', 'right']);
  state = 'finished';
  await settle(300);
  assert.equal(b.drawn(), null);
});

test('the drawing stands through a slow line, and still ends (KAL-1053)', () => {
  const longest = Number(/var LONGEST_SHOW = (\d+);/.exec(paint)[1]);
  // At 400 kbit/s a document takes some 45 seconds to open.
  assert.ok(longest >= 45000 && longest <= 120000, String(longest));
});

test('an error takes the drawing away at once, and is never kept as the good one', async () => {
  const b = browser({ page: 'doc', stored: { [KEY]: kept() } });
  b.document.getElementById('root').innerHTML = '<p role="alert" data-box="0 0 0 0"></p>';
  await settle();
  assert.deepEqual(b.parts(), ['left', 'right'], 'an empty live region is no error');
  b.document.getElementById('root').innerHTML = '<div role="alert" data-box="400 300 600 200">Survey ran into a problem</div>';
  await settle();
  assert.equal(b.drawn(), null);
  assert.equal(b.window.railPaint.keep('doc'), false);
  assert.match(read('src/components/ErrorBoundary.jsx'), /role="alert"/);
});

test('last time\'s save state is never drawn: its words are a grey bar, its dot is left out', () => {
  const home = browser({ body: HOME.replace('</aside>', '<small class="status" data-box="60 700 80 14">Synced</small></aside>') });
  assert.equal(home.window.railPaint.keep('home'), true);
  const text = home.window.localStorage.getItem(KEY.replace(':doc:', ':home:'));
  assert.ok(!text.includes('Synced'));
  assert.ok(JSON.parse(text).regions[0].items.some((item) => item.r === '3px' && item.w === 80));
  const dot = '<div class="save-dot" data-box="30 820 8 8" style="background-color: rgb(1, 200, 3)"><i data-box="30 820 8 8" style="background-color: rgb(1, 200, 3)"></i></div>';
  const doc = browser({ body: DOC.replace('<div class="foot"', `${dot}<div class="foot"`) });
  assert.equal(doc.window.railPaint.keep('doc'), true);
  assert.ok(!doc.window.localStorage.getItem(KEY).includes('200, 3'));
  assert.match(html, /"live": "\.who-meta"/);
  assert.match(html, /"live": "\[data-sync-badge\]"/);
});

test('a sign-in takes the drawing away', async () => {
  const b = browser({ page: 'doc', stored: { [KEY]: kept() } });
  b.document.getElementById('root').innerHTML = '<input type="password">';
  await settle();
  assert.equal(b.drawn(), null);
});

test('nothing is drawn on a phone, with nothing kept, or from a broken drawing', () => {
  const phone = browser({ page: 'doc', stored: { [KEY]: kept() }, width: 390, height: 844 });
  assert.equal(phone.drawn(), null);
  // An enlarged laptop display is short, but it is worked with a mouse (KAL-1056).
  assert.ok(browser({ page: 'doc', stored: { [KEY]: kept() }, width: 960, height: 540, finger: false }).drawn());
  for (const stored of [{}, { [KEY]: 'not json' }, { [KEY]: '{"regions":[{"name":"left"}]}' }]) {
    const b = browser({ page: 'doc', stored });
    assert.equal(b.drawn(), null);
    }
});

test('a kept drawing can hold no page code, only shapes', () => {
  const bad = JSON.parse(kept());
  bad.regions[0].items.push({ k: 'w', v: '<img src=x onerror=alert(1)>', x: 0, y: 0, w: 9, h: 9 });
  bad.regions[0].items.push({ k: 'i', v: { t: 'script', a: {} }, x: 0, y: 0, w: 9, h: 9 });
  const b = browser({ page: 'doc', stored: { [KEY]: JSON.stringify(bad) } });
  assert.equal(b.drawn().querySelector('img, script'), null);
});

test('a press, a scroll or a key goes to the real screen, and the drawing goes with it (KAL-1016)', async () => {
  const first = browser({ body: `${HOME}${LIST}` });
  assert.equal(first.window.railPaint.keep('home'), true);
  const stored = { [KEY.replace(':doc:', ':home:')]: first.window.localStorage.getItem(KEY.replace(':doc:', ':home:')) };
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    const b = browser({ stored, page: 'home' });
    assert.ok(b.drawn());
    // Nothing real is up yet: the drawing is all there is to see, so it stays.
    b.document.body.dispatchEvent(new b.window.Event(type, { bubbles: true }));
    assert.ok(b.drawn(), `${type} before the app is up`);
    b.document.getElementById('root').innerHTML = `${HOME}<p class="filling"></p>${LIST}`;
    await settle(700);
    assert.ok(b.drawn(), 'still filling');
    b.document.body.dispatchEvent(new b.window.Event(type, { bubbles: true }));
    assert.equal(b.drawn(), null, type);
  }
});

test('forget empties what was kept for this app, and nothing else', () => {
  const b = browser({ stored: { [KEY]: kept(), 'survey.other': '1' } });
  b.window.railPaint.forget();
  assert.equal(b.window.localStorage.getItem(KEY), null);
  assert.equal(b.window.localStorage.getItem('survey.other'), '1');
  const auth = read('src/contexts/AuthContext.jsx');
  assert.equal(auth.match(/railPaint\?\.forget\(\)/g).length, 2, 'signing out and deleting the account');
});

test('a start names Home or a document, and no other page', () => {
  const named = (path, { home = false, url = `https://survey.kalvoe.com${path}` } = {}) => {
    const dom = new JSDOM(`<!doctype html><html${home ? ' data-boot-rail' : ''}></html>`, { url, runScripts: 'outside-only' });
    dom.window.eval(bootPage);
    const page = dom.window.document.documentElement.getAttribute('data-boot-page');
    dom.window.close();
    return page;
  };
  assert.equal(named('/', { home: true }), 'home');
  assert.equal(named('/'), 'doc');
  assert.equal(named('/', { url: 'file:///Applications/Survey/dist/index.html' }), 'doc');
  assert.equal(named('/invite/abc'), null);
  assert.equal(named('/sign/abc'), null);
});

test('the phone panel rule names its word, so an added element restyles little', () => {
  const css = read('src/mobile/mobileSurveyPanel.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(css.includes('.mobile-survey-categories-heading > .mobile-survey-categories-word'));
  assert.ok(!/:has\([^)]*\)\s*>\s*span/.test(css));
  assert.ok(read('src/SurveySpacesRail.jsx').includes('className="mobile-survey-categories-word"'));
});
