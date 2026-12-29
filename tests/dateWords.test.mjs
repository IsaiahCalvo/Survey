import test from 'node:test';
import assert from 'node:assert/strict';
import { dateWords } from '../src/utils/dateWords.js';

const when = new Date('2026-12-05T16:07:09Z');
const DAY = { month: 'short', day: 'numeric', year: 'numeric' };
const TIME = { hour: 'numeric', minute: '2-digit' };

test('says the same words as the date itself does', () => {
  for (const locale of [undefined, 'en-US', 'de-DE', 'hi-IN']) {
    assert.equal(dateWords(when, locale, DAY), when.toLocaleDateString(locale, DAY));
    assert.equal(dateWords(when, locale, TIME), when.toLocaleTimeString(locale, TIME));
  }
});

test('a date that is none never throws', () => {
  assert.equal(dateWords(new Date('x'), undefined, DAY), 'Invalid Date');
});

test('makes one formatter for a whole list', () => {
  const Real = Intl.DateTimeFormat;
  let built = 0;
  Intl.DateTimeFormat = function Counted(...args) { built += 1; return new Real(...args); };
  try {
    for (let i = 0; i < 500; i += 1) dateWords(new Date(when.getTime() + i * 864e5), 'fr-FR', DAY);
  } finally {
    Intl.DateTimeFormat = Real;
  }
  assert.equal(built, 1);
});
