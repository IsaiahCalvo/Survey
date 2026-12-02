// Tester #1934: "Redactions are not applied" stayed over Home, Documents and
// the Templates editor after leaving the drawing. The notice portals to the
// body and a redaction notice never times out, while the viewer stays mounted
// behind Home and other tabs. It now shows only while the drawing is active,
// and it is not dismissed, so it comes back when the drawing does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viewer = fs.readFileSync(path.join(root, 'src/PDFViewer.jsx'), 'utf8');

test('the unsupported-marks notice renders only while the drawing is the active tab', () => {
  assert.match(viewer, /\{isActive !== false && showUnsupportedNotice && unsupportedAnnotationCounts && \(\s*<UnsupportedAnnotationsNotice/);
});

test('leaving the drawing does not dismiss the notice', () => {
  const at = viewer.indexOf('<UnsupportedAnnotationsNotice');
  const block = viewer.slice(at - 400, at + 300);
  assert.match(block, /onDismiss=\{\(\) => setShowUnsupportedNotice\(false\)\}/);
  assert.doesNotMatch(block, /isActive[^\n]*setShowUnsupportedNotice\(false\)/);
});
