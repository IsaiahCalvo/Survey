// #2051: a saved Page grid shows on the first paint after reload, like Thin
// PDF lines and Dark pages, not only once the View card mounts its toggle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('AppShell applies the saved page grid at start-up', () => {
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /import \{ applyPageGrid, loadPageGrid \} from '\.\/utils\/pageGrid';/);
  const startUp = shell.match(/useEffect\(\(\) => \{\n\s*applyPageGrid\(loadPageGrid\(\)\);[\s\S]*?applyDarkPages\(loadDarkPages\(\)\);/);
  assert.ok(startUp, 'the start-up effect that applies Dark pages also applies the page grid, with no flag in front of it');
});
