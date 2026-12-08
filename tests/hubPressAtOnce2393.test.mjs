// #2393: a Home button's press fill shows at once (suite rules, Timing:
// "Pressed, on mouse down: at once"); release still eases back over the
// state time from the rest rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');

test('Home buttons keep a state-time transition at rest', () => {
  const rest = css.match(/\.hub-btn,\s*\n\.survey-hub \.btn \{[^}]*\}/);
  assert.ok(rest, 'rest rule for .hub-btn / .survey-hub .btn');
  assert.match(rest[0], /transition:[^;]*background-color var\(--state-time/);
});

test('Home buttons drop the transition while pressed', () => {
  assert.match(
    css,
    /\.hub-btn:not\(:disabled\):active,\s*\n\.survey-hub \.btn:not\(:disabled\):active \{ transition-duration: 0s; \}/,
  );
});
