// KAL-1088: Settings' window, the one file all three apps carry. The sections,
// the search over them, the way to one setting, and a phone's list and page.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { settingsEntries, settingsSections } from '../src/home/settingsSections.js';
import { mountSettings } from '../src/home/settingsWindow.js';

let dom; let phone = false; let sizeChanged = [];
before(() => {
  dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.HTMLElement.prototype.scrollIntoView = function scrolled(how) { this.dataset.scrolledTo = how.block; };
  Object.assign(globalThis, {
    window, document: window.document, MutationObserver: window.MutationObserver,
    matchMedia: (media) => ({ media, get matches() { return media.includes('max-width: 640px') && phone; }, addEventListener: (_, heard) => sizeChanged.push(heard), removeEventListener: (_, heard) => { sizeChanged = sizeChanged.filter((one) => one !== heard); } }),
  });
});
after(() => dom.window.close());

const icon = () => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
let calls; let made; let root;
beforeEach(() => { made?.destroy(); calls = []; phone = false; });

function mount(more = {}, who = { signedIn: true }) {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById('root');
  const sections = settingsSections('survey', who);
  const draw = (id) => {
    made.page.innerHTML = settingsEntries('survey', who).filter((one) => one.kind === 'setting' && one.section === id).map((one) => `<div class="kvset-row" data-setting="${one.id}"><button type="button">Press ${one.id}</button></div>`).join('');
    for (const button of made.page.querySelectorAll('button')) button.addEventListener('click', () => calls.push(`pressed ${button.textContent}`));
  };
  made = mountSettings(root, {
    app: 'survey', sections, entries: settingsEntries('survey', who), icon, shown: 'account',
    onSection: (id) => { calls.push(id); draw(id); }, onClose: () => calls.push('close'), signIn: () => calls.push('sign in'),
    value: (id) => (id === 'appearance' ? 'Dark' : ''), state: (id) => (id === 'sync' ? { text: 'Not saved', bad: true } : ''),
    ...more,
  });
  draw('account');
  return made;
}
const $ = (selector) => root.querySelector(selector);
const all = (selector) => [...root.querySelectorAll(selector)];
const input = () => $('.kvset-search__input');
const type = (text) => { input().focus(); input().value = text; input().dispatchEvent(new window.Event('input', { bubbles: true })); };
const press = (key, on = document.activeElement, more = {}) => { const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }); on.dispatchEvent(event); return event; };
const current = () => $('.kvset-item[aria-current]').dataset.section;
const names = () => all('.kvset-results .kvset-found__name').map((one) => one.textContent);
const inert = (selector) => $(selector).hasAttribute('inert');

test('every section stands in the list, in its four groups, and a press opens it', () => {
  mount();
  assert.equal(all('.kvset-item').length, 12);
  assert.deepEqual(all('.kvset-group').map((group) => group.children.length), [4, 3, 3, 2]);
  assert.deepEqual([$('.kvset-title').textContent, current()], ['Account', 'account']);
  $('[data-section="sync"]').click();
  assert.deepEqual([$('.kvset-title').textContent, current(), calls], ['Sync and storage', 'sync', ['sync']]);
  assert.equal($('.kvset-item__state.is-bad').textContent, 'Not saved');
  for (const button of all('.kvset-head__close, .kvset-top button')) button.click();
  assert.deepEqual(calls.slice(1), ['close', 'close']);
});

test('the arrow keys walk the sections; only the one on screen takes Tab', () => {
  mount();
  made.focus();
  assert.equal(document.activeElement.dataset.section, 'account');
  press('ArrowDown');
  assert.deepEqual([current(), document.activeElement.dataset.section], ['security', 'security']);
  press('End');
  assert.equal(document.activeElement.dataset.section, 'help');
  press('ArrowDown');
  assert.equal(document.activeElement.dataset.section, 'account');
  assert.deepEqual(all('.kvset-item[tabindex="0"]').map((one) => one.dataset.section), ['account']);
});

test('typing shows results with where they are and what they are set to, and the first is chosen', () => {
  mount();
  type('dark mode');
  assert.equal(names()[0], 'Appearance');
  const first = $('.kvset-found');
  assert.equal(first.querySelector('.kvset-found__where').textContent, 'General');
  assert.equal(first.querySelector('.kvset-found__value').textContent, 'Dark');
  assert.equal(first.getAttribute('aria-selected'), 'true');
  assert.equal(input().getAttribute('aria-activedescendant'), first.id);
  assert.equal($('.kvset-title').textContent, 'Results');
  assert.ok(made.page.hidden);
  // The sections with nothing in them dim, and stay where they are.
  assert.equal(all('.kvset-item').length, 12);
  assert.ok($('[data-section="company"]').hasAttribute('data-dim') && !$('[data-section="general"]').hasAttribute('data-dim'));
});

test('Enter goes to the setting, brings it to the middle and lights it, and never presses it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  mount();
  type('link');
  press('ArrowDown');
  const second = names()[1];
  assert.equal($('.kvset-found[aria-selected="true"] .kvset-found__name').textContent, second);
  type('snap to the drawing');
  press('Enter');
  const row = $('[data-setting="snap-drawing"]');
  assert.equal(current(), 'annotations');
  assert.ok(row.classList.contains('is-found'));
  assert.equal(row.dataset.scrolledTo, 'center');
  assert.equal(document.activeElement, row);
  assert.deepEqual(calls, ['annotations'], 'nothing was pressed');
  t.mock.timers.tick(3000);
  assert.ok(!row.classList.contains('is-found'), 'lit once');
});

test('a row that comes late from the server is still found', async () => {
  mount({ onSection: () => { made.page.innerHTML = ''; } });
  type('files that save back');
  press('Enter');
  assert.equal($('.is-found'), null);
  made.page.innerHTML = '<div data-setting="save-back"></div>';
  await new Promise((resolve) => { setTimeout(resolve, 10); });
  assert.ok($('[data-setting="save-back"]').classList.contains('is-found'));
});

test('Escape clears the search first; with none left the window closes', () => {
  mount();
  type('password');
  assert.equal(made.escape(), true);
  assert.deepEqual([input().value, $('.kvset-results').hidden, made.page.hidden], ['', true, false]);
  assert.equal(document.activeElement, input());
  assert.equal(made.escape(), false);
});

test('Ctrl+F and / go to the search; a second Ctrl+F is the browser’s own', () => {
  mount();
  made.focus();
  assert.equal(press('f', document.activeElement, { ctrlKey: true }).defaultPrevented, true);
  assert.equal(document.activeElement, input());
  assert.equal(press('f', document.activeElement, { ctrlKey: true }).defaultPrevented, false);
  made.focus();
  press('/');
  assert.equal(document.activeElement, input());
});

test('nothing found says what was typed and how to clear it; what stands elsewhere says where', () => {
  mount();
  type('zxqwv');
  assert.match($('.kvset-none').textContent, /^You searched for “zxqwv”\. We found no setting for it\.Clear search$/);
  $('.kvset-none button').click();
  assert.equal(input().value, '');
  type('<b>x</b>');
  assert.equal($('.kvset-none b'), null, 'typed words are words, never markup');
  type('page scale');
  const elsewhere = $('.kvset-part .kvset-found');
  assert.equal(elsewhere.tagName, 'DIV', 'it says where, and is no button');
  assert.match(elsewhere.textContent, /Page scale.*Measure tools/);
});

test('with no account a setting that needs one leads to Sign in', () => {
  mount({}, { signedIn: false });
  assert.equal(all('.kvset-item').length, 6);
  type('password');
  assert.equal($('.kvset-found__where').textContent, 'Sign in to use this');
  $('.kvset-found').click();
  assert.deepEqual(calls, ['sign in']);
});

test('signing in brings the other sections, and signing out takes the page away', () => {
  mount({}, { signedIn: false });
  const both = (signedIn) => ({ sections: settingsSections('survey', { signedIn }), entries: settingsEntries('survey', { signedIn }) });
  made.update(both(true));
  assert.equal(all('.kvset-item').length, 12);
  $('[data-section="company"]').click();
  made.update(both(false));
  assert.deepEqual([current(), calls.at(-1)], ['account', 'account']);
});

test('a phone opens on the list, a tap slides a page in, and Back goes out of it, then out of the search', () => {
  phone = true;
  mount();
  assert.deepEqual([root.dataset.view, inert('.kvset-side'), inert('.kvset-main')], ['list', false, true]);
  $('[data-section="privacy"]').click();
  assert.deepEqual([root.dataset.view, inert('.kvset-side'), inert('.kvset-main')], ['page', true, false]);
  assert.equal(document.activeElement, $('.kvset-title'));
  assert.equal(made.back(), true);
  assert.deepEqual([root.dataset.view, document.activeElement.dataset.section], ['list', 'privacy']);
  type('units');
  assert.equal($('.kvset-results').parentElement, $('.kvset-side'), 'the results take the list’s place');
  assert.ok($('.kvset-list').hidden);
  $('.kvset-found').click();
  assert.equal(root.dataset.view, 'page');
  assert.ok($('[data-setting="units"]').classList.contains('is-found'));
  assert.equal(made.back(), true);
  assert.deepEqual([root.dataset.view, input().value], ['list', 'units'], 'the results are still there');
  assert.equal(made.back(), true);
  assert.equal(input().value, '');
  assert.equal(made.back(), false, 'now it closes');
});

test('a phone somebody sent to a page opens on that page', () => {
  phone = true;
  mount({ shown: 'plan', asked: true });
  assert.equal(root.dataset.view, 'page');
  assert.equal($('.kvset-title').textContent, 'Plan and billing');
});

test('closing lets go of the keyboard and the window size', () => {
  mount();
  made.destroy();
  assert.equal(root.children.length, 0);
  assert.equal(sizeChanged.length, 0);
  assert.equal(press('f', document.body, { ctrlKey: true }).defaultPrevented, false);
});
