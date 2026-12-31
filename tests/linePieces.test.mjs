import test from 'node:test';
import assert from 'node:assert/strict';
import { linePieces } from '../src/utils/linePieces.js';
import { wrapParagraph } from '../src/utils/textWrapMode.js';

// Where Chrome ends a line (a box one pixel wide, Arial), row by row.
const CHROME = [
  ['New wall-mounted', 'New |wall-|mounted'], ['C-1-01', 'C-|1-|01'], ["8'-0\" AFF", "8'-0\" |AFF"], ['a -5', 'a |-5'], ['1-1/2"', '1-|1/2"'],
  ['9:30–10:00', '9:30–|10:00'], ['a—b', 'a|—|b'], ['REX (N.O.)', 'REX |(N.O.)'], ['and/or', 'and/or'], ['foo(bar)', 'foo(bar)'],
  ['why?so', 'why?|so'], ['wait…then', 'wait…|then'], ['a‑b', 'a‑b'], ['file_name-v2.pdf', 'file_name-|v2.pdf'],
  ['高さ2.4m', '高|さ|2.4m'], ['カメラ、壁。付け', 'カ|メ|ラ、|壁。|付|け'], ['「壁」付', '「壁」|付'], ['한국어 텍스트', '한|국|어 |텍|스|트'],
  ['👍🏽x', '👍🏽|x'], ['👨‍👩‍👧', '👨‍👩‍👧'], ['🇯🇵🇺🇸', '🇯🇵|🇺🇸'], ['50°F-70°F', '50°F-|70°F'], ['', ''],
];

test('a line ends where the browser ends it', () => {
  for (const [words, pieces] of CHROME) assert.equal(linePieces(words).join('|'), pieces, words);
});

test('every letter is kept, in order', () => {
  for (const words of [' a  b\t高さ2.4m – x-y (z) — ก่อนหน้า ', 'a  b ', '  ']) assert.equal(linePieces(words).join(''), words);
});

test('a hyphened word prints on the line the screen shows it on', () => {
  const width = (value) => value.trimEnd().length;
  assert.deepEqual(wrapParagraph('New wall-mounted camera', 9, width, { wrapWords: true }), ['New wall-', 'mounted ', 'camera']);
});
