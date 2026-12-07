import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteTalkTurn, stripFillers } from './talkGrammar.mjs';

function rw(text) {
  return rewriteTalkTurn(text).text;
}

test('filler hedges maybe / I think / confirm', () => {
  assert.equal(rw('maybe D-117 lock installed yes'), 'D-117 lock installed yes');
  assert.equal(rw('I think Door 4.2 lock installed yes'), 'Door 4.2 lock installed yes');
  assert.equal(rw('Confirm D-117 lock installed yes'), 'D-117 lock installed yes');
  assert.ok(stripFillers('um so yeah maybe I think confirm please').length === 0);
});

test('spoken expansions', () => {
  assert.equal(rw('door four point two lock installed yes'), 'Door 4.2 lock installed yes');
  assert.equal(rw('CAM two fourteen mounted yes'), 'CAM-2-14 mounted yes');
  assert.match(rewriteTalkTurn('Camera twelve is mounted', { dict: ['CAM-12'] }).text, /CAM-12 mounted yes/);
  assert.match(rw('three ten H R fourteen oh nine reader yes'), /310H-R1409/);
  assert.equal(rw('Dee one seventeen lock installed yes'), 'D-117 lock installed yes');
});

test('long-tag unique digit tail; refuse CDM-2-40', () => {
  assert.equal(rw('310H-R1400 lock installed yes'), '310H-R1409 lock installed yes');
  assert.equal(rw('300NH-R1409 lock installed yes'), '310H-R1409 lock installed yes');
  const refuse = rewriteTalkTurn('CDM-2-40 mounted yes');
  assert.equal(refuse.text, 'CDM-2-40 mounted yes');
  assert.ok(refuse.rules.includes('stt-refuse'));
});

test('line aliases lock/reader/cables', () => {
  assert.equal(rw('D-117 lock yes'), 'D-117 lock installed yes');
  assert.equal(rw('D-117 reader no'), 'D-117 card reader installed no');
  assert.equal(rw('D-117 cables yes reader no'), 'D-117 cables pulled yes card reader installed no');
});

test('correction scratch/cancel → undo; take tail', () => {
  assert.equal(rw('scratch that'), 'undo');
  assert.equal(rw('cancel that'), 'undo');
  assert.equal(rw('D-117 lock installed yes, no make that no'), 'D-117 lock installed no');
  assert.equal(rw('no wait D-118 lock installed yes'), 'D-118 lock installed yes');
});

test('nav verb strip', () => {
  assert.equal(rw('show D-117'), 'D-117');
  assert.equal(rw('go to VAV-12'), 'VAV-12');
});

test('implied yes mounted/aimed/installed; noisy → N', () => {
  assert.equal(rw('CAM-2-14 is mounted'), 'CAM-2-14 mounted yes');
  assert.equal(rw('CAM-2-14 is aimed'), 'CAM-2-14 aimed yes');
  assert.equal(rw('CAM-2-14 is mounted on the mullion'), 'CAM-2-14 mounted yes');
  assert.equal(rw('VAV-12 on floor 2 is noisy'), 'VAV-12 no unusual noise no');
});

test('leftover-note wraps named item leftover', () => {
  assert.match(rw('The mullion at Door 4.2 is cracked'), /Door 4\.2 note/i);
  assert.match(rw('310H-R1409 reader is kind of loose'), /310H-R1409 note/i);
});

test('split trailing and add a photo', () => {
  assert.equal(rw('D-117 lock installed yes and add a photo'), 'D-117 lock installed yes');
});

test('passthrough clean grammar', () => {
  assert.equal(rw('D-117 lock installed yes'), 'D-117 lock installed yes');
});

test('prefix junk before a complete line+answer is dropped', () => {
  assert.equal(rw('reader 310H-R1409 lock installed no'), '310H-R1409 lock installed no');
});
