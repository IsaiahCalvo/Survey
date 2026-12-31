import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tabDirection } from '../src/mobile/tabSlide.js';

test('the content comes in from the side of the pressed tab', () => {
  const tabs = ['pages', 'search', 'bookmarks', 'layers', 'annotations'];
  assert.equal(tabDirection(tabs, 'pages', 'annotations'), 1);
  assert.equal(tabDirection(tabs, 'layers', 'search'), -1);
  assert.equal(tabDirection(tabs, 'pages', 'pages'), 0);
  // A panel with no tab in the row (Spaces) just opens.
  assert.equal(tabDirection(tabs, 'spaces', 'pages'), 0);
});

test('every press in the phone tab row goes through the slide', () => {
  const sidebar = readFileSync(new URL('../src/PDFSidebar.jsx', import.meta.url), 'utf8');
  assert.match(sidebar, /const openHubTab = \(id\) => \{[^}]*slideTab\(/);
  assert.match(sidebar, /const openAnnotationView = \(id\) => \{[^}]*slideTab\(/);
  assert.match(sidebar, /mobile-pdf-hub-tabs phone-tab-line/);
});
