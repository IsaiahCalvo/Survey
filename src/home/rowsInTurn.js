// src/home/rowsInTurn.js
//
// Home's list draws the rows a window can show first and the rest a moment
// later (KAL-1053). With 300 files it built all 300 (25,000 elements) before
// anything showed, also when a link or a reload was opening a document over
// it: that document came up 1.8 s later than it did for someone with one file.
//
// While a document covers Home, the rest waits until Home is in front.

import { startTransition, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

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

/** How many of `count` rows to draw when `turn` turns have come after the first. Pure, for tests. */
export function rowsToDraw(count, turn) {
  return Math.min(count, FIRST_ROWS + turn * TURN_ROWS);
}

function useRowsInTurn(count) {
  const behind = useSyncExternalStore(subscribe, isHomeCovered, isHomeCovered);
  const [turn, setTurn] = useState(0);
  // Once a list has been drawn whole, rows added later show at once.
  const [whole, setWhole] = useState(false);
  const due = !whole && !behind && count > FIRST_ROWS;
  useEffect(() => {
    if (!due) return undefined;
    // After the rows of the last turn are on screen, and only if Home is still in front.
    let timer = null;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        if (isHomeCovered()) return;
        startTransition(() => (rowsToDraw(count, turn) < count ? setTurn(turn + 1) : setWhole(true)));
      }, 0);
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [due, count, turn]);
  return whole ? count : rowsToDraw(count, turn);
}

/**
 * The rows of a long list, some at a time. A turn makes only its own rows: the
 * ones above keep the element they had, so React passes them by. A new `items`
 * or `render` (anything the rows show changed) makes them all again.
 * `room(left)`: what holds the room of the rows still to come.
 */
export function RowsInTurn({ items, render, room = null }) {
  const drawn = useRowsInTurn(items.length);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list of rows for new items or a new render
  const rows = useMemo(() => [], [items, render]);
  for (let i = rows.length; i < drawn; i += 1) rows.push(render(items[i]));
  const shown = rows.slice(0, drawn);
  if (room && drawn < items.length) shown.push(room(items.length - drawn));
  return shown;
}
