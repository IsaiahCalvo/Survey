import test from 'node:test';
import assert from 'node:assert/strict';
import { afterExit, heldMotionLeft, installFirstFrames } from '../src/utils/safariFirstFrames.js';

function bench() {
  const heard = {}; const frames = []; const list = []; let changed = null;
  const timeline = { currentTime: 1000 };
  const win = {
    document: { documentElement: {}, timeline, getAnimations: () => list.filter((a) => a.playState !== 'finished') },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe() { changed = this.fn; } disconnect() { changed = null; } },
    addEventListener: (name, fn) => { heard[name] = fn; }, removeEventListener: (name) => { delete heard[name]; },
    requestAnimationFrame: (fn) => frames.push(fn),
  };
  const add = (startTime, ms = 200, currentTime = startTime == null ? 0 : timeline.currentTime - startTime) => {
    let start = startTime;
    const a = {
      // As in a browser: a start time sets a waiting motion going.
      get startTime() { return start; }, set startTime(at) { start = at; if (at != null) this.playState = 'running'; },
      currentTime, playState: 'running', effect: { getComputedTiming: () => ({ endTime: ms }) },
      pause() { this.playState = 'paused'; this.startTime = null; }, play() { this.playState = 'running'; },
    };
    list.push(a); return a;
  };
  const frame = (at) => { timeline.currentTime = at; frames.splice(0).forEach((fn) => fn()); };
  return { win, heard, add, frame, change: () => changed?.(), at: (t) => { timeline.currentTime = t; }, waits: () => frames.length };
}

test('a thing on its way out stays until its motion has played, however long that waited', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let gone = 0; afterExit(() => { gone += 1; }, 200); t.mock.timers.tick(200); assert.equal(gone, 1, 'nothing waited: on time');
  const b = bench(); installFirstFrames(b.win, true);
  b.heard.click(); const slide = b.add(1000); b.change(); assert.equal(heldMotionLeft(), 200);
  afterExit(() => { gone += 1; }, 200); t.mock.timers.tick(200); assert.equal(gone, 1, 'still waiting for its first frame');
  b.frame(1200); b.frame(1216); slide.currentTime = 100; t.mock.timers.tick(100); assert.equal(gone, 1, 'half way');
  slide.playState = 'finished'; t.mock.timers.tick(100); assert.equal(gone, 2); assert.equal(heldMotionLeft(), 0);
  const calledOff = afterExit(() => { gone += 1; }, 80); calledOff(); t.mock.timers.tick(1000); assert.equal(gone, 2);
  const stuck = b.add(null); stuck.playState = 'running'; b.heard.click(); b.at(3000); const never = b.add(null); b.change(); never.pause();
  afterExit(() => { gone += 1; }, 80); for (let i = 0; i < 12; i += 1) t.mock.timers.tick(100); assert.equal(gone, 3, 'never for ever');
});

test('a new motion waits at its first picture as soon as the page changes, and goes once it is drawn', () => {
  const b = bench(); installFirstFrames(b.win, true, { ridden: true });
  const old = b.add(950); b.heard.click(); b.at(1040); const slide = b.add(1000); const page = b.add(null); b.change();
  assert.equal(slide.playState, 'paused', 'ahead of the frame'); assert.equal(slide.currentTime, 0); assert.equal(page.playState, 'paused');
  assert.equal(old.playState, 'running', 'one that ran before the press goes on');
  b.frame(1050); assert.equal(slide.playState, 'paused');
  b.frame(1066); assert.equal(slide.playState, 'running'); assert.equal(page.playState, 'running');
  assert.equal(slide.startTime, 1066, 'one start for both, known in that frame'); assert.equal(page.startTime, 1066);
  const alone = bench(); installFirstFrames(alone.win, true); alone.heard.click(); const one = alone.add(1000); alone.change(); alone.frame(1016); alone.frame(1032);
  assert.equal(one.playState, 'running'); assert.equal(one.startTime, null, 'no script rides it: play() picks the start');
});

test('it waits out slow frames, though not for ever, and a late one leaves with the rest', () => {
  const b = bench(); installFirstFrames(b.win, true);
  b.heard.click(); const slide = b.add(1000); b.change();
  b.frame(1100); const late = b.add(1100); b.change(); b.frame(1200);
  assert.equal(slide.playState, 'paused'); assert.equal(late.playState, 'paused');
  b.frame(1216); assert.equal(slide.playState, 'running'); assert.equal(late.playState, 'running');
  const slow = b.add(1216); b.change();
  for (let i = 1; i <= 4; i += 1) { b.frame(1216 + i * 100); assert.equal(slow.playState, 'paused'); }
  b.frame(1716); assert.equal(slow.playState, 'running');
});

test('spinners and motions put part way are left alone, it rests after a moment, and only Safari has it', () => {
  const b = bench(); const off = installFirstFrames(b.win, true);
  b.heard.click(); const ring = b.add(1000, Infinity); const half = b.add(null, 200, 80); b.change();
  assert.equal(ring.playState, 'running'); assert.equal(half.playState, 'running');
  for (let at = 1016; at < 1800; at += 16) b.frame(at);
  assert.equal(b.waits(), 0); const later = b.add(1800); b.change(); assert.equal(later.playState, 'running');
  b.heard.keydown({ key: 'a', target: { tagName: 'INPUT' } }); assert.equal(b.waits(), 0, 'typing is not watched');
  b.heard.keydown({ key: '?', target: { tagName: 'BODY' } }); assert.equal(b.waits(), 1);
  off(); assert.deepEqual(Object.keys(b.heard), []);
  const chrome = bench(); installFirstFrames(chrome.win, false); assert.deepEqual(Object.keys(chrome.heard), []);
});
