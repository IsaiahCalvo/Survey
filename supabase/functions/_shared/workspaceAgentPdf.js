import { shownPageBox } from './suite/pdfShownBox.js';
import { WorkspaceToolError } from './workspaceAgentInputs.js';

const MAX_PDF_PAGES = 200;
const MAX_PDF_OBJECTS = 20_000;
const MAX_PDF_STREAMS = 2_000;
const MAX_PDF_DEPTH = 64;
const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_STRUCTURAL_BYTES = 2 * 1024 * 1024;
const rasterFilters = new Set(['/DCTDecode', '/JPXDecode', '/CCITTFaxDecode', '/JBIG2Decode']);
const filterAliases = new Map([
  ['/Fl', '/FlateDecode'], ['/AHx', '/ASCIIHexDecode'], ['/A85', '/ASCII85Decode'],
  ['/LZW', '/LZWDecode'], ['/RL', '/RunLengthDecode'], ['/DCT', '/DCTDecode'], ['/CCF', '/CCITTFaxDecode'],
]);

const keyword = new TextEncoder();
const END_OBJECT = keyword.encode('endobj');
const CROSS_REFERENCE = keyword.encode('xref');

export const pdfStreamBudget = () => ({ remaining: MAX_PDF_BYTES });

export async function pdfPageInfo(bytes, budget = pdfStreamBudget()) {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    throw new WorkspaceToolError('Provide a valid PDF file.');
  }
  const {
    PDFArray, PDFCatalog, PDFName, PDFNumber, PDFObjectStreamParser, PDFPageLeaf,
    PDFPageTree, PDFParser, PDFRawStream, PDFXRefStreamParser, decodePDFRawStream,
  } = await import('pdf-lib');
  const { inflateSync } = await import('node:zlib');
  const name = (key) => PDFName.of(key);
  const read = (dict, key) => {
    const raw = dict.get(name(key));
    const value = dict.context.lookup(raw);
    if (raw && !value) throw new Error('Unresolved PDF stream metadata');
    return value;
  };
  const tooLarge = () => new WorkspaceToolError('PDF streams expand beyond the allowed size (50 MiB total).');
  const charge = (size) => {
    if (!Number.isSafeInteger(size) || size < 0 || size > budget.remaining) throw tooLarge();
    budget.remaining -= size;
  };

  function decodeStream(stream, structural) {
    const { dict } = stream;
    const filter = read(dict, 'Filter');
    const filterCount = filter instanceof PDFArray ? filter.size() : Number(Boolean(filter));
    if (filterCount > 4) throw new WorkspaceToolError('The PDF uses too many filters on one stream.');
    const params = read(dict, 'DecodeParms');
    let data = stream.getContents();
    if (filterCount === 0) charge(data.length);
    for (let index = 0; index < filterCount; index++) {
      const entry = filter instanceof PDFArray ? filter.lookup(index, PDFName) : filter;
      if (!(entry instanceof PDFName)) throw new Error('Invalid PDF stream filter');
      const filterName = filterAliases.get(entry.asString()) ?? entry.asString();
      const limit = Math.min(budget.remaining, structural ? MAX_STRUCTURAL_BYTES : MAX_PDF_BYTES);
      if (rasterFilters.has(filterName)) {
        // Image codecs run in the viewer. Bound their declared raster footprint
        // here, and allow them only as the final filter on a PDF image.
        if (structural || index !== filterCount - 1 || read(dict, 'Subtype') !== name('Image')) {
          throw new Error('Invalid PDF image filter');
        }
        const width = dict.lookup(name('Width'), PDFNumber).asNumber();
        const height = dict.lookup(name('Height'), PDFNumber).asNumber();
        const bits = dict.lookupMaybe(name('BitsPerComponent'), PDFNumber)?.asNumber() ?? 16;
        if (width <= 0 || height <= 0 || ![1, 2, 4, 8, 16].includes(bits)) throw new Error('Invalid PDF image size');
        charge(Math.ceil(width * bits * 4 / 8) * height);
        return data;
      }
      if (limit <= 0) throw tooLarge();
      if (filterName === '/FlateDecode') {
        try {
          data = inflateSync(data, { maxOutputLength: limit });
        } catch (error) {
          if (error.code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
          throw error;
        }
      } else {
        // Decode one stage at a time so no intermediate buffer can exceed
        // the budget. pdf-lib 1.17.1's other decoders grow via ensureBuffer.
        const stage = dict.context.obj({ Filter: name(filterName.slice(1)) });
        const stageParams = params instanceof PDFArray ? params.lookup(index) : params;
        if (stageParams) stage.set(name('DecodeParms'), stageParams);
        const decoder = decodePDFRawStream(PDFRawStream.of(stage, data));
        const grow = decoder.ensureBuffer.bind(decoder);
        decoder.ensureBuffer = (size) => {
          if (size > limit) throw tooLarge();
          return grow(size);
        };
        data = decoder.decode();
      }
      charge(data.length);
    }
    if (structural && data.length > MAX_STRUCTURAL_BYTES) throw tooLarge();
    return data;
  }

  let streamCount = 0;
  let crossReferenceCount = 0;
  let objectCount = 0;
  let valueCount = 0;
  let depth = 0;
  let validationError;
  function countObjects(count) {
    objectCount += count;
    if (!Number.isSafeInteger(count) || count < 0 || objectCount > MAX_PDF_OBJECTS) {
      throw new WorkspaceToolError('The PDF has too many objects.');
    }
  }
  function parseValue(parse) {
    if (++valueCount > 200_000 || depth >= MAX_PDF_DEPTH) {
      throw new WorkspaceToolError('The PDF object structure is too complex.');
    }
    depth++;
    try { return parse(); }
    finally { depth--; }
  }

  class BoundedPdfParser extends PDFParser {
    parseObject() {
      return parseValue(() => {
        const value = super.parseObject();
        if (depth > 1 && value instanceof PDFRawStream) throw new Error('Unexpected nested PDF stream');
        return value;
      });
    }

    // The parser reads objects in file order. It only needs to skip the
    // classic xref table to reach the trailer, so don't build an entry array.
    maybeParseCrossRefSection() {
      this.skipWhitespaceAndComments();
      if (!this.matchKeyword(CROSS_REFERENCE)) return;
      this.skipWhitespaceAndComments();
      while (this.bytes.peek() >= 48 && this.bytes.peek() <= 57) {
        if (++crossReferenceCount > MAX_PDF_OBJECTS) {
          throw new WorkspaceToolError('The PDF cross-reference table is too large.');
        }
        this.parseRawInt();
        this.skipWhitespaceAndComments();
        this.parseRawInt();
        this.skipWhitespaceAndComments();
        const status = this.bytes.peek();
        if (status === 110 || status === 102) this.bytes.next(); // n or f
        this.skipWhitespaceAndComments();
      }
    }

    // pdf-lib 1.17.1 dispatches structural streams here. Check before handing
    // them to its parsers, which otherwise inflate their full output at once.
    async parseIndirectObject() {
      try {
        countObjects(1);
        const ref = this.parseIndirectObjectHeader();
        const object = this.parseObject();
        this.skipWhitespaceAndComments();
        this.matchKeyword(END_OBJECT);
        if (!(object instanceof PDFRawStream)) {
          this.context.assign(ref, object);
          return ref;
        }
        if (++streamCount > MAX_PDF_STREAMS) throw new WorkspaceToolError('The PDF has too many streams.');
        const { dict } = object;
        const type = read(dict, 'Type');
        const isObjectStream = type === name('ObjStm');
        const isXref = type === name('XRef');
        const data = decodeStream(object, isObjectStream || isXref);
        if (!isObjectStream && !isXref) {
          this.context.assign(ref, object);
          return ref;
        }
        const decodedDict = dict.clone();
        decodedDict.delete(name('Filter'));
        decodedDict.delete(name('DecodeParms'));
        const decoded = PDFRawStream.of(decodedDict, data);
        if (isObjectStream) {
          countObjects(dict.lookup(name('N'), PDFNumber).asNumber());
          const first = dict.lookup(name('First'), PDFNumber).asNumber();
          if (!Number.isSafeInteger(first) || first < 0 || first > data.length) throw new Error('Invalid object stream');
          const parser = PDFObjectStreamParser.forStream(decoded);
          const parse = parser.parseObject.bind(parser);
          parser.parseObject = () => parseValue(() => {
            const value = parse();
            if (value instanceof PDFRawStream) throw new Error('Unexpected nested PDF stream');
            return value;
          });
          await parser.parseIntoContext();
        } else {
          const size = dict.lookup(name('Size'), PDFNumber).asNumber();
          const index = dict.lookupMaybe(name('Index'), PDFArray);
          const widths = dict.lookup(name('W'), PDFArray);
          const width = widths.asArray().map((_, i) => widths.lookup(i, PDFNumber).asNumber());
          if (width.length !== 3 || width.some((part) => !Number.isInteger(part) || part < 0 || part > 8)
            || (index && index.size() % 2 !== 0)) throw new Error('Invalid PDF cross-reference stream');
          let entries = index ? 0 : size;
          for (let i = 1; index && i < index.size(); i += 2) {
            const count = index.lookup(i, PDFNumber).asNumber();
            if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid PDF cross-reference count');
            entries += count;
          }
          crossReferenceCount += entries;
          if (!Number.isSafeInteger(entries) || entries < 0 || crossReferenceCount > MAX_PDF_OBJECTS
            || entries * width.reduce((sum, part) => sum + part, 0) > data.length) {
            throw new WorkspaceToolError('The PDF cross-reference table is invalid or too large.');
          }
          PDFXRefStreamParser.forStream(decoded).parseIntoContext();
        }
        return ref;
      } catch (error) {
        validationError = error;
        throw error;
      }
    }
  }

  try {
    const context = await new BoundedPdfParser(bytes, 100, true).parseDocument();
    if (context.lookup(context.trailerInfo.Encrypt)) throw new Error('Encrypted PDF');
    const catalog = context.lookup(context.trailerInfo.Root, PDFCatalog);
    const pages = [];
    const seen = new Set();
    function visit(node, parent, level) {
      if (level >= MAX_PDF_DEPTH || seen.has(node) || node.Parent() !== parent) throw new Error('Invalid PDF page tree');
      seen.add(node);
      if (node instanceof PDFPageTree) {
        const kids = node.Kids();
        for (let i = 0; i < kids.size(); i++) visit(kids.lookup(i, PDFPageTree, PDFPageLeaf), node, level + 1);
      } else {
        if (pages.length >= MAX_PDF_PAGES) throw new WorkspaceToolError('The PDF exceeds 200 pages.');
        const { width, height } = shownPageBox({
          getMediaBox: () => node.MediaBox().asRectangle(),
          getCropBox: () => (node.CropBox() ?? node.MediaBox()).asRectangle(),
        });
        const rotation = ((node.Rotate()?.asNumber() ?? 0) % 360 + 360) % 360;
        if (![width, height].every((value) => Number.isFinite(value) && value > 0)) throw new Error('Invalid PDF page size');
        pages.push(rotation === 90 || rotation === 270
          ? { width: height, height: width, rotation }
          : { width, height, rotation });
      }
    }
    visit(catalog.Pages(), undefined, 0);
    if (pages.length) return pages;
  } catch (error) {
    const cause = validationError ?? error;
    if (cause instanceof WorkspaceToolError) throw cause;
  }
  throw new WorkspaceToolError('Could not read the PDF pages. Check that the PDF opens without a password.');
}
