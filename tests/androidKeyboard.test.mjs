// The keyboard slides over the installed Android app (SUITE-RULES, "The phone
// keyboard"): no native part may shorten the web view for it, and the page
// hears its height by the event keyboardViewport.js listens for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test("Capacitor's own bars leave the web view alone, and Survey's plugin tells the page", () => {
  assert.match(read('../capacitor.config.ts'), /SystemBars: \{\s*insetsHandling: 'disable'/);
  assert.match(read('../android/app/src/main/java/com/kalvoe/survey/MainActivity.java'), /registerPlugin\(SurveyKeyboardPlugin\.class\)/);
  const plugin = read('../android/app/src/main/java/com/kalvoe/survey/SurveyKeyboardPlugin.java');
  const page = read('../src/mobile/keyboardViewport.js');
  for (const event of ['keyboardWillShow', 'keyboardWillHide']) {
    assert.ok(plugin.includes(`'${event}'`));
    assert.ok(page.includes(`addEventListener?.('${event}'`));
  }
  assert.match(plugin, /keyboardHeight/);
});
