// src/home/rowsInTurn.js
//
// Home's list draws the rows a window can show first and the rest a moment
// later (KAL-1053). With 300 files it built all 300 (25,000 elements) before
// anything showed, also when a link or a reload was opening a document over
// it: that document came up 1.8 s later than it did for someone with one file.
//
// While a document covers Home, the rest waits until Home is in front.

import { startTransition, useEffect, useState, useSyncExternalStore } from 'react';

// More than the tallest window shows in the tightest list.
export const FIRST_ROWS = 40;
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

/** How many of `count` rows to draw now. Pure, for tests. */
export function rowsToDraw(count, all) {
  return all ? count : Math.min(count, FIRST_ROWS);
}

export function useRowsInTurn(count) {
  const behind = useSyncExternalStore(subscribe, isHomeCovered, isHomeCovered);
  const [all, setAll] = useState(false);
  const due = !all && !behind && count > FIRST_ROWS;
  useEffect(() => {
    if (!due) return undefined;
    // After the first rows are on screen, and only if Home is still in front.
    let timer = null;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => { if (!isHomeCovered()) startTransition(() => setAll(true)); }, 0);
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [due]);
  return rowsToDraw(count, all);
}
