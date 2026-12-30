// src/home/keepPlace.js
//
// The line you read stays where it is when a file arrives or goes above it
// (KAL-1053). Chrome and Firefox do that by themselves (scroll anchoring).
// Safari does not while anything on screen has a `container-type`, and Home's
// lists do, so every file that came in pushed the list down by a row.

import { Component } from 'react';

export const engineKeepsPlace = (vendor = globalThis.navigator?.vendor) => !/^Apple/.test(vendor || '');

const idOf = (item) => item.id;
const rowsOf = (box) => [...box.querySelectorAll('[data-document-id]')];

/** For the box: Safari's own way off, so the two never both move it. */
export const placeStyle = () => (engineKeepsPlace() ? {} : { overflowAnchor: 'none' });

/** True when the rows both lists hold stand in the same order: some came or went, nothing was sorted anew. */
export function sameOrder(before, after) {
  const now = new Map(after.map((item, at) => [idOf(item), at]));
  let last = -1;
  for (const item of before) {
    const at = now.get(idOf(item));
    if (at === undefined) continue;
    if (at < last) return false;
    last = at;
  }
  return true;
}

/** Beside the rows of `items`, in the box `box.current` that scrolls them. Draws nothing. */
export class KeepPlace extends Component {
  getSnapshotBeforeUpdate(prev) {
    const { items, box } = this.props;
    const el = box.current;
    if (prev.items === items || !el || !(el.scrollTop > 0) || engineKeepsPlace() || !sameOrder(prev.items, items)) return null;
    const middle = el.getBoundingClientRect().top + el.clientHeight / 2;
    const kept = new Set(items.map((item) => String(idOf(item))));
    // The first row under the middle that is still in the list.
    for (const row of rowsOf(el)) {
      const { top } = row.getBoundingClientRect();
      if (top >= middle && kept.has(row.dataset.documentId)) return { id: row.dataset.documentId, top };
    }
    return null;
  }

  componentDidUpdate(prev, state, spot) {
    const el = this.props.box.current;
    const row = spot && el && rowsOf(el).find((one) => one.dataset.documentId === spot.id);
    if (row) el.scrollTop += row.getBoundingClientRect().top - spot.top;
  }

  render() { return null; }
}
