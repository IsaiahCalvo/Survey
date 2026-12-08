// #2410: cold launches on iOS showed ~0.43 s of plain black before the gold
// mark. The launch view was one 2732 x 2732 aspect-fill image on
// systemBackground, so it was black until iOS decoded the big image. The view
// is now the ground colour itself, with the mark from a small image, centred
// at 0.2994 of the screen's longer side (the size the aspect-fill image gave
// it, and the size index.html's .boot-mark copies).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const sb = readFileSync(new URL('../ios/App/App/Base.lproj/LaunchScreen.storyboard', import.meta.url), 'utf8');

test('the launch view is the ground colour, not the system background', () => {
  const view = sb.match(/<view key="view"[\s\S]*?<\/view>/)?.[0];
  assert.ok(view, 'the root is a plain view');
  // #131315 = 19/255, 19/255, 21/255.
  assert.match(view, /<color key="backgroundColor" red="0\.0745\d*" green="0\.0745\d*" blue="0\.0823\d*" alpha="1" colorSpace="custom" customColorSpace="sRGB"\/>\s*<constraints>/);
  assert.doesNotMatch(sb, /systemBackgroundColor/);
  assert.doesNotMatch(sb, /image="Splash"/);
});

test('the mark is centred, square, and at least 0.2994 of each side', () => {
  assert.match(sb, /<imageView [^>]*contentMode="scaleAspectFit"[^>]*image="SplashMark"/);
  for (const attr of ['centerX', 'centerY']) {
    assert.match(sb, new RegExp(`firstAttribute="${attr}" secondItem="Lch-Vw-001" secondAttribute="${attr}"`));
  }
  assert.match(sb, /firstAttribute="width" secondItem="Lch-Mk-002" secondAttribute="height" multiplier="1"/);
  for (const side of ['width', 'height']) {
    assert.match(sb, new RegExp(`firstAttribute="width" relation="greaterThanOrEqual" secondItem="Lch-Vw-001" secondAttribute="${side}" multiplier="0\\.2994"`));
  }
  // A weak pull to zero, under the image's (lowered) own size wishes, leaves
  // it at the larger of the two floors.
  assert.match(sb, /<constraint firstAttribute="width" priority="250"/);
  assert.match(sb, /horizontalCompressionResistancePriority="1" verticalCompressionResistancePriority="1"/);
});

test('the mark image is small and comes at every scale', () => {
  const dir = new URL('../ios/App/App/Assets.xcassets/SplashMark.imageset/', import.meta.url);
  const contents = JSON.parse(readFileSync(new URL('Contents.json', dir), 'utf8'));
  assert.deepEqual(contents.images.map((i) => i.scale), ['1x', '2x', '3x']);
  for (const img of contents.images) {
    const size = statSync(new URL(img.filename, dir)).size;
    assert.ok(size < 80_000, `${img.filename} stays small (${size} bytes)`);
    // PNG width and height sit at bytes 16-23.
    const png = readFileSync(new URL(img.filename, dir));
    const w = png.readUInt32BE(16);
    assert.equal(w, png.readUInt32BE(20), 'square');
    assert.equal(w, { '1x': 273, '2x': 545, '3x': 818 }[img.scale]);
  }
});
