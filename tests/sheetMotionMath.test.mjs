// KAL-966: the phone sheet's numbers and rules sit in one file with no
// imports, so Walkthru can keep a byte-for-byte copy of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHEET_DETENT_FULL,
  SHEET_DETENT_STANDARD,
  SHEET_DISMISS_DY,
  chooseSheetRelease,
} from '../src/mobile/sheetMotionMath.js';
import * as hook from '../src/mobile/useMobileSheetMotion.js';

const source = readFileSync(new URL('../src/mobile/sheetMotionMath.js', import.meta.url), 'utf8');

test('sheetMotionMath.js imports nothing, so it can be mirrored as is', () => {
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /\brequire\(/);
});

test('the hook still exports the same numbers and rules', () => {
  for (const name of ['SHEET_OPEN_MS', 'SHEET_CLOSE_MS', 'SHEET_DISMISS_DY', 'SHEET_SPRING_OMEGA', 'springKeyframes', 'planSheetReveal']) {
    assert.ok(name in hook, name);
  }
});

const drag = (start, top) => ({ start, top, topStandard: 400, topFull: 100 });

test('a one-height sheet closes past the dismiss distance and settles short of it', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 400 + SHEET_DISMISS_DY + 1), 0, false), 'close');
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 420), 0, false), SHEET_DETENT_STANDARD);
});

test('from Full a hard flick down only steps to Standard', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_FULL, 300), 3, true), SHEET_DETENT_STANDARD);
});

test('a flick up from Standard goes to Full', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 380), -1, true), SHEET_DETENT_FULL);
});
