// KAL-1055: a page pin stays on its spot of the plan when its page is turned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { notePinTurns, pinSpot, pinTurnChanges, turnPins } from '../src/utils/pinTurns.js';
import { quarterTurnPoint } from '../src/utils/pageTurnMarks.js';
import { pageViewTurns, createPageView } from '../src/utils/pageViewDocument.js';
import { pinFromComment, pinPlacement } from '../src/utils/pagePins.js';
import { mapCommentRow } from '../src/services/markComments.js';

const wide = { rot: 0, width: 800, height: 600 };
const turned = (rot) => ({ rot, ...(rot % 180 ? { width: 600, height: 800 } : { width: 800, height: 600 }) });
const pin = (extra = {}) => ({ id: 'a', pageNumber: 1, deletedAt: null, pin: { kind: 'comment', x: 100, y: 50, turn: null, ...extra } });
const at = ([comment], page) => pinSpot(comment.pin, page.width, page.height);

test('the spot turns the way the marks do, a quarter at a time', () => {
  let spot = { x: 100, y: 50 };
  for (const rot of [90, 180, 270]) {
    spot = quarterTurnPoint(90, turned(rot - 90))(spot);
    assert.deepEqual(at(turnPins([pin({ turn: 0 })], [turned(rot)]), turned(rot)), spot, String(rot));
  }
  // Put on a turned page, and the page is turned back.
  assert.deepEqual(at(turnPins([pin({ turn: 270 })], [wide]), wide), quarterTurnPoint(90, turned(270))({ x: 100, y: 50 }));
});

test('a pin with no turn is where its page showed it first; a moved one starts again', () => {
  const seen = new Map();
  notePinTurns([pin()], [turned(90)], seen);
  assert.equal(turnPins([pin()], [turned(90)], seen)[0].pin.turnBy || 0, 0);
  assert.equal(turnPins([pin()], [turned(180)], seen)[0].pin.turnBy, 90);
  assert.equal(turnPins([pin({ x: 7 })], [turned(180)], seen)[0].pin.turnBy || 0, 0);
  // A pin whose page is not shown, a comment with no pin, and no page list: as they are.
  const others = [{ ...pin({ turn: 0 }), pageNumber: 9 }, { id: 'b', pageNumber: 1, pin: null }];
  assert.deepEqual(turnPins(others, [turned(90)], seen), others);
  assert.deepEqual(turnPins([pin({ turn: 0 })], null, seen), [pin({ turn: 0 })]);
});

test('what is saved: the turn of a new pin, and x and y for the page as it is now by an editor', () => {
  const seen = new Map();
  notePinTurns([pin()], [wide], seen);
  const was = { turn: null, x: 100, y: 50 };
  const changes = (comments, page, canEdit) => pinTurnChanges(turnPins(comments, [page], seen), [page], seen, { canEdit });
  assert.deepEqual(changes([pin()], wide, false), { a: { turn: 0, x: 100, y: 50, was } });
  assert.deepEqual(changes([pin()], turned(90), false), { a: { turn: 0, x: 100, y: 50, was } });
  assert.deepEqual(changes([pin()], turned(90), true), { a: { turn: 90, x: 550, y: 100, was } });
  assert.deepEqual(changes([pin({ turn: 0 })], turned(90), true), { a: { turn: 90, x: 550, y: 100, was: { ...was, turn: 0 } } });
  // A page whose size is not known yet waits; nothing to say is nothing saved.
  assert.deepEqual(changes([pin({ turn: 0 })], { rot: 90 }, true), {});
  assert.deepEqual(changes([pin({ turn: 0 })], turned(90), false), {});
  assert.deepEqual(changes([pin({ turn: 90 })], turned(90), true), {});
  assert.deepEqual(changes([{ ...pin(), deletedAt: 'now' }], turned(90), true), {});
});

test('from the row to the page', () => {
  const comment = mapCommentRow({ id: 'a', document_id: 'd', page_number: 1, pin_kind: 'issue', pin_x: 100, pin_y: 50, pin_turn: 0 });
  const [shown] = turnPins([comment], [turned(90)], new Map());
  assert.deepEqual(pinPlacement(pinFromComment(shown), 600, 800), { left: `${(550 / 600) * 100}%`, top: '12.5%' });
  assert.equal(mapCommentRow({ id: 'a', pin_kind: 'issue' }).pin.turn, null);
  const view = createPageView({ numPages: 2 }, { sizesByPage: { 1: { width: 800, height: 600 } } });
  assert.deepEqual(pageViewTurns(view), [wide, { rot: 0 }]);
});
