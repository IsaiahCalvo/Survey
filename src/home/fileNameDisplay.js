/**
 * Split a project file name into `{ head, tail }` for CSS middle truncation on
 * narrow viewports (e.g. 390px phone project Files list, #1845).
 *
 * Job exports share a long leading prefix (`<job> - A01 Cover Page`,
 * `<job> - B01 First Floor Plan`, ...). Shrinking `head` with ellipsis while
 * keeping `tail` pinned keeps the distinguishing sheet suffix readable without
 * changing `textContent` (`head + tail === text`).
 */
export function splitFileNameMiddle(rawName) {
  const name = typeof rawName === 'string' ? rawName : String(rawName ?? '');
  if (name.length <= 16) return { head: name, tail: '' };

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
  };
}
