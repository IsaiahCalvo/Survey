// KAL-987: two faults in selecting.
// 1. Space switches a box or lasso between Window and Crossing, but the page
//    view took the same press for its hold-Space pan and the box was dropped.
// 2. Escape while a grabber was dragged (resize, turn, a corner, a line's end)
//    kept the half-done change and let go of the pick.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { areaSelectRunning, holdAreaSelect } from '../src/utils/areaSelectHold.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const CONTAINER = read('../src/components/PdfjsViewerContainer.jsx');
const HOOK = read('../src/hooks/useSVGInteraction.js');

test('the hold lasts until every page has let go', () => {
  const [one, two] = [{}, {}];
  assert.equal(areaSelectRunning(), false);
  holdAreaSelect(one, true);
  holdAreaSelect(one, true);
  holdAreaSelect(two, false);
  assert.equal(areaSelectRunning(), true);
  holdAreaSelect(one, false);
  assert.equal(areaSelectRunning(), false);
});

test('the page view leaves Space to a running box or lasso', () => {
  const body = CONTAINER.slice(CONTAINER.indexOf('const activateSpacePan'), CONTAINER.indexOf('const releaseSpacePan'));
  const asks = body.indexOf('if (areaSelectRunning()) return;');
  assert.ok(asks > 0);
  assert.ok(asks < body.indexOf('event.preventDefault()'));
});

test('both the box and the lasso hold, and an unmounted page lets go', () => {
  assert.equal(HOOK.match(/syncAreaSelectHold\(\);/g)?.length, 2);
  assert.match(HOOK, /useEffect\(\(\) => \(\) => holdAreaSelect\(areaSelectToken, false\)/);
});

test('Escape mid-drag drops every grabber drag and says so, which keeps the pick', () => {
  const modes = HOOK.match(/const HANDLE_DRAG_MODES = new Set\(\[([^\]]+)\]/)[1];
  for (const mode of ['resize', 'rotate', 'group-resize', 'group-rotate', 'vertex', 'endpoint', 'midpoint', 'leader']) {
    assert.ok(modes.includes(`'${mode}'`), mode);
  }
  assert.match(HOOK, /if \(dropActiveHandleDrag\(\) && event\?\.detail\) event\.detail\.cancelled = true;/);
});
