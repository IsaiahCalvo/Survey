import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VIEW_TOGGLE_COLUMNS, VIEW_TOGGLE_SHORT_WORDS, viewToggleWord } from '../src/utils/viewCardLayout.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// The words the View drawer's foot shows today (AppShell viewButtons, labelled).
const CARD_WORDS = ['Paper', 'Thin lines', 'Page grid', 'Dark pages', 'Hide marks'];

test('flag off: every view button keeps its word', () => {
  for (const word of CARD_WORDS) assert.equal(viewToggleWord(word, false), word);
  assert.equal(viewToggleWord('Anything new'), 'Anything new');
});

test('flag on: one short word each, all different', () => {
  const calm = CARD_WORDS.map((w) => viewToggleWord(w, true));
  assert.deepEqual(calm, ['Paper', 'Lines', 'Grid', 'Dark', 'Hide']);
  for (const word of Object.values(VIEW_TOGGLE_SHORT_WORDS)) {
    assert.match(word, /^[A-Z][a-z]+$/, `${word} is one word`);
    assert.ok(word.length <= 6, `${word} fits a 55px cell at 11px`);
  }
  assert.equal(new Set(calm).size, calm.length);
});

test('the calm card is five equal columns on a 12px rhythm (CSS)', () => {
  assert.equal(VIEW_TOGGLE_COLUMNS, 5);
  const css = read('src/components/ViewStripMenu.css');
  const rule = (sel) => {
    const at = css.indexOf(`${sel} {`);
    assert.ok(at !== -1, `missing ${sel}`);
    return css.slice(at, css.indexOf('}', at));
  };
  const calm = ".view-drawer[data-calm='true']";
  assert.match(rule(calm), /width: 320px;/);
  assert.match(rule(calm), /padding: 12px;/);
  assert.match(rule(`${calm} .view-drawer__rows`), /gap: 12px;/);
  assert.match(rule(`${calm} .view-drawer__row`), /grid-template-columns: 72px minmax\(0, 1fr\);/);
  assert.match(rule(`${calm} .view-drawer__row`), /column-gap: 12px;/);
  assert.match(rule(`${calm} .view-drawer__seg`), /width: auto;/);
  assert.match(rule(`${calm} .view-drawer__toggles`), new RegExp(`grid-template-columns: repeat\\(${VIEW_TOGGLE_COLUMNS}, minmax\\(0, 1fr\\)\\);`));
  assert.match(rule(`${calm} .view-drawer__toggles`), /grid-auto-flow: row;/);
  assert.match(rule(`${calm} .view-drawer__toggle`), /height: 48px;/);
  // Flag off keeps the old drawer (its own rule, untouched).
  assert.match(rule('.view-drawer'), /width: 364px;/);
  assert.match(rule('.view-drawer__toggles'), /grid-auto-columns: minmax\(0, 1fr\);/);
});

test('the bar wires the calm card to the flag; names stay tooltips (source)', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /const \[viewCardCalm\] = useState\(\(\) => isFeatureOn\('suite-match'\)\);/);
  assert.match(shell, /<span className="view-drawer__word">\{viewToggleWord\(word, viewCardCalm\)\}<\/span>/);
  assert.match(shell, /<ViewStripMenu calm=\{viewCardCalm\} renderButton=/);
  // Each view button keeps its full name as the shared tooltip and aria-label.
  for (const name of ['Paper', 'Thin PDF lines', 'Page grid', 'Dark pages', 'Hide all marks']) {
    assert.match(shell, new RegExp(`aria-label="${name}"`));
  }
  const menu = read('src/components/ViewStripMenu.jsx');
  assert.match(menu, /export default function ViewStripMenu\(\{ renderButton, children, calm = false, phone = false \}\)/);
  assert.match(menu, /data-calm=\{calm \? 'true' : undefined\}/);
});
