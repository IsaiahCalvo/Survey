/**
 * New / Import, the small window (KAL-1067). Owner, 2026-12-30: "It should be
 * easy to create a new document from a blank piece of paper, from the preset
 * sizes... If and only if their account has a connection to Walkthru or Plot,
 * then they get offered to import from there."
 *
 * The papers one press makes, the size and turn picked last, and what is known
 * of the account's work in the other apps. Survey holds the one copy; Walkthru
 * and Plot carry this file byte for byte, so it imports nothing. Pure, for
 * tests: storage is handed in.
 */

/** One press makes and opens one. `paper` is blankPdf's own id. */
export const QUICK_PAPERS = Object.freeze([
  Object.freeze({ id: 'blank', label: 'Blank', name: 'Blank document', paper: 'blank', pages: 1 }),
  Object.freeze({ id: 'notebook', label: 'Notebook', name: 'Notebook paper', paper: 'notebook', pages: 10 }),
  Object.freeze({ id: 'grid', label: 'Grid', name: 'Grid paper', paper: 'grid', pages: 1 }),
  Object.freeze({ id: 'dots', label: 'Dots', name: 'Dot paper', paper: 'dots', pages: 1 }),
]);

/** The square every small sheet sits in, so turning the page moves nothing. */
export const SHEET_ROOM = 44;

/** A page box drawn as large as fits the room, in whole px. */
export function sheetSize(box, room = SHEET_ROOM) {
  const scale = room / Math.max(box.width, box.height);
  return { width: Math.round(box.width * scale), height: Math.round(box.height * scale) };
}

/**
 * The marks on a small sheet, as SVG paths by tone. Drawn for this size, not
 * shrunk from the page: real quarter inch lines are 1px apart here and read as
 * a grey block.
 */
export function sheetPaths(id, { width, height }) {
  const paths = {};
  const add = (tone, d) => { paths[tone] = (paths[tone] || '') + d; };
  if (id === 'notebook' || id === 'lined') {
    for (let y = 9.5; y < height - 2; y += 4) add('rule', `M0 ${y}H${width}`);
    if (id === 'notebook') add('margin', `M7.5 0V${height}`);
  } else if (id === 'grid') {
    for (let x = 5.5; x < width - 1; x += 5) add('rule', `M${x} 0V${height}`);
    for (let y = 5.5; y < height - 1; y += 5) add('rule', `M0 ${y}H${width}`);
  } else if (id === 'dots') {
    for (let x = 5; x < width - 2; x += 5) for (let y = 5; y < height - 2; y += 5) add('dot', `M${x} ${y}h0`);
  }
  return paths;
}

const PAPER_KEY = 'kalvoe.new-paper';

function read(storage, key) {
  try {
    const value = JSON.parse(storage?.getItem(key) || 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function keep(storage, key, value) {
  try { storage?.setItem(key, JSON.stringify(value)); } catch { /* Full or blocked: it only starts afresh next time. */ }
}

/** The size and turn picked last on this device, else the ones given. */
export function lastPaper(storage, sizeIds, fallbackSize) {
  const last = read(storage, PAPER_KEY);
  return {
    sizeId: sizeIds.includes(last?.sizeId) ? last.sizeId : fallbackSize,
    orientation: last?.orientation === 'landscape' ? 'landscape' : 'portrait',
  };
}

export function keepPaper(storage, { sizeId, orientation }) {
  keep(storage, PAPER_KEY, { sizeId, orientation });
}

/**
 * The word beside a drive's row, the same in every app for the same state: what
 * a press does first. A drive already connected says nothing, and so does one
 * the server has not answered for yet (`connected` is null).
 */
export function driveWord({ signedIn, connected }) {
  if (connected) return null;
  if (!signedIn) return 'Sign in';
  return connected === false ? 'Connect' : null;
}

/**
 * An app is offered under Import only when this account has work there that
 * this app can bring in: one walk, one Plot job in a Project, one Survey
 * document. The answer is kept on the device by account, so the rows stand in
 * the window's first frame, and the server is asked again only now and then.
 */
const workKey = (userId) => `kalvoe.other-app-work.${userId}`;
const NONE_FRESH_MS = 5 * 60 * 1000;
const SOME_FRESH_MS = 24 * 60 * 60 * 1000;

/** `{ apps: { Plot: true }, at }`, or null when this device never asked. */
export function knownWork(storage, userId) {
  const known = userId ? read(storage, workKey(userId)) : null;
  return known?.apps && Number.isFinite(known.at) ? known : null;
}

export function keepWork(storage, userId, apps, now = Date.now()) {
  const known = { apps, at: now };
  if (userId) keep(storage, workKey(userId), known);
  return known;
}

/** Whether to ask again: soon while an app has nothing, once a day when all have work. */
export function workIsStale(known, names, now = Date.now()) {
  if (!known || now < known.at) return true;
  return now - known.at > (names.every((name) => known.apps[name]) ? SOME_FRESH_MS : NONE_FRESH_MS);
}
