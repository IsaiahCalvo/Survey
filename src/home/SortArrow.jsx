// The arrow beside the column a list is sorted by. The arrow is for the eye;
// a screen reader hears "sorted ascending" or "sorted descending".
const HEARD = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' };

/** Nothing for a column the list is not sorted by. */
export default function SortArrow({ on, dir }) {
  if (!on) return null;
  const up = dir === 'asc';
  return <><span aria-hidden="true">{up ? ' ↑' : ' ↓'}</span><span style={HEARD}>{up ? ', sorted ascending' : ', sorted descending'}</span></>;
}
