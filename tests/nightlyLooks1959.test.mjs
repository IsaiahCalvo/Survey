// Cursor looks pass (Survey Nightly), Dec 2: three findings fixed together.
// #1959 the top bar's .btn kept a hardcoded 100ms under the suite look.
// #1960 Share or export menu rows had no hover or press ease.
// #1961 the phone top bar kept separate Share and Export with share-export-one on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('#1959: under the suite look .btn takes the suite state time; the old 100ms stays outside it', () => {
  const css = read('../src/styles.css');
  assert.match(css, /html\[data-look="suite"\] \.btn \{\s*transition:\s*color var\(--state-time\) var\(--state-ease\),\s*background-color var\(--state-time\) var\(--state-ease\),\s*border-color var\(--state-time\) var\(--state-ease\),\s*opacity var\(--state-time\) var\(--state-ease\);\s*\}/);
  assert.match(css, /html\[data-look="suite"\] \.btn:active \{\s*transition-duration: 0s;\s*\}/, 'a press shows at once');
  assert.match(css, /color 100ms cubic-bezier\(0\.4, 0, 0\.2, 1\)/, 'outside the suite look nothing changes');
  // The suite look names those tokens as the 150ms ease out.
  const tokens = read('../src/styles/tokens.css');
  assert.match(tokens, /html\[data-look="suite"\] \{\s*--state-time: var\(--motion-state\);\s*--state-ease: var\(--ease-out\);/);
});

test('#1960: menu rows ease hover and press under the suite look, never with `all`', () => {
  const css = read('../src/home/hub.css');
  assert.match(css, /html\[data-look="suite"\] \.hub-menu__item \{\s*transition: var\(--state-all\);\s*\}/);
  assert.match(css, /html\[data-look="suite"\] \.hub-menu__item:active \{\s*transition-duration: 0s;\s*\}/);
  assert.doesNotMatch(read('../src/styles/tokens.css').match(/html\[data-look="suite"\] \{[\s\S]*?\n\}/)[0], /\ball\b/);
});

test('#1961: with share-export-one the phone header shows one Share or export menu', () => {
  const src = read('../src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(src, /const \[shareExportOne\] = useState\(\(\) => isFeatureOn\('share-export-one'\)\);/);
  const start = src.indexOf('{shareExportOne ? (');
  assert.ok(start > 0);
  const menu = src.slice(start, src.indexOf(') : (', start));
  assert.match(menu, /<ExportMenu/);
  assert.match(menu, /triggerLabel="Share or export"/);
  assert.match(menu, /triggerClassName="mobile-pdf-header__icon mobile-pdf-header__export"/);
  // Share first, then the exports below a rule.
  assert.ok(menu.indexOf("label: 'Share…'") < menu.indexOf('separatorBefore: true'));
  for (const label of ['Export annotations (XFDF)', 'Export review package (ZIP)']) assert.ok(menu.includes(label), label);
  // The old separate Share button only shows with the flag off.
  assert.match(src, /\{!shareExportOne && isFeatureOn\('viewer-share'\) && \(/);
  // The trigger wears the phone bar's own class, without the desktop inline look.
  const em = read('../src/components/ExportMenu.jsx');
  assert.match(em, /className=\{triggerClassName \|\| 'chrome-control'\}/);
  assert.match(em, /style=\{triggerClassName \? undefined :/);
});
