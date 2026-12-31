import { useEffect, useMemo, useRef, useState } from 'react';
// KAL-65: hover layers paint from the ONE shared tooltip surface so the people
// list matches the sync status hint and the rail tooltips beside it.
import { TOOLTIP_SURFACE } from './Tooltip';
import SpotlightMeButton from '../spotlight/SpotlightMeButton.jsx';
import useCoarsePointer from '../hooks/useCoarsePointer.js';
import {
  PRESENCE_STATE_LABEL,
  assignPresenceTints,
  presenceInitials,
  presenceFaceColors,
  presenceLabel,
  presencePeopleRows,
  presenceRowForUser,
  presenceState,
} from './presenceIdentity.js';
import { watchLightPopover } from './dismissRules.js';
import { useBackLayer } from '../utils/backNavigation.js';

/**
 * Who is on this document — the people token in the desktop sidebar footer.
 *
 * Owner 2026-10-02: designed against the Astryx Avatar / AvatarGroup /
 * AvatarGroupOverflow / AvatarStatusDot docs (measured specs are in
 * presenceIdentity.js). In this footer:
 *   - a face is 24px (Astryx "sm") with a 2px ring in the footer's own surface
 *     colour, so the ring reads as a cut-out and the face sits in the 28px
 *     desktop row; neighbours overlap by a quarter (6px), each face over the
 *     one before it, with every status dot on top of all of them;
 *   - the "+N" is the same 24px circle (a pill once N has two digits) on a
 *     neutral raised fill with muted text;
 *   - the status dot is 8px + the same 2px ring, centred on the face's edge at
 *     4:30: calm green = here now, hollow grey ring = idle (shape, not only
 *     colour, tells them apart);
 *   - you are always first; everyone (you too) wears their own pastel from
 *     utils/userColors.js, the same one they have everywhere else, and an
 *     idle face turns grey (grey means inactive, owner 2026-10-07).
 *
 * Fit (the footer never wraps or overflows):
 *   expanded rail (`row`)   — three slots in a row: up to three faces, or two
 *                             faces + "+N". The sync status stays in the true
 *                             middle and its side columns are ~71px wide; three
 *                             slots measure 24 + 22 + 22 = 68px ("+10": 70px).
 *   collapsed rail (`compact`) — two slots stacked in the 36px column: up to
 *                             two faces, or you + "+N".
 * Hovering or focusing the group opens the full list (name + status),
 * upward in the expanded row, out to the right from the collapsed rail.
 *
 * Inputs:
 *   - presence: rows from `document_presence` (user_id, display_name — the
 *     email is stored there — and last_seen).
 *   - currentUserId / currentUserEmail / currentUserDisplayName: the local user,
 *     pinned first and shown even before their own row has synced.
 *   - enabled: hide entirely when cloud sync is off.
 */
const FACE = 24;
const RING = 2;
// Astryx overlaps ring-to-ring by a quarter of the face (sm: 6px of the 28px
// ringed circle). Our rings are drawn outside the 24px box, so in layout terms
// the faces overlap by 6 - 2 x 2 = 2px: a 22px step, and 20px of each face
// stays clear of the next, enough for two initials.
const OVERLAP = 6;
const STEP_OVERLAP = OVERLAP - RING * 2;
const DOT = 8;
const LIST_FACE = 20;
// The own badge's box centred on the face's dot centre (FACE/2 + its
// radius / sqrt 2, from the face's top-left, which is the root's top-left).
// Its box stays off the face's centre, so a click on your picture still opens
// the people list and only a click on the dot opens the save details.
const OWN_BADGE_BOX = 14;
const OWN_BADGE_AT = Math.round((FACE / 2 + (FACE / 2) / Math.SQRT2 - OWN_BADGE_BOX / 2) * 100) / 100;

export default function PresenceAvatars({
  presence = [],
  currentUserId = null,
  currentUserEmail = null,
  currentUserDisplayName = null,
  enabled = true,
  // `row` (the expanded footer) is the default layout; only `compact` changes it.
  compact = false,
  // Owner 2026-12-08: the save state rides on your own picture. A node (the
  // SyncStatusChip `badge`) drawn where your face's presence dot was, as its
  // own button beside the group's.
  ownBadge = null,
  // On a touch screen the badge takes no taps (touchTargets.css: a finger
  // meant for your face landed on the dot), so the list opened by your face
  // shows this row instead: the save words and Retry now (SyncStatusChip
  // `listRow`), as the phone's Active users sheet does.
  ownBadgeRow = null,
  // Owner 2026-12-24 (KAL-999): your picture sits at the bottom left only, so
  // a press on it opens your account menu, as it does on Home. PDFSidebar
  // wraps this in Home's ProfileMenu: `accountMenu(face, people)` draws it.
  // Pointing at the faces still shows who is here; the menu lists them too.
  accountMenu = null,
}) {
  const coarsePointer = useCoarsePointer();
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  useBackLayer(pinnedOpen, () => { setPinnedOpen(false); setHoverOpen(false); });
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef(null);

  const users = useMemo(() => {
    // One entry per person, you first and always there (presenceIdentity.js).
    const list = presencePeopleRows(presence, { currentUserId, currentUserEmail, currentUserDisplayName });
    const tints = assignPresenceTints(list.map((u) => u.user_id), currentUserId);
    return list.map((u) => {
      const isCurrent = u.user_id === currentUserId;
      const label = presenceLabel(presenceRowForUser(u, { currentUserId, currentUserDisplayName }));
      return { id: u.user_id, row: u, isCurrent, label, initials: presenceInitials(label), tint: tints.get(u.user_id) };
    });
  }, [presence, currentUserId, currentUserEmail, currentUserDisplayName]);

  const hasPeers = users.some((u) => !u.isCurrent);
  // "Idle" is a time threshold, so re-read the clock now and then while other
  // people are listed. Local only — no network.
  useEffect(() => {
    if (!enabled || !hasPeers) return undefined;
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, [enabled, hasPeers]);

  // Escape closes the list, also the one that pointing at the faces opened.
  useEffect(() => {
    if (!hoverOpen && !pinnedOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setPinnedOpen(false); setHoverOpen(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hoverOpen, pinnedOpen]);
  // A tapped-open list closes on a press anywhere else.
  useEffect(() => {
    if (!pinnedOpen) return undefined;
    return watchLightPopover({ contains: (target) => Boolean(rootRef.current?.contains(target)), close: () => setPinnedOpen(false), escape: false });
  }, [pinnedOpen]);

  // Over the save dot the people card steps aside, so the dot's own hint and
  // card never lie on it (KAL-999). Only once the pointer rests there: it may
  // cross the dot on its way to the card.
  const dotRest = useRef(0);
  // The account menu closing under a pointer that has not moved is no reason to
  // show the people card: the browser says "entered" again once the menu's
  // cover is gone (Safari at once, Chrome with a real mouse).
  const pressedAt = useRef(null);
  // A finger points at nothing. A tap says "entered" too and never "left", so
  // the card stayed up after it.
  const byFinger = useRef(false);
  const pointAtFaces = (e) => {
    if (byFinger.current) return;
    const at = pressedAt.current; pressedAt.current = null;
    if (at && e && Math.abs(e.clientX - at.x) < 2 && Math.abs(e.clientY - at.y) < 2) return;
    setHoverOpen(!rootRef.current?.querySelector('#sync-status-details'));
  };
  useEffect(() => () => clearTimeout(dotRest.current), []);
  const overDot = ownBadge ? {
    onMouseEnter: () => { dotRest.current = setTimeout(() => { setHoverOpen(false); setPinnedOpen(false); }, 80); },
    onMouseLeave: () => { clearTimeout(dotRest.current); pointAtFaces(); },
    onClickCapture: () => { clearTimeout(dotRest.current); setHoverOpen(false); setPinnedOpen(false); },
  } : null;

  // No faces yet: the save state still shows, on its own.
  if (!enabled || users.length === 0) return ownBadge ? <span data-presence-own-badge="" style={{ display: 'inline-flex' }}>{ownBadge}</span> : null;

  const people = users.map((u) => ({ ...u, state: presenceState(u.row, { now, isCurrent: u.isCurrent }) }));
  const total = people.length;
  const slots = compact ? 2 : 3;
  const hasOverflow = total > slots;
  const visible = hasOverflow ? people.slice(0, slots - 1) : people;
  const hiddenCount = total - visible.length;
  const vertical = compact;
  const listOpen = hoverOpen || pinnedOpen;
  const hereCount = people.filter((p) => p.state === 'here').length;
  const summary = total === 1
    ? 'Just you on this document'
    : `${total} people on this document${hereCount < total ? `, ${total - hereCount} idle` : ''}`;

  const peopleRows = (
    <>
      <div style={{ padding: '4px 12px 6px', fontSize: '11px', color: 'var(--text-3)' }}>
        {total === 1 ? 'Just you on this document' : `${total} on this document`}
      </div>
      {ownBadgeRow && coarsePointer && ownBadgeRow}
      {people.map((person) => (
        <div
          key={person.id}
          data-presence-row={person.state}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            height: 'var(--menu-item-h, 28px)',
            padding: '0 12px',
            fontSize: '12px',
            color: 'var(--text-1)',
          }}
        >
          <Face person={person} size={LIST_FACE} dot={6} ringColor="var(--surface-2)" />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {person.label}{person.isCurrent ? ' (you)' : ''}
          </span>
          <span style={{ flexShrink: 0, fontSize: '11px', color: person.state === 'here' ? 'var(--text-2)' : 'var(--text-3)' }}>
            {PRESENCE_STATE_LABEL[person.state]}
          </span>
        </div>
      ))}
    </>
  );

  const listPosition = compact
    // Out to the right of the collapsed rail, bottom-aligned so a long list
    // grows upward instead of off the bottom of the window.
    ? { left: '100%', bottom: 0, paddingLeft: '12px' }
    // Upward from the expanded footer row, aligned to the faces' left edge.
    : { left: 0, bottom: '100%', paddingBottom: '8px' };

  const group = ({ open: menuOpen = false, toggle = null } = {}) => (
    <div
      ref={rootRef}
      style={{ position: 'relative', display: 'inline-flex' }}
      onPointerEnter={(e) => { byFinger.current = e.pointerType === 'touch'; }}
      onMouseEnter={pointAtFaces}
      onMouseLeave={() => setHoverOpen(false)}
    >
      <button
        type="button"
        data-presence-group=""
        data-doc-account-menu={toggle ? '' : undefined}
        aria-label={toggle ? 'Open account menu' : summary}
        aria-haspopup={toggle ? 'menu' : undefined}
        aria-expanded={toggle ? menuOpen : listOpen}
        onClick={(e) => {
          if (!toggle) { setPinnedOpen((open) => !open); return; }
          pressedAt.current = { x: e.clientX, y: e.clientY };
          setHoverOpen(false);
          toggle();
        }}
        onFocus={(e) => { if (e.currentTarget.matches?.(':focus-visible')) setHoverOpen(true); }}
        onBlur={() => setHoverOpen(false)}
        style={{
          display: 'flex',
          flexDirection: vertical ? 'column' : 'row',
          alignItems: 'center',
          // The 2px rings are drawn outside each 24px face, so leave room for
          // them inside the button (and inside the 28px row).
          padding: `${RING}px`,
          margin: `-${RING}px`,
          border: 0,
          background: 'transparent',
          borderRadius: '14px',
          cursor: toggle ? 'pointer' : 'default',
          font: 'inherit',
          color: 'inherit',
        }}
      >
        {visible.map((person, idx) => (
          <Face
            key={person.id}
            person={person}
            offset={idx > 0 ? -STEP_OVERLAP : 0}
            vertical={vertical}
            hideDot={Boolean(ownBadge) && person.isCurrent}
          />
        ))}
        {hasOverflow && (
          <span
            data-presence-overflow=""
            aria-hidden="true"
            style={{
              position: 'relative',
              zIndex: 1,
              [vertical ? 'marginTop' : 'marginLeft']: `-${STEP_OVERLAP}px`,
              minWidth: `${FACE}px`,
              height: `${FACE}px`,
              boxSizing: 'border-box',
              // A pill once N has two digits, like Astryx's overflow.
              padding: '0 4px',
              borderRadius: `${FACE / 2}px`,
              background: 'var(--surface-3)',
              color: 'var(--text-2)',
              boxShadow: `0 0 0 ${RING}px var(--presence-ring, var(--panel-bg))`,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '10px',
              fontWeight: 600,
              lineHeight: 1,
              letterSpacing: 0,
              flexShrink: 0,
            }}
          >
            +{hiddenCount}
          </span>
        )}
      </button>
      {ownBadge && visible[0]?.isCurrent && (
        <span
          data-presence-own-badge=""
          {...overDot}
          style={{
            position: 'absolute',
            zIndex: 4,
            // Centred where your face's dot sat: 4:30 on its edge.
            left: `${OWN_BADGE_AT}px`,
            top: `${OWN_BADGE_AT}px`,
            display: 'inline-flex',
          }}
        >
          {ownBadge}
        </span>
      )}
      {listOpen && !menuOpen && (
        <div
          data-presence-list=""
          style={{ position: 'absolute', zIndex: 3000, ...listPosition }}
        >
          <div
            role="dialog"
            aria-label="People on this document"
            style={{
              ...TOOLTIP_SURFACE,
              whiteSpace: 'normal',
              pointerEvents: 'auto',
              padding: '4px 0',
              width: '248px',
              maxHeight: '320px',
              overflowY: 'auto',
              boxSizing: 'border-box',
            }}
          >
            {peopleRows}
            {/* Nightly 'spotlight': share your view with the others here. */}
            <SpotlightMeButton onDone={() => { setPinnedOpen(false); setHoverOpen(false); }} />
          </div>
        </div>
      )}
    </div>
  );
  if (!accountMenu) return group();
  // Alone, the menu's own head already says who you are: no list then.
  const menuPeople = total > 1 || (ownBadgeRow && coarsePointer) ? (close) => (
    <div data-presence-list="menu" role="group" aria-label="People on this document" style={{ padding: '4px 0', maxHeight: '320px', overflowY: 'auto' }}>
      {peopleRows}
      <SpotlightMeButton onDone={close} />
    </div>
  ) : null;
  return accountMenu(group, menuPeople);
}

// One face: initials on the person's pastel (grey while idle), a ring in the surface colour, and
// the status dot on the edge at 4:30. In a group each face paints over the one
// before it (Astryx order) but every status dot paints above all the faces,
// its surface ring cutting a clean notch into the next face.
function Face({ person, offset = 0, vertical = false, size = FACE, dot = DOT, ringColor = 'var(--presence-ring, var(--panel-bg))', hideDot = false }) {
  const inGroup = size === FACE;
  // Centre of the dot on the circle at 45 degrees: r / sqrt(2) from the centre.
  const dotOuter = dot + RING * 2;
  const centre = size / 2 + (size / 2) / Math.SQRT2;
  return (
    <span
      data-presence-face={person.id}
      aria-hidden="true"
      style={{
        position: 'relative',
        [vertical ? 'marginTop' : 'marginLeft']: offset ? `${offset}px` : undefined,
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        borderRadius: '50%',
        // The person's pastel with dark initials; grey while idle.
        ...presenceFaceColors(person.tint, person.state),
        boxShadow: inGroup ? `0 0 0 ${RING}px ${ringColor}` : undefined,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size >= FACE ? '10px' : '8px',
        fontWeight: 600,
        lineHeight: 1,
        letterSpacing: 0,
      }}
    >
      {person.initials}
      {!hideDot && <span
        data-presence-dot={person.state}
        style={{
          position: 'absolute',
          zIndex: 2,
          left: `${centre - dotOuter / 2}px`,
          top: `${centre - dotOuter / 2}px`,
          width: `${dot}px`,
          height: `${dot}px`,
          borderRadius: '50%',
          border: `${RING}px solid ${ringColor}`,
          // Here: a filled calm green (--success: status dots only). Idle: a
          // hollow grey ring, the Astryx "neutral" shape.
          background: person.state === 'here' ? 'var(--success)' : ringColor,
          boxShadow: person.state === 'here' ? undefined : 'inset 0 0 0 1.5px var(--text-3)',
          boxSizing: 'content-box',
        }}
      />}
    </span>
  );
}
