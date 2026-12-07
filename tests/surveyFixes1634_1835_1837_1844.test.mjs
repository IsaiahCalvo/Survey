import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { onRequest as middleware } from '../functions/_middleware.js';
import { stampMeasure, applyMeasureEdit } from '../src/utils/measure/measureScale.js';
import { customMeasureScale } from '../src/utils/measure/measureFormat.js';
import { dimensionMarkLayout } from '../src/utils/measure/dimensionLayout.js';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

const root = path.resolve(process.cwd());
const readSite = (rel) => fs.readFileSync(path.join(root, 'public', 'kal-voe', rel), 'utf8');

function extractTextOps(streamText) {
  const blocks = streamText.match(/BT[\s\S]*?ET/g) || [];
  return blocks.map((block) => {
    const tf = block.match(/\/[^\s]+\s+([\d.]+)\s+Tf/);
    const tm = block.match(/([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+Tm/);
    const hexMatch = block.match(/<([0-9A-Fa-f]+)>\s+Tj/);
    const text = hexMatch ? Buffer.from(hexMatch[1], 'hex').toString('latin1') : '';
    return {
      fontSize: tf ? Number(tf[1]) : null,
      x: tm ? Number(tm[5]) : null,
      y: tm ? Number(tm[6]) : null,
      text,
    };
  }).filter((op) => op.text);
}

function extractHorizontalLineBreaks(streamText, targetY) {
  // Find red horizontal strokes at targetY (tolerance 1 pt) to verify the caption gap.
  const segments = [];
  const re = /([\d.-]+)\s+([\d.-]+)\s+m\s+([\d.-]+)\s+([\d.-]+)\s+l\s+S/g;
  let m;
  while ((m = re.exec(streamText)) !== null) {
    const x1 = Number(m[1]);
    const y1 = Number(m[2]);
    const x2 = Number(m[3]);
    const y2 = Number(m[4]);
    if (Math.abs(y1 - targetY) < 1 && Math.abs(y2 - targetY) < 1 && Math.abs(x2 - x1) > 10) {
      segments.push([Math.min(x1, x2), Math.max(x1, x2)]);
    }
  }
  return segments.sort((a, b) => a[0] - b[0]);
}

async function blankPdfFile(width, height) {
  const src = await PDFDocument.create();
  src.addPage([width, height]);
  const bytes = await src.save();
  return {
    name: 'sheet.pdf',
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

function decodePageStreams(doc, pageIndex = 0) {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  const refs = contents?.asArray ? contents.asArray() : [contents];
  return refs.map((ref) => {
    const obj = doc.context.lookup(ref);
    if (!obj?.contents) return '';
    try {
      return zlib.inflateSync(obj.contents).toString('latin1');
    } catch {
      return Buffer.from(obj.contents).toString('latin1');
    }
  }).join('\n');
}

test('#1634: dimension measure label and length export side-by-side at a readable size without overlap or line collision', async () => {
  const scale = customMeasureScale({ paper: '0.25', paperUnit: 'in', realText: "1'", display: 'ftin', precision: 16 });
  const sheetW = 2592;
  const sheetH = 1728;
  const baseLine = {
    type: 'line',
    tool: 'line',
    id: 'dim-classrooms',
    x1: -290,
    y1: 0,
    x2: 290,
    y2: 0,
    left: 890,
    top: 446,
    width: 580,
    height: 0,
    originX: 'center',
    originY: 'center',
    stroke: '#ff0000',
    strokeWidth: 2,
    opacity: 1,
  };
  const namedDim = applyMeasureEdit(stampMeasure(baseLine, 'length', scale, { dim: true }), { label: 'QA6-edit2' });

  // Also test a wide uppercase label on a standard sheet where naive 0.55em underestimates Helvetica width.
  const wideLine = {
    ...baseLine,
    id: 'dim-wide',
    x1: -220,
    y1: 0,
    x2: 220,
    y2: 0,
    left: 300,
    top: 200,
    width: 440,
  };
  const wideDim = applyMeasureEdit(stampMeasure(wideLine, 'length', scale, { dim: true }), { label: 'CLASSROOMS WIDTH' });

  const { log, warn, error } = console;
  const origWin = globalThis.window;
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  globalThis.window = {};
  let flatBytes;
  let annotBytes;
  let wideAnnotBytes;
  try {
    flatBytes = await savePDFWithFlattenedRegularAnnotationsForPrint(
      await blankPdfFile(sheetW, sheetH),
      { 1: { objects: [namedDim] } },
      { 1: { width: sheetW, height: sheetH } },
      { returnBytes: true, actionType: 'pdf-print-flattened-regular-annotations', documentId: 'repro-1634' },
    );
    annotBytes = await savePDFWithAnnotationsPdfLib(
      await blankPdfFile(sheetW, sheetH),
      { 1: { objects: [namedDim] } },
      { 1: { width: sheetW, height: sheetH } },
      null,
      { returnBytes: true, actionType: 'pdf-export', documentId: 'repro-1634-annot' },
    );
    wideAnnotBytes = await savePDFWithAnnotationsPdfLib(
      await blankPdfFile(612, 792),
      { 1: { objects: [wideDim] } },
      { 1: { width: 612, height: 792 } },
      null,
      { returnBytes: true, actionType: 'pdf-export', documentId: 'repro-1634-wide' },
    );
  } finally {
    console.log = log;
    console.warn = warn;
    console.error = error;
    globalThis.window = origWin;
  }

  // What the screen draws for this mark (no page size, no PDF font): the
  // export must use the same size and the same lines (tester, PR 2009).
  const screenLayout = dimensionMarkLayout(namedDim, { x1: -290, y1: 0, x2: 290, y2: 0 });
  assert.equal(screenLayout.lines.length, 1, 'the screen joins label and length on one line');

  // 1) Flattened export on 36"x24" sheet: label and length sit side-by-side on one line, at the screen's size.
  const flatDoc = await PDFDocument.load(flatBytes);
  const flatOps = extractTextOps(decodePageStreams(flatDoc, 0));
  assert.equal(flatOps.length, 1, `expected label and length on one side-by-side line, got ${JSON.stringify(flatOps)}`);
  assert.ok(flatOps[0].text.includes('QA6-edit2') && /32'-/.test(flatOps[0].text), `caption must contain both label and length: ${flatOps[0].text}`);
  assert.equal(flatOps[0].fontSize, screenLayout.fontPt, `export caption must match the screen size (${screenLayout.fontPt} pt), got ${flatOps[0].fontSize}`);

  // 2) Annotated PDF /AP export on 36"x24" sheet matches flattened export.
  const annotDoc = await PDFDocument.load(annotBytes);
  const annots = annotDoc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).asArray().map((r) => annotDoc.context.lookup(r));
  const lineAnnot = annots.find((d) => d instanceof PDFDict && d.get(PDFName.of('Subtype'))?.toString() === '/Line');
  const apContent = Buffer.from(decodePDFRawStream(lineAnnot.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'))).decode()).toString('latin1');
  const apOps = extractTextOps(apContent);
  assert.equal(apOps.length, 1, `annotated /AP should render label and length side-by-side: ${JSON.stringify(apOps)}`);
  assert.equal(apOps[0].fontSize, screenLayout.fontPt, `annotated /AP caption must match the screen size (${screenLayout.fontPt} pt), got ${apOps[0].fontSize}`);

  // 3) Wide uppercase label: the dimension line break gap must clear the real Helvetica width.
  const wideDoc = await PDFDocument.load(wideAnnotBytes);
  const wideAnnots = wideDoc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).asArray().map((r) => wideDoc.context.lookup(r));
  const wideLineAnnot = wideAnnots.find((d) => d instanceof PDFDict && d.get(PDFName.of('Subtype'))?.toString() === '/Line');
  const wideApContent = Buffer.from(decodePDFRawStream(wideLineAnnot.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'))).decode()).toString('latin1');
  const wideOps = extractTextOps(wideApContent);
  const probeDoc = await PDFDocument.create();
  const helv = await probeDoc.embedFont(StandardFonts.Helvetica);
  const actualTextWidth = helv.widthOfTextAtSize(wideOps[0].text, wideOps[0].fontSize);
  const linePdfY = 792 - (200 - 15.31);
  const segs = extractHorizontalLineBreaks(wideApContent, linePdfY);
  assert.equal(segs.length, 2, `wide label should split the 440pt dimension line into 2 segments: ${JSON.stringify(segs)}`);
  const gap = segs[1][0] - segs[0][1];
  assert.ok(gap >= actualTextWidth + 4, `dimension line gap (${gap.toFixed(2)} pt) must clear real Helvetica width (${actualTextWidth.toFixed(2)} pt)`);

  // 4) Short span fallback: wraps cleanly into 2 lines with generous vertical separation (>= 1.3x fontPt).
  const shortDim = applyMeasureEdit(
    stampMeasure({ ...baseLine, x1: -40, x2: 40, width: 80 }, 'length', scale, { dim: true }),
    { label: 'Classrooms North Wall' },
  );
  const shortLayout = dimensionMarkLayout(shortDim, { x1: 100, y1: 100, x2: 180, y2: 100 });
  assert.equal(shortLayout.lines.length, 2, 'short span keeps 2 lines when side-by-side does not fit');
  assert.ok(shortLayout.lineHeight >= shortLayout.fontPt * 1.3, `stacked lines need generous spacing (>= 1.3x), got ${shortLayout.lineHeight / shortLayout.fontPt}`);
});

test('#1835: kalvoe.com Privacy and Terms serve HTTP 200 Kal Voe pages with no redirect loop (including conditional 304/308) and clean footer links', async () => {
  // 1) Simulate Cloudflare Pages Pretty URLs + browser conditional If-None-Match returning 304 on pretty paths.
  //    Before the fix, fetchHtmlAsset forwards If-None-Match, gets 304 (not ok), falls through to next(),
  //    and hits Pages Pretty URLs' 308 redirect.
  const prettyConditionalEnv = {
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (req.headers.get('if-none-match')) {
          return new Response(null, { status: 304 });
        }
        if (p === '/kal-voe/privacy/' || p === '/kal-voe/privacy') {
          return new Response('<title>Privacy Policy | Kal Voe</title><h1>Privacy Policy</h1>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (p === '/kal-voe/terms/' || p === '/kal-voe/terms') {
          return new Response('<title>Terms of Service | Kal Voe</title><h1>Terms of Service</h1>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (p === '/privacy.html') return new Response(null, { status: 308, headers: { Location: '/privacy' } });
        if (p === '/terms.html') return new Response(null, { status: 308, headers: { Location: '/terms' } });
        if (p === '/privacy') return new Response('<title>Privacy Policy — Survey</title>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        if (p === '/terms') return new Response('<title>Terms of Service — Survey</title>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return new Response('missing', { status: 404 });
      },
    },
  };

  for (const [p, expectedTitle] of [
    ['/privacy', 'Privacy Policy | Kal Voe'],
    ['/privacy.html', 'Privacy Policy | Kal Voe'],
    ['/terms', 'Terms of Service | Kal Voe'],
    ['/terms.html', 'Terms of Service | Kal Voe'],
  ]) {
    const res = await middleware({
      request: new Request(`https://kalvoe.com${p}`, { headers: { 'If-None-Match': '"stale-etag"' } }),
      env: prettyConditionalEnv,
      next: async () => new Response(null, { status: 308, headers: { Location: p.replace('.html', '') } }),
    });
    assert.equal(res.status, 200, `kalvoe.com${p} must return 200 with zero redirects even with If-None-Match`);
    const body = await res.text();
    assert.ok(body.includes(expectedTitle), `kalvoe.com${p} must serve Kal Voe legal page`);
  }

  // 2) No Kal Voe legal text ships yet (new legal wording waits for the
  //    owner), so kalvoe.com falls back to Survey's approved pages: still 200,
  //    still no redirect loop, even with If-None-Match. Footer links stay on
  //    /privacy.html and /terms.html, which the middleware serves directly.
  const noSuiteLegalEnv = {
    ASSETS: {
      fetch: async (req) => {
        if (req.headers.get('if-none-match')) return new Response(null, { status: 304 });
        const p = new URL(req.url).pathname;
        if (p.startsWith('/kal-voe/privacy') || p.startsWith('/kal-voe/terms')) return new Response('missing', { status: 404 });
        return prettyConditionalEnv.ASSETS.fetch(req);
      },
    },
  };
  for (const [p, expectedTitle] of [
    ['/privacy', 'Privacy Policy — Survey'],
    ['/privacy.html', 'Privacy Policy — Survey'],
    ['/terms', 'Terms of Service — Survey'],
    ['/terms.html', 'Terms of Service — Survey'],
  ]) {
    const res = await middleware({
      request: new Request(`https://kalvoe.com${p}`, { headers: { 'If-None-Match': '"stale-etag"' } }),
      env: noSuiteLegalEnv,
      next: async () => new Response(null, { status: 308, headers: { Location: p.replace('.html', '') } }),
    });
    assert.equal(res.status, 200, `kalvoe.com${p} falls back to Survey's page with no redirect`);
    assert.ok((await res.text()).includes(expectedTitle), `kalvoe.com${p} serves Survey's approved legal page`);
  }
  assert.ok(!fs.existsSync(path.join(root, 'public', 'kal-voe', 'privacy', 'index.html')), 'no unapproved Kal Voe privacy text is built');
  assert.ok(!fs.existsSync(path.join(root, 'public', 'kal-voe', 'terms', 'index.html')), 'no unapproved Kal Voe terms text is built');

  const homeHtml = readSite('index.html');
  const footer = homeHtml.match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(footer, /href="\/privacy\.html">Privacy<\/a>/);
  assert.match(footer, /href="\/terms\.html">Terms<\/a>/);
});

function runBuyPageScript({ search = '', referrer = '' } = {}) {
  const buyHtml = readSite('buy/index.html');
  const suiteJs = readSite('static/suite.js');
  const configText = buyHtml.match(/<script type="application\/json" id="kv-config">([\s\S]*?)<\/script>/)[1];

  const makeEl = (extra = {}) => ({
    hidden: false,
    disabled: false,
    textContent: '',
    href: '',
    value: '',
    checked: false,
    dataset: {},
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    setAttribute() {},
    removeAttribute() {},
    toggleAttribute() {},
    hasAttribute() { return false; },
    closest() { return null; },
    ...extra,
  });

  const radios = ['suite', 'walkthru', 'plot', 'survey'].map((v) => makeEl({ value: v }));
  const elements = {
    '#buy': makeEl({ querySelectorAll: (s) => (s === 'input[name="plan"]' ? radios : []) }),
    '#kv-config': makeEl({ textContent: configText }),
    '#buy-go': makeEl(),
    '#buy-open': makeEl(),
    '#buy-error': makeEl(),
    '#buy-email': makeEl(),
    '#sum-name': makeEl(),
    '#sum-unit': makeEl(),
    '#sum-total': makeEl(),
    '#sum-note': makeEl(),
    '#buy-how': makeEl(),
  };

  const docListeners = {};
  const document = {
    referrer,
    hidden: false,
    documentElement: { dataset: {} },
    querySelector: (s) => elements[s] || null,
    querySelectorAll: (s) => (s === 'input[name="plan"]' ? radios : []),
    addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
    dispatchEvent: (ev) => { (docListeners[ev.type] || []).forEach((fn) => fn(ev)); },
  };
  const location = { origin: 'https://kalvoe.com', search, assign: () => { throw new Error('no navigation in unit test'); } };
  const sandbox = {
    window: { matchMedia: () => ({ matches: false, addEventListener: () => {} }) },
    document,
    location,
    URL,
    URLSearchParams,
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    fetch: () => { throw new Error('buy repro test must never call Stripe/checkout'); },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  vm.runInNewContext(suiteJs, sandbox);
  const selected = radios.find((r) => r.checked)?.value;
  return {
    selected,
    summaryName: elements['#sum-name'].textContent,
    openLabel: elements['#buy-open'].textContent,
    goHidden: elements['#buy-go'].hidden,
  };
}

test('#1837: footer "Buy one app" from Walkthru and Plot selects that app on /buy, never defaulting to Survey', () => {
  const walkthruFooter = readSite('walkthru/index.html').match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(walkthruFooter, /href="\/buy\?app=walkthru">Buy one app<\/a>/);
  const fromWalkthruQuery = runBuyPageScript({ search: '?app=walkthru', referrer: 'https://kalvoe.com/walkthru' });
  assert.equal(fromWalkthruQuery.selected, 'walkthru');
  assert.equal(fromWalkthruQuery.summaryName, 'Walkthru Pro');

  // Plot footer links to /buy (no ?app=plot checkout link); arriving from /plot preselects Plot, not Survey.
  const plotFooter = readSite('plot/index.html').match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(plotFooter, /href="\/buy">Buy one app<\/a>/);
  const fromPlotReferrer = runBuyPageScript({ search: '', referrer: 'https://kalvoe.com/plot' });
  assert.equal(fromPlotReferrer.selected, 'plot', `arriving from /plot must preselect plot, got ${fromPlotReferrer.selected}`);
  assert.equal(fromPlotReferrer.summaryName, 'Plot');
  assert.equal(fromPlotReferrer.openLabel, 'Open Plot, free');
  assert.equal(fromPlotReferrer.goHidden, true);

  // Header "Buy" from Walkthru (no query string) also respects the Walkthru page referrer.
  const fromWalkthruReferrer = runBuyPageScript({ search: '', referrer: 'https://kalvoe.com/walkthru' });
  assert.equal(fromWalkthruReferrer.selected, 'walkthru', `arriving from /walkthru must preselect walkthru, got ${fromWalkthruReferrer.selected}`);
});

test('#1844: kalvoe.com/buy CSS prevents 390px horizontal overflow and clipping of the order card and checkout CTA', () => {
  const css = readSite('static/suite.css');

  // 1) Grid tracks must use minmax(0, ...) and children + fieldset must set min-width: 0 to stop track blowout.
  assert.match(css, /\.buy\{[^}]*grid-template-columns:minmax\(0,1\.4fr\)\s+minmax\(0,1fr\)/, '.buy desktop tracks must clamp with minmax(0, ...)');
  assert.match(css, /\.buy>\*,\.buy fieldset\{[^}]*min-width:0/, '.buy children and fieldset must set min-width:0');
  assert.match(css, /@media \(max-width:900px\)\{[^}]*\.buy\{[^}]*grid-template-columns:minmax\(0,1fr\)/, '.buy mobile grid must use minmax(0,1fr)');
  assert.match(css, /@media \(max-width:900px\)\{[^}]*\.summary\{[^}]*position:static/, '.summary must not stay sticky when stacked on mobile');

  // 2) At 390px (<= 600px), choice cards unwrap from the cramped 4-column nowrap row and CTA/summary rows can wrap cleanly.
  const narrowBlock = css.match(/@media \(max-width:600px\)\{([\s\S]*?)\n\}/);
  assert.ok(narrowBlock, 'suite.css must include a @media (max-width:600px) block for narrow 390px phones');
  const narrow = narrowBlock[1];
  assert.match(narrow, /\.choice label\{[^}]*grid-template-columns:auto 36px minmax\(0,1fr\)/, 'narrow .choice label uses 3 columns so title/price never crowd or overflow');
  assert.match(narrow, /\.choice \.p\{[^}]*white-space:normal/, 'narrow .choice .p allows wrapping and moves under the title');
  assert.match(narrow, /\.summary\{[^}]*padding:20px/, 'narrow .summary uses compact 20px padding');
  assert.match(narrow, /\.summary \.btn\{[^}]*white-space:normal/, 'narrow .summary .btn allows wrapping so Continue to checkout never clips');

  // 3) Box-model check at 390px viewport:
  // .wrap (390 - 2*16 = 358px), .choice label fixed cols (18 radio + 36 icon + 2*12 gaps + 2*16 pad + 3 border = 113px -> 245px text col)
  const viewport = 390;
  const wrapInner = viewport - 16 * 2;
  const choiceFixed = 18 + 36 + 12 * 2 + 16 * 2 + 3;
  assert.ok(wrapInner - choiceFixed >= 220, `choice text column at 390px must have >= 220px room (got ${wrapInner - choiceFixed}px)`);
  // .summary inner width (358 - 2*20 - 2 = 316px), button text width for "Continue to checkout" (~175px + 32px pad = 207px <= 316px)
  const summaryInner = wrapInner - 20 * 2 - 2;
  assert.ok(summaryInner >= 300, `summary card inner width at 390px must fit CTA comfortably (got ${summaryInner}px)`);
});
