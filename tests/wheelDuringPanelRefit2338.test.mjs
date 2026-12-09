// #2338: a mouse wheel while the Pages panel slid in or out was lost. The
// panel's band re-fit plans a scroll, and its commit (the anchor layout
// effect) wrote that plan over the scroll the wheel had just made. Now a plain
// wheel that lands while the re-fit waits notes where it started, and the
// commit keeps what the wheel scrolled on top of the plan. Checked in
// Chromium (se011.pdf, 1280x800): a 400 px wheel mid-slide ends 400 px down,
// opening (0 -> 400) and closing (87 -> 487), and the slide carries on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');

test('a plain wheel during a waiting band re-fit notes where it started', () => {
  const at = src.indexOf('const onWheelDuringRefit = (event) => {');
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf('\n    };', at) + 7);
  assert.match(body, /pending\?\.layoutMotion && !pending\.wheelFrom && !\(event\.ctrlKey \|\| event\.metaKey\)/);
  assert.match(body, /pending\.wheelFrom = \{ left: el\.scrollLeft, top: el\.scrollTop \};/);
  assert.match(src, /el\.addEventListener\('wheel', onWheelDuringRefit, \{ capture: true, passive: true \}\);/);
  assert.match(src, /el\.removeEventListener\('wheel', onWheelDuringRefit, true\);/);
});

test('the commit adds what the wheel scrolled before it writes the scroll', () => {
  const effect = src.slice(src.indexOf('// Apply the cursor anchor after the committed scale lays out.'));
  const keep = effect.indexOf('if (p.wheelFrom) {');
  const write = effect.indexOf('el.scrollTop = Math.min(Math.max(0, p.top), maxTop);');
  assert.ok(keep > 0 && write > keep, 'the wheel is added before the scroll write');
  assert.match(effect.slice(keep, write), /p\.left \+= el\.scrollLeft - p\.wheelFrom\.left;\s*p\.top \+= el\.scrollTop - p\.wheelFrom\.top;/);
});
