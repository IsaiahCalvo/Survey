import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { daysApart, shortDate } from '../src/utils/dateWords.js';
import { relativeTime } from '../src/home/homeLibrary.js';
import { timeAgo } from '../src/projectItems/projectItems.js';

const at = (...parts) => new Date(...parts).getTime();

test('a date of another year says its year (KAL-1053)', () => {
  const now = at(2027, 0, 1, 9);
  assert.match(shortDate(at(2026, 11, 3, 14, 5), { now }), /2026/);
  assert.match(shortDate(at(2026, 11, 3, 14, 5), { now, time: true }), /2026.*05/);
  assert.doesNotMatch(shortDate(at(2027, 0, 1, 8), { now }), /2027/);
});

test('"Yesterday" is the day before, not a day and a half ago', () => {
  const now = at(2026, 11, 7, 9); // Monday, 9 AM
  assert.equal(daysApart(at(2026, 11, 6, 23), now), 1);
  for (const say of [relativeTime, timeAgo]) {
    assert.equal(say(at(2026, 11, 5, 22), now), '2 days ago'); // Saturday, 10 PM
    assert.equal(say(at(2026, 11, 6, 8), now), 'Yesterday');
    assert.equal(say(at(2026, 11, 6, 23), now), '10 hours ago');
  }
});

test('no code writes a day and month with no year of its own', () => {
  const files = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.jsx?$/.test(name) ? [path] : []; });
  const bad = files('src').filter((path) => /toLocale(Date)?String\([^)]*\{ month: '(short|long|numeric)', day: 'numeric'(, hour[^}]*)? \}\)/.test(readFileSync(path, 'utf8')));
  assert.deepEqual(bad, [], 'use shortDate (src/utils/dateWords.js)');
});
