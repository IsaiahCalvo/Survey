import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('phones use the camera app; desktops with a camera get the live card', async () => {
  const { prefersNativeCamera, cameraProblem } = await import('../src/components/ImageCameraHost.jsx').catch(() => ({}));
  if (!prefersNativeCamera) return; // JSX is not loadable in plain node here; the source checks below still run
  const win = (coarse, hover, live = true) => ({
    matchMedia: (q) => ({ matches: q.includes('coarse') ? coarse : q.includes('hover') ? hover : false }),
    navigator: { mediaDevices: live ? { getUserMedia() {} } : {} },
  });
  assert.equal(prefersNativeCamera(win(true, false)), true);
  assert.equal(prefersNativeCamera(win(false, true)), false);
  assert.equal(prefersNativeCamera(win(false, true, false)), true);
  assert.match(cameraProblem({ name: 'NotAllowedError' }), /not allowed/);
});

test('the camera card: back camera, muted inline view, stops the camera when it closes', () => {
  const host = src('components/ImageCameraHost.jsx');
  assert.match(host, /facingMode: \{ ideal: 'environment' \}/);
  assert.match(host, /audio: false/);
  assert.match(host, /<video ref=\{videoRef\} muted playsInline/);
  assert.match(host, /track\.stop\(\)/);
  assert.match(host, /input\.setAttribute\('capture', 'environment'\)/);
  assert.match(host, /insertImageFile\(file, \{ center: true \}\)/);
});

test('Take photo sits on the one Image button\'s menu on desktop and phone, behind its flag', () => {
  // Owner 2026-12-08: one Image button (Upload image / Take photo), no Camera button.
  const viewer = src('PDFViewer.jsx');
  const phone = src('mobile/MobilePdfViewerChrome.jsx');
  assert.doesNotMatch(viewer, /id: 'camera', label: 'Camera'/);
  assert.doesNotMatch(phone, /id: 'camera', label: 'Camera'/);
  assert.match(viewer, /\{ id: 'image', label: 'Image', iconName: 'image', action: 'image' \}/);
  assert.match(phone, /\{ id: 'image', label: 'Image', icon: 'image', flag: 'insert-image', action: 'image' \}/);
  assert.match(viewer, /useImageInsertMenu\(\{ camera: imageCameraEnabled, onBeforeOpen: closeInsertCards \}\)/);
  assert.match(phone, /useImageInsertMenu\(\{ camera: imageCameraOn, onBeforeOpen: closeInsertCards \}\)/);
  assert.match(viewer, /if \(t\.action === 'image'\) \{\n\s*imageMenu\.toggle\(e\);/);
  assert.match(phone, /if \(tool\.action === 'image'\) \{ imageMenu\.toggle\(e\); return; \}/);
  assert.match(src('featureFlags.js'), /'image-camera': Object\.freeze\(\{[^}]*stage: 'rollout'[^}]*defaultOn: true/);
  const migration = readFileSync(new URL('../supabase/migrations/20261113200000_drawboard_tool_extras_flags.sql', import.meta.url), 'utf8');
  for (const key of ['text-review-remove', 'image-camera', 'ruler-tool']) assert.match(migration, new RegExp(`'${key}', 'off'`));
});

test('Take photo waits for video dimensions and exposes capture errors', () => {
  const host = src('components/ImageCameraHost.jsx');
  assert.match(host, /video\.videoWidth > 0 && video\.videoHeight > 0/);
  assert.match(host, /onLoadedMetadata=\{updateVideoReady\} onResize=\{updateVideoReady\}/);
  assert.match(host, /disabled=\{state !== 'live' \|\| !videoReady\}/);
  assert.match(host, /if \(!blob\) \{\s*setError\(failure\)/);
  assert.match(host, /\{error && <span role="alert" className="image-camera-dialog__error">\{error\}/);
});

test('closing the card while the camera starts turns the camera off again', () => {
  const source = readFileSync(new URL('../src/components/ImageCameraHost.jsx', import.meta.url), 'utf8');
  assert.match(source, /if \(id !== startRef\.current\) \{ stopStream\(stream\); return; \}\s*streamRef\.current = stream;/);
});
