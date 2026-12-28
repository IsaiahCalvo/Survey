// Cutting pages out of a pdf-lib document, without anything of theirs left in
// the file. Walkthru copies this file, so keep it free of other app code.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNull, PDFRef, PDFStream, PDFString } from 'pdf-lib';

// ── Cutting pages out for real ──────────────────────────────────────────
// pdf-lib's removePage only unhooks a page from the page tree: the page, its
// drawing and its text stay in the saved file, and bookmarks, links, named
// destinations, form fields and the tag tree still point at it. A page pick
// must not carry the cut pages along (Linear KAL-537 study: a 2-of-4 export
// kept both cut pages' content, reachable from their bookmarks). So every
// pointer to a cut page is removed and then everything no longer reachable
// from the file's root is dropped before saving.

const nameKey = (value) => ((value instanceof PDFString || value instanceof PDFHexString) ? value.decodeText()
  : value instanceof PDFName ? value.decodeText() : null);

// The page a destination points at: a PDFRef, or null when it names no page
// or names a destination we cannot find.
function destinationPage(context, value, namedDests, depth = 0) {
  if (depth > 8 || value == null) return null;
  const v = value instanceof PDFRef ? context.lookup(value) : value;
  if (v instanceof PDFArray) {
    const first = v.get(0);
    return first instanceof PDFRef ? first : null;
  }
  if (v instanceof PDFDict) {
    if (v.has(PDFName.of('D'))) return destinationPage(context, v.get(PDFName.of('D')), namedDests, depth + 1);
    return null;
  }
  const key = nameKey(v);
  if (key != null && namedDests.has(key)) return destinationPage(context, namedDests.get(key), namedDests, depth + 1);
  return null;
}

// Where an outline item or link annotation goes: its /Dest, or a GoTo action.
function itemTarget(context, dict, namedDests) {
  if (dict.has(PDFName.of('Dest'))) return destinationPage(context, dict.get(PDFName.of('Dest')), namedDests);
  const action = dict.lookupMaybe(PDFName.of('A'), PDFDict);
  if (action && action.get(PDFName.of('S'))?.toString() === '/GoTo') {
    return destinationPage(context, action.get(PDFName.of('D')), namedDests);
  }
  return null;
}

// Every named destination, from the old catalog /Dests dict and the /Names
// tree, flattened to name -> destination.
function collectNamedDests(doc) {
  const { context, catalog } = doc;
  const out = new Map();
  const oldDests = catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  if (oldDests) for (const [key, value] of oldDests.entries()) out.set(key.decodeText(), value);
  const walk = (node, depth = 0) => {
    if (!(node instanceof PDFDict) || depth > 32) return;
    const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (names) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const key = nameKey(context.lookup(names.get(i)));
        if (key != null) out.set(key, names.get(i + 1));
      }
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    if (kids) for (const kid of kids.asArray()) walk(context.lookup(kid), depth + 1);
  };
  walk(catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('Dests'), PDFDict));
  return out;
}

// Rewrites named destinations without the ones that land on a cut page.
function pruneNamedDests(doc, namedDests, isCut) {
  const { context, catalog } = doc;
  const keep = [...namedDests.entries()].filter(([, dest]) => !isCut(destinationPage(context, dest, namedDests)));
  const oldDests = catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  if (oldDests) {
    for (const [key] of [...oldDests.entries()]) {
      if (isCut(destinationPage(context, oldDests.get(key), namedDests))) oldDests.delete(key);
    }
  }
  const namesDict = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (namesDict?.has(PDFName.of('Dests'))) {
    const fromTree = keep.filter(([key]) => !oldDests?.has(PDFName.of(key)));
    fromTree.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (fromTree.length) {
      const flat = [];
      for (const [key, dest] of fromTree) flat.push(PDFHexString.fromText(key), dest);
      namesDict.set(PDFName.of('Dests'), context.obj({ Names: context.obj(flat) }));
    } else {
      namesDict.delete(PDFName.of('Dests'));
    }
  }
}

// Drops bookmarks that open a cut page. A bookmark whose own target is cut
// but that still holds kept children stays as a plain heading.
function pruneOutlines(doc, namedDests, isCut) {
  const { context, catalog } = doc;
  const outlinesRef = catalog.get(PDFName.of('Outlines'));
  const outlines = catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (!outlines) return;
  const seen = new Set();
  const countOf = (dict) => {
    const value = dict.lookup(PDFName.of('Count'));
    return typeof value?.asNumber === 'function' ? value.asNumber() : 0;
  };
  // Relinks the kept children of `parent` and returns how many entries show
  // under it when it is open (PDF /Count rules).
  const rebuild = (parentRef, parent, depth = 0) => {
    const kept = [];
    let ref = parent.get(PDFName.of('First'));
    while (ref instanceof PDFRef && !seen.has(ref.toString()) && depth < 64) {
      seen.add(ref.toString());
      const item = context.lookup(ref);
      if (!(item instanceof PDFDict)) break;
      const next = item.get(PDFName.of('Next'));
      const wasClosed = countOf(item) < 0;
      const shown = rebuild(ref, item, depth + 1);
      const targetCut = isCut(itemTarget(context, item, namedDests));
      if (!targetCut || shown > 0) {
        if (targetCut) { item.delete(PDFName.of('Dest')); item.delete(PDFName.of('A')); }
        if (shown > 0) item.set(PDFName.of('Count'), context.obj(wasClosed ? -shown : shown));
        else item.delete(PDFName.of('Count'));
        kept.push({ ref, item, open: shown > 0 && !wasClosed ? shown : 0 });
      }
      ref = next;
    }
    kept.forEach(({ item }, i) => {
      if (parentRef instanceof PDFRef) item.set(PDFName.of('Parent'), parentRef);
      if (i > 0) item.set(PDFName.of('Prev'), kept[i - 1].ref); else item.delete(PDFName.of('Prev'));
      if (i < kept.length - 1) item.set(PDFName.of('Next'), kept[i + 1].ref); else item.delete(PDFName.of('Next'));
    });
    if (kept.length) {
      parent.set(PDFName.of('First'), kept[0].ref);
      parent.set(PDFName.of('Last'), kept[kept.length - 1].ref);
    } else {
      parent.delete(PDFName.of('First'));
      parent.delete(PDFName.of('Last'));
    }
    return kept.reduce((sum, { open }) => sum + 1 + open, 0);
  };
  const shown = rebuild(outlinesRef, outlines);
  if (!shown) catalog.delete(PDFName.of('Outlines'));
  else outlines.set(PDFName.of('Count'), context.obj(shown));
}

// Removes links on kept pages that would jump to a cut page.
function pruneLinks(doc, namedDests, isCut) {
  const { context } = doc;
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    const keep = annots.asArray().filter((ref) => {
      const annot = context.lookup(ref);
      if (!(annot instanceof PDFDict) || annot.get(PDFName.of('Subtype'))?.toString() !== '/Link') return true;
      return !isCut(itemTarget(context, annot, namedDests));
    });
    if (keep.length !== annots.size()) {
      if (keep.length) page.node.set(PDFName.of('Annots'), context.obj(keep));
      else page.node.delete(PDFName.of('Annots'));
    }
  }
}

// Drops form fields whose widgets all sat on cut pages.
function pruneFormFields(doc, keptAnnots) {
  const { context, catalog } = doc;
  const acroForm = catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const fields = acroForm?.lookupMaybe(PDFName.of('Fields'), PDFArray);
  if (!fields) return;
  const seen = new Set();
  const keepNode = (ref, depth = 0) => {
    if (!(ref instanceof PDFRef) || seen.has(ref.toString()) || depth > 32) return ref instanceof PDFRef ? false : true;
    seen.add(ref.toString());
    const node = context.lookup(ref);
    if (!(node instanceof PDFDict)) return false;
    if (node.get(PDFName.of('Subtype'))?.toString() === '/Widget') return keptAnnots.has(ref.toString());
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    if (!kids) return true; // a field with no widget at all: nothing on a page to judge by
    const keptKids = kids.asArray().filter((kid) => keepNode(kid, depth + 1));
    if (!keptKids.length) return false;
    if (keptKids.length !== kids.size()) node.set(PDFName.of('Kids'), context.obj(keptKids));
    return true;
  };
  const keptFields = fields.asArray().filter((ref) => keepNode(ref));
  if (keptFields.length !== fields.size()) acroForm.set(PDFName.of('Fields'), context.obj(keptFields));
}

// Last guard: any pointer left to a cut page (page labels, article threads,
// annotation /P, unknown keys) is cleared, so the page cannot stay reachable.
function clearCutPageRefs(doc, isCut) {
  const { context } = doc;
  const seen = new Set();
  const visit = (obj, depth = 0) => {
    if (depth > 200) return;
    if (obj instanceof PDFRef) {
      const key = obj.toString();
      if (seen.has(key)) return;
      seen.add(key);
      visit(context.lookup(obj), depth + 1);
      return;
    }
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (dict instanceof PDFDict) {
      for (const [key, value] of [...dict.entries()]) {
        if (value instanceof PDFRef && isCut(value)) dict.delete(key);
        else visit(value, depth + 1);
      }
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i += 1) {
        const value = obj.get(i);
        if (value instanceof PDFRef && isCut(value)) obj.set(i, PDFNull);
        else visit(value, depth + 1);
      }
    }
  };
  visit(context.trailerInfo.Root);
  if (context.trailerInfo.Info) visit(context.trailerInfo.Info);
}

// Drops every object the saved file can no longer reach from its root.
export function dropUnreachableObjects(doc) {
  const { context } = doc;
  const reached = new Set();
  const stack = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt].filter(Boolean);
  while (stack.length) {
    const obj = stack.pop();
    if (obj instanceof PDFRef) {
      const key = obj.toString();
      if (reached.has(key)) continue;
      reached.add(key);
      const target = context.lookup(obj);
      if (target) stack.push(target);
      continue;
    }
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (dict instanceof PDFDict) for (const [, value] of dict.entries()) stack.push(value);
    else if (obj instanceof PDFArray) for (const value of obj.asArray()) stack.push(value);
  }
  let dropped = 0;
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!reached.has(ref.toString())) { context.delete(ref); dropped += 1; }
  }
  return dropped;
}

// Pages the file still holds but no longer shows: ones deleted earlier by an
// app that only unhooked them.
const orphanPageRefs = (doc) => {
  const shown = new Set(doc.getPages().map((page) => page.ref.toString()));
  return doc.context.enumerateIndirectObjects()
    .filter(([ref, obj]) => obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page') && !shown.has(ref.toString()))
    .map(([ref]) => ref.toString());
};

/** True when the file still holds a page that was deleted from it. */
export const holdsDeletedPages = (doc) => orphanPageRefs(doc).length > 0;

/**
 * Takes out every pointer to a page that is not in `kept` (pdf-lib pages of
 * this document): bookmarks, links, named destinations, form fields, the tag
 * tree and page labels. Call it before the pages are removed, then
 * `clearCutPages` after. Returns null when no page is cut.
 */
export function dropPointersToCutPages(doc, kept) {
  const keep = new Set(kept.map((page) => page.ref.toString()));
  const cut = new Set([...doc.getPages().map((page) => page.ref.toString()).filter((ref) => !keep.has(ref)), ...orphanPageRefs(doc)]);
  if (!cut.size) return null;
  const isCut = (ref) => ref instanceof PDFRef && cut.has(ref.toString());
  const namedDests = collectNamedDests(doc);
  const keptAnnots = new Set();
  for (const page of kept) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (annots) for (const ref of annots.asArray()) if (ref instanceof PDFRef) keptAnnots.add(ref.toString());
  }
  pruneOutlines(doc, namedDests, isCut);
  pruneLinks(doc, namedDests, isCut);
  pruneNamedDests(doc, namedDests, isCut);
  pruneFormFields(doc, keptAnnots);
  const open = doc.catalog.get(PDFName.of('OpenAction'));
  if (open && isCut(destinationPage(doc.context, open, namedDests))) doc.catalog.delete(PDFName.of('OpenAction'));
  // The tag tree and page labels are built around the full page list; the
  // tags of a cut page can also hold its text (ActualText/Alt).
  doc.catalog.delete(PDFName.of('StructTreeRoot'));
  doc.catalog.delete(PDFName.of('PageLabels'));
  doc.catalog.delete(PDFName.of('Threads'));
  return { isCut };
}

/** The last step, once the pages in `cut` are out of the page tree. */
export function clearCutPages(doc, cut) {
  if (!cut) return;
  for (const page of doc.getPages()) { page.node.delete(PDFName.of('StructParents')); page.node.delete(PDFName.of('B')); }
  clearCutPageRefs(doc, cut.isCut);
}
