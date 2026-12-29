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

/**
 * Scanners and plan programs often write one list of pictures for every page
 * of a set. A page taken out of such a set brought the whole list along: the
 * scans of all the pages left out, still readable in the file. This gives the
 * page a list of its own, with only the pictures it draws. A page that can't
 * be read whole stays as it is. Call it before `copyPages`, which copies all
 * the page points to. `pdfLib` comes from the caller: this file runs on the
 * server too.
 */
export function keepOwnPictures(pdfLib, doc, page) {
  try {
    const { PDFDict, PDFName, PDFStream } = pdfLib;
    const N = (name) => PDFName.of(name);
    const leansOnItsPage = (dict, subtype) => dict.get(N('Subtype')) === N(subtype) && !dict.has(N('Resources'));
    const resources = page.node.Resources();
    const pictures = resources?.lookupMaybe(N('XObject'), PDFDict);
    if (!pictures || pictures.keys().length < 2) return;
    const text = pageText(pdfLib, doc, page.node.get(N('Contents')));
    if (text === null) return;
    const names = new Set([...text.matchAll(/\/([^\s()<>[\]{}/%\0]+)/g)].map((match) => N(match[1])));
    const drawn = pictures.entries().filter(([name]) => names.has(name));
    if (drawn.length === pictures.keys().length) return;
    // A drawing or a drawn font with no list of its own reads the page's.
    const fonts = resources.lookupMaybe(N('Font'), PDFDict);
    if (drawn.some(([name]) => {
      const picture = pictures.lookup(name);
      return picture instanceof PDFStream && leansOnItsPage(picture.dict, 'Form');
    })) return;
    if (fonts?.keys().some((name) => {
      const font = fonts.lookup(name);
      return font instanceof PDFDict && leansOnItsPage(font, 'Type3');
    })) return;
    const own = doc.context.obj({});
    for (const [key, value] of resources.entries()) own.set(key, value);
    const kept = doc.context.obj({});
    for (const [name, value] of drawn) kept.set(name, value);
    own.set(N('XObject'), kept);
    page.node.set(N('Resources'), own);
  } catch { /* it goes out as it came */ }
}
