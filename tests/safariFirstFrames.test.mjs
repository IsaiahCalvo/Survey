import test from 'node:test';
import assert from 'node:assert/strict';
import { installFirstFrames } from '../src/utils/safariFirstFrames.js';

function bench() {
  const heard = {}; const frames = []; const list = [];
  const timeline = { currentTime: 1000 };
  const win = {
    document: { timeline, getAnimations: () => list.filter((a) => a.playState === 'running') },
    addEventListener: (name, fn) => { heard[name] = fn; }, removeEventListener: (name) => { delete heard[name]; },
    requestAnimationFrame: (fn) => frames.push(fn),
  };
  const add = (startTime, ms = 200) => {
    const a = { startTime, effect: { getComputedTiming: () => ({ endTime: ms }) }, get playState() { return timeline.currentTime - this.startTime >= ms ? 'finished' : 'running'; } };
    list.push(a); return a;
  };
  const frame = (at) => { timeline.currentTime = at; frames.splice(0).forEach((fn) => fn()); };
  return { win, heard, add, frame, waits: () => frames.length };
}

test('a motion the press started begins with the first frame that draws it', () => {
  const b = bench(); installFirstFrames(b.win, true);
  const old = b.add(950); b.heard.click(); const slide = b.add(1000); const page = b.add(1000);
  b.frame(1150);
  assert.equal(slide.startTime, 1150); assert.equal(page.startTime, 1150);
  assert.equal(old.startTime, 950, 'one that ran before the press goes on');
});

test('a late frame does not skip it ahead, not even past its end', () => {
  const b = bench(); installFirstFrames(b.win, true);
  b.heard.click(); const slide = b.add(1000);
  b.frame(1010); b.frame(1310);
  assert.ok(Math.abs(slide.startTime - (1310 - 10 - 1000 / 60)) < 0.01);
  b.frame(1326); assert.ok(Math.abs(slide.startTime - (1310 - 10 - 1000 / 60)) < 0.01, 'frames in time leave it alone');
});

test('spinners are left alone, it rests after a few frames, and only Safari has it', () => {
  const b = bench(); const off = installFirstFrames(b.win, true);
  b.heard.click(); const ring = b.add(1000, Infinity); ring.effect.getComputedTiming = () => ({ endTime: Infinity });
  b.frame(1200); assert.equal(ring.startTime, 1000);
  for (let at = 1216; at < 1400; at += 16) b.frame(at);
  assert.equal(b.waits(), 0); off(); assert.deepEqual(Object.keys(b.heard), []);
  const chrome = bench(); installFirstFrames(chrome.win, false); assert.deepEqual(Object.keys(chrome.heard), []);
});
