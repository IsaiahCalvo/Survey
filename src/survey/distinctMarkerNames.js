// Survey names a new marker after its category: "Camera 4". Two people who
// place one at the same moment, or one of them with no internet, both got
// "Camera 4", and a name is how a marker is found in the list, in Excel and in
// its item (KAL-1051). The person whose marker it is renames it, here, once
// both are in sight. One of the two gives way at once. The other waits: if the
// name is still taken then, nobody is there to give way, and it moves on.
import { useCallback, useEffect, useRef } from 'react';

const WAIT_MS = 8000;
const nameOf = (marker) => String(marker?.name ?? '').trim();
const NUMBERED = /^(.*\S)\s+\d+$/;

/**
 * What to rename now. `mine`: Map of id -> { name, itemId?, seenAt? } this window named
 * by itself; an entry the person renamed since is dropped from it.
 * @returns {{ renames: { id, itemId, from, to }[], waitMs: number|null }}
 */
export function planDistinctNames(markers, mine, nextName, now = Date.now()) {
  const renames = [];
  let waitMs = null;
  let all = null;
  for (const [id, entry] of mine) {
    const marker = markers?.[id];
    if (!marker) continue; // undone, or not in the list yet
    const base = NUMBERED.exec(entry.name)?.[1];
    if (nameOf(marker) !== entry.name || !base) { mine.delete(id); continue; }
    all ||= Object.entries(markers).map(([key, value]) => ({ key, categoryId: value?.categoryId, name: nameOf(value) }));
    const siblings = all.filter((other) => other.categoryId === marker.categoryId);
    const same = siblings.filter((other) => other.key !== id && other.name.toLowerCase() === entry.name.toLowerCase());
    if (!same.length) { entry.seenAt = null; continue; }
    if (same.some((other) => other.key > id) && !same.some((other) => other.key < id)) {
      entry.seenAt ??= now;
      const left = entry.seenAt + WAIT_MS - now;
      if (left > 0) { waitMs = Math.min(waitMs ?? left, left); continue; }
    }
    const to = nextName(base, siblings);
    renames.push({ id, itemId: entry.itemId, from: entry.name, to });
    all.find((other) => other.key === id).name = to;
    entry.name = to;
    entry.seenAt = null;
  }
  return { renames, waitMs };
}

/** @returns {(id: string, name: string, itemId?: string) => void} tell it of a marker Survey named by itself */
export function useDistinctMarkerNames(markers, nextName, rename) {
  const mine = useRef(new Map());
  const latest = useRef(null);
  latest.current = { markers, nextName, rename };
  useEffect(() => {
    if (!mine.current.size) return undefined;
    let timer;
    const check = () => {
      const { renames, waitMs } = planDistinctNames(latest.current.markers, mine.current, latest.current.nextName);
      renames.forEach((change) => latest.current.rename(change));
      if (waitMs !== null) timer = setTimeout(check, waitMs + 50);
    };
    check();
    return () => clearTimeout(timer);
  }, [markers]);
  return useCallback((id, name, itemId) => { mine.current.set(id, { name, itemId }); }, []);
}
