// KAL-1052: after typing in a panel's field, a press on the plan left the keys
// in that field: Delete took letters out of it, not the mark just picked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { endTypingOnPlanPress } from '../src/utils/endTypingAfterPress.js';

const page = () => {
  const { window } = new JSDOM('<input id="search"><button id="tool">Pen</button><div id="plan"><div id="sheet"></div><textarea id="editor"></textarea></div>');
  const $ = (id) => window.document.getElementById(id);
  const stop = endTypingOnPlanPress($('plan'), window);
  const press = (id) => $(id).dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  return { $, stop, press, on: () => window.document.activeElement.id || 'page' };
};

test('a press on the plan ends the typing in a field beside it', () => {
  const p = page();
  p.$('search').focus(); p.press('sheet');
  assert.equal(p.on(), 'page');
});

test('a press off the plan, an editor on the page and a button keep focus', () => {
  const p = page();
  p.$('search').focus(); p.press('tool'); assert.equal(p.on(), 'search');
  p.$('editor').focus(); p.press('sheet'); assert.equal(p.on(), 'editor');
  p.$('tool').focus(); p.press('sheet'); assert.equal(p.on(), 'tool');
  p.stop(); p.$('search').focus(); p.press('sheet'); assert.equal(p.on(), 'search');
});
