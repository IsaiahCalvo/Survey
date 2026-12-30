// A link from one page of a set to another still goes there when Survey holds each page as its own file (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { linkPages } from '../src/suite/pageLinks.js';
import { markPrint } from '../src/suite/surveyMarkup.js';
import { openWalkSheets, walkFromJobFile } from '../src/suite/walkSheets.js';
import { documentLinkHref, onDocumentLink, openDocumentLink, readDocumentLink, takeDocumentPage } from '../src/utils/documentLink.js';
import { linkGoToLabel } from '../src/utils/linkTool.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const box = (y) => [[0.8, y], [0.9, y], [0.9, y + 0.1], [0.8, y + 0.1]].map(([x, at]) => ({ x, y: at }));
const link = (id, pageId, to, y = 0.1) => ({ kind: 'markup', id, pageId, shape: 'link', points: box(y), link: to, color: '#0066d4', style: { width: 2, opacity: 1, link: 'dashed' } });
const job = (sourceApp, annotations, pages = ['A', 'B', 'C']) => ({
  format: 'kalvoe.job', version: 1, sourceApp, job: { suiteJobId: 'job-1', name: 'Set', source: { app: sourceApp, nativeId: 'job-1' } },
  pages: pages.map((pageId, index) => ({ pageId, file: `pages/${pageId}.pdf`, pageIndex: 0, widthPt: 1000, heightPt: 500, title: pageId, source: { app: sourceApp, nativeId: sourceApp === 'walkthru' ? `f${index < 2 ? 1 : 2}:${index < 2 ? index : 0}` : pageId } })),
  items: [], annotations,
});

function project() {
  const docs = new Map();
  let n = 0;
  const openDoc = async (id) => {
    const doc = docs.get(id);
    return {
      getSurveyMarkers: () => ({}), applySurveyMarkers: () => {},
      getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; doc.writes += 1; },
      getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; },
    };
  };
  const bring = (walk, more = {}) => sendWalkToProject({
    supabase: null, walk, categoryFor: {}, download: async () => ({ data: new Blob(['pdf']), error: null }),
    addPdfToProject: async (_file, name, _floor, known) => {
      const id = more.idOf?.(name) || known?.id || name;
      if (!docs.has(id)) docs.set(id, { id, byPage: {}, meta: {}, writes: 0 });
      return { id };
    },
    pageSizes: async () => () => PAGE, openDoc, newId: () => `id-${++n}`, importMarkups: importJobMarkups, linkPages, ...more,
  });
  const goes = (sourceId) => {
    for (const doc of docs.values()) {
      const entry = (doc.meta[JOB_MARKUPS_META] || []).find((one) => one.sourceId === sourceId);
      const object = entry && Object.values(doc.byPage).flatMap((page) => page.objects).find((one) => one.id === entry.id);
      if (object) return { doc, entry, object, link: object.data.link, to: object.data.link?.href && readDocumentLink(object.data.link.href) };
    }
    return null;
  };
  return { docs, bring, goes };
}
const named = (docs, pageId) => [...docs.keys()].find((name) => new RegExp(`\\b${pageId}\\b`).test(name));

test('a link between Plot sheets opens the other sheet, once every sheet is in', async () => {
  const p = project();
  const plot = jobToWalk(job('plot', [
    link('next', 'A', { kind: 'page', pageId: 'B' }), link('back', 'B', { kind: 'area', pageId: 'A', rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } }),
    link('own', 'A', { kind: 'page', pageId: 'A' }, 0.3), link('web', 'A', { kind: 'url', href: 'https://example.com/spec' }, 0.5),
  ]), []);
  await p.bring(plot);
  assert.deepEqual(p.goes('next').to, { documentId: named(p.docs, 'B'), pageNumber: 1 });
  assert.deepEqual(p.goes('back').to, { documentId: named(p.docs, 'A'), pageNumber: 1 });
  assert.deepEqual(p.goes('own').link, { kind: 'page', page: 1 });
  assert.equal(p.goes('web').link.href, 'https://example.com/spec');
  const { object, entry } = p.goes('next');
  assert.equal(object.data.linkStyle, 'dashed');
  assert.equal(markPrint(object, PAGE), entry.print, 'Plot is not told the field changed it');

  // The same job again writes nothing.
  const writes = [...p.docs.values()].map((doc) => doc.writes);
  await p.bring(plot);
  assert.deepEqual([...p.docs.values()].map((doc) => doc.writes), writes);
});

test('a link follows a sheet that became a new file, and stays where the field sent it', async () => {
  const p = project();
  const plot = jobToWalk(job('plot', [link('next', 'A', { kind: 'page', pageId: 'B' }), link('other', 'A', { kind: 'page', pageId: 'C' }, 0.3)]), []);
  await p.bring(plot);
  p.goes('other').object.data.link = { kind: 'url', href: 'https://example.com/mine' };
  await p.bring(plot, { idOf: (name) => (name === named(p.docs, 'B') ? 'newer-B' : null) });
  assert.equal(p.goes('next').to.documentId, 'newer-B');
  assert.equal(p.goes('other').link.href, 'https://example.com/mine');
});

test('a link the field deleted is not made again', async () => {
  const p = project();
  const plot = jobToWalk(job('plot', [link('next', 'A', { kind: 'page', pageId: 'B' })]), []);
  await p.bring(plot);
  const { doc } = p.goes('next');
  doc.byPage = { 1: { objects: [] } };
  await p.bring(plot);
  assert.deepEqual(doc.byPage[1].objects, []);
});

test('a walk: by page number in its own drawing, by file to another, and to each page when they are apart', async () => {
  const pdf = async (count) => { const out = await PDFDocument.create({ updateMetadata: false }); for (let i = 0; i < count; i += 1) out.addPage([1000, 500 + i]); return new Blob([await out.save()]); };
  const manifest = job('walkthru', [link('in', 'A', { kind: 'page', pageId: 'B' }), link('out', 'B', { kind: 'page', pageId: 'C' }), link('home', 'C', { kind: 'page', pageId: 'B' })]);
  const one = await pdf(1);
  const { walk, download } = walkFromJobFile(jobToWalk(manifest, []), manifest, async () => ({ data: one, error: null }));
  assert.equal(walk.floors.length, 2);
  const p = project();
  await p.bring(walk, { download });
  assert.deepEqual(p.goes('in').link, { kind: 'page', page: 2 });
  const [first, second] = [...p.docs.keys()];
  assert.deepEqual(p.goes('out').to, { documentId: second, pageNumber: 1 });
  assert.deepEqual(p.goes('home').to, { documentId: first, pageNumber: 2 });

  // Each page in a file of its own.
  const apart = project();
  walk.floors[0] = { ...walk.floors[0], pageNames: ['A.pdf', 'B.pdf'] };
  await apart.bring(walk, { download, place: openWalkSheets({ files: [], readFile: async () => null }) });
  assert.deepEqual(apart.goes('in').to, { documentId: 'B.pdf', pageNumber: 1 });
  assert.deepEqual(apart.goes('home').to, { documentId: 'B.pdf', pageNumber: 1 });
});

test('a document link opens in the app, at its page, or not at all', () => {
  const href = documentLinkHref('d 1', 3);
  assert.deepEqual(readDocumentLink(href), { documentId: 'd 1', pageNumber: 3 });
  assert.equal(readDocumentLink('https://example.com/?docId=1'), null);
  assert.equal(readDocumentLink('https://survey.kalvoe.com/?docId=1&comment=2'), null);
  assert.equal(readDocumentLink('not a link'), null);
  assert.equal(linkGoToLabel({ kind: 'url', href: documentLinkHref('d1', 3) }), 'Go to drawing');
  assert.equal(linkGoToLabel({ kind: 'url', href: 'https://example.com/spec' }), 'Go to example.com/spec');

  assert.equal(openDocumentLink(href), false, 'nothing to open it with');
  const opened = [];
  const stop = onDocumentLink(({ documentId }) => { opened.push(documentId); return documentId === 'd 1'; });
  assert.equal(openDocumentLink(href), true);
  assert.equal(takeDocumentPage('other'), null);
  assert.equal(takeDocumentPage('d 1'), 3);
  assert.equal(takeDocumentPage('d 1'), null, 'once');
  assert.equal(openDocumentLink(documentLinkHref('gone')), false, 'one this person has no list row for');
  stop();
  assert.equal(openDocumentLink(href), false);
  assert.deepEqual(opened, ['d 1', 'gone']);
});
