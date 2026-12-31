// Chrome's "Translate this page" takes a text out of the page and puts a <font>
// with the new words in its place. React still holds the old text. When it then
// takes that text away, or puts something before it, the browser throws and the
// whole app stops ("Survey ran into a problem"). When it changes the text,
// nobody sees it.
//
// This keeps, for each text taken out, the <font> that stands in for it:
//  - take the text away: the <font> goes,
//  - put something before the text: it goes before the <font>,
//  - change the text: the text comes back in place, and gets translated anew.
// Nothing of the browser is changed until a page is in fact translated.

const TEXT = 3;

/** Starts watching `w`'s page. Returns a stop function (for tests). */
export function keepTranslatedPageWhole(w = globalThis.window) {
  const doc = w?.document;
  if (!doc?.documentElement || typeof w.MutationObserver !== 'function') return () => {};
  const standIn = new w.WeakMap();
  const proto = w.Node.prototype;
  const own = { removeChild: proto.removeChild, insertBefore: proto.insertBefore, appendChild: proto.appendChild };
  let guarded = false;

  // The <font> in place of a text that is out of the page, or null.
  const standInOf = (node, parent) => {
    if (node?.nodeType !== TEXT || node.parentNode) return null;
    const font = standIn.get(node);
    return font?.parentNode && (!parent || font.parentNode === parent) ? font : null;
  };
  const dropStandIn = (node) => {
    const font = standInOf(node);
    if (font) own.removeChild.call(font.parentNode, font);
    standIn.delete(node);
  };

  const guard = () => {
    guarded = true;
    proto.removeChild = function removeChild(child) {
      if (child?.nodeType === TEXT && child.parentNode !== this && standIn.has(child)) {
        dropStandIn(child);
        return child;
      }
      return own.removeChild.call(this, child);
    };
    proto.insertBefore = function insertBefore(node, before) {
      if (standIn.has(node)) dropStandIn(node);
      if (before?.nodeType === TEXT && before.parentNode !== this && standIn.has(before)) {
        return own.insertBefore.call(this, node, standInOf(before, this));
      }
      return own.insertBefore.call(this, node, before);
    };
    proto.appendChild = function appendChild(node) {
      if (standIn.has(node)) dropStandIn(node);
      return own.appendChild.call(this, node);
    };
  };

  // The <font> put in for the text this record took out: added by the same
  // record, or beside it a moment before or after.
  const fontFor = (record, arrived) => {
    for (const node of [...record.addedNodes, record.previousSibling, record.nextSibling]) {
      if (arrived.has(node) && node.parentNode === record.target) return node;
    }
    return null;
  };

  const fonts = doc.getElementsByTagName('font');
  const watcher = new w.MutationObserver((records) => {
    if (!fonts.length) return; // nobody translates: next to no cost
    const arrived = new Set();
    for (const record of records) for (const node of record.addedNodes) if (node.nodeName === 'FONT') arrived.add(node);
    for (const record of records) {
      if (record.type === 'characterData') {
        const font = standInOf(record.target);
        if (!font) continue;
        standIn.delete(record.target);
        own.insertBefore.call(font.parentNode, record.target, font);
        own.removeChild.call(font.parentNode, font);
        continue;
      }
      for (const node of record.removedNodes) {
        if (node.nodeType !== TEXT || node.parentNode) continue;
        const font = arrived.size ? fontFor(record, arrived) : null;
        if (!font) continue;
        arrived.delete(font);
        if (!guarded) guard();
        standIn.set(node, font);
        watcher.observe(node, { characterData: true });
      }
    }
  });
  watcher.observe(doc.documentElement, { childList: true, subtree: true });
  return () => { watcher.disconnect(); if (guarded) Object.assign(proto, own); };
}
