// What a list says under "No … match your search" (KAL-1003): the words the
// person typed, so they can see the slip, and the one button that ends it.
import React from 'react';

export const searchedFor = (query) => `You searched for “${String(query ?? '').trim()}”.`;

export default function ClearSearch({ query, onClear, center = false }) {
  if (!String(query ?? '').trim()) return null;
  return (
    <span
      data-clear-search=""
      style={{ display: 'flex', flexDirection: 'column', alignItems: center ? 'center' : 'flex-start', gap: 8, marginTop: 4, minWidth: 0 }}
    >
      <span style={{ maxWidth: '100%', overflowWrap: 'anywhere' }}>{searchedFor(query)}</span>
      <button type="button" className="hub-btn" onClick={onClear}>Clear search</button>
    </span>
  );
}
