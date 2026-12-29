// A black signature is a see-through picture of black ink. On Dark pages it
// shows light; a photo, or ink in a colour, keeps its own look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isBlackInk } from '../src/utils/lightInkPictures.js';

const picture = (...pixels) => Uint8ClampedArray.from(pixels.flat());
const clear = [0, 0, 0, 0];
const black = [17, 17, 17, 255];
const edge = [17, 17, 17, 90];

test('see-through black ink counts, with its soft edges', () => {
  assert.equal(isBlackInk(picture(clear, clear, black, edge)), true);
});

test('blue or red ink, a photo and an empty picture stay as they are', () => {
  assert.equal(isBlackInk(picture(clear, clear, black, [30, 80, 200, 255])), false);
  assert.equal(isBlackInk(picture(black, black, black, black)), false);
  assert.equal(isBlackInk(picture(clear, clear, clear, clear)), false);
});

test('a comment opened from the list or the page turns "Hide marks" off', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/sidebar/CommentsPanel.jsx'), /const goTo = [^\n]+\n[^\n]+\n\s+if \(marksHidden\(\)\) setMarksHidden\(false\);/);
  assert.match(read('src/components/pins/PagePinsHost.jsx'), /if \(\(openId \|\| draft\) && marksHidden\(\)\) setMarksHidden\(false\);/);
});

test('a big preview that cannot be drawn says so, never a made-up page', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const path of ['src/home/DocumentsLedger.jsx', 'src/home/ArchiveScreen.jsx']) {
    const big = read(path).split('<PdfPageThumb').filter((part) => /^[^>]*?priority/s.test(part.split('/>')[0]));
    assert.ok(big.length > 0, path);
    big.forEach((part) => assert.match(part, /priority\n\s+fallback=\{<NoPreview \/>\}/));
  }
});
