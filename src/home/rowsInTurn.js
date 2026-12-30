// src/home/rowsInTurn.js
//
// Home's list draws the rows a window can show first and the rest a moment
// later (KAL-1053). With 300 files it built all 300 (25,000 elements) before
// anything showed, also when a link or a reload was opening a document over
// it: that document came up 1.8 s later than it did for someone with one file.
//
// While a document covers Home, the rest waits until Home is in front.

import { startTransition, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

// More than the tallest window shows in the tightest list.
export const FIRST_ROWS = 40;
// The rows of one later turn. With 900 files the rest in one go held the page
// still for 0.8 s: no scroll, no press.
export const TURN_ROWS = 120;
// A link whose document never opens must not leave the list short.
export const LINK_WAIT_MS = 8000;

const listeners = new Set();
let covered = false;
let linkTimer = null;

function set(next) {
  if (covered === next) return;
  covered = next;
  listeners.forEach((listener) => listener());
}

/** The shell says when a document covers Home and when Home is back. */
export function setHomeCovered(next) {
  clearTimeout(linkTimer);
  linkTimer = null;
  set(Boolean(next));
}

/** The page was opened by a link to a document: that document comes first. */
export function expectDocumentOverHome(waitMs = LINK_WAIT_MS) {
  set(true);
  clearTimeout(linkTimer);
  linkTimer = setTimeout(() => setHomeCovered(false), waitMs);
}

export function isHomeCovered() {
  return covered;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How many of `count` rows to draw next, with `reach` drawn so far. Pure, for tests. */
export function nextReach(reach, count) {
  return Math.max(FIRST_ROWS, Math.min(count, count > reach ? reach + TURN_ROWS : reach));
}

function useRowsInTurn(count) {
  const behind = useSyncExternalStore(subscribe, isHomeCovered, isHomeCovered);
  // A search that leaves twelve rows takes it down with them, so clearing the
  // search draws the long list in turns again.
  const [reach, setReach] = useState(FIRST_ROWS);
  const next = nextReach(reach, count);
  const due = next !== reach && !(behind && count > reach);
  useEffect(() => {
    if (!due) return undefined;
    // After the rows of the last turn are on screen, and only if Home is still in front.
    let timer = null;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        if (!isHomeCovered() || next < reach) startTransition(() => setReach(next));
      }, 0);
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [due, next, reach]);
  return Math.min(count, reach);
}

/** The first and last row in sight, by their places in the box, or null when it can't be told. */
function inSight(box) {
  const rows = box?.querySelectorAll('[data-document-id]');
  if (!rows?.length) return null;
  const { top, bottom } = box.getBoundingClientRect();
  if (!(bottom > top)) return null;
  // The rows stand one under the other (tiles: line by line), so halve the way there.
  const firstWith = (test) => {
    let low = 0; let high = rows.length;
    while (low < high) { const at = (low + high) >> 1; if (test(rows[at].getBoundingClientRect())) high = at; else low = at + 1; }
    return low;
  };
  return [firstWith((r) => r.bottom > top) - 8, firstWith((r) => r.top >= bottom) + 8];
}

/**
 * The rows of a long list, some at a time. A turn makes only its own rows: the
 * ones above keep the element they had, so React passes them by.
 *
 * A new `render` (a pick, a menu, a label: anything the rows show) makes the
 * rows in sight at once and the others a moment later, when `box` (the ref of
 * what scrolls them) is given. With 900 files a pick took 0.25 s to show.
 * `room(left)`: what holds the room of the rows still to come.
 */
export function RowsInTurn({ items, render, box = null, room = null }) {
  const drawn = useRowsInTurn(items.length);
  const later = useDeferredValue(render);
  const settled = box ? later : render;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list of rows for new items or a new render
  const rows = useMemo(() => [], [items, settled]);
  const fresh = rows.length === 0;
  const sight = render === settled || fresh ? null : inSight(box.current);
  if (render !== settled && !sight) {
    // New items, or no telling what is in sight: all of them now.
    const all = items.slice(0, drawn).map(render);
    if (room && drawn < items.length) all.push(room(items.length - drawn));
    return all;
  }
  for (let i = rows.length; i < drawn; i += 1) rows.push(settled(items[i]));
  const shown = rows.slice(0, drawn);
  if (sight) for (let i = Math.max(0, sight[0]); i < Math.min(drawn, sight[1]); i += 1) shown[i] = render(items[i]);
  if (room && drawn < items.length) shown.push(room(items.length - drawn));
  return shown;
}
