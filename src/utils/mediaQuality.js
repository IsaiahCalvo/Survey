// Settings > Photos and audio (KAL-1088): how large a photo on a Survey Marker
// is kept and how good a recording sounds. Kept on this device: the phone that
// takes them may want less than the computer. Walkthru has the same choices.

const PHOTO_KEY = 'survey.photoSize';
const AUDIO_KEY = 'survey.audioQuality';

/** The longest side of a kept photo, in pixels. */
export const PHOTO_EDGES = Object.freeze({ standard: 2560, smaller: 1600 });
/** Bits a second, the same as Walkthru's recordings. */
export const AUDIO_BITS = Object.freeze({ low: 32_000, std: 64_000, high: 128_000 });

const store = () => { try { return globalThis.localStorage; } catch { return null; } };
const read = (key, choices, normal, storage) => { try { const got = storage?.getItem(key); return Object.hasOwn(choices, got) ? got : normal; } catch { return normal; } };
const write = (key, choices, normal, value, storage) => {
  const next = Object.hasOwn(choices, value) ? value : normal;
  try { if (next === normal) storage?.removeItem(key); else storage?.setItem(key, next); } catch { /* storage off: nothing to keep it in */ }
  return next;
};

export const readPhotoSize = (storage = store()) => read(PHOTO_KEY, PHOTO_EDGES, 'standard', storage);
export const writePhotoSize = (value, storage = store()) => write(PHOTO_KEY, PHOTO_EDGES, 'standard', value, storage);
export const photoMaxEdge = (storage = store()) => PHOTO_EDGES[readPhotoSize(storage)];

export const readAudioQuality = (storage = store()) => read(AUDIO_KEY, AUDIO_BITS, 'std', storage);
export const writeAudioQuality = (value, storage = store()) => write(AUDIO_KEY, AUDIO_BITS, 'std', value, storage);
export const audioBits = (storage = store()) => AUDIO_BITS[readAudioQuality(storage)];
