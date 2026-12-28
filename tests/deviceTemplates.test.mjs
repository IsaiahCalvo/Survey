// With no account a template used to save, then be gone after a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deviceTemplatesToOffer, keepDeviceTemplates, markDeviceTemplatesAsked, readDeviceTemplates } from '../src/services/deviceTemplates.js';

const storage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), keys: () => [...m.keys()] };
};

test('templates made with no account are kept, and offered once per sign-in', () => {
  const s = storage();
  assert.deepEqual(readDeviceTemplates(s), []);
  keepDeviceTemplates([{ id: 'a', name: 'Doors' }], s);
  assert.deepEqual(readDeviceTemplates(s), [{ id: 'a', name: 'Doors' }]);
  assert.equal(deviceTemplatesToOffer('me', s).length, 1);
  markDeviceTemplatesAsked('me', s);
  assert.equal(deviceTemplatesToOffer('me', s).length, 0);
  assert.equal(deviceTemplatesToOffer('someone-else', s).length, 1);
  markDeviceTemplatesAsked(null, s);
  assert.equal(deviceTemplatesToOffer('me', s).length, 1);
  keepDeviceTemplates([], s);
  assert.deepEqual(s.keys(), []);
});

test('a device with no room says so instead of dropping the edits', () => {
  const full = { ...storage(), setItem() { throw new Error('QuotaExceededError'); } };
  assert.throws(() => keepDeviceTemplates([{ id: 'a' }], full), /Quota/);
});

test('the phone page counts them as work that is only here', () => {
  const s = storage();
  keepDeviceTemplates([{ id: 'a' }], s);
  const src = readFileSync(new URL('../public/get-app.js', import.meta.url), 'utf8');
  const pattern = new RegExp(/keys: \/(\^survey[^\n]*)\/\n/.exec(src)[1]);
  assert.match(s.keys()[0], pattern);
});
