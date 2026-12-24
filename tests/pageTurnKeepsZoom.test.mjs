// KAL-1001: Undo of a page turn re-fitted with the sides from before it, so
// the zoom jumped from 96% to 123%. A turn, its Undo and its Redo keep it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onlyTurnedPages } from '../src/utils/zoomController.js';

const portrait = { width: 612, height: 792 };
const landscape = { width: 792, height: 612 };

test('a turned page is told from a file still loading or a page change', () => {
  assert.equal(onlyTurnedPages({ 1: portrait, 2: portrait }, { 1: landscape, 2: portrait }), true);
  assert.equal(onlyTurnedPages({ 1: landscape }, { 1: portrait }), true);
  assert.equal(onlyTurnedPages(null, { 1: portrait }), false, 'just opened');
  assert.equal(onlyTurnedPages({ 1: portrait }, { 1: portrait, 2: portrait }), false, 'more pages measured');
  assert.equal(onlyTurnedPages({ 1: portrait }, { 1: { width: 1224, height: 792 } }), false, 'another size');
  assert.equal(onlyTurnedPages({ 1: portrait }, { 1: portrait }), false, 'nothing turned');
});

test('the viewer skips its automatic re-fit for a turn', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /if \(onlyTurnedPages\(before, pageSizes\)\) return;\s*applyLayoutDrivenZoom\(\);/);
});
