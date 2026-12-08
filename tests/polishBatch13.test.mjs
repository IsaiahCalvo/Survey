import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { menuIconFor } from '../src/utils/menuItems.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const states = read('src/styles/states.css');
// The two app-wide press rules (plain and chosen) end with the same list.
const pressEnds = (cls) => (states.match(new RegExp(`:not\\(${cls}\\)[^{]*\\{\\n\\s*background-color: var\\(--pressed`, 'g')) || []).length;

// --- #2333: which hover rules in the hub's sheets reach the picked chip ---
// The chip: <button type="button" aria-pressed="true" class="home-filter-chip
// [is-tag] is-on"> in .home-filter-chips[role=toolbar][data-home-chips],
// inside .survey-hub. A rule reaches it when its last compound can match the
// hovered chip (only the chip's own tag, classes and attributes, and any
// :not() that the chip does not match) and every ancestor compound is one of
// the chip's own ancestors (html, body, #root, .survey-hub, the chips row).
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
const splitTop = (text, sep) => {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (depth === 0 && sep.test(ch)) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
};
const cssRules = (text) => {
  const out = [];
  const walk = (src) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf('{', i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth) { if (src[j] === '{') depth += 1; else if (src[j] === '}') depth -= 1; j += 1; }
      const body = src.slice(open + 1, j - 1);
      if (head.startsWith('@')) { if (/^@(media|supports|layer|container)/.test(head)) walk(body); } else out.push({ selectors: splitTop(head, /,/), body });
      i = j;
    }
  };
  walk(stripComments(text));
  return out;
};
// A compound selector in its simple parts: tag, .class, [attr], :pseudo(...).
const splitCompound = (compound) => {
  const parts = [];
  let i = 0;
  while (i < compound.length) {
    let j = i + 1;
    if (compound[i] === '[') { while (j < compound.length && compound[j - 1] !== ']') j += 1; } else {
      if (compound[i] === ':' && compound[j] === ':') j += 1;
      let depth = 0;
      while (j < compound.length && (depth > 0 || !/[.#[:]/.test(compound[j]))) {
        if (compound[j] === '(') depth += 1;
        else if (compound[j] === ')') depth -= 1;
        j += 1;
      }
    }
    parts.push(compound.slice(i, j));
    i = j;
  }
  return parts;
};
const CHIP = { tags: ['button', '*'], classes: ['home-filter-chip', 'is-tag', 'is-on'], attrs: [/^\[aria-pressed(=(['"])true\2)?\]$/, /^\[type(=(['"])button\2)?\]$/] };
const ANCESTORS = { tags: ['html', 'body', 'div', '*'], classes: ['survey-hub', 'home-filter-chips'], ids: ['#root'], attrs: [/^\[data-(look|home-chips)[^\]]*\]$/, /^\[role=(['"])toolbar\1\]$/] };
const compoundMatches = (compound, who, hovered) => splitCompound(compound).every((part) => {
  if (part.startsWith('::')) return false;
  if (part.startsWith('.')) return who.classes.includes(part.slice(1));
  if (part.startsWith('#')) return (who.ids || []).includes(part);
  if (part.startsWith('[')) return who.attrs.some((re) => re.test(part));
  const fn = part.match(/^:([a-z-]+)\((.*)\)$/);
  if (fn) {
    const args = splitTop(fn[2], /,/);
    if (fn[1] === 'not') return !args.some((arg) => !/:has\(/.test(arg) && compoundMatches(arg, who, hovered));
    if (fn[1] === 'is' || fn[1] === 'where') return args.some((arg) => compoundMatches(arg, who, hovered));
    return true; // :has() and the rest: assume it can match
  }
  if (part.startsWith(':')) return part === ':hover' ? hovered : [':enabled', ':focus', ':focus-within', ':first-child', ':last-child'].includes(part);
  return who.tags.includes(part);
});
const reachesHoveredChip = (selector) => {
  const compounds = splitTop(selector, /[\s>+~]/);
  const last = compounds.pop();
  if (!last || !splitCompound(last).some((p) => p === ':hover' || /^:(is|where)\(.*:hover/.test(p))) return false;
  return compoundMatches(last, CHIP, true) && compounds.every((c) => compoundMatches(c, ANCESTORS, false));
};
const HUB_SHEETS = ['src/styles/states.css', 'src/home/hub.css', 'src/home/homeLibrary.css'];
const hubHoverRepaints = () => HUB_SHEETS.flatMap((file) => cssRules(read(file))
  .filter((rule) => /(^|;|\s)background(-color)?\s*:(?!\s*var\(--surface-3\))/.test(rule.body))
  .flatMap((rule) => rule.selectors.filter(reachesHoveredChip).map((selector) => ({ file, selector }))));

test('the picked Home filter chip wears the one selected fill and presses like every chosen control (#2333)', () => {
  const css = read('src/home/homeLibrary.css');
  assert.match(css, /\.home-filter-chip\.is-on \{ background: var\(--surface-3\); border-color: var\(--surface-3\); color: var\(--text-1\); \}/);
  // Hover keeps the same fill. The chip has no hover rule of its own (a copy
  // of its fill is a dead rule); the one shared hub hover rule skips it by
  // its aria-pressed, and no hover rule in the hub's sheets repaints it.
  assert.doesNotMatch(css, /home-filter-chip[^,{]*:hover/);
  const shared = hubHoverRepaints().filter((r) => r.selector.startsWith('.survey-hub button:not(:disabled)'));
  assert.equal(shared.length, 0, 'the shared hub button hover rule must skip the picked chip');
  const sharedSelectors = cssRules(states).flatMap((r) => r.selectors)
    .filter((sel) => sel.startsWith('.survey-hub button:not(:disabled)') && /:hover:not\(:active\)$/.test(sel));
  assert.equal(sharedSelectors.length, 1);
  assert.ok(splitCompound(splitTop(sharedSelectors[0], /[\s>+~]/).pop()).includes(":not([aria-pressed='true'])"), 'that one selector skips aria-pressed itself');
  assert.deepEqual(hubHoverRepaints().map((r) => `${r.file}: ${r.selector}`), [], 'no hover rule repaints the picked chip');
  // Mouse and touch: the neutral selected press, not an accent one.
  assert.match(read('src/home/HomeLibraryBits.jsx'), /aria-pressed=\{on\} className=\{`home-filter-chip\$\{on \? ' is-on' : ''\}`\}/);
  assert.equal(pressEnds('\\.home-filter-chip\\.is-on'), 0);
  assert.doesNotMatch(states, /home-filter-chip/);
  assert.match(states, /:is\(\[aria-selected='true'\], \[aria-pressed='true'\][^{\n]*?\):active:not\(:disabled\)[^{]*\{\s*background-color: var\(--pressed-2, var\(--pressed\)\) !important;/);
  assert.match(states, /:is\(\[aria-selected='true'\], \[aria-pressed='true'\][^{\n]*?\)\[data-press\]:not\(:disabled\)[^{]*\{\s*transition-duration: 0s;\s*background-color: var\(--pressed-2, var\(--pressed\)\) !important;/);
  // Notes Save keeps its accent press.
  assert.match(states, /\.mobile-survey-notes-save\):active:not\(:disabled\)/);
});

test('phone pass: document review chips rest on raised and press a step past hover', () => {
  const css = read('src/home/documentReview.css');
  assert.match(css, /html\[data-look='suite'\] \.doc-review-chip \{ background: var\(--hover\); \}/);
  assert.match(css, /html\[data-look='suite'\] \.doc-review-chip:not\(\[aria-pressed='true'\]\):hover:not\(:active\) \{ background: var\(--surface-3\); \}/);
  assert.match(css, /:root \.doc-review-chip:not\(:disabled\):active \{ background: var\(--pressed-2, var\(--pressed\)\);/);
  assert.equal(pressEnds('\\.doc-review-chip'), 2);
  assert.match(states, /:not\(\.chrome-pill\):not\(\.doc-review-chip\)/);
});

test('phone pass: the line width and style pills press to pressed-2', () => {
  const css = read('src/mobile/mobilePdfViewer.css');
  assert.match(css, /\.mobile-styled-select__trigger:not\(:disabled\):active \{ background: var\(--pressed-2, var\(--pressed\)\);/);
  assert.equal(pressEnds('\\.mobile-styled-select__trigger'), 2);
});

test('phone pass: Edit details and label rows carry icons like the rest of the menu', () => {
  assert.equal(menuIconFor('Edit details…'), 'editList');
  assert.equal(menuIconFor('Add label…'), 'tag');
  assert.equal(menuIconFor('Edit labels…'), 'tag');
  assert.equal(menuIconFor('Add labels…'), 'tag');
  assert.equal(menuIconFor('Rename'), 'edit');
});

test('phone pass: the back buttons rest on the panel colour so a dark press shows', () => {
  const css = read('src/home/hub.css');
  assert.match(css, /html\[data-look='suite'\] \.survey-hub \.projects-mobile-back-button,\nhtml\[data-look='suite'\] \.survey-hub \.templates-mobile-back-button \{ background: var\(--surface-2\); \}/);
});

test('tablet pass: the Documents header search gives way so Upload stays on screen', () => {
  const css = read('src/home/hub.css');
  assert.match(css, /\.survey-hub \.header > \.actions \{ min-width: 0; \}/);
  assert.match(css, /\.survey-hub \.header > \.actions > \.documents-desktop-search \{ min-width: 140px; \}/);
  assert.match(css, /\.documents-desktop-search > \.hub-search \{ max-width: 100%; \}/);
  assert.match(css, /\(min-device-width: 600px\) and \(min-device-height: 600px\) and \(max-width: 800px\) \{\n\s*\.survey-hub \.header:has\(> \.actions > \.documents-desktop-search\) \{ flex-wrap: wrap; row-gap: 8px; \}/);
});

test('tablet pass: review pickers stack in a narrow preview pane', () => {
  assert.match(read('src/home/documentReview.css'), /\.doc-review-fields \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(120px, 1fr\)\);/);
});

test('tablet pass: the template header drops its layout pickers under the name', () => {
  assert.match(read('src/home/TemplatesEditor.jsx'), /className="templates-editor-head"/);
  const css = read('src/home/TemplatesEditor.css');
  assert.match(css, /\.templates-editor-head \{ flex-wrap: wrap; row-gap: 10px; \}/);
  assert.match(css, /\.templates-editor-head > div:nth-child\(2\) \{ flex: 1 1 200px !important; \}/);
  assert.match(css, /\.templates-editor-head > \.micro \{ margin-left: auto; max-width: 100% !important; \}/);
});

test('tablet pass: project and file rows press under a finger, and the previewed document row presses', () => {
  const css = read('src/home/hub.css');
  assert.doesNotMatch(css, /@media \(pointer: fine\) \{\n\s*\.survey-hub \.projects-list-row:active/);
  assert.doesNotMatch(css, /@media \(pointer: fine\) \{\n\s*\.survey-hub \.projects-file-grid\[data-document-id\]:active/);
  assert.match(css, /\n\.survey-hub \.projects-list-row:active:not\(:has\(/);
  assert.match(css, /\.survey-hub \.documents-ledger-row\.is-selected:not\(\.is-dragging\):active,/);
});

test('ground steps: an idle top tab hovers and presses on the suite ground steps, for mouse and finger', () => {
  const tokens = read('src/styles/tokens.css');
  assert.match(tokens, /--hover-ground: #242426;\n\s*--pressed-ground: #0b0b0c;/);
  const tabs = read('src/TabBar.jsx');
  assert.match(tabs, /const TAB_HOVER_BG = 'var\(--hover-ground, var\(--hover\)\)';/);
  assert.match(tabs, /const TAB_PRESSED_BG = 'var\(--pressed-ground, var\(--pressed\)\)';/);
  assert.match(tabs, /isActive \? TAB_ACTIVE_PRESSED_BG : TAB_PRESSED_BG/);
  const css = read('src/styles.css');
  assert.match(css, /\[data-app-tab\]:not\(\[data-tab-active\]\):not\(\[aria-pressed='true'\]\):not\(:has\(:is\(button, \[role='button'\]\):active\)\):active \{\n\s*background: var\(--pressed-ground, var\(--pressed\)\) !important;/);
  assert.equal(pressEnds('\\[data-app-tab\\]'), 2);
  const rules = read('docs/suite/SUITE-RULES.md');
  assert.match(rules, /\| ground-pressed \| Press on a control that rests on ground \| `#0b0b0c` \| `#e0e0e0` \|/);
});
