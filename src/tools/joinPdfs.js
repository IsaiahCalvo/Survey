// Pages of one or more PDFs in one new PDF, with what pdf-lib's copyPages
// leaves behind: form fields, bookmarks, the PDF's own layers and the links
// between its pages. Art the files repeat (a title block on every sheet) is
// kept once. The way Walkthru joins a walk's plans (join-plans.ts there).
// Pure pdf-lib, no DOM.
import { readPageLabels, writePageLabels } from '../utils/pdfPageLabels.js';
import {
  PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObjectCopier, PDFPage, PDFRawStream,
  PDFRef, PDFStream, PDFString, degrees,
} from 'pdf-lib';

const N = PDFName.of;
const MAX_BOOKMARKS = 20000;
const isText = (value) => value instanceof PDFString || value instanceof PDFHexString;
const keyOf = (value) => (value instanceof PDFName || isText(value) ? value.decodeText() : null);
const at = (doc, owner, key) => (owner ? doc.context.lookup(owner.get(N(key))) : undefined);
const dictAt = (doc, owner, key) => { const value = at(doc, owner, key); return value instanceof PDFDict ? value : undefined; };
const arrayAt = (doc, owner, key) => { const value = at(doc, owner, key); return value instanceof PDFArray ? value : undefined; };

// Named places in the file ("Section 4"), which the new file has no list of.
function namedPlaces(doc) {
  const places = new Map();
  for (const [key, value] of dictAt(doc, doc.catalog, 'Dests')?.entries() || []) places.set(key.decodeText(), value);
  const seen = new Set();
  const walk = (node) => {
    if (!(node instanceof PDFDict) || seen.has(node)) return;
    seen.add(node);
    const pairs = arrayAt(doc, node, 'Names')?.asArray() || [];
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const key = keyOf(doc.context.lookup(pairs[i]));
      if (key !== null) places.set(key, pairs[i + 1]);
    }
    for (const kid of arrayAt(doc, node, 'Kids')?.asArray() || []) walk(doc.context.lookup(kid));
  };
  walk(dictAt(doc, dictAt(doc, doc.catalog, 'Names'), 'Dests'));
  return places;
}

// Links and bookmarks that name a place point straight at its page.
function openNamedPlaces(doc) {
  const places = namedPlaces(doc);
  if (!places.size) return;
  const placeOf = (value) => {
    const key = value ? keyOf(doc.context.lookup(value)) : null;
    const found = key === null ? undefined : doc.context.lookup(places.get(key));
    const place = found instanceof PDFDict ? doc.context.lookup(found.get(N('D'))) : found;
    return place instanceof PDFArray ? place : undefined;
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const direct = placeOf(object.get(N('Dest')));
    if (direct) object.set(N('Dest'), direct);
    for (const action of [dictAt(doc, object, 'A'), object]) {
      if (action?.get(N('S')) !== N('GoTo')) continue;
      const place = placeOf(action.get(N('D')));
      if (place) action.set(N('D'), place);
    }
  }
}

// The fields with a box on a page that came along, in one form. Two files may
// use one field name for different things.
function joinForm(out, src, copier, kept, taken) {
  const form = dictAt(src, src.catalog, 'AcroForm');
  const fields = arrayAt(src, form, 'Fields');
  if (!form || !fields?.size()) return;
  const widgets = new Set();
  for (const page of kept) for (const ref of arrayAt(src, page.node, 'Annots')?.asArray() || []) widgets.add(src.context.lookup(ref));
  const seen = new Set();
  const isKept = (ref) => {
    const node = src.context.lookup(ref);
    if (!(node instanceof PDFDict) || seen.has(node)) return false;
    seen.add(node);
    if (widgets.has(node)) return true;
    const kids = arrayAt(src, node, 'Kids')?.asArray() || [];
    const stay = kids.filter(isKept);
    if (!stay.length) return false;
    if (stay.length < kids.length) dropped.push([ref, stay]);
    return true;
  };
  const dropped = [];
  const keepFields = fields.asArray().filter(isKept);
  if (!keepFields.length) return;
  const outForm = out.catalog.getOrCreateAcroForm().dict;
  const outFields = arrayAt(out, outForm, 'Fields') || out.context.obj([]);
  outForm.set(N('Fields'), outFields);
  for (const ref of keepFields) {
    const field = copier.copy(ref);
    const dict = out.context.lookup(field);
    const name = dict instanceof PDFDict ? at(out, dict, 'T') : undefined;
    if (isText(name)) {
      const base = name.decodeText();
      let free = base;
      for (let n = 2; taken.has(free); n += 1) free = `${base} ${n}`;
      taken.add(free);
      if (free !== base) dict.set(N('T'), PDFHexString.fromText(free));
    }
    outFields.push(field);
  }
  for (const [ref, stay] of dropped) out.context.lookup(copier.copy(ref)).set(N('Kids'), out.context.obj(stay.map((kid) => copier.copy(kid))));
  for (const key of ['DA', 'Q']) if (form.has(N(key)) && !outForm.has(N(key))) outForm.set(N(key), copier.copy(form.get(N(key))));
  if (at(src, form, 'NeedAppearances') === PDFBool.True) outForm.set(N('NeedAppearances'), PDFBool.True);
  // The fonts the fields are typed in, by name.
  const resources = dictAt(src, form, 'DR');
  if (!resources) return;
  const outResources = dictAt(out, outForm, 'DR') || out.context.obj({});
  outForm.set(N('DR'), outResources);
  for (const [kind] of resources.entries()) {
    const from = dictAt(src, resources, kind.decodeText());
    if (!from) continue;
    const into = dictAt(out, outResources, kind.decodeText()) || out.context.obj({});
    outResources.set(kind, into);
    for (const [name, value] of from.entries()) if (!into.has(name)) into.set(name, copier.copy(value));
  }
}

// A link to a page left out: readers would open page 1.
function dropDeadLinks(out, page) {
  const annots = arrayAt(out, page.node, 'Annots');
  if (!annots) return;
  const live = annots.asArray().filter((ref) => {
    const annot = out.context.lookup(ref);
    if (!(annot instanceof PDFDict) || annot.get(N('Subtype')) !== N('Link')) return true;
    const place = annot.has(N('Dest')) ? at(out, annot, 'Dest') : at(out, dictAt(out, annot, 'A'), 'D');
    return !(place instanceof PDFArray && place.size() && place.get(0) === PDFNull);
  });
  if (live.length < annots.size()) page.node.set(N('Annots'), out.context.obj(live));
}

// A page that is in twice: the second one's marks and fields are its own.
function ownMarks(out, page, taken) {
  const annots = arrayAt(out, page.node, 'Annots');
  if (!annots) return;
  const fields = arrayAt(out, dictAt(out, out.catalog, 'AcroForm'), 'Fields');
  page.node.set(N('Annots'), out.context.obj(annots.asArray().map((ref) => {
    const annot = out.context.lookup(ref);
    if (!(annot instanceof PDFDict)) return ref;
    const copy = annot.clone(out.context);
    copy.set(N('P'), page.ref);
    const copyRef = out.context.register(copy);
    if (copy.get(N('Subtype')) !== N('Widget')) return copyRef;
    const siblings = arrayAt(out, dictAt(out, copy, 'Parent'), 'Kids');
    const name = at(out, copy, 'T');
    if (isText(name)) {
      let n = 2;
      while (taken.has(`${name.decodeText()} ${n}`)) n += 1;
      taken.add(`${name.decodeText()} ${n}`);
      copy.set(N('T'), PDFHexString.fromText(`${name.decodeText()} ${n}`));
    }
    (siblings || fields)?.push(copyRef);
    return copyRef;
  })));
}

// The PDF's own layers: without this list one its maker switched off shows.
function joinLayers(out, src, copier) {
  const layers = dictAt(src, src.catalog, 'OCProperties');
  const groups = arrayAt(src, layers, 'OCGs');
  if (!layers || !groups?.size()) return;
  const view = dictAt(src, layers, 'D');
  const list = (key) => arrayAt(src, view, key)?.asArray() || [];
  const on = new Set(list('ON').map(String));
  const off = view?.get(N('BaseState')) === N('OFF') ? groups.asArray().filter((group) => !on.has(String(group))) : list('OFF');
  let outLayers = dictAt(out, out.catalog, 'OCProperties');
  if (!outLayers) {
    outLayers = out.context.obj({ OCGs: [], D: { ON: [], OFF: [], Order: [], AS: [], Locked: [], RBGroups: [] } });
    out.catalog.set(N('OCProperties'), outLayers);
  }
  const outView = dictAt(out, outLayers, 'D');
  const add = (owner, key, values) => values.forEach((value) => arrayAt(out, owner, key).push(copier.copy(value)));
  add(outLayers, 'OCGs', groups.asArray());
  add(outView, 'OFF', off);
  for (const key of ['Locked', 'AS', 'RBGroups']) add(outView, key, list(key));
  add(outView, 'Order', (arrayAt(src, view, 'Order') || groups).asArray());
}

// The bookmarks that open a page that came along (or hold one that does).
function readBookmarks(src, keptRefs) {
  const { context } = src;
  const seen = new Set();
  const opens = (item) => {
    const action = dictAt(src, item, 'A');
    if (!item.has(N('Dest')) && action && action.get(N('S')) !== N('GoTo')) return true;
    const place = item.has(N('Dest')) ? at(src, item, 'Dest') : at(src, action, 'D');
    if (!(place instanceof PDFArray) || !place.size()) return false;
    const target = place.get(0);
    if (target instanceof PDFNumber) { // a page number in place of the page
      const page = src.getPages()[target.asNumber()];
      if (page) place.set(0, page.ref);
      return Boolean(page && keptRefs.has(String(page.ref)));
    }
    return keptRefs.has(String(target));
  };
  const walk = (first, depth) => {
    const items = [];
    for (let ref = first; ref && seen.size < MAX_BOOKMARKS;) {
      const item = context.lookup(ref);
      if (!(item instanceof PDFDict) || seen.has(item)) break;
      seen.add(item);
      const children = depth < 32 ? walk(item.get(N('First')), depth + 1) : [];
      const own = opens(item);
      if (own || children.length) items.push({ item, own, children });
      ref = item.get(N('Next'));
    }
    return items;
  };
  return walk(dictAt(src, src.catalog, 'Outlines')?.get(N('First')), 0);
}

function writeBookmarks(out, items) {
  if (!items.length) return;
  const { context } = out;
  const write = (list, parentRef, parent) => {
    const refs = list.map(() => context.nextRef());
    let shown = 0;
    list.forEach(({ dict, open, children }, i) => {
      dict.set(N('Parent'), parentRef);
      if (i > 0) dict.set(N('Prev'), refs[i - 1]);
      if (i + 1 < refs.length) dict.set(N('Next'), refs[i + 1]);
      context.assign(refs[i], dict);
      const inside = children.length ? write(children, refs[i], dict) : 0;
      if (inside) dict.set(N('Count'), PDFNumber.of(open ? inside : -inside));
      shown += 1 + (open ? inside : 0);
    });
    parent.set(N('First'), refs[0]);
    parent.set(N('Last'), refs[refs.length - 1]);
    return shown;
  };
  const root = context.obj({ Type: 'Outlines' });
  const rootRef = context.register(root);
  root.set(N('Count'), PDFNumber.of(write(items, rootRef, root)));
  out.catalog.set(N('Outlines'), rootRef);
}

const sameBytes = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

function* refsIn(object) {
  const stack = [object];
  while (stack.length) {
    const value = stack.pop();
    if (value instanceof PDFRef) yield value;
    else if (value instanceof PDFStream) stack.push(value.dict);
    else if (value instanceof PDFDict) for (const [, one] of value.entries()) stack.push(one);
    else if (value instanceof PDFArray) stack.push(...value.asArray());
  }
}

/** Keeps one copy of each picture, font and block of page art held twice. */
export function shareEqualStreams(context) {
  // A picture can name another stream (its see-through mask), so two pictures
  // may only become equal once their masks are shared.
  for (;;) {
    const groups = new Map();
    const shared = new Map();
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream)) continue;
      const bytes = object.getContents();
      const key = `${bytes.length} ${object.dict}`;
      const group = groups.get(key);
      const twin = group?.find((entry) => sameBytes(entry.bytes, bytes));
      if (twin) shared.set(ref, twin.ref);
      else if (group) group.push({ ref, bytes });
      else groups.set(key, [{ ref, bytes }]);
    }
    if (!shared.size) return;
    const point = (object) => {
      if (object instanceof PDFStream) point(object.dict);
      else if (object instanceof PDFDict) {
        for (const [name, value] of object.entries()) { if (shared.has(value)) object.set(name, shared.get(value)); else point(value); }
      } else if (object instanceof PDFArray) {
        object.asArray().forEach((value, i) => { if (shared.has(value)) object.set(i, shared.get(value)); else point(value); });
      }
    };
    for (const [ref, object] of context.enumerateIndirectObjects()) if (!shared.has(ref)) point(object);
    for (const ref of shared.keys()) context.delete(ref);
  }
}

// What nothing in the file leads to: art and answers of pages left out.
function dropUnused(out) {
  const { context } = out;
  const seen = new Set();
  const queue = [out.catalog, ...Object.values(context.trailerInfo).filter(Boolean)];
  while (queue.length) {
    for (const ref of refsIn(queue.pop())) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      const object = context.lookup(ref);
      if (object) queue.push(object);
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!seen.has(ref)) context.delete(ref);
}

/**
 * Adds pages to the empty `out`. parts: [{ src, pages: [{ index, turns }], name }];
 * { blank: [width, height] } is a blank page.
 * `name` folds that file's bookmarks under one with its name.
 */
export async function joinPages(out, parts) {
  const bookmarks = [];
  const taken = new Set();
  const labels = [...(readPageLabels(out) || Array(out.getPageCount()).fill(null))];
  for (const { src, pages, name } of parts) {
    const names = readPageLabels(src);
    labels.push(...pages.map(({ index, blank }) => (blank ? null : names?.[index] || null)));
    openNamedPlaces(src);
    const copier = PDFObjectCopier.for(src.context, out.context);
    // A link names its page. Every page has its new number (or none, when it
    // stays behind) before anything is copied, so a link lands on the page
    // itself and a page left out never rides along with one.
    const done = copier.traversedObjects;
    const sources = src.getPages();
    const kept = new Set(pages.filter((page) => !page.blank).map(({ index }) => index));
    sources.forEach((page, i) => done.set(page.ref, kept.has(i) ? out.context.nextRef() : PDFNull));
    const added = new Map(); // index -> its page here
    const twins = [];
    for (const { index, turns = 0, blank } of pages) {
      if (blank) { out.addPage(blank); continue; }
      const source = sources[index];
      let page;
      if (added.has(index)) { // the same page once more: same art, its own marks
        const node = added.get(index).node.clone(out.context);
        page = PDFPage.of(node, out.context.register(node), out);
        twins.push(page);
      } else {
        const ref = done.get(source.ref);
        const node = copier.copy(source.node);
        out.context.assign(ref, node);
        page = PDFPage.of(node, ref, out);
        added.set(index, page);
        dropDeadLinks(out, page);
      }
      const turned = (((source.getRotation().angle + turns * 90) % 360) + 360) % 360;
      if (page.getRotation().angle !== turned) page.setRotation(degrees(turned));
      out.addPage(page);
    }
    const keptPages = sources.filter((_, i) => kept.has(i));
    joinForm(out, src, copier, keptPages, taken);
    for (const twin of twins) ownMarks(out, twin, taken);
    joinLayers(out, src, copier);
    const copyItem = ({ item, own, children }) => {
      const dict = out.context.obj({});
      for (const key of ['Title', 'C', 'F', ...(own ? ['Dest', 'A'] : [])]) if (item.has(N(key))) dict.set(N(key), copier.copy(item.get(N(key))));
      const count = at(src, item, 'Count');
      return { dict, open: count instanceof PDFNumber && count.asNumber() > 0, children: children.map(copyItem) };
    };
    const list = readBookmarks(src, new Set(keptPages.map((page) => String(page.ref)))).map(copyItem);
    if (!name || !list.length) bookmarks.push(...list);
    else bookmarks.push({ dict: out.context.obj({ Title: PDFHexString.fromText(name) }), open: false, children: list });
  }
  writeBookmarks(out, bookmarks);
  if (labels.some(Boolean)) writePageLabels(out, labels);
  dropUnused(out);
  shareEqualStreams(out.context);
}
