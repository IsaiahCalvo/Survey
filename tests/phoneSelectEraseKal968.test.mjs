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

// The same rule for every other "may I change this mark?" check: Delete, Lock
// and the callout and count deletes did nothing with no account while they asked
// with the empty account id (KAL-975).
test('delete and lock treat a device file as the opener\'s own', () => {
  assert.match(viewer, /const markViewerId = deviceHistoryViewerIdRef\.current \?\? user\?\.id \?\? null;/);
  assert.match(viewer, /const markDocumentOwnerId = isDeviceDocumentId\(pdfFile\?\.id\) \? DEVICE_ACTOR_ID : documentOwnerId;/);
  for (const name of ['handleDeleteSelectedCallouts', 'handleBeginBatchDelete', 'handleToggleMarkLock']) {
    const start = viewer.indexOf(`const ${name} = `);
    assert.ok(start > 0, name);
    assert.match(viewer.slice(start, start + 6000), /const viewerId = markViewerId;/, name);
  }
  // No permission check pairs the raw account id with the raw document owner.
  assert.doesNotMatch(viewer, /can(?:Delete|Modify|ToggleLock|ModifySurveyMarker|CommitSurveyMarkerErase)\(\{[^}\n]*viewerId: user\?\.id/);
  assert.match(viewer, /viewerId=\{markViewerId\}\n\s+documentOwnerId=\{markDocumentOwnerId\}/);
});

// KAL-968 round 2 (owner 2026-12-21, Drawboard stills; "copy it everywhere"):
// every pick, on phone, web and desktop, wears Drawboard's look: a light blue
// wash in the frame (border-flush marks too), white grabbers with a soft grey
// edge and shadow, not the blue ring, and the rotate grabber BELOW the frame.
// Only the sizes differ: a phone's grabbers are larger; desk sizes unchanged.
test('every pick: blue wash, white grabbers, rotate below; larger on a phone', async () => {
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
  // Below the frame, unless the view's chrome covers that spot (rotateGrabberRoom.js).
  assert.match(overlay, /mtr: rotateAbove\n\s+\? \{ x: baseHandles\.mt\.x, y: baseHandles\.mt\.y - handleSpec\.rotationOffset \}\n\s+: \{ x: baseHandles\.mb\.x, y: baseHandles\.mb\.y \+ handleSpec\.rotationOffset \}/);
  assert.match(overlay, /const \[rotateAbove, setRotateAbove\] = useState\(false\);/);
  assert.match(overlay, /fill=\{PICK_FRAME_FILL\}\n\s+stroke="#4a90e2"/);
  assert.match(overlay, /\{hideBoundingBox && \(\n\s+<rect\n\s+data-pick-wash="true"/);
  assert.match(overlay, /const handleRing = HANDLE_EDGE;/);
  const head = overlay.slice(0, overlay.indexOf('export function SelectionLockBadge'));
  assert.equal((head.match(/stroke=\{HANDLE_RING\}/g) || []).length, 0);
  assert.equal((head.match(/stroke=\{handleRing\}/g) || []).length, 4);
});

// With rotate below the frame, a turn counts from where the grabber was
// taken: grabbing it never flips the mark half a turn to the pointer's
// bearing (it used to assume the grabber sat straight above the centre).
test('every shape turns from the grab, not from the pointer\'s bearing', async () => {
  const { rotationGrabOffsetDeg } = await import('../src/utils/offsetPreservingResize.js');
  // Grabber straight below an upright mark: bearing 180, so the offset is 180
  // and the first move turns it by the pointer's travel only.
  assert.equal(Math.abs(rotationGrabOffsetDeg({ pointerAngleDeg: 180, originalAngleDeg: 0 })), 180);
  const hook = read('../src/hooks/useSVGInteraction.js');
  assert.match(hook, /const rotateGrabOffsetValue = \(!isCounterPin && mode === 'rotate' && svgPoint\)/);
});

// The rotate grabber flips above the frame only while the view's own chrome
// (the sheet bar at the view's foot) covers its spot below, or that spot is
// out of the view; it comes back below as soon as the spot is free.
test('the rotate grabber flips above only when its spot below is covered', async () => {
  const { resolveRotateAbove, grabberSpotFree } = await import('../src/utils/rotateGrabberRoom.js');
  const centre = { x: 100, y: 100 };
  const below = { x: 100, y: 160 };
  const above = { x: 100, y: 40 };
  const freeExcept = (taken) => (x, y) => !(Math.abs(x - taken.x) < 1 && Math.abs(y - taken.y) < 1);
  assert.equal(resolveRotateAbove({ isAbove: false, current: below, centre, spotFree: () => true }), false);
  assert.equal(resolveRotateAbove({ isAbove: false, current: below, centre, spotFree: freeExcept(below) }), true);
  // Flipped, it comes back below once the spot is free...
  assert.equal(resolveRotateAbove({ isAbove: true, current: above, centre, spotFree: () => true }), false);
  // ...stays above while it is not...
  assert.equal(resolveRotateAbove({ isAbove: true, current: above, centre, spotFree: freeExcept(below) }), true);
  // ...and never flips when both spots are taken.
  assert.equal(resolveRotateAbove({ isAbove: false, current: below, centre, spotFree: () => false }), false);
  assert.equal(resolveRotateAbove({ isAbove: true, current: above, centre, spotFree: () => false }), true);

  const rect = { top: 0, bottom: 500, left: 0, right: 800 };
  const inside = { contains: (el) => el === 'page' };
  const viewer = { ...inside, getBoundingClientRect: () => rect };
  const docAt = (el) => ({ elementFromPoint: () => el });
  assert.equal(grabberSpotFree(docAt('page'), viewer, 100, 100, 10), true);
  assert.equal(grabberSpotFree(docAt('page'), viewer, 100, 495, 10), false, 'past the view foot');
  const sheetBar = { closest: () => null };
  assert.equal(grabberSpotFree(docAt(sheetBar), viewer, 100, 100, 10), false, 'under the sheet bar');
  const quickBar = { closest: (sel) => (sel.includes('data-selection-quick-bar') ? {} : null) };
  assert.equal(grabberSpotFree(docAt(quickBar), viewer, 100, 100, 10), true, 'the quick bar moves aside itself');
});
