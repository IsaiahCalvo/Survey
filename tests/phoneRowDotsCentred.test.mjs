// KAL-1068 (owner 2026-12-30, "these three dots are way too close to the
// text"): on a phone's Documents list the dots, and Select's box, stand in the
// middle of the strip between the card's edge and the file name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
const rule = (selector) => {
  const at = css.lastIndexOf(`${selector} {`);
  assert.ok(at >= 0, `hub.css has no rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};
const px = (text, pattern) => {
  const found = text.match(pattern);
  assert.ok(found, `${pattern} not found in ${text}`);
  return found.slice(1).map(Number);
};

test('the lead cell fills the strip before the name, with the dots in its middle', () => {
  const card = rule('.survey-hub .documents-mobile-list .mobile-doc-card');
  const [column] = px(card, /grid-template-columns: (\d+)px minmax\(0, 1fr\)/);
  const [gap] = px(card, /gap: (?:\d+(?:px)? )?(\d+)px/);
  const [padLeft] = px(card, /padding: \d+px \d+px \d+px (\d+)px/);
  const nameStart = padLeft + column + gap;

  const lead = rule('.survey-hub .documents-mobile-list .mobile-doc-card > :first-child');
  const [left, right] = px(lead, /margin-inline: (-?\d+)px (-?\d+)px/);
  assert.equal(padLeft + left, 0, 'the lead cell starts at the card edge');
  assert.equal(padLeft + column - right, nameStart, 'the lead cell ends at the name');

  // The button is 44px wide for a finger; its padding keeps the glyph in the
  // middle of the strip.
  const more = rule('.survey-hub .documents-mobile-list .mobile-doc-card > :first-child > button[aria-label="More"]');
  const [pad] = px(more, /padding-right: (\d+)px/);
  assert.match(more, /justify-self: start/);
  assert.equal((44 - pad) / 2, nameStart / 2);
});
