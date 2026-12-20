// KAL-954: name what keeps updating when React gives up on a render loop.
//
// React error #185 ("Maximum update depth exceeded") is thrown by whichever
// setState happens to be the 51st in a row, so the crash's own stack and
// component stack name a bystander (testers' reports pointed at a menu
// button, the toolbar planner and the viewer's chrome publish, all in one
// pass). What names the loop is the set of components that still have work
// waiting at the loop's height. This watches React's commits through the
// DevTools hook and, once a run of back-to-back commits gets long, notes which
// components hold the waiting updates. The crash log adds that note to a
// #185 report (crashLog.js recordReactCrash).
//
// On in Survey Nightly and for test robots only (boot: updateLoopTraceBoot.js).
// Cost while nothing loops: one call and one microtask per commit.

// React 19 lane bits: SyncLane (2) | InputContinuousLane (8) | DefaultLane (32).
// React counts a commit as "nested" when one of these is still pending after
// it (and, for a sync commit, after its passive effects ran).
export const PENDING_LANES = 42;
// Note the owners when the run reaches this many commits, and every
// SAMPLE_EVERY after (React throws past 50).
export const SAMPLE_AT = 30;
export const SAMPLE_EVERY = 10;
const MAX_FIBERS = 60000;
const KEEP_MS = 15000;
const MAX_TEXT = 520;

const state = { streak: 0, sample: null, sampleAt: 0, open: null, lastRoot: null, installed: false, now: () => Date.now() };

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
 * The components (with their two nearest named parents) that hold pending
 * Sync / Continuous / Default updates, most first.
 * @returns {Array<[string, number]>}
 */
export function pendingOwners(root, { maxFibers = MAX_FIBERS } = {}) {
  const counts = new Map();
  const stack = root?.current ? [root.current] : [];
  let seen = 0;
  while (stack.length && seen < maxFibers) {
    const fiber = stack.pop();
    seen += 1;
    const lanes = (fiber.lanes | 0) | (fiber.alternate ? fiber.alternate.lanes | 0 : 0);
    if (lanes & PENDING_LANES) {
      const path = [];
      for (let f = fiber; f && path.length < 3; f = f.return) {
        const name = nameOf(f);
        if (name) path.push(name);
      }
      const key = path.join(' < ') || 'unnamed';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** One commit's outcome for the run of back-to-back nested commits. */
export function noteCommitOutcome(root) {
  if (root) state.lastRoot = root;
  if (root && (root.pendingLanes & PENDING_LANES)) {
    state.streak += 1;
    if (state.streak >= SAMPLE_AT && (state.streak - SAMPLE_AT) % SAMPLE_EVERY === 0) {
      try {
        state.sample = { streak: state.streak, owners: pendingOwners(root).slice(0, 6) };
        state.sampleAt = state.now();
      } catch { /* never break React's commit */ }
    }
  } else {
    state.streak = 0;
  }
}

function describe(streak, owners) {
  const lead = streak > 0 ? `${streak} commits in a row` : 'at the crash';
  const text = `${lead}; waiting updates in: `
    + (owners.length ? owners.map(([path, n]) => `${path} (${n})`).join('; ') : 'none found');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

/**
 * Plain text for a #185 report: the note from the run's height, or, when this
 * watcher's count fell short of React's, the components with updates waiting
 * right now (the crash is thrown as one more update is asked for). Null when
 * React was never seen.
 */
export function readUpdateLoopTrace() {
  const sample = state.sample;
  if (sample && state.now() - state.sampleAt <= KEEP_MS) return describe(sample.streak, sample.owners);
  if (!state.lastRoot) return null;
  try {
    return describe(state.streak, pendingOwners(state.lastRoot).slice(0, 6));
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
  state.sample = null;
  state.sampleAt = 0;
  state.open = null;
  state.lastRoot = null;
  state.installed = false;
  state.now = now || (() => Date.now());
}
