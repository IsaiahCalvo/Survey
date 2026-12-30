/**
 * BusyLabel.jsx — the words on a button that works for a while.
 *
 * The button keeps its width and shows a ring over its place (suite rules,
 * "Saving"). It used to swap its words ("Create project" for "Creating
 * project…"), so it grew and pushed Cancel aside (KAL-1053). `doing` is what a
 * screen reader hears.
 */
import Spinner from './Spinner';

// `gap: inherit` keeps an icon in the words as far off as the button sets it.
const STACK = { display: 'inline-grid', alignItems: 'center', justifyItems: 'center', minWidth: 0, gap: 'inherit' };
const PLACE = { gridArea: '1 / 1', minWidth: 0, display: 'inline-flex', alignItems: 'center', gap: 'inherit' };
const HEARD = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' };

export default function BusyLabel({ busy = false, doing, children }) {
  return (
    <span style={STACK} data-busy-label={busy ? 'true' : undefined}>
      <span style={busy ? { ...PLACE, visibility: 'hidden' } : PLACE}>{children}</span>
      {busy && (
        <span style={{ ...PLACE, position: 'relative' }}>
          <Spinner size={14} color="currentColor" trackColor="color-mix(in srgb, currentColor 25%, transparent)" />
          <span style={HEARD}>{doing}</span>
        </span>
      )}
    </span>
  );
}
