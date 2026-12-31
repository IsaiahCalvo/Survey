import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

// Use the real recording hook, input, player and dialog state. No microphone,
// file system picker or renderer needed for out-of-order permission results.
async function components() {
  const source = name => readFileSync(new URL('../src/components/' + name + '.jsx', import.meta.url), 'utf8');
  const recorder = source('SurveyMediaCapture').split('const isIOS =')[1].split('export function SurveyMediaUploadTile')[0];
  const host = source('AudioNoteHost').split("import './AudioNoteHost.css';")[1];
  const { code } = await transformWithOxc(`
    import {useState, useEffect, useLayoutEffect, useCallback, useRef} from '${import.meta.resolve('react')}';
    import {AUDIO_NOTE_BADGE_SVG, AUDIO_NOTE_BITRATE, AUDIO_NOTE_MAX_MS, AUDIO_NOTE_OPEN_EVENT, AUDIO_NOTE_PLAY_EVENT,
      audioNoteItem, audioNoteProblem, formatAudioDuration, setPlayingAudioNote} from '${new URL('../src/utils/audioNote.js', import.meta.url)}';
    function DialogCard({open,children,footer,onClose}) { window.closeDialog = onClose; return open ? <div>{children}{footer}</div> : null; }
    const Icon = () => null;
    const usePhoneLayout = () => false, AudioNoteSheet = () => null;
    const showToast = message => window.warnings.push(message);
    const placeLibraryItem = item => window.placed.push(item);
    const isIOS =${recorder}
    ${host}`, 'AudioTest.jsx', { lang: 'jsx' });
  const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  return import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'));
}

const { useAudioRecorder, AudioNoteDialog, default: AudioNoteHost } = await components();
async function fixture(t) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' });
  const win = dom.window;
  const reads = [], requests = [], recorders = [];
  win.warnings = [];
  win.placed = [];
  win.navigator.mediaDevices = { getUserMedia: () => {
    const request = Promise.withResolvers();
    requests.push(request);
    return request.promise;
  } };
  win.MediaRecorder = class {
    state = 'inactive';
    constructor() { recorders.push(this); }
    start() { this.state = 'recording'; }
    pause() { this.state = 'paused'; }
    resume() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  };
  const decode = Promise.withResolvers();
  const globals = {
    window: win, document: win.document, navigator: win.navigator, IS_REACT_ACT_ENVIRONMENT: true,
    FileReader: class { readAsDataURL() { reads.push(src => { this.result = src; this.onload(); }); } },
    Audio: class { duration = 3; set src(value) { if (value) this.onloadedmetadata(); } },
    Image: class { decode() { return decode.promise; } },
  };
  win.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,QUJD';
  const before = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    win.close();
    for (const name of Object.keys(globals)) {
      if (before[name]) Object.defineProperty(globalThis, name, before[name]);
      else delete globalThis[name];
    }
  });
  const render = (Component, props) => act(async () => root.render(React.createElement(Component, props)));
  const choose = () => act(async () => {
    const input = document.querySelector('input[type=file]');
    Object.defineProperty(input, 'files', { value: [{ name: 'clip.mp3' }], configurable: true });
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  const insert = () => document.querySelector('[data-audio-note-submit]');
  return { render, choose, insert, reads, requests, recorders, decode };
}

const audio = 'data:audio/mpeg;base64,QUJD';
const stream = () => {
  let stopped = false;
  return { stopped: () => stopped, getTracks: () => [{ stop() { stopped = true; } }] };
};

test('a cancelled permission rejection cannot detach a newer microphone from Stop', async t => {
  const { render, requests, recorders } = await fixture(t);
  let mic;
  function Test() { mic = useAudioRecorder({}); return null; }
  await render(Test);
  await act(async () => { void mic.start(); });
  await act(async () => mic.cancel());
  await act(async () => { void mic.start(); });
  const second = stream();
  await act(async () => requests[1].resolve(second));
  await act(async () => requests[0].reject(new Error('late denial')));
  assert.equal(mic.state, 'recording');
  assert.deepEqual(window.warnings, []);
  await act(async () => { mic.stop(); recorders[0].onstop(); });
  assert.equal(recorders[0].state, 'inactive');
  assert.equal(second.stopped(), true);
});

test('a recorder that cannot start releases the track and leaves a retry', async t => {
  const { render, requests } = await fixture(t);
  window.MediaRecorder.prototype.start = () => { throw new Error('cannot start'); };
  let mic;
  function Test() { mic = useAudioRecorder({}); return null; }
  await render(Test);
  const first = stream();
  await act(async () => { const pending = mic.start(); requests[0].resolve(first); await pending; });
  assert.equal(first.stopped(), true);
  assert.equal(mic.state, 'idle');
  assert.equal(window.warnings.length, 1);
});

test('a cancelled read cannot attach its clip after reopening Audio note', async t => {
  const { render, choose, reads, insert } = await fixture(t);
  await render(AudioNoteDialog, { open: true });
  await choose();
  await render(AudioNoteDialog, { open: false });
  await render(AudioNoteDialog, { open: true });
  await act(async () => reads[0](audio));
  assert.equal(insert().disabled, true);
  assert.equal(document.querySelector('audio'), null);
});

test('the latest chosen file wins and an invalid replacement cannot insert a previous clip', async t => {
  const { render, choose, reads, insert } = await fixture(t);
  await render(AudioNoteDialog, { open: true });
  await choose();
  await choose();
  const latest = 'data:audio/mpeg;base64,QUJG';
  await act(async () => reads[1](latest));
  await act(async () => reads[0](audio));
  assert.equal(document.querySelector('audio').src, latest);
  assert.equal(insert().disabled, false);
  await choose();
  assert.equal(insert().disabled, true);
  await act(async () => reads[2]('data:text/plain;base64,QUJD'));
  assert.equal(insert().disabled, true);
  assert.match(document.querySelector('[role=alert]').textContent, /not audio/i);
});

test('pending badge creation cannot place the clip in a newly active viewer', async t => {
  const { render, choose, reads, insert, decode } = await fixture(t);
  await render(AudioNoteHost, { isActive: true });
  await act(async () => { window.dispatchEvent(new window.Event('survey:audio-note-open')); });
  await choose();
  await act(async () => reads[0](audio));
  await act(async () => insert().click());
  await render(AudioNoteHost, { isActive: false });
  await render(AudioNoteHost, { isActive: true });
  await act(async () => decode.resolve());
  assert.deepEqual(window.placed, []);
});

test('cancel immediately stops the microphone and a late stop event cannot clear the new take', async t => {
  const { render, requests, recorders } = await fixture(t);
  let mic;
  const clips = [];
  function Test() { mic = useAudioRecorder({ onRecorded: file => clips.push(file) }); return null; }
  await render(Test);
  async function start(index) {
    const active = stream();
    await act(async () => { const pending = mic.start(); requests[index].resolve(active); await pending; });
    recorders[index].ondataavailable({ data: new Blob(['audio']) });
    return active;
  }
  const first = await start(0);
  await act(async () => mic.cancel());
  assert.equal(first.stopped(), true);
  const second = await start(1);
  await act(async () => recorders[0].onstop());
  assert.equal(mic.state, 'recording');
  assert.equal(clips.length, 0);
  await act(async () => { mic.stop(); recorders[1].onstop(); });
  assert.equal(mic.state, 'idle');
  assert.equal(second.stopped(), true);
  assert.equal(clips.length, 1);
});

test('Insert places the chosen clip once when the viewer stays active', async t => {
  const { render, choose, reads, insert, decode } = await fixture(t);
  await render(AudioNoteHost, { isActive: true });
  await act(async () => { window.dispatchEvent(new window.Event('survey:audio-note-open')); });
  await choose();
  await act(async () => reads[0](audio));
  await act(async () => { insert().click(); decode.resolve(); });
  assert.equal(window.placed.length, 1);
  assert.equal(window.placed[0].payload.items[0].object.data.audio.src, audio);
});

test('while recording, New audio note has one Cancel', async (t) => {
  const f = await fixture(t);
  await f.render(AudioNoteDialog, { open: true, onSubmit() {}, onCancel() {} });
  await act(async () => document.querySelector('[data-audio-note-record]').click());
  const names = [...document.querySelectorAll('button')].map((button) => button.textContent);
  assert.ok(names.includes('Pause') && names.includes('End recording'));
  assert.equal(names.filter((name) => name === 'Cancel').length, 1);
});

// KAL-1043: a Survey Marker's panel closed while it records.
async function leftTake(t, { keepOnLeave, ms }) {
  const { render, requests, recorders } = await fixture(t);
  let mic;
  const clips = [];
  function Recorder() { mic = useAudioRecorder({ keepOnLeave, onRecorded: (file, durationMs, how) => clips.push({ durationMs, how }) }); return null; }
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  await render(Recorder);
  const open = stream();
  await act(async () => { const pending = mic.start(); requests[0].resolve(open); await pending; });
  recorders[0].ondataavailable({ data: new Blob(['said']) });
  now += ms;
  await render(() => null);
  await act(async () => recorders[0].onstop());
  assert.equal(recorders[0].state, 'inactive');
  assert.equal(open.stopped(), true);
  return clips;
}

// KAL-1081: Pause, as on a walk in Walkthru.
test('a pause is in neither the clock nor the clip', async t => {
  const { render, requests, recorders } = await fixture(t);
  let mic;
  const clips = [];
  function Recorder() { mic = useAudioRecorder({ onRecorded: (file, durationMs) => clips.push(durationMs) }); return null; }
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  await render(Recorder);
  await act(async () => { const pending = mic.start(); requests[0].resolve(stream()); await pending; });
  recorders[0].ondataavailable({ data: new Blob(['said']) });
  now += 4000;
  await act(async () => mic.pause());
  assert.equal(mic.state, 'paused');
  assert.equal(recorders[0].state, 'paused');
  assert.equal(mic.elapsedMs, 4000);
  now += 60_000;
  await act(async () => mic.resume());
  assert.equal(mic.state, 'recording');
  now += 3000;
  await act(async () => mic.pause());
  now += 9000;
  await act(async () => { mic.stop(); recorders[0].onstop(); });
  assert.equal(mic.state, 'idle');
  assert.deepEqual(clips, [7000]);
});

test('closing New audio note while it is paused ends the take and keeps the window', async t => {
  const { render, requests, recorders } = await fixture(t);
  let cancelled = 0;
  await render(AudioNoteDialog, { open: true, onSubmit() {}, onCancel() { cancelled += 1; } });
  await act(async () => { document.querySelector('[data-audio-note-record]').click(); requests[0].resolve(stream()); });
  const press = (name) => act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent === name).click());
  await press('Pause');
  assert.ok([...document.querySelectorAll('button')].some((button) => button.textContent === 'Resume'));
  await act(async () => window.closeDialog());
  assert.equal(recorders[0].state, 'inactive');
  assert.equal(cancelled, 0);
});

test('a recording left behind when its panel closes is kept', async t => {
  assert.deepEqual(await leftTake(t, { keepOnLeave: true, ms: 5000 }), [{ durationMs: 5000, how: { left: true } }]);
});

test('a take under a second is dropped when its panel closes', async t => {
  assert.deepEqual(await leftTake(t, { keepOnLeave: true, ms: 900 }), []);
});

test('a take nobody asked to keep is dropped when its panel closes', async t => {
  assert.deepEqual(await leftTake(t, { keepOnLeave: false, ms: 5000 }), []);
});
