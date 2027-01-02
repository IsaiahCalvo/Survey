/* Survey Hub — shared shell + small presentational components.
   Ported from the Claude Design prototype (survey-hub/shell.jsx). All markup is
   rendered inside a `.survey-hub` root so hub.css stays fully scoped. */
import MenuGlide from '../components/MenuGlide.jsx';
import { useState, useRef, useEffect, useLayoutEffect, useContext, useMemo, useTransition, createContext } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../contexts/AuthContext';
import AppIcon from '../Icons';
import DismissBarrier from '../components/DismissBarrier';
import { searchBoxPasses } from '../components/dismissRules.js';
import { useMenuFocus } from '../hooks/useMenuFocus.js';
import { lastInputWasKeyboard } from '../utils/keyboardModality.js';
import { presenceInitials } from '../components/presenceIdentity.js';
import { USER_INITIALS_INK, userColorFill } from '../utils/userColors.js';
import { openKeyboardShortcuts } from '../utils/keyboardShortcuts.js';
import { offersDesktopApp } from '../utils/desktopAppOffer.js';
import HelpSupportDialog from '../help/HelpSupportDialog.jsx';
import { useTooltip } from '../components/Tooltip';
import useServerReached from '../hooks/useServerReached.js';
import { isDocumentDrag, readDocumentDragIds } from './documentSelection.js';
import { isFeatureOn, releaseChannel } from '../featureFlags.js';
import { NIGHTLY_COLOR } from '../nightlyBrand.js';
import './newImport.css';
import './suiteImport.css';
import { walkthruAppUrl } from '../suite/suiteApps.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { exitMs } from '../utils/motion.js';
import { afterExit } from '../utils/safariFirstFrames.js';
import Expander from '../components/Expander.jsx';
import { docsNavCountPlacement, nextDocsNavOpen, readDocsNavOpen, writeDocsNavOpen } from './homeLibrary.js';
import { accountDisplayName } from './accountName.js';
import { useWaitingLibrary } from '../hooks/useWaitingLibrary.js';
import { NOTHING_WAITING } from '../services/offlineLibrary.js';

const IS_MAC = typeof navigator !== 'undefined'
  && /(Mac|iPhone|iPod|iPad)/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);
export const SEARCH_SHORTCUT_LABEL = IS_MAC ? '⌘K' : 'Ctrl K';

const HUB_BUILD_STAMP = (
  typeof __BUILD_STAMP__ !== 'undefined' && __BUILD_STAMP__
) || 'unknown';
// The same version Help & support prints (package.json via vite). The menu
// used to say a fixed "Survey App version 1.0" while Help said 0.1.48.
const HUB_APP_VERSION = (
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ && __APP_VERSION__ !== 'unknown' && __APP_VERSION__
) || '';

/* Friendly per-tier label used in the bottom-left profile chip. Maps the
   raw plan/tier string from AuthContext to the short capitalised form. The
   default of "Synced · Pro" used to be hardcoded, which displayed "Pro"
   even for free / enterprise / developer users — a release-blocking lie
   about subscription status. (KAL-54 audit, 2026-05-22.) */
const TIER_LABEL = {
  free: 'Free',
  pro: 'Pro',
  enterprise: 'Enterprise',
  developer: 'Developer'
};
const tierLabelFromAuth = (tier) => {
  const key = String(tier || '').toLowerCase();
  return TIER_LABEL[key] || (key ? key[0].toUpperCase() + key.slice(1) : 'Free');
};

/* Context for chrome-level data/callbacks (the profile menu) so the per-tab
   shells don't have to prop-drill them. SurveyHub provides it. */
export const HubChromeContext = createContext({});

/* The hub uses the app-wide SVG registry. Keep the old short hub names at this
   boundary so callers stay small while every shape comes from one source. */
const HUB_ICON_ALIASES = {
  doc: "document",
  "arrow-r": "arrowRight",
};

export const Icon = ({ name, size = 14, color, contentType, style, className }) => (
  <AppIcon
    name={HUB_ICON_ALIASES[name] || name}
    size={size}
    color={color}
    contentType={contentType}
    style={style}
    className={className}
  />
);

/* Round initials badge. Owner 2026-10-07: a person's face is their own soft
   pastel with dark initials (utils/userColors.js), picked from their user id
   so they wear the same colour on every screen and device. Pass `id` (the
   user id); `color` overrides it only where a screen has already resolved
   colours for a group. Never gold (gold = selected), never grey (grey =
   inactive). Weight 600 like the viewer's presence faces. */
/* Under 18px two initials drew at about 6px (the project rows' 14px stacks),
   too small to read: those faces show one letter at a readable size. */
export const Avatar = ({ initials, id = null, color = null, ink = USER_INITIALS_INK, size = 22 }) => {
  const tiny = size < 18;
  const label = tiny && typeof initials === 'string' && !/^\+\d+$/.test(initials) ? initials.slice(0, 1) : initials;
  return (
    <div data-drag-keep-fill data-user-avatar="" style={{ width: size, height: size, borderRadius: '50%', background: color || userColorFill(id ?? initials), color: ink, display: 'grid', placeItems: 'center', fontSize: tiny ? size * 0.6 : size * 0.42, fontWeight: 600, flex: 'none' }}>{label}</div>
  );
};

/* Overlapping row of avatars — used to preview a team compactly.
   UX 2026-09-22: the ring that separates one overlapping avatar from the next.
   It used to be --ink-700 (--surface-2) — the SAME colour as the card the stack
   sits on, so it measured 1.00:1 and was literally invisible: the avatars ran
   into each other with no edge at all. It is --border now (3.60:1 on that card),
   which is the token for a hairline that has to be seen. */
/* Owner 2026-10-07: each face is that person's own pastel (by `ids[i]`, the
   user id; the initials stand in when no id is known) instead of a colour by
   position, so a person keeps one colour here and everywhere else. A "+N"
   entry is the neutral overflow chip, not a person. */
export const AvatarStack = ({ members, ids = [], size = 22 }) => (
  <div style={{ display: 'flex' }}>
    {members.map((m, i) => (
      <div key={i} style={{ marginLeft: i === 0 ? 0 : -6, border: '2px solid var(--border)', borderRadius: '50%' }}>
        {/^\+\d+$/.test(String(m))
          ? <Avatar initials={m} color="var(--surface-3)" ink="var(--text-2)" size={size} />
          : <Avatar initials={m} id={ids[i] ?? null} size={size} />}
      </div>
    ))}
  </div>
);

/* Stylised PDF page placeholder — stands in for a real page render. */
export const PdfThumb = ({ height = 110, marks = [], stamp = '' }) => (
  <div className="pdf-thumb" style={{ height, width: '100%' }}>
    {marks.map((m, i) => (
      m.type === 'swatch'
        ? <div key={i} className="swatch" style={{ left: m.x + '%', top: m.y + '%', width: m.w + '%', height: m.h + '%', background: m.color || 'rgba(216,168,78,0.4)' }}></div>
        : <div key={i} className="mark" style={{ left: m.x + '%', top: m.y + '%', width: m.w + '%', height: m.h + '%', borderColor: m.color || 'var(--gold)' }}></div>
    ))}
    {stamp ? <div className="stamp">{stamp}</div> : null}
  </div>
);

/* The big preview of a file that can't be drawn (its PDF is gone, broken, or
   not on this device with no internet). It says so: a made-up page in its
   place read as the real one. */
export const NoPreview = () => (
  <div className="hub-no-preview">
    <Icon name="doc" size={28} />
    <span>No preview</span>
  </div>
);

/* Search field — visual only at this layer; callers wire value/onChange. */
export const Search = ({ placeholder = 'Search', label, width = 240, value, onChange, dismissActionSelector = '', shortcut = true }) => {
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);
  // The letters show at once; the list behind them follows when it is ready.
  // With 300 files each key waited for every row to draw again (KAL-1053).
  const [typed, setTyped] = useState('');
  const [listBusy, startListUpdate] = useTransition();
  const shown = listBusy ? typed : (value || '');

  // The field shows a ⌘K / Ctrl K hint, so the chord has to work. Skip a
  // field that is hidden (another tab's copy) so only the visible one wins.
  // `shortcut={false}`: a second field on the page, without the chord.
  useEffect(() => {
    if (!shortcut) return undefined;
    const onKeyDown = (event) => {
      if (event.key?.toLowerCase() !== 'k' || event.altKey || event.shiftKey) return;
      if (!(IS_MAC ? event.metaKey : event.ctrlKey)) return;
      const input = inputRef.current;
      // inert: the home under an open document (it keeps its layout).
      if (!input || !input.offsetParent || input.closest('[inert]')) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcut]);

  return (
    <>
      {/* R3 (dismiss rules, owner 2026-09-23): while you type here, the first
          press of a finger elsewhere only ends the typing; a mouse press also
          does its own job (KAL-1053). Other text fields, popover openers and
          the caller's own dismiss actions work at once for a finger too. */}
      <DismissBarrier
        active={focused}
        mode="typing"
        insideRefs={[rootRef]}
        passthroughSelector={searchBoxPasses(dismissActionSelector)}
        onDismiss={() => {
          inputRef.current?.blur();
          setFocused(false);
        }}
      />
      {/* Polish round 5: a tap anywhere on the box (the glyph, the padding, or
          on a phone the 44px pad round it, see hub.css .hub-search) puts the
          caret in the field; only the 22px input itself used to. A placeholder
          that does not fit ends in an ellipsis instead of being cut mid-word. */}
      <div
        ref={rootRef}
        className="hub-search"
        onClick={(event) => { if (event.target !== inputRef.current) inputRef.current?.focus(); }}
        style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--ink-700)', border: '1px solid var(--border-strong)', borderRadius: 6, padding: '5px 9px', width, fontSize: 12, height: 28, boxSizing: 'border-box', cursor: 'text' }}
      >
        <Icon name="search" size={13} color="var(--text-3)" />
        <input
          ref={inputRef}
          value={shown}
          onChange={(e) => {
            const next = e.target.value;
            setTyped(next);
            startListUpdate(() => { onChange?.(next); });
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label={label}
          placeholder={placeholder}
          style={{ background: 'transparent', border: 0, outline: 'none', color: 'var(--bone-100)', font: 'inherit', flex: 1, minWidth: 0, textOverflow: 'ellipsis' }}
        />
        {shortcut ? <span className="kbd">{SEARCH_SHORTCUT_LABEL}</span> : null}
      </div>
    </>
  );
};

/* Shared empty state — icon + headline + one primary action.
   (Design decision 4: every empty tab surface uses this exact shape.)

   UX (KAL-58): `description` is OPTIONAL and is what turns the one-line form
   into a two-tier one. Pass it and `line` is promoted to a real 13px headline
   with the sentence beneath it in muted ink; omit it and the block renders
   exactly as it always has — a single muted line.

   Why two tiers: "No documents yet" states the fact but not the next move. A
   first-time user on a blank pane needs to know what to DO, and a headline plus
   one plain sentence carries that without turning the empty state into a page.
   The block is capped at 320px so the sentence wraps to two lines at most.

   The one-line form is not legacy — the Archive screen deliberately uses it.
   "Nothing in Archive" needs no coaching, and Archive's layout was signed off
   as-is, so it must keep rendering identically. Any change here has to leave
   the no-description path byte-for-byte the same. */
const EMPTY_STATE_CONTENT_TYPE = { doc: 'document', template: 'template' };
export const EmptyState = ({ icon, line, description, actionLabel, actionIcon = 'plus', onAction, actionProps, secondaryLabel, onSecondary }) => (
  <div className="hub-empty-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '40px 16px', textAlign: 'center', letterSpacing: 0 }}>
    <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--ink-600)', border: '1px solid var(--ink-500)', display: 'grid', placeItems: 'center' }}>
      {/* The tile keeps the content-type colour (blue document, purple
          template); the button's glyph below draws in its own ink. */}
      <Icon name={icon} size={20} contentType={EMPTY_STATE_CONTENT_TYPE[icon]} />
    </div>
    {description ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 320 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--bone-100)' }}>{line}</div>
        <div style={{ fontSize: 12, color: 'var(--ink-200)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{description}</div>
      </div>
    ) : (
      <div style={{ fontSize: 13, color: 'var(--ink-200)' }}>{line}</div>
    )}
    {actionLabel ? (
      <button className="btn primary" type="button" onClick={() => onAction && onAction()} {...actionProps}>
        {actionIcon ? <Icon name={actionIcon} size={12} /> : null}{actionLabel}
      </button>
    ) : null}
    {secondaryLabel && (
      <button className="btn ghost" type="button" onClick={() => onSecondary && onSecondary()}>
        {secondaryLabel}
      </button>
    )}
  </div>
);

/* Owner 2026-10-02: one initials rule app-wide (presenceIdentity.js), so the
   account avatar reads the same as your face in the viewer's presence row. */
const initialsOf = (name) => presenceInitials(name || 'You');

const mobileNavModeFromUrl = () => {
  if (typeof window === 'undefined') return 'tabs';
  const explicit = new URLSearchParams(window.location.search).get('mobileNav');
  if (explicit === 'rail' || explicit === 'tabs') return explicit;
  if (/^\/mobile(?:\/|$)/.test(window.location.pathname)) return 'tabs';
  return window.Capacitor?.isNativePlatform?.() ? 'tabs' : 'rail';
};

const isExpoNativeShell = () => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('nativeShell') === 'expo';
};

/* Bottom-left profile control — a button that opens a Settings / Sign Out
   popup (matching the menu the app had before, restyled to the hub palette).
   Reads the user and the two callbacks from HubChromeContext. */
/* `showArchive` is set only on the MOBILE instance (owner call 2026-08-07:
   "in mobile, when the user clicks on their icon in the top right corner,
   that's where they'll be able to see their archives"). Desktop keeps Archive
   pinned at the bottom of the left rail, so putting it in the desktop menu too
   would be the same destination offered twice. */

/* In an open document (owner 2026-12-24, KAL-999: your picture sits at the
   bottom left only, never at the top right) the same menu opens from the
   picture at the left rail's foot (PDFSidebar). `face` draws that picture;
   `people` are the menu's rows for who else is here; `sideways` says the rail
   is a thin column, so the menu opens to its right instead of above it. */
export const ProfileMenu = ({ userName, userMeta, showArchive = false, showShortcuts = false, tab, onNav, face = null, people = null, sideways = false }) => {
  const { user, onSettings, onConnectedServices, onSignOut, onSignIn, openProfileMenu, setOpenProfileMenu } = useContext(HubChromeContext);
  const inDocument = typeof face === 'function';
  // Nightly 'help-menu': "Help & support" in this menu.
  const helpOn = useMemo(() => isFeatureOn('help-menu'), []);
  const [helpOpen, setHelpOpen] = useState(false);
  const tip = useTooltip();
  // Resolve the per-tier badge text. Callers may pass `userMeta` explicitly;
  // otherwise we read from AuthContext so free users no longer see "Pro".
  const auth = useAuth();
  // "Synced" stayed up the whole time a device was offline, the only steady
  // place Home says how its saves are going. The same while the server does
  // not answer.
  const online = useServerReached();
  const saving = useWaitingLibrary(user?.id) !== NOTHING_WAITING;
  const resolvedMeta = userMeta || `${!online ? 'Offline' : saving ? 'Saving...' : 'Up to date'} · ${tierLabelFromAuth(auth?.tier)}`;
  // Whether the menu is open lives in SurveyHub when it provides it: the
  // loading screen and the loaded list are two different shells, so a menu
  // opened while the list was still loading closed the moment it arrived.
  // Each shell has a desktop and a phone menu; only the one opened shows.
  const menuId = inDocument ? 'document' : (showArchive ? 'mobile' : 'desktop');
  const [localOpen, setLocalOpen] = useState(false);
  const shared = typeof setOpenProfileMenu === 'function';
  const open = shared ? openProfileMenu === menuId : localOpen;
  const setOpen = (value) => {
    const next = typeof value === 'function' ? value(open) : value;
    if (shared) setOpenProfileMenu((current) => (next ? menuId : (current === menuId ? null : current)));
    else setLocalOpen(next);
  };
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const signOutRef = useRef(null);
  // The Sign out row and the "Sign out of Survey?" buttons take each other's
  // place, which left a keyboard user's focus nowhere (#2526).
  const hadConfirmRef = useRef(false);
  useEffect(() => {
    const swapped = hadConfirmRef.current !== confirmSignOut;
    hadConfirmRef.current = confirmSignOut;
    if (swapped && open && lastInputWasKeyboard()) signOutRef.current?.focus({ preventScroll: true });
  }, [confirmSignOut, open]);
  const ref = useRef(null);
  const menuRef = useRef(null);
  // Back (Android, or the browser's) closes this menu first (#2261).
  useBackLayer(open, () => { setOpen(false); setConfirmSignOut(false); });
  // KAL-66: keyboard focus goes into the menu as it opens and back to this
  // button when it closes (useMenuFocus; mouse/touch unchanged).
  useMenuFocus(menuRef, open);
  // A document's menu sits on <body> (the rail is under other layers), so it
  // is placed by the picture's own box, and again if the window changes size.
  const [anchor, setAnchor] = useState(null);
  useLayoutEffect(() => {
    if (!open || !inDocument || !ref.current) return undefined;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      setAnchor(sideways
        ? { left: r.right + 18, bottom: Math.max(8, window.innerHeight - r.bottom - 2) }
        : { left: Math.max(8, r.left), bottom: window.innerHeight - r.top + 14 });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, inDocument, sideways]);
  // The menu fades out over --motion-menu-exit (80 ms) when it closes, as
  // ExportMenu's does: the last open copy stays, marked closing, then goes.
  const [presence, setPresence] = useState(open ? 'open' : 'closed');
  if (open && presence !== 'open') setPresence('open');
  else if (!open && presence === 'open') setPresence(exitMs('menu') > 0 ? 'closing' : 'closed');
  useEffect(() => {
    if (presence !== 'closing') return undefined;
    return afterExit(() => setPresence('closed'), exitMs('menu'));
  }, [presence]);
  const closing = !open && presence === 'closing';
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      // Tab out of the menu closes it and goes on from the button, as the
      // Share menu does; Tab in the page behind it is left alone.
      if (event.key === 'Tab' && menuRef.current?.contains(document.activeElement)) {
        setOpen(false);
        setConfirmSignOut(false);
        ref.current?.querySelector('button[aria-haspopup], button[aria-expanded]')?.focus();
        return;
      }
      if (event.key !== 'Escape') return;
      setOpen(false);
      setConfirmSignOut(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // 2026-10-07 (phone loading): until the saved sign-in has been read, neither
  // the account button nor "Sign in" is known to be right. A signed-in phone
  // flashed "Sign in" here on every start; the corner now stays empty for that
  // moment and fills with the right one.
  if (!user && auth?.loading) {
    return <div className="who who-guest" aria-hidden="true" />;
  }

  // KAL-1001: with no account the same face and menu show, as in Walkthru and
  // Plot: "Guest", everything that works without an account, then Sign in.
  const guest = !user;
  // KAL-907 round 5 (S2): never the email as the name (accountName.js).
  const name = guest ? 'Guest' : accountDisplayName(user, userName);
  const email = user?.email || '';
  const initials = initialsOf(name);
  const menuLayer = (
        <>
          {/* R1 (dismiss rules, owner 2026-09-23): one press outside closes this
              menu and still does its own job. An invisible cover over the
              window used to eat that press (KAL-1065). */}
          <DismissBarrier
            active={open}
            insideRefs={[ref, menuRef]}
            onDismiss={() => {
              setOpen(false);
              setConfirmSignOut(false);
            }}
          />
          <div ref={closing ? undefined : menuRef} {...(closing ? { 'data-motion-state': 'closing', 'data-motion-kind': 'menu', 'aria-hidden': 'true', inert: true } : {})} className="profile-menu-popup" role="menu" aria-label="Account menu" data-side="top" style={{ position: 'absolute', ...(inDocument ? { position: 'fixed', left: anchor?.left ?? 0, bottom: anchor?.bottom ?? 0, visibility: anchor ? 'visible' : 'hidden' } : { bottom: 'calc(100% + 6px)', left: 0 }), width: 270, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-popover)', overflow: 'hidden', zIndex: 50 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 12 }}>
              <Avatar initials={initials} id={user?.id || email || name} size={34} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
                {email || guest ? <div style={{ fontSize: 11, color: 'var(--ink-200)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{email || 'Not signed in'}</div> : null}
              </div>
            </div>
            <div style={{ height: 1, background: 'var(--border)' }} />
            {people ? (
              <>
                {typeof people === 'function' ? people(() => setOpen(false)) : people}
                <div style={{ height: 1, background: 'var(--border)' }} />
              </>
            ) : null}
            <div className="profile-menu-actions" style={{ padding: 4, position: 'relative' }}>
              <MenuGlide />
              {showArchive && (
                <button
                  type="button"
                  role="menuitem"
                  className={`hub-menu__item${tab === 'archive' ? ' active' : ''}`}
                  style={tab === 'archive' ? { color: 'var(--text-1)', fontWeight: 600 } : undefined}
                  onClick={() => { setOpen(false); setConfirmSignOut(false); onNav && onNav('archive'); }}
                >
                  <Icon name="clock" size={14} color={tab === 'archive' ? 'var(--gold)' : 'var(--ink-200)'} />Archive
                </button>
              )}
              <button type="button" role="menuitem" className="hub-menu__item" onClick={() => { setOpen(false); setConfirmSignOut(false); onSettings && onSettings(); }}>
                <Icon name="settings" size={14} color="var(--ink-200)" />Settings / Account
              </button>
              {onConnectedServices && (
                <button type="button" role="menuitem" className="hub-menu__item" onClick={() => { setOpen(false); setConfirmSignOut(false); onConnectedServices(); }}>
                  <Icon name="plug" size={14} color="var(--ink-200)" />Connected services
                </button>
              )}
              {offersDesktopApp() && (
                <button type="button" role="menuitem" className="hub-menu__item" onClick={() => { setOpen(false); setConfirmSignOut(false); window.open('/desktop-app.html', '_blank', 'noopener'); }}>
                  <Icon name="monitorDown" size={14} color="var(--ink-200)" />Get the desktop app
                </button>
              )}
              {/* KAL-444: Home's visible way into the shortcuts sheet (the
                  viewer's is the keyboard button on its left rail). Desktop
                  only — the phone instance has no keyboard to describe. */}
              {showShortcuts && (
                <button type="button" role="menuitem" className="hub-menu__item" onClick={() => { setOpen(false); setConfirmSignOut(false); openKeyboardShortcuts(); }}>
                  <Icon name="keyboard" size={14} color="var(--ink-200)" />Keyboard shortcuts
                </button>
              )}
              {helpOn && (
                <button type="button" role="menuitem" className="hub-menu__item" data-help-menu-item onClick={() => { setOpen(false); setConfirmSignOut(false); setHelpOpen(true); }}>
                  <Icon name="infoCircle" size={14} color="var(--ink-200)" />Help &amp; support
                </button>
              )}
              {guest ? (
                <button type="button" role="menuitem" className="hub-menu__item" onClick={() => { setOpen(false); onSignIn && onSignIn(); }}>
                  <Icon name="login" size={14} color="var(--ink-200)" />Sign in
                </button>
              ) : confirmSignOut ? (
                <div className="profile-signout-confirm" role="group" aria-label="Sign out of Survey?">
                  <div className="profile-signout-copy">Sign out of Survey?</div>
                  <div className="profile-signout-buttons">
                    <button type="button" onClick={() => setConfirmSignOut(false)}>Cancel</button>
                    <button ref={signOutRef} type="button" className="danger" onClick={() => { setOpen(false); onSignOut && onSignOut(); }}>Sign out</button>
                  </div>
                </div>
              ) : (
                <button ref={signOutRef} type="button" role="menuitem" className="hub-menu__item is-danger profile-menu-signout" onClick={() => setConfirmSignOut(true)}>
                  <Icon name="signout" size={14} color="var(--danger)" />Sign out
                </button>
              )}
            </div>
            <div className="profile-menu-build-footer">
              <span>{HUB_APP_VERSION ? `Survey ${HUB_APP_VERSION}` : 'Survey'}</span>
              <span>Build {HUB_BUILD_STAMP}</span>
            </div>
          </div>
        </>
  );
  return (
    <div className="who" ref={ref} style={{ position: 'relative' }}>
      {inDocument ? face({
        open,
        toggle: () => {
          if (open) setConfirmSignOut(false);
          setOpen(!open);
        },
      }) : (
      <button
        type="button"
        aria-label="Open account menu"
        aria-expanded={open}
        onClick={() => {
          if (open) setConfirmSignOut(false);
          setOpen(!open);
        }}
        // KAL-65: the shared chip, to the right like every left-rail control.
        {...tip(email || name, 'right')}
        style={{ display: 'flex', alignItems: 'center', gap: 7, width: '100%', background: open ? 'var(--ink-600)' : 'transparent', border: 0, borderRadius: 6, padding: '4px 6px', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit', textAlign: 'left' }}
      >
        <Avatar initials={initials} id={user?.id || email || name} size={24} />
        <div style={{ minWidth: 0 }}>
          <div className="name">{name}</div>
          <div className="who-meta">{guest ? 'On this device' : resolvedMeta}</div>
        </div>
      </button>
      )}
      {(open || closing) && (inDocument && typeof document !== 'undefined'
        // From a document's rail the menu goes to <body>, over the page and
        // its panels. It keeps .survey-hub for its colours and rows.
        ? createPortal(
          <div className="survey-hub doc-account-menu doc-account-menu--layer">
            {menuLayer}
          </div>,
          document.body,
        )
        : menuLayer)}
      {helpOn && (
        <HelpSupportDialog open={helpOpen} onClose={() => setHelpOpen(false)} onShortcuts={showShortcuts ? openKeyboardShortcuts : null} />
      )}
    </div>
  );
};

/* Phone section switcher (owner 2026-09-23, replacing the header's menu
   button and its floating "Navigate" card). UX: the page TITLE is the switcher.
   "Documents" plus a small chevron is one button; tapping it drops a quiet menu
   straight out of the title, listing only the OTHER sections — the current one
   is already the word you tapped, so repeating it (or badging it gold) is noise.
   Why: the owner found a separate hamburger plus a card of coloured icons too
   busy; tying the menu to the title reads as one integrated control. Reference:
   the title-as-menu pattern of iOS Files / Notes folder pickers and Linear's
   workspace title. Rows use the app's dropdown skin (the phone styled-select
   menu: surface-2, 1px border, 9px radius, the same soft shadow), with grey
   outline icons so nothing in the menu competes with the page.
   Rendered in `?mobileNav=rail` only (the phone web default); the tabs mode
   keeps its bottom bar, and desktop hides this and shows the plain title. */
// Home swaps its loading frame (HubLoading) for the real page when the list
// arrives, and that remounts this nav. A menu opened on the loading frame
// stays open across that swap instead of shutting under the finger. The new
// nav renders while the old one is still mounted, so it takes the old one's
// state only then (a nav that left earlier hands nothing on).
const railNav = { open: false, tab: null, mounted: 0 };

const MobileRailNav = ({ mode, title, tab, navItems, onNav }) => {
  const [open, setOpen] = useState(() => railNav.mounted > 0 && railNav.open && railNav.tab === tab);
  useEffect(() => {
    railNav.mounted += 1;
    return () => { railNav.mounted -= 1; };
  }, []);
  useEffect(() => {
    railNav.open = open;
    railNav.tab = tab;
  }, [open, tab]);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const itemRefs = useRef([]);
  const menuId = `hub-section-menu-${tab}`;
  const options = (navItems || []).filter(([key]) => key !== tab);
  itemRefs.current.length = options.length;

  const focusItem = (index) => {
    const items = itemRefs.current.filter(Boolean);
    if (!items.length) return;
    items[(index + items.length) % items.length].focus();
  };

  // Focus moves into the menu when it opens, so arrow keys work at once.
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => focusItem(0));
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (mode !== 'rail') return null;

  const choose = (key, disabled) => {
    if (disabled) return;
    setOpen(false);
    onNav && onNav(key);
  };

  const onButtonKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKeyDown = (event) => {
    const items = itemRefs.current.filter(Boolean);
    const current = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(current + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(current - 1); }
    else if (event.key === 'Home') { event.preventDefault(); focusItem(0); }
    else if (event.key === 'End') { event.preventDefault(); focusItem(items.length - 1); }
    else if (event.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`mobile-rail-nav${open ? ' is-open' : ''}`} ref={rootRef}>
      <DismissBarrier active={open} insideRefs={[rootRef]} dismissOnEscape={false} onDismiss={() => setOpen(false)} />
      <h1 className="title">
        <button
          ref={buttonRef}
          type="button"
          className="hub-title-switch"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={onButtonKeyDown}
        >
          {/* Owner 2026-09-23: the menu glyph sits LEFT of the title, not a
              thin chevron after it; the glyph and the word are one button. */}
          <Icon name="menu" size={20} color="currentColor" className="hub-title-switch__menu" />
          <span className="hub-title-switch__label">{title}</span>
        </button>
      </h1>
      <div
        id={menuId}
        className="hub-section-menu"
        role="menu"
        aria-label="Go to"
        onKeyDown={onMenuKeyDown}
      >
        {options.map(([key, icon, label, disabled], index) => (
          <button
            key={key}
            ref={(node) => { itemRefs.current[index] = node; }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={disabled || undefined}
            onClick={() => choose(key, disabled)}
          >
            <Icon name={icon} size={14} color="var(--text-3)" />
            <span>{label}</span>
            {disabled ? <Icon name="lock" size={11} color="var(--text-3)" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
};

/* Projects as drop targets in the left rail, shown only while documents are
   being dragged from the Documents list (shell audit 2026-10-13: Drawboard
   moves rows by dropping them on a folder in its side bar). The list opens
   under "Projects" when the drag starts and closes when it ends, so the rail
   looks as it always does the rest of the time. */
const ProjectDropList = ({ projects = [], onDrop }) => {
  const [hoverId, setHoverId] = useState(null);
  const over = (event, project) => {
    if (!isDocumentDrag(event.dataTransfer)) return;
    event.preventDefault();
    try { event.dataTransfer.dropEffect = 'move'; } catch { /* read-only */ }
    if (hoverId !== project.id) setHoverId(project.id);
  };
  return (
    <div className="hub-project-drop-list" role="list" aria-label="Move to project">
      {projects.length === 0 ? (
        <div className="hub-project-drop-list__empty">No projects yet</div>
      ) : projects.map((project) => (
        <div
          key={project.id}
          role="listitem"
          data-project-drop-id={project.id}
          className={`hub-project-drop-list__item${hoverId === project.id ? ' is-over' : ''}`}
          onDragEnter={(event) => over(event, project)}
          onDragOver={(event) => over(event, project)}
          onDragLeave={(event) => {
            if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
            setHoverId((id) => (id === project.id ? null : id));
          }}
          onDrop={(event) => {
            if (!isDocumentDrag(event.dataTransfer)) return;
            event.preventDefault();
            setHoverId(null);
            onDrop?.(readDocumentDragIds(event.dataTransfer), project);
          }}
        >
          <Icon name="folder" size={13} color="currentColor" />
          <span className="hub-project-drop-list__name">{project.name || 'Untitled project'}</span>
        </div>
      ))}
    </div>
  );
};

/* Sidebar + header frame. SurveyHub swaps complete tab shells atomically, so
   this component owns the shared viewport and chrome contract for each tab. */
// dropProps (optional): drag-and-drop handlers for PDFs dragged in from the
// computer (useFileDropZone). They go on the whole home screen, so a file let
// go over the side bar still lands where the overlay says.
// projectDrop (optional): { projects, onDrop(ids, project) } while documents
// are dragged; the rail then lists the projects as drop targets.
// documentsNav (optional): a node shown under Documents in the side bar (the
// Home views and Tags list, Nightly flags home-shared-views / home-tags).
// It folds under the Documents row (KAL-907 round 3): a chevron at the row's
// right end opens and shuts it, folded by default and remembered per device
// (kalvoe.home.docsNavOpen). documentsCount is the All files count, shown on
// the Documents row while folded (null while it loads: a grey digit);
// documentsNavActive (a shared view or a label is picked) opens the fold by
// itself so the picked row is never hidden.
// Read once at load, like every feature flag (a /flags change shows on reload).
const SUITE_LIBRARY_ON = (() => { try { return isFeatureOn('suite'); } catch { return false; } })();

/* The Documents fold's open state: the remembered choice, opened by itself
   when something under it becomes picked (not remembered), and the chevron's
   toggle, which is remembered. Worked out during render, so the frame that
   picks a label already draws the fold open. */
function useDocsNavOpen(active) {
  const [open, setOpen] = useState(() => readDocsNavOpen(globalThis.localStorage));
  const [wasActive, setWasActive] = useState(false);
  if (Boolean(active) !== wasActive) {
    setWasActive(Boolean(active));
    const next = nextDocsNavOpen({ open, wasActive, active: Boolean(active) });
    if (next !== open) setOpen(next);
  }
  const toggle = () => {
    const next = !open;
    setOpen(next);
    writeDocsNavOpen(globalThis.localStorage, next);
  };
  return [open, toggle];
}

/* The All files count on the Documents row (and on All files): a grey
   digit-size bar while it loads (#2399), never a 0 that changes. */
const NavCount = ({ value }) => (value == null
  ? <span className="nav-count is-pending" aria-hidden="true" data-count-pending="" />
  : <span className="nav-count">{value}</span>);

export const HubShell = ({ tab, onNav, title, mobileTitle = null, subtitle, actions, children, userName = 'You', userMeta = undefined, templatesLocked = false, mobileSwipeSurfaceRef = undefined, dropProps = undefined, projectDrop = null, documentsNav: ownDocumentsNav = undefined, documentsCount: ownDocumentsCount = undefined, documentsNavActive: ownDocumentsNavActive = false }) => {
  const tip = useTooltip();
  const expoNativeShell = isExpoNativeShell();
  /* KAL-907 round 5 (audit S1): a page that draws no Documents fold of its
     own (Projects, Templates, Archive, Library) takes the hub's copy
     (SurveyHub, DocumentsRailNav.jsx), so the Documents row keeps its count
     and chevron on every Home page. null from a page means "no fold". */
  const { documentsRail = null } = useContext(HubChromeContext);
  const borrowed = ownDocumentsNav === undefined;
  const documentsNav = borrowed ? (documentsRail?.nav ?? null) : ownDocumentsNav;
  const documentsCount = borrowed ? (documentsRail ? documentsRail.count : undefined) : ownDocumentsCount;
  const documentsNavActive = borrowed ? false : ownDocumentsNavActive;
  const [docsNavOpen, toggleDocsNav] = useDocsNavOpen(documentsNavActive);
  const docsNavId = 'hub-documents-nav';

  // These classes define the mobile viewport itself. A passive effect can run
  // after the browser paints, exposing one unframed page between tab shells.
  // Layout effects hand the classes from the old shell to the new one before
  // paint, so navigation has no white/blank frame.
  useLayoutEffect(() => {
    const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
    const pageClass = expoNativeShell ? 'survey-hub-native-frame' : 'survey-hub-mobile-scroll-page';
    const rootClass = expoNativeShell ? 'survey-hub-native-root' : 'survey-hub-mobile-scroll-root';
    document.documentElement.classList.add(pageClass);
    document.body.classList.add(pageClass);
    root?.classList.add(rootClass);
    return () => {
      document.documentElement.classList.remove(pageClass);
      document.body.classList.remove(pageClass);
      root?.classList.remove(rootClass);
    };
  }, [expoNativeShell]);

  // The three places you work. Archive is deliberately NOT one of them.
  const primaryNavItems = [
    ['documents', 'doc', 'Documents', false],
    ['projects', 'folder', 'Projects', false],
    ['templates', 'template', 'Templates', templatesLocked],
    // Kal Voe suite (KAL-585, Nightly flag 'suite'): My library / Company library.
    ...(SUITE_LIBRARY_ON ? [['library', 'library', 'Library', false]] : []),
  ];
  // KAL-280 — Archive is a recovery destination, not somewhere you work, so it
  // must never compete with the three main tabs for attention. It renders in its
  // own bottom group that is pushed down the rail so it sits directly above the
  // profile chip. (Listing it last inside `.nav` was NOT enough: `.who` carries
  // margin-top:auto, so the empty space opened up *below* Archive and it stayed
  // glued to the main tabs at the top.)
  const archiveNavItem = ['archive', 'clock', 'Archive', false];
  /* Mobile navigation carries the three primary tabs ONLY. Archive lives behind
     the top-right profile avatar there (owner call 2026-08-07) — the same
     "recovery destination, not somewhere you work" reasoning as the desktop
     rail, applied to a bar that has far less room to spend. This list feeds
     both mobile navigation modes (`?mobileNav=tabs` bottom bar and
     `?mobileNav=rail` drawer), so Archive leaves both at once. */
  const navItems = primaryNavItems;
  const mobileNavMode = mobileNavModeFromUrl();
  const navBtn = (key, icon, label, disabled = false, trailing = null) => (
    <button
      key={key}
      className={tab === key ? 'active' : ''}
      aria-current={tab === key ? 'page' : undefined}
      disabled={disabled}
      onClick={() => !disabled && onNav && onNav(key)}
      {...(disabled ? tip('Templates is a Pro feature', 'right') : {})}
    >
      {/* UX 2026-09-16: currentColor, so all three tabs read as one icon set and
          the selected tab's own icon changes with it. Documents and Templates
          were picking up their content-type brand colours (blue and purple) by
          default, which meant two of the three tabs ignored the selected state
          entirely while Projects followed it. The brand colours still drive the
          document and template rows themselves; a tab strip is not a row. */}
      <span className="ico"><Icon name={icon} size={14} color="currentColor" /></span>
      {label}
      {disabled ? <span style={{ marginLeft: 'auto' }}><Icon name="lock" size={11} color="var(--ink-200)" /></span> : null}
      {trailing}
    </button>
  );
  /* Documents with its fold: the row (its count while folded), the chevron
     over the row's right end (a sibling, as a button cannot hold a button),
     then the fold, which glides open and shut with the shared Expander. The
     wrapper is always there, so aria-controls always names something. */
  const documentsRow = (key, icon, label, disabled) => {
    const countHere = docsNavCountPlacement(docsNavOpen) === 'documents' && documentsCount !== undefined;
    return [
      <div key={key} className="nav-docs-row" data-docs-nav-row="">
        {navBtn(key, icon, label, disabled, countHere ? <NavCount value={documentsCount} /> : null)}
        <button
          type="button"
          className="nav-fold-toggle"
          data-docs-nav-toggle=""
          aria-expanded={docsNavOpen}
          aria-controls={docsNavId}
          aria-label={docsNavOpen ? 'Hide document filters' : 'Show document filters'}
          onClick={toggleDocsNav}
        >
          <Icon name={docsNavOpen ? 'chevronDown' : 'chevronRight'} size={12} color="currentColor" />
        </button>
      </div>,
      <div key="documents-nav" id={docsNavId} className="nav-docs-fold" data-docs-nav-fold="">
        <Expander open={docsNavOpen}>{documentsNav}</Expander>
      </div>,
    ];
  };
  return (
    // The hub-tab-* class lets mobile CSS size the fixed header per tab
    // (Documents carries an extra select/bulk row; the others don't).
    <div className={`survey-hub hub-tab-${tab} ${mobileNavMode === 'rail' ? 'hub-mobile-nav-rail' : ''} ${expoNativeShell ? 'hub-native-shell-expo' : ''}`} {...dropProps}>
      <div className="shell">
        <aside className="side">
          {releaseChannel() === 'nightly'
            ? <div className="brand"><span className="brand-dot" style={{ background: NIGHTLY_COLOR }}></span>Survey Nightly</div>
            : <div className="brand"><span className="brand-dot"></span>Survey</div>}
          <nav className="nav">
            {primaryNavItems.map(([key, icon, label, disabled]) => (
              key === 'projects' && projectDrop
                ? [navBtn(key, icon, label, disabled), <ProjectDropList key="project-drop" projects={projectDrop.projects} onDrop={projectDrop.onDrop} />]
                : key === 'documents' && documentsNav
                  ? documentsRow(key, icon, label, disabled)
                  : navBtn(key, icon, label, disabled)
            ))}
          </nav>
          <nav className="nav nav-bottom">
            {navBtn(...archiveNavItem)}
          </nav>
          <ProfileMenu userName={userName} userMeta={userMeta} showShortcuts />
        </aside>
        <main ref={mobileSwipeSurfaceRef} className="main paper">
          <div className="header" data-select-reveal-host="">
            <div className="header-title-block">
              <MobileRailNav mode={mobileNavMode} title={mobileTitle || title} tab={tab} navItems={navItems} onNav={onNav} />
              <h1 className="title">
                {mobileTitle ? (
                  <>
                    <span className="hub-title-desktop">{title}</span>
                    <span className="hub-title-mobile">{mobileTitle}</span>
                  </>
                ) : title}
              </h1>
              {/* A plain-text subtitle gets its own element: on phones the
                  subtitle row dissolves into the header row (display: contents),
                  and bare text there has no order, so it landed before the title. */}
              {subtitle ? <div className="crumb header-subtitle" style={{ marginTop: 6 }}>{typeof subtitle === 'string' ? <span>{subtitle}</span> : subtitle}</div> : null}
            </div>
            <div className="mobile-profile">
              <ProfileMenu userName={userName} userMeta={userMeta} showArchive tab={tab} onNav={onNav} />
            </div>
            <div className="actions" data-select-reveal="">{actions}</div>
          </div>
          {children}
        </main>
        <nav className="mobile-home-tabs" aria-label="Home sections">
          {navItems.map(([key, icon, label, disabled]) => navBtn(key, icon, label, disabled))}
        </nav>
      </div>
    </div>
  );
};
