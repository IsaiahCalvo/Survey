/** What a page draws, as text; null when a part of it can't be read. */
function pageText(pdfLib, doc, contents) {
  const { PDFArray, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } = pdfLib;
  const one = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  const parts = one instanceof PDFArray ? one.asArray() : [one];
  const text = [];
  for (const part of parts) {
    const stream = part instanceof PDFRef ? doc.context.lookup(part) : part;
    if (!(stream instanceof PDFStream)) return null;
    const bytes = stream instanceof PDFRawStream && stream.dict.has(PDFName.of('Filter'))
      ? decodePDFRawStream(stream).decode()
      : stream.getContents();
    text.push(new TextDecoder('latin1').decode(bytes));
  }
  return text.join('\n');
}

/** True for a drawing, or a drawn font, with no list of its own: it reads its page's. */
function leansOnItsPage(pdfLib, entry, kind) {
  const { PDFDict, PDFName, PDFStream } = pdfLib;
  const dict = entry instanceof PDFStream ? entry.dict : entry;
  return dict instanceof PDFDict && dict.get(PDFName.of('Subtype')) === PDFName.of(kind) && !dict.has(PDFName.of('Resources'));
}

/**
 * Scanners and plan programs often write one list of pictures for every page
 * of a set. A page taken out of such a set brought the whole list along: the
 * scans of all the pages left out, still readable in the file. This gives the
 * page a list of its own, with only the pictures it draws, and only the fonts
 * it writes with (a Plot set gives every Sheet all its fonts, KAL-1055). A page
 * that can't be read whole stays as it is. Call it before `copyPages`, which
 * copies all the page points to. `pdfLib` comes from the caller: this file runs
 * on the server too.
 */
export function keepOwnPictures(pdfLib, doc, page) {
  try {
    const { PDFDict, PDFName } = pdfLib;
    const N = (name) => PDFName.of(name);
    const resources = page.node.Resources();
    if (!resources) return;
    const pictures = resources.lookupMaybe(N('XObject'), PDFDict);
    const fonts = resources.lookupMaybe(N('Font'), PDFDict);
    if ((pictures?.keys().length ?? 0) < 2 && (fonts?.keys().length ?? 0) < 2) return;
    const text = pageText(pdfLib, doc, page.node.get(N('Contents')));
    if (text === null) return;
    const names = new Set([...text.matchAll(/\/([^\s()<>[\]{}/%\0]+)/g)].map((match) => N(match[1])));
    // A drawing or a drawn font with no list of its own reads the page's.
    if (pictures?.keys().some((name) => names.has(name) && leansOnItsPage(pdfLib, pictures.lookup(name), 'Form'))) return;
    if (fonts?.keys().some((name) => names.has(name) && leansOnItsPage(pdfLib, fonts.lookup(name), 'Type3'))) return;
    const own = doc.context.obj({});
    for (const [key, value] of resources.entries()) own.set(key, value);
    let left = 0;
    for (const [kind, list] of [['XObject', pictures], ['Font', fonts]]) {
      if (!list) continue;
      const kept = doc.context.obj({});
      for (const [name, value] of list.entries()) {
        if (names.has(name)) kept.set(name, value);
        else left += 1;
      }
      own.set(N(kind), kept);
    }
    if (left > 0) page.node.set(N('Resources'), own);
  } catch { /* it goes out as it came */ }
}

/** The page a link opens in its own file, when it names one outright. */
function pageOpened(pdfLib, doc, link) {
  const { PDFArray, PDFDict, PDFName, PDFRef } = pdfLib;
  const named = link.get(PDFName.of('Dest')) ?? link.lookupMaybe(PDFName.of('A'), PDFDict)?.get(PDFName.of('D'));
  const dest = named instanceof PDFRef ? doc.context.lookup(named) : named;
  const first = dest instanceof PDFArray && dest.size() > 0 ? dest.get(0) : null;
  return first instanceof PDFRef ? first : null;
}

/**
 * A link to another page takes that whole page along when its page is copied
 * out, and the pages that one links to: a sheet list carried its whole set, and
 * looked changed when any Sheet in it did (KAL-1055). This takes off the links
 * to pages that don't come along. `kept` lists the pages that do.
 */
export function dropLinksAway(pdfLib, doc, page, kept = [page]) {
  try {
    const { PDFArray, PDFDict, PDFName, PDFRef } = pdfLib;
    const key = PDFName.of('Annots');
    const annots = page.node.lookupMaybe(key, PDFArray);
    if (!annots) return;
    const stays = annots.asArray().filter((entry) => {
      const link = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
      const opens = link instanceof PDFDict ? pageOpened(pdfLib, doc, link) : null;
      return !opens || kept.some((one) => one.ref === opens);
    });
    if (stays.length === annots.size()) return;
    if (stays.length) page.node.set(key, doc.context.obj(stays));
    else page.node.delete(key);
  } catch { /* it goes out as it came */ }
}

/**
 * A CAD drawing's layers live in its pages, but which of them its maker
 * switched off is said once for the whole file, and `copyPages` leaves that
 * behind: every hidden layer showed in a page copied out (KAL-1055). Call
 * `noteLayers` on the file before its pages are copied, and `keepLayers` on the
 * file they went to after, once for all of them.
 */
const LAYER_NOTE = 'KalVoeLayer';

export function noteLayers(pdfLib, doc) {
  try {
    const { PDFArray, PDFDict, PDFName } = pdfLib;
    const list = doc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict);
    const groups = list?.lookupMaybe(PDFName.of('OCGs'), PDFArray);
    if (!groups) return;
    const view = list.lookupMaybe(PDFName.of('D'), PDFDict);
    const named = (key) => new Set((view?.lookupMaybe(PDFName.of(key), PDFArray)?.asArray() ?? []).map(String));
    const on = named('ON');
    const off = named('OFF');
    const startOff = view?.get(PDFName.of('BaseState')) === PDFName.of('OFF');
    for (const ref of groups.asArray()) {
      const group = doc.context.lookup(ref);
      const hidden = startOff ? !on.has(String(ref)) : off.has(String(ref));
      if (group instanceof PDFDict) group.set(PDFName.of(LAYER_NOTE), PDFName.of(hidden ? 'Off' : 'On'));
    }
  } catch { /* its layers go out as they came */ }
}

export function keepLayers(pdfLib, doc) {
  try {
    const { PDFArray, PDFDict, PDFName } = pdfLib;
    const { context } = doc;
    const note = PDFName.of(LAYER_NOTE);
    const noted = context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.has(note));
    if (!noted.length) return;
    const inside = (owner, key, Kind, empty) => {
      const had = owner.lookupMaybe(PDFName.of(key), Kind);
      if (had) return had;
      owner.set(PDFName.of(key), context.obj(empty));
      return owner.lookup(PDFName.of(key), Kind);
    };
    const list = inside(doc.catalog, 'OCProperties', PDFDict, {});
    const groups = inside(list, 'OCGs', PDFArray, []);
    const view = inside(list, 'D', PDFDict, {});
    const lists = { Off: inside(view, 'OFF', PDFArray, []), On: inside(view, 'ON', PDFArray, []) };
    const order = inside(view, 'Order', PDFArray, []);
    const known = new Set(groups.asArray().map(String));
    for (const [ref, group] of noted) {
      const state = group.get(note) === PDFName.of('Off') ? 'Off' : 'On';
      group.delete(note);
      if (known.has(String(ref))) continue;
      groups.push(ref);
      order.push(ref);
      lists[state].push(ref);
    }
  } catch { /* its layers go out as they came */ }
}
