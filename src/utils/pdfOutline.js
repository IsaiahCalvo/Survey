import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { pdfTextString } from './pdfUnicodeText.js';
import { keepTagInSight } from './pdfPagePresentation.js';

/**
 * The PDF with `bookmarks` (the Bookmarks panel's list, 1-based pages) as its
 * outline, in place of the one it had. Groups keep what is in them.
 */
export async function withBookmarkOutline(bytes, bookmarks) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  writeBookmarkOutline(doc, bookmarks);
  return doc.save({ updateFieldAppearances: false, addDefaultPage: false, ...keepTagInSight(doc) });
}

export function writeBookmarkOutline(doc, bookmarks) {
  const { context, catalog } = doc;
  const pages = doc.getPages();
  const list = (bookmarks || []).filter((bookmark) => bookmark?.id);
  const ids = new Set(list.map(({ id }) => id));
  const childrenOf = new Map();
  for (const bookmark of list) {
    const parent = ids.has(bookmark.parentId) && bookmark.parentId !== bookmark.id ? bookmark.parentId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) || []), bookmark]);
  }
  const old = catalog.get(PDFName.of('Outlines'));
  dropOutline(context, old);
  catalog.delete(PDFName.of('Outlines'));
  const rootRef = context.nextRef();
  const root = context.obj({ Type: 'Outlines' });
  const seen = new Set();
  // Returns how many entries show under `parent` while it is open.
  const fill = (parentRef, parent, id) => {
    const items = (childrenOf.get(id) || []).filter((bookmark) => !seen.has(bookmark.id))
      .map((bookmark, index) => ({ bookmark, index }))
      .sort((a, b) => (a.bookmark.order || 0) - (b.bookmark.order || 0) || a.index - b.index)
      .map(({ bookmark }) => ({ bookmark, ref: context.nextRef(), dict: context.obj({}) }));
    items.forEach(({ bookmark }) => seen.add(bookmark.id));
    let shown = 0;
    items.forEach(({ bookmark, ref, dict }, index) => {
      dict.set(PDFName.of('Title'), pdfTextString(String(bookmark.name || 'Untitled')));
      dict.set(PDFName.of('Parent'), parentRef);
      if (index > 0) dict.set(PDFName.of('Prev'), items[index - 1].ref);
      if (index < items.length - 1) dict.set(PDFName.of('Next'), items[index + 1].ref);
      const page = pages[Number(bookmark.pageIds?.[0]) - 1];
      if (page) dict.set(PDFName.of('Dest'), context.obj([page.ref, PDFName.of('Fit')]));
      shown += 1 + fill(ref, dict, bookmark.id);
      context.assign(ref, dict);
    });
    if (items.length) {
      parent.set(PDFName.of('First'), items[0].ref);
      parent.set(PDFName.of('Last'), items[items.length - 1].ref);
      parent.set(PDFName.of('Count'), context.obj(shown));
    }
    return shown;
  };
  if (!fill(rootRef, root, null)) return;
  context.assign(rootRef, root);
  catalog.set(PDFName.of('Outlines'), rootRef);
}

// The entries of the outline that was there, so none of its words stay in the file.
function dropOutline(context, ref, seen = new Set()) {
  if (!ref || seen.has(String(ref))) return;
  seen.add(String(ref));
  const dict = context.lookup(ref);
  if (!(dict instanceof PDFDict) || dict instanceof PDFArray) return;
  let child = dict.get(PDFName.of('First'));
  while (child && !seen.has(String(child))) {
    const next = context.lookup(child)?.get?.(PDFName.of('Next'));
    dropOutline(context, child, seen);
    child = next;
  }
  if (typeof ref.objectNumber === 'number') context.delete(ref);
}
