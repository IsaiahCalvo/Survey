// The bars of an audio note on a phone (mobile/AudioNoteSheet.jsx): how loud
// the clip is along its length, or how loud the microphone hears you now.
import { levelFromRms } from '../agent/micLevel.js';

export const AUDIO_BARS = 56;

/** `count` bars, 0 to 1, from a clip's samples. The loudest one stands full. */
export function barsOf(samples, count = AUDIO_BARS) {
  const size = samples.length / count;
  const loud = Array.from({ length: count }, (_, i) => {
    const from = Math.floor(i * size);
    const to = Math.max(from + 1, Math.floor((i + 1) * size));
    let sum = 0;
    let read = 0;
    // A few hundred samples tell a bar's height as well as all of them.
    const step = Math.max(1, Math.floor((to - from) / 400));
    for (let at = from; at < to && at < samples.length; at += step) { sum += samples[at] ** 2; read += 1; }
    return levelFromRms(read ? Math.sqrt(sum / read) : 0);
  });
  const top = Math.max(...loud);
  return top > 0 ? loud.map((v) => v / top) : loud;
}

/** The bars of a clip kept as a data URL, or null where it can't be read. */
export async function clipBars(src) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx) return null;
  try {
    const text = atob(src.slice(src.indexOf(',') + 1));
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    const buffer = await new Ctx(1, 1, 44_100).decodeAudioData(bytes.buffer);
    return barsOf(buffer.getChannelData(0));
  } catch {
    return null;
  }
}
