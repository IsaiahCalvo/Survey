// A Talk clip with no words: said so in the chat, and never sent to the agent
// as the "Thank you." Whisper writes for silence. The voice clips are the
// recorded ones surveyAgentVoice.test.mjs uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clipLevels, clipSound, madeUpWords, soundOf } from '../src/agent/clipSound.js';
import { HARDWARE_BRANDS } from '../src/agent/voiceLoop.js';

const RATE = 16_000;
const readWav = (name) => {
  const buf = readFileSync(new URL(`./fixtures/voice/${name}`, import.meta.url));
  const from = buf.indexOf('data') + 8;
  return Float32Array.from({ length: Math.floor((buf.length - from) / 2) }, (_, i) => buf.readInt16LE(from + i * 2) / 32768);
};
const sound = (samples) => soundOf(clipLevels(samples, RATE));
const steady = (seconds, level) => Float32Array.from({ length: RATE * seconds }, (_, i) => level * Math.SQRT2 * Math.sin(i * 0.4));

test('real voices over site noise are a voice, also when faint', () => {
  for (const name of ['d117', 'd119', 'cam12', 'no118', 'undo', 'edacc/hammer_001', 'edacc/gen_034', 'edacc/hammer_040', 'edacc/gen_050', 'edacc/hammer_063', 'edacc/gen_067']) {
    const clip = readWav(`${name}.wav`);
    assert.equal(sound(clip), 'voice', name);
    assert.equal(sound(clip.map((v) => v * 0.3)), 'voice', `${name} faint`);
  }
});

test('an empty clip is silent, and a hum or a click is not a voice', () => {
  assert.equal(sound(new Float32Array(RATE * 2)), 'silent');
  assert.equal(sound(new Float32Array(RATE * 2).fill(0.1)), 'silent', 'a level offset is not sound');
  assert.equal(sound(steady(2, 0.001)), 'silent');
  assert.equal(sound(new Float32Array(100)), 'silent', 'too short to hold a word');
  assert.equal(sound(steady(3, 0.05)), 'noise');
  const click = steady(2, 0.003);
  click.set(steady(1, 0.3).subarray(0, 1600), 8000);
  assert.equal(sound(click), 'noise');
});

test('a clip the browser cannot open is left to speech to text', async () => {
  const file = new Blob([new Uint8Array(10)]);
  assert.equal(await clipSound(file, null), 'unknown');
  assert.equal(await clipSound(file, class { async decodeAudioData() { throw new Error('no'); } }), 'unknown');
  const opened = class { async decodeAudioData() { return { length: 1, sampleRate: RATE, getChannelData: () => new Float32Array(RATE) }; } };
  assert.equal(await clipSound(file, opened), 'silent');
});

test('words made up for an empty clip: stock phrases and the hint said back', () => {
  const about = { hints: [...HARDWARE_BRANDS, 'Lock', 'D-101 to D-117', 'D-117'], onlyInHint: HARDWARE_BRANDS };
  for (const text of ['Thank you.', ' Thanks for watching! ', 'you', 'Von Duprin, Schlage, LCN.', 'Construction site survey.', '']) {
    assert.equal(madeUpWords(text, about), true, text);
  }
  // Things a person says, even in a clip that sounds empty.
  for (const text of ['D-117', 'Lock D-117', 'Schlage lock broken', 'thank you, D-117 lock yes', 'undo', 'yes']) {
    assert.equal(madeUpWords(text, about), false, text);
  }
});
