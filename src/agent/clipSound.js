// Whether a recorded clip has anyone talking in it. Speech to text answers a
// clip of silence with words all the same: Whisper's habit is "Thank you.",
// or words from the hint it was given. This judges the sound itself, so those
// are not taken as something the person said.

const WINDOW_MS = 100;
// Shorter than any word: a click of the button, a bump of the phone.
const MIN_WINDOWS = 2;
// Under this for the whole clip there is nothing to hear (about -54 dB).
const SILENT_LEVEL = 0.002;
const VOICE_LEVEL = 0.005;
// A voice rises and falls; a fan or a generator holds its level.
const VOICE_RATIO = 2.5;
const DECODE_WAIT_MS = 1500;

/** Loudness (RMS around its own middle, 0 to 1) of each 100 ms of the clip. */
export function clipLevels(samples, sampleRate) {
  const size = Math.max(1, Math.round((sampleRate * WINDOW_MS) / 1000));
  const levels = [];
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    let squares = 0;
    for (let i = at; i < at + size; i += 1) { sum += samples[i]; squares += samples[i] * samples[i]; }
    const mean = sum / size;
    levels.push(Math.sqrt(Math.max(0, squares / size - mean * mean)));
  }
  return levels;
}

const longestRunOver = (levels, bar) => {
  let run = 0;
  let longest = 0;
  for (const v of levels) {
    run = v > bar ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest;
};

/** 'silent' (nothing to hear), 'noise' (sound, but not like a voice) or 'voice'. */
export function soundOf(levels) {
  if (longestRunOver(levels, SILENT_LEVEL) < MIN_WINDOWS) return 'silent';
  const quiet = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.1)];
  return longestRunOver(levels, Math.max(VOICE_LEVEL, quiet * VOICE_RATIO)) < MIN_WINDOWS ? 'noise' : 'voice';
}

/** soundOf a recorded file, or 'unknown' where this browser can't open it. */
export async function clipSound(file, OfflineCtx = (typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext)) || null) {
  if (!OfflineCtx || !file?.arrayBuffer) return 'unknown';
  try {
    const bytes = await file.arrayBuffer();
    const audio = await Promise.race([
      new OfflineCtx(1, 1, 44_100).decodeAudioData(bytes),
      new Promise((resolve) => { setTimeout(resolve, DECODE_WAIT_MS, null); }),
    ]);
    return audio?.length ? soundOf(clipLevels(audio.getChannelData(0), audio.sampleRate)) : 'unknown';
  } catch {
    return 'unknown';
  }
}

const wordsOf = (text) => String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

// What Whisper writes for a clip with no words in it.
const EMPTY_CLIP_WORDS = new Set([
  'thank you', 'thank you very much', 'thank you so much', 'thanks', 'thanks for watching', 'thank you for watching',
  'you', 'bye', 'bye bye', 'the end',
]);

/**
 * True when these words are what speech to text makes up for an empty clip:
 * a stock phrase, or only words of the hint with one nobody says alone (a
 * maker's name, the hint's own opening). Ask only about a clip with no voice
 * in it: a person does say "thank you".
 */
export function madeUpWords(text, { hints = [], onlyInHint = [] } = {}) {
  const words = wordsOf(text);
  if (!words.length || EMPTY_CLIP_WORDS.has(words.join(' '))) return true;
  const never = new Set([...onlyInHint, 'construction site survey words item names'].flatMap(wordsOf));
  const hinted = new Set([...hints.flatMap(wordsOf), ...never, 'and']);
  return words.every((w) => hinted.has(w)) && words.some((w) => never.has(w));
}
