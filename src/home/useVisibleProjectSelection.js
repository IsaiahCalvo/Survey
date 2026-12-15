import { useLayoutEffect, useMemo } from 'react';
import { pruneSelection } from './documentSelection.js';

// Keep counts, permissions and actions on the same rows, including the first
// render after filtering. Clearing a search must not bring old picks back.
export function useVisibleProjectSelection(rows, selection, setSelection) {
  const visible = useMemo(() => (
    selection.size ? pruneSelection(selection, rows.map((row) => row.id)) : selection
  ), [rows, selection]);
  useLayoutEffect(() => {
    if (visible !== selection) setSelection(visible);
  }, [visible, selection, setSelection]);
  return visible;
}
