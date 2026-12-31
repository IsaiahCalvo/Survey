import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

const appShellSource = read('../src/AppShell.jsx');
const viewerSource = read('../src/PDFViewer.jsx');
const mobileSource = (read('../src/mobile/MobilePdfViewerChrome.jsx') + read('../src/mobile/ToolDrawer.jsx'));

// Tape (Nightly 'tape-tool', 2026-11-10) is the one other tool past 50: its
// Drawboard widths run to 100 pt. Every other tool stays at 50.
test('every counter size control accepts presets through 76 without widening other tools', () => {
  assert.match(
    appShellSource,
    /contextTool === 'counter'\s*\? COUNTER_SIZE_MAX\s*:\s*bottomToolbarApi\.contextTool === 'tape' \? 100 : 50/,
  );
  assert.match(
    mobileSource,
    /const sizeMax = isEraser \|\| tool === 'tape' \? 100 : tool === 'counter' \? COUNTER_SIZE_MAX : host\?\.maxWidth \|\| 50;/,
  );
  // KAL-1064: the typed Size/Width fields read that one bound instead of
  // spelling it out again (host.maxWidth is only there when another app runs
  // the drawer).
  assert.equal(mobileSource.match(/max=\{sizeMax\}/g)?.length, 2);
  const counterAwareMaxes = viewerSource.match(
    /const maxWidth = isCounterSize \? COUNTER_SIZE_MAX : \(\(pickBarTool === 'tape' \|\| isTapeMark\(getSelectedShapeMeta\(\)\.annotation\)\) \? 100 : 50\);/g,
  ) || [];
  assert.equal(counterAwareMaxes.length, 2);
  assert.match(
    viewerSource,
    /activeTool === 'counter'[\s\S]*?COUNTER_SIZE_MIN[\s\S]*?COUNTER_SIZE_MAX/,
  );
});
