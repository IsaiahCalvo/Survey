import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('#2467: icons drawn through a mask keep a colour in Windows high contrast', () => {
  const icons = read('src/Icons.jsx');
  const mask = icons.slice(icons.indexOf('const renderMaskIcon'), icons.indexOf('maskImage'));
  assert.match(mask, /data-mask-icon=""/);
  assert.match(read('src/styles/contrastTheme.css'), /@media \(forced-colors: active\) \{[\s\S]*\[data-mask-icon\] \{ forced-color-adjust: none; background-color: ButtonText !important; \}/);
});
