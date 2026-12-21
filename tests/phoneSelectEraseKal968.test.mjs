import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const chrome = read('../src/mobile/MobilePdfViewerChrome.jsx');
const css = read('../src/mobile/mobilePdfViewer.css').replace(/\/\*[\s\S]*?\*\//g, '');
const viewer = read('../src/PDFViewer.jsx');

// KAL-968 (owner 2026-12-21: copy Drawboard's phone select): the lasso's touch
// choices sit behind a "..." on the Select strip and drop down under it. They
// used to float at the foot of the page, over the pinned bar and the
// picked-mark bar.
test('the lasso choices hang off the Select strip, not the foot of the page', () => {
  assert.match(chrome, /selectMode === 'lasso' && <MobileLassoMore api=\{api\} \/>/);
  assert.match(chrome, /aria-label="More Lasso Select settings"/);
  const rule = css.match(/\.mobile-pdf-lasso-controls \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /position: absolute;/);
  assert.match(rule, /top: calc\(100% \+ 8px\);/);
  assert.doesNotMatch(rule, /bottom:/);
  assert.doesNotMatch(rule, /position: fixed/);
});

// A file kept on the device (no account) writes its marks as DEVICE_ACTOR_ID.
// The eraser must ask with that same id, or every mark is "not yours" and the
// eraser erases nothing (seen on the "Try a sample drawing" file).
test('the eraser treats a device file as the opener\'s own', () => {
  assert.match(viewer, /if \(isDeviceDocumentId\(pdfFile\.id\)\) return DEVICE_ACTOR_ID;/);
  assert.match(viewer, /viewerId: annotationActorId,\n\s+documentOwnerId: eraseDocumentOwnerId,/);
  const eraserViewerIds = viewer.match(/viewerId=\{annotationActorId\}\n\s+documentOwnerId=\{eraseDocumentOwnerId\}/g) || [];
  assert.equal(eraserViewerIds.length, 2);
});

// KAL-968 round 2 (owner 2026-12-21, Drawboard phone stills): on a phone a
// pick wears Drawboard's look: a light blue wash in the frame (border-flush
// marks too), larger white grabbers with a grey edge and shadow, not the blue
// ring, and the rotate grabber BELOW the frame. Desk sizes are unchanged.
test('the phone pick: blue wash, big white grabbers, rotate below', async () => {
  const { getSelectionHandleVisualMetrics, getAdaptiveSelectionHandleSpec } = await import('../src/utils/selectionHandleVisibility.js');
  const desk = getSelectionHandleVisualMetrics(1);
  const phone = getSelectionHandleVisualMetrics(1, { phone: true });
  assert.equal(desk.cornerR, 5.5);
  assert.equal(phone.cornerR, 8);
  assert.ok(phone.rotationR > desk.rotationR);
  const spec = getAdaptiveSelectionHandleSpec({ bboxWidth: 40, bboxHeight: 40, inverseScale: 1, phone: true });
  assert.ok(spec.rotationOffset >= 36);
  const overlay = read('../src/components/SVGSelectionOverlay.jsx');
  assert.match(overlay, /const phone = usePhoneLayout\(\);/);
  assert.match(overlay, /mtr: phone\n\s+\? \{ x: baseHandles\.mb\.x, y: baseHandles\.mb\.y \+ handleSpec\.rotationOffset \}/);
  assert.match(overlay, /fill=\{phone \? PHONE_FRAME_FILL : 'none'\}/);
  assert.match(overlay, /data-phone-pick-wash="true"/);
  const head = overlay.slice(0, overlay.indexOf('export function SelectionLockBadge'));
  assert.equal((head.match(/stroke=\{HANDLE_RING\}/g) || []).length, 0);
  assert.equal((head.match(/stroke=\{handleRing\}/g) || []).length, 4);
});
