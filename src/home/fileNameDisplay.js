/**
 * Split a project file name into `{ head, tail }` for CSS middle truncation on
 * narrow viewports (e.g. 390px phone project Files list, #1845).
 *
 * Job exports share a long leading prefix (`<job> - A01 Cover Page`,
 * `<job> - B01 First Floor Plan`, ...). Shrinking `head` with ellipsis while
 * keeping `tail` pinned keeps the distinguishing sheet suffix readable without
 * changing `textContent` (`head + tail === text`).
 */
function splitSingleFileName(name) {
  if (name.length <= 16) return { head: name, tail: '', hasExplicitSep: false };

  // Prefer explicit job/sheet separators (" - ", " – ", " — ", " | ").
  const sepRe = /\s[-–—|]\s/g;
  const seps = [];
  let match;
  while ((match = sepRe.exec(name)) !== null) {
    if (match.index >= 4 && name.length - match.index >= 5) {
      seps.push(match.index);
    }
  }
  if (seps.length > 0) {
    let cut = seps[seps.length - 1];
    // If the final segment is very short (e.g. " - Rev 2"), pull in the
    // preceding segment too when the combined suffix stays compact.
    if (seps.length >= 2 && name.length - cut < 12) {
      const prev = seps[seps.length - 2];
      if (name.length - prev <= 28) cut = prev;
    }
    return {
      head: name.slice(0, cut),
      tail: name.slice(cut),
      hasExplicitSep: true,
    };
  }

  // Fallback for names without spaced dash separators: keep the distinguishing
  // end (12–18 chars), snapping to a nearby boundary when one is close.
  const targetTail = Math.min(18, Math.max(12, Math.floor(name.length * 0.35)));
  const minHead = 6;
  const baseCut = Math.max(minHead, name.length - targetTail);
  let cut = baseCut;
  const lo = Math.max(minHead, baseCut - 4);
  const hi = Math.min(name.length - 6, baseCut + 4);
  for (let i = baseCut; i >= lo; i -= 1) {
    if (/[\s_\-/.,]/.test(name[i])) {
      cut = i;
      break;
    }
  }
  if (cut === baseCut) {
    for (let i = baseCut + 1; i <= hi; i += 1) {
      if (/[\s_\-/.,]/.test(name[i])) {
        cut = i;
        break;
      }
    }
  }
  return {
    head: name.slice(0, cut),
    tail: name.slice(cut),
    hasExplicitSep: false,
  };
}

function commonPrefixLength(a, b) {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a.charCodeAt(i) === b.charCodeAt(i)) i += 1;
  return i;
}

function snapPrefixToDelimiter(name, lcp) {
  if (lcp < 6) return -1;
  for (let i = lcp - 1; i >= 4; i -= 1) {
    const ch = name[i];
    if (!/[\s_\-/–—|]/.test(ch)) continue;
    // Keep the full spaced separator (" - ", " – ", " — ", " | ") on `tail`.
    if (ch === ' ' && i >= 2 && /\s[-–—|]\s/.test(name.slice(i - 2, i + 1))) {
      return i - 2;
    }
    if (/[-–—|]/.test(ch) && i >= 1 && name[i - 1] === ' ') {
      return i - 1;
    }
    return i;
  }
  return -1;
}

function findSharedPrefixCut(name, siblings) {
  const counts = new Map();
  for (const rawOther of siblings) {
    const other = typeof rawOther === 'string' ? rawOther : String(rawOther ?? '');
    if (!other || other === name) continue;
    const lcp = commonPrefixLength(name, other);
    const cut = snapPrefixToDelimiter(name, lcp);
    if (cut < 6 || name.length - cut < 2) continue;
    counts.set(cut, (counts.get(cut) || 0) + 1);
  }
  if (counts.size === 0) return -1;
  // Prefer the cut shared by the largest cluster of siblings. On ties, prefer a
  // cut whose tail fits cleanly (<= 36 chars), then the shallower cut so sheet
  // numbers stay intact when near-duplicate copies exist.
  let bestCut = -1;
  let bestCount = 0;
  for (const [cut, count] of counts.entries()) {
    if (count > bestCount) {
      bestCut = cut;
      bestCount = count;
    } else if (count === bestCount) {
      const curFits = name.length - cut <= 36;
      const bestFits = name.length - bestCut <= 36;
      if (curFits !== bestFits ? curFits : cut < bestCut) {
        bestCut = cut;
      }
    }
  }
  return bestCut;
}

export function splitFileNameMiddle(rawName, siblingNames = null) {
  const name = typeof rawName === 'string' ? rawName : String(rawName ?? '');
  const single = splitSingleFileName(name);
  if (!single.tail || !Array.isArray(siblingNames) || siblingNames.length < 2) {
    return { head: single.head, tail: single.tail };
  }

  let candidateSiblings = null;
  if (!single.hasExplicitSep) {
    candidateSiblings = siblingNames;
  } else {
    // If another sibling in the same list resolves to the exact same trailing
    // dash suffix (e.g. " - Issued for Permit.pdf"), cut at the shared prefix
    // among those colliding siblings so each sheet code stays visible.
    const colliding = [];
    for (const rawOther of siblingNames) {
      const other = typeof rawOther === 'string' ? rawOther : String(rawOther ?? '');
      if (!other || other === name) continue;
      if (splitSingleFileName(other).tail === single.tail) {
        colliding.push(other);
      }
    }
    if (colliding.length > 0) candidateSiblings = colliding;
  }

  if (candidateSiblings) {
    const sharedCut = findSharedPrefixCut(name, candidateSiblings);
    if (sharedCut >= 6) {
      return {
        head: name.slice(0, sharedCut),
        tail: name.slice(sharedCut),
      };
    }
  }
  return { head: single.head, tail: single.tail };
}

/**
 * The same split for a phone row, where a name too long for one line puts
 * `tail` on a second line instead of cutting the middle (#2709). The space
 * before the tail stays with `head`, so the second line starts flush.
 */
export function splitFileNameLines(rawName, siblingNames = null) {
  const { head, tail } = splitFileNameMiddle(rawName, siblingNames);
  const start = tail.length - tail.trimStart().length;
  return { head: head + tail.slice(0, start), tail: tail.slice(start) };
}
