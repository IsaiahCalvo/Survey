// #2410: cold launches on iOS showed black, then the old palette's grey,
// before the gold mark and the page. The launch screen sat on
// systemBackground (black in dark mode) and the native web view on #171a21,
// while the page paints #131315. All three are now the one ground colour.
// (A first try that redrew the launch screen as a view plus a small mark
// image never drew at all on the simulator, so the working aspect-fill image
// stays as it was.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('the launch screen paints the ground colour behind the splash image', () => {
  const sb = read('ios/App/App/Base.lproj/LaunchScreen.storyboard');
  assert.match(sb, /<imageView key="view"[^>]*contentMode="scaleAspectFill"[^>]*image="Splash"/);
  // #131315 = 19/255, 19/255, 21/255.
  assert.match(sb, /<color key="backgroundColor" red="0\.0745\d*" green="0\.0745\d*" blue="0\.0823\d*" alpha="1" colorSpace="custom" customColorSpace="sRGB"\/>/);
  assert.doesNotMatch(sb, /systemBackgroundColor/);
});

test('the native web view background is the same ground as the page', () => {
  const config = read('capacitor.config.ts');
  const ios = config.match(/ios: \{[\s\S]*?\n  \},/)?.[0] || '';
  assert.match(ios, /backgroundColor: '#131315'/);
  assert.match(config, /\n  backgroundColor: '#131315'\n\};/);
  assert.match(read('index.html'), /body \{[\s\S]{0,300}background: #131315;/);
});
