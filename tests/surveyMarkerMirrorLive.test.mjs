// Tester #1917: since #1808 every store delivery set the synced baseline, so
// a connector write or an Undo reached the annotation log but never the
// document_annotations mirror that connector reads use. Live changes now
// keep the baseline (the open editor writes them); the opening load still
// sets it, so opening without edits writes nothing (#1791).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viewer = fs.readFileSync(path.join(root, 'src/PDFViewer.jsx'), 'utf8');
const hook = fs.readFileSync(path.join(root, 'src/hooks/useAnnotationDoc.js'), 'utf8');

test('#1917: the raw setter keeps the baseline for a live change', () => {
  assert.match(viewer, /const setSurveyMarkersRaw = useCallback\(\(update, \{ mirror: mirrorOption = false \} = \{\}\) => \{\n\s*const mirror = mirrorOption \|\| mirrorNextSurveyMarkersRef\.current;\n\s*mirrorNextSurveyMarkersRef\.current = false;/);
  assert.match(viewer, /onLiveSurveyMarkers: markLiveSurveyMarkers,/);
  assert.match(viewer, /if \(!mirror\) \{\n\s*try \{\n\s*lastSyncedAnnotationsRef\.current = JSON\.stringify\(next \|\| \{\}\);/);
});

test('#1917: the store\'s live changes and erases ask for the mirror write', () => {
  assert.match(hook, /onLiveSurveyMarkersRef\.current\?\.\(\);\n\s*announceRemoteAnswers\(surveyMarkersRef\.current, sm\);\n\s*setSurveyMarkers\(sm\);/);
  assert.match(hook, /setSurveyMarkers\(nextSurveyMarkers, \{ mirror: true \}\);/);
});

test('#1791 still holds: the opening load and Realtime rows set the baseline', () => {
  assert.match(viewer, /setSurveyMarkersRaw\(loadedSurveyMarkers\);/);
  const opening = hook.match(/setSurveyMarkers\(\(previousMarkers\) => \(/g) || [];
  assert.ok(opening.length >= 2, 'preview and store loads call the setter with no mirror flag');
  assert.doesNotMatch(hook, /setSurveyMarkers\(\(previousMarkers\)[^;]*mirror/);
});

// The setter's baseline rule, run as the viewer runs it.
test('#1917: a live change leaves the baseline behind so the sync effect sees it', () => {
  let state = {};
  const baseline = { current: JSON.stringify({}) };
  const setRaw = (update, { mirror = false } = {}) => {
    const next = typeof update === 'function' ? update(state) : update;
    if (!mirror) baseline.current = JSON.stringify(next || {});
    state = next;
  };
  setRaw({ m1: { answer: 'Y' } });
  assert.equal(baseline.current, JSON.stringify(state), 'opening: nothing to write');
  setRaw({ m1: { answer: 'N' } }, { mirror: true });
  assert.notEqual(baseline.current, JSON.stringify(state), 'connector write: the effect writes m1');
});
