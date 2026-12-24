import test from 'node:test';
import assert from 'node:assert/strict';
import { READ_AGAIN_MS, readAgainOnReturn } from '../src/utils/readAgainOnReturn.js';

function page() {
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  doc.open = false;
  doc.querySelector = () => (doc.open ? {} : null);
  const win = new EventTarget();
  win.navigator = { onLine: true };
  return { doc, win };
}

test('coming back to Home reads the lists again after a minute, not before', () => {
  const { doc, win } = page();
  let time = 0;
  let reads = 0;
  const stop = readAgainOnReturn(() => { reads += 1; }, { now: () => time, win, doc });
  win.dispatchEvent(new Event('focus'));
  assert.equal(reads, 0);
  time = READ_AGAIN_MS;
  win.dispatchEvent(new Event('focus'));
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(reads, 1);
  win.dispatchEvent(new Event('online'));
  assert.equal(reads, 2, 'back online reads at once');
  stop();
  time *= 5;
  win.dispatchEvent(new Event('focus'));
  assert.equal(reads, 2);
});

test('under an open document only a minute away reads them, and never offline', () => {
  const { doc, win } = page();
  let time = 0;
  let reads = 0;
  readAgainOnReturn(() => { reads += 1; }, { now: () => time, win, doc });
  doc.open = true;
  time = READ_AGAIN_MS * 2;
  win.dispatchEvent(new Event('focus'));
  assert.equal(reads, 0, 'another window took the focus, the page never hid');
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  time += READ_AGAIN_MS;
  doc.visibilityState = 'visible';
  win.navigator.onLine = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(reads, 0);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  time += READ_AGAIN_MS;
  win.navigator.onLine = true;
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(reads, 1);
});
