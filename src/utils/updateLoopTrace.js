// KAL-954: name what keeps updating when React gives up on a render loop.
//
// React error #185 ("Maximum update depth exceeded") is thrown by whichever
// setState happens to be the 51st in a row, so the crash's own stack and
// component stack name a bystander (testers' reports pointed at a menu
// button, the toolbar planner and the viewer's chrome publish, all in one
// pass). What names the loop is which components keep asking for updates
// while the run lasts. This watches React's commits through the DevTools
// hook and, once a run of back-to-back commits gets long, notes on every
// commit which components hold waiting updates and whether they asked for
// them during the commit (Sync: a layout effect, a ref, flushSync) or only
// wait (Default). The crash log adds that note to a #185 report (crashLog.js).
// KAL-954, Dec 20: the first note read the alternate fiber's lanes too, which
// are left over from before its last render, so it could name work already
// done; only the committed fiber's lanes count now.
//
// On in Survey Nightly and for test robots only (boot: updateLoopTraceBoot.js).
// Cost while nothing loops: one call and one microtask per commit.

// React 19 lane bits: SyncLane (2) | InputContinuousLane (8) | DefaultLane (32).
// React counts a commit as "nested" when one of these is still pending after
// it (and, for a sync commit, after its passive effects ran).
export const PENDING_LANES = 42;
const SYNC_LANES = 10;
// From this many commits in a row, every commit notes which components hold
// waiting updates (React throws past 50).
export const SAMPLE_AT = 20;
const MAX_FIBERS = 60000;
const KEEP_MS = 15000;
const MAX_TEXT = 520;

const state = {
  streak: 0, tally: new Map(), sample: null, sampleAt: 0, open: null, lastRoot: null, installed: false,
  now: () => Date.now(),
};

function nameOf(fiber) {
  const type = fiber?.type;
  if (typeof type === 'string') return type;
  if (typeof type === 'function') return type.displayName || type.name || 'anonymous';
  if (type && typeof type === 'object') {
    return type.displayName || type.render?.displayName || type.render?.name
      || type.type?.displayName || type.type?.name || null;
  }
  return null;
}

/**
 * The components (with their two nearest named parents) that hold waiting
 * Sync / Continuous / Default updates in the committed tree, most first.
 * Only the committed fiber's own lanes count: its alternate keeps the lanes
 * it had before its last render, so reading it names work already done.
 * `sync` counts the Sync / Continuous ones: an update asked for during the
 * commit (a layout effect, a ref, flushSync) is what keeps a loop going;
 * Default work only waits behind it.
 * @returns {Array<[string, { n: number, sync: number }]>}
 */
export function pendingOwners(root, { maxFibers = MAX_FIBERS } = {}) {
  const counts = new Map();
  const stack = root?.current ? [root.current] : [];
  let seen = 0;
  while (stack.length && seen < maxFibers) {
    const fiber = stack.pop();
    seen += 1;
    const lanes = fiber.lanes | 0;
    if (lanes & PENDING_LANES) {
      const path = [];
      for (let f = fiber; f && path.length < 3; f = f.return) {
        const name = nameOf(f);
        if (name) path.push(name);
      }
      const key = path.join(' < ') || 'unnamed';
      const entry = counts.get(key) || { n: 0, sync: 0 };
      entry.n += 1;
      if (lanes & SYNC_LANES) entry.sync += 1;
      counts.set(key, entry);
    }
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return [...counts.entries()].sort((a, b) => (b[1].sync - a[1].sync) || (b[1].n - a[1].n));
}

/** One commit's outcome for the run of back-to-back nested commits. */
export function noteCommitOutcome(root) {
  if (root) state.lastRoot = root;
  if (root && (root.pendingLanes & PENDING_LANES)) {
    state.streak += 1;
    if (state.streak >= SAMPLE_AT) {
      try {
        // Across the run: how many of its commits each component held work
        // in, and how many of those were updates asked for in the commit.
        for (const [key, { n, sync }] of pendingOwners(root)) {
          const entry = state.tally.get(key) || { commits: 0, sync: 0, n: 0 };
          entry.commits += 1;
          if (sync) entry.sync += 1;
          entry.n = Math.max(entry.n, n);
          state.tally.set(key, entry);
        }
        state.sample = { streak: state.streak, tally: new Map(state.tally) };
        state.sampleAt = state.now();
      } catch { /* never break React's commit */ }
    }
  } else {
    state.streak = 0;
    state.tally = new Map();
  }
}

function describe(streak, owners) {
  const lead = streak > 0 ? `${streak} commits in a row` : 'at the crash';
  const text = `${lead}; waiting updates in: `
    + (owners.length ? owners.join('; ') : 'none found');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

const ownerText = (key, { commits, sync, n }) => (
  `${key}${n > 1 ? ` x${n}` : ''} (${sync ? `asked in ${sync} of ${commits}` : `waiting ${commits}`})`
);

/**
 * Plain text for a #185 report: what held work across the run's last
 * commits, the components that asked for updates during the commits first
 * (they drive the loop); or, when this watcher's count fell short of
 * React's, the components with updates waiting right now. Null when React
 * was never seen.
 */
export function readUpdateLoopTrace() {
  const sample = state.sample;
  if (sample && state.now() - state.sampleAt <= KEEP_MS) {
    const owners = [...sample.tally.entries()]
      .sort((a, b) => (b[1].sync - a[1].sync) || (b[1].commits - a[1].commits))
      .slice(0, 6)
      .map(([key, entry]) => ownerText(key, entry));
    return describe(sample.streak, owners);
  }
  if (!state.lastRoot) return null;
  try {
    const owners = pendingOwners(state.lastRoot).slice(0, 6)
      .map(([key, { n, sync }]) => ownerText(key, { commits: 1, sync: sync ? 1 : 0, n }));
    return describe(state.streak, owners);
  } catch {
    return null;
  }
}

/**
 * Watch React's commits. Must run before react-dom loads, which reads the
 * hook once. Wraps React DevTools' own hook when the extension put one there.
 */
export function installUpdateLoopTrace({ win = typeof window !== 'undefined' ? window : null } = {}) {
  if (!win || state.installed) return false;
  state.installed = true;
  const decideOpen = () => {
    const open = state.open;
    state.open = null;
    if (open) noteCommitOutcome(open);
  };
  const onCommit = (root) => {
    // A commit nested inside the last one's sync effects settles that one.
    decideOpen();
    state.open = root;
    // A sync commit runs its passive effects before React counts it (that
    // ends with onPostCommitFiberRoot, in the same task); any other commit is
    // counted as it stands.
    queueMicrotask(() => { if (state.open === root) decideOpen(); });
  };
  const onPostCommit = (root) => { if (state.open === root) decideOpen(); };

  const existing = win.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (existing && typeof existing === 'object') {
    const commit = existing.onCommitFiberRoot;
    const post = existing.onPostCommitFiberRoot;
    existing.onCommitFiberRoot = function onCommitFiberRoot(id, root, ...rest) {
      try { onCommit(root); } catch { /* ignore */ }
      return typeof commit === 'function' ? commit.call(this, id, root, ...rest) : undefined;
    };
    existing.onPostCommitFiberRoot = function onPostCommitFiberRoot(id, root, ...rest) {
      try { onPostCommit(root); } catch { /* ignore */ }
      return typeof post === 'function' ? post.call(this, id, root, ...rest) : undefined;
    };
    return true;
  }
  let nextId = 0;
  win.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers: new Map(),
    inject() { nextId += 1; return nextId; },
    checkDCE() {},
    onCommitFiberUnmount() {},
    onCommitFiberRoot(_id, root) { try { onCommit(root); } catch { /* ignore */ } },
    onPostCommitFiberRoot(_id, root) { try { onPostCommit(root); } catch { /* ignore */ } },
  };
  return true;
}

export function __resetUpdateLoopTraceForTests({ now } = {}) {
  state.streak = 0;
  state.tally = new Map();
  state.sample = null;
  state.sampleAt = 0;
  state.open = null;
  state.lastRoot = null;
  state.installed = false;
  state.now = now || (() => Date.now());
}
