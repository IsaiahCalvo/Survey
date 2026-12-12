/* The shape (width / height) of each document's first page, readable at once.

   KAL-907: the Home preview box started at US Letter and changed to the
   page's real shape when its picture arrived, moving everything under it.
   The picture itself sits in IndexedDB (services/thumbnailStore.js), which
   can only answer after the first paint. This keeps just the number beside
   it, in memory and in localStorage, so the box is drawn at the page's own
   shape on the first paint of every visit after the first.

   Keys are thumbCacheKey(doc) (id + file stamp), so a re-upload with a new
   page shape starts again. A document with no stable key (a local File, a
   data URL) is remembered for this page only, by id. Every failure degrades
   to "not known": the box then starts at Letter, as before. */
import { thumbCacheKey } from './thumbnailStore.js';

export const THUMB_ASPECTS_KEY = 'survey.thumbAspects.v1';
// A few dozen bytes each; the oldest go first past this.
export const MAX_THUMB_ASPECTS = 600;

const memory = new Map();
let loadedFrom = null;

const defaultStorage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

const validAspect = (aspect) => {
  const n = Number(aspect);
  return Number.isFinite(n) && n > 0.05 && n < 20 ? n : null;
};

const load = (storage) => {
  if (!storage || loadedFrom === storage) return;
  loadedFrom = storage;
  try {
    const saved = JSON.parse(storage.getItem(THUMB_ASPECTS_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    for (const [key, value] of Object.entries(saved)) {
      const aspect = validAspect(value);
      if (aspect && !memory.has(key)) memory.set(key, aspect);
    }
  } catch { /* unreadable: start empty */ }
};

const save = (storage) => {
  if (!storage) return;
  try {
    const out = {};
    for (const [key, aspect] of memory) {
      if (!key.startsWith('id:')) out[key] = Math.round(aspect * 10000) / 10000;
    }
    storage.setItem(THUMB_ASPECTS_KEY, JSON.stringify(out));
  } catch { /* private mode or full: memory still works */ }
};

/* The key a document's page shape is kept under, or null. */
export function thumbAspectKey(doc) {
  const stable = thumbCacheKey(doc);
  if (stable) return stable;
  return doc?.id != null ? `id:${doc.id}` : null;
}

/* Remember a page shape. Same value: no write. */
export function rememberThumbAspect(key, aspect, storage = defaultStorage()) {
  const value = validAspect(aspect);
  if (!key || !value) return;
  load(storage);
  const before = memory.get(key);
  if (before && Math.abs(before - value) < 1e-4) return;
  memory.delete(key);
  memory.set(key, value);
  while (memory.size > MAX_THUMB_ASPECTS) memory.delete(memory.keys().next().value);
  if (!key.startsWith('id:')) save(storage);
}

/* The remembered page shape for a document, or null. Synchronous. */
export function readThumbAspect(doc, storage = defaultStorage()) {
  load(storage);
  const stable = thumbCacheKey(doc);
  // A file with a stable key only trusts its own shape: an older `id:` entry
  // may belong to a file that was replaced under the same id.
  if (stable) return memory.get(stable) || null;
  const local = doc?.id != null ? memory.get(`id:${doc.id}`) : null;
  return local || null;
}

/* Tests only. */
export function resetThumbAspectsForTests() {
  memory.clear();
  loadedFrom = null;
}
