import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { assetInk, ICON_GRID } from './helpers/iconInk.mjs';


/*
 * Phone header + rich-text strip geometry (owner, 2026-09-17, testing the phone
 * build): "the top bar just looks off. Bold, italics, underline and
 * strikethrough don't look centred in their buttons. The page navigation,
 * '2 / 99', doesn't fit properly; it needs to fit 3 digits, a slash, and 3
 * digits perfectly."
 *
 * Both faults were real and both are measured here rather than eyeballed:
 *   - the 68px page pill WRAPPED on a 99-page document; "/ 99" broke after the
 *     slash and painted two 11px lines inside a 26px control, and
 *   - the four format buttons were plain blocks, so their icons sat on a text
 *     baseline 1.5px above the button's centre, in four different glyph boxes
 *     at four different optical sizes (ink 9.89..12.05px tall at one requested
 *     glyph size).
 *
 * What these tests guard is the RULE behind each fix - the pill is sized from
 * the widest string it can ever show, and one square envelope carries all four
 * letterforms - not the particular pixel that rule happens to produce today.
 */

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = `${read('../src/mobile/mobilePdfViewer.css')}\n${read('../src/mobile/phoneDrawers.css')}`;
const icons = read('../src/Icons.jsx');

const block = (source, selector, skip = 0) => {
  let at = -1;
  for (let i = 0; i <= skip; i += 1) {
    at = source.indexOf(`${selector} {`, at + 1);
    assert.notEqual(at, -1, `missing rule ${skip ? `#${skip + 1} ` : ''}for ${selector}`);
  }
  const open = source.indexOf('{', at);
  const close = source.indexOf('}', open);
  return source.slice(open + 1, close);
};

test('the compact page face grows with the numbers without wrapping', () => {
  assert.match(block(css, ':root'), /--mobile-page-pill-w: 90px/);
  assert.match(block(css, '.mobile-pdf-header__page-pill'), /width: max-content/);
  for (const suffix of ['frac', 'total']) assert.match(block(css, '.mobile-pdf-header__page-' + suffix), /white-space: nowrap/);
  assert.match(block(css, '.mobile-pdf-header__page-input'), /min-width: calc.*1ch/);
});

test('typing a page number never widens the pill (KAL-1018)', () => {
  // index.html raises every phone field to 16px; the pill's numbers are 11px.
  const field = block(css, 'html[data-mobile-viewport="locked"] .mobile-pdf-header__page-input');
  assert.match(field, /margin-inline: calc\(var\(--mobile-page-input-raised-w\) \* -0\.15625\)/);
  assert.match(field, /transform: scale\(0\.6875\)/);
});

test('equal side tracks center navigation, including its overflow row', () => {
  assert.match(block(css, '.mobile-pdf-header'), /grid-template-columns: minmax\(0, 1fr\) max-content minmax\(0, 1fr\)/);
  assert.match(block(css, '.mobile-pdf-header__pages'), /justify-self: center/);
  assert.match(block(css, '.mobile-pdf-header[data-wrap-pages] .mobile-pdf-header__pages'), /grid-column: 1 \/ -1/);
});

test('every text-format glyph sits on one square envelope, centred on the grid', () => {
  const ENVELOPE = 20;
  for (const name of ['text-bold', 'text-italic', 'text-underline', 'text-strikethrough']) {
    const ink = assetInk(new URL(`../src/assets/icons/${name}.svg`, import.meta.url));
    assert.ok(ink.square, `${name}: the viewBox must be square so a square glyph box fits it exactly`);
    // Ink dead centre on the 24 grid - this is the "not centred in their
    // buttons" the owner saw, measured at the source.
    assert.ok(Math.abs(ink.centre[0] - ICON_GRID / 2) <= 0.01, `${name}: ink centre x ${ink.centre[0]}`);
    assert.ok(Math.abs(ink.centre[1] - ICON_GRID / 2) <= 0.01, `${name}: ink centre y ${ink.centre[1]}`);
    // One optical size: every one of the four is exactly 20 units tall.
    assert.ok(Math.abs(ink.height - ENVELOPE) <= 0.01, `${name}: ink height ${ink.height}`);
    assert.ok(ink.width <= ENVELOPE + 0.01, `${name}: ink width ${ink.width} overflows the envelope`);
  }

  // With a square, centred asset a square box is the correct box, so the four
  // per-icon width factors are gone. Reintroducing one puts the row back to
  // four different glyph boxes.
  for (const renderer of ['formatBold', 'formatItalic', 'formatUnderline', 'formatStrikethrough']) {
    assert.match(
      icons,
      new RegExp(`${renderer}: \\(size, color, style, className\\) => renderMaskIcon\\(\\w+, size, color, style, className\\),`),
    );
  }
  for (const url of ['textBoldUrl', 'textItalicUrl', 'textUnderlineUrl', 'textStrikethroughUrl']) {
    assert.doesNotMatch(icons, new RegExp(`renderMaskIcon\\(${url}[^)]*size \\* `));
  }
});

test('every icon button in the header and the rich-text strip centres its glyph on its box', () => {
  // A block button lays its icon out as inline content on a text baseline, so
  // the font's descender - not the box - decides where the glyph lands. Grid
  // with place-items: center has no font metric in the sum.
  for (const selector of [
    '.mobile-pdf-header__icon',
    '.mobile-pdf-header__page-nav',
    '.mobile-pdf-header__page-chevron',
    '.mobile-pdf-properties__format',
    /* RULED 2026-09-23 (owner: restore the per-tool panels): the settings
       panel's own B / I / U / S are back, so their rule is centred again. */
    '.mobile-pdf-text-defaults__format > button,\n.mobile-pdf-text-defaults__alignments > button',
  ]) {
    const rule = block(css, selector);
    assert.match(rule, /display: grid/, `${selector} must centre geometrically`);
    assert.match(rule, /place-items: center/, `${selector} must centre geometrically`);
  }

  for (const part of ['frac', 'chevron']) {
    const target = block(css, '.mobile-pdf-header__page-' + part);
    assert.match(target, /min-width: 44px/);
    assert.match(target, /height: 44px/);
  }

  // One box and one radius across the four format buttons - they share a single
  // rule, so there is nowhere for a fifth size to hide.
  // RULED CHANGE 2026-09-22 (the strip must fit at 375px): the four are the strip's
  // own control width, not 28px. Four 28px chips 4px apart are 124px of a 331px
  // band, which is what pushed the live text bar's alignment control off the right
  // edge of every phone we support; at 20px in one group they are 80px.
  const format = block(css, '.mobile-pdf-properties__format');
  assert.match(format, /width: var\(--mobile-strip-control-h\)/);
  assert.match(format, /height: var\(--mobile-strip-control-h\)/);
  assert.match(format, /border-radius: 5px/);
});
