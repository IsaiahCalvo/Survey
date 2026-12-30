// Android sets a page's text zoom from the phone's Font size setting unless the
// app says otherwise. The words on a drawing would grow out of their boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test("a phone set to large text leaves the size of the page's words alone", () => {
  assert.match(read('../android/app/src/main/java/com/kalvoe/survey/MainActivity.java'), /getSettings\(\)\.setTextZoom\(100\)/);
  assert.match(read('../mobile-expo/App.tsx'), /<WebView<object>[^]*?textZoom=\{100\}/);
});

test('the signed-in walk on the test Android runs with large text', () => {
  assert.match(read('../.github/native-flows/android-signed-in-walk.sh'), /font_scale 1\.3/);
});
