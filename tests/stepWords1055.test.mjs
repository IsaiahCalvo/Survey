// A checklist answer that goes to another app says what it means: a number its unit, a score what it is out of, and a
// photo the step it was taken for (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { saysStep, stepWords } from '../supabase/functions/_shared/suite/stepWords.js';
import { checklistLabelsFrom, checklistWords, fieldEvidence } from '../src/suite/jobReturn.js';
import { markerMedia } from '../src/suite/jobMedia.js';
import { connectWaiting } from '../src/suite/templateRule.js';

const height = { id: 'h', text: 'Mount height', kind: 'number', unit: 'in' };
const checklist = [height, { id: 's', text: 'Condition', kind: 'score', scale: 5 }, { id: 'p', text: 'Photo of the label', kind: 'photo' }, { id: 'y', text: 'Mounted level?' }];
const templates = [{ id: 't', modules: [{ id: 'm', categories: [{ id: 'c', name: 'Camera', checklist }] }] }];

test('a step says its unit or scale, once', () => {
  assert.equal(stepWords(height), 'Mount height (in)');
  assert.equal(stepWords({ ...height, text: 'Mount height (in)' }), 'Mount height (in)');
  assert.equal(stepWords({ text: 'Signal', kind: 'number' }), 'Signal');
  assert.equal(stepWords({ text: 'Condition', kind: 'score', scale: 10 }), 'Condition (1 to 10)');
  assert.equal(stepWords({ name: 'Old step' }), 'Old step');
  assert.equal(stepWords({ kind: 'number', unit: 'in' }), '');
});

test('the answer itself stays as Survey keeps it', () => {
  const marker = { moduleId: 'm', categoryId: 'c', checklistResponses: { h: { selection: '84.5' }, s: { selection: '3' }, y: { selection: 'Y' } } };
  const { checklist: words, checklistAnswers } = fieldEvidence(marker, checklistLabelsFrom(templates));
  assert.equal(words, 'Mount height (in): 84.5; Condition (1 to 5): 3; Mounted level? Y');
  assert.deepEqual(checklistAnswers.map((one) => one.selection), ['84.5', '3', 'Y']);
});

test('a job file from before, or one from now, finds the step by its words', () => {
  assert.ok(saysStep(height, 'mount height'));
  assert.ok(saysStep(height, 'Mount height (in)'));
  assert.ok(!saysStep(height, 'Mount height (ft)'));
  assert.ok(!saysStep({ id: 'x' }, ''));
  const waiting = { a: { moduleId: 'suite:waiting', categoryId: 'suite:camera', suiteCategory: { name: 'Camera' }, checklistResponses: { old: { selection: '84', label: 'Mount height (in)' } } } };
  assert.deepEqual(connectWaiting(waiting, templates[0]).a?.checklistResponses, { h: { selection: '84' } });
});

test('a photo taken for a step says the step, one of the device or of a gone step says nothing', () => {
  const photo = (id, lineId) => ({ id, kind: 'photo', path: `x/${id}.jpg`, mime: 'image/jpeg', ...(lineId ? { lineId } : {}) });
  const marker = { moduleId: 'm', categoryId: 'c', note: { media: [photo('one'), photo('two', 'p'), photo('three', 'gone')] } };
  const { step } = checklistWords(checklistLabelsFrom(templates));
  const media = markerMedia(marker, { suiteId: 'd', markerId: 'd', stepOf: step });
  assert.deepEqual(media.map((one) => [one.mediaId, one.caption]), [['one', undefined], ['two', 'Photo of the label'], ['three', undefined]]);
});
