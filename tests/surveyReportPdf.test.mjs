// Nightly 'survey-report': the report as a PDF, block by block from the
// template's report kit, with tables that page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import * as PDFLib from 'pdf-lib';
import { buildSurveyReportPdf, surveyReportPdfFileName } from '../src/services/surveyReportPdf.js';
import { getReportKit } from '../src/services/reportKits/index.js';

const cats = ['Doors', 'Fire extinguishers — level 2 east wing', 'Cameras', 'Card readers'];
const template = {
  name: 'Fire & Life Safety',
  modules: [{ id: 'm', name: 'M', categories: cats.map((n, i) => ({ id: `c${i}`, name: n, checklist: [{ id: 'a', text: 'Mounted' }, { id: 'b', text: 'Tag current' }] })) }],
};
const markers = {};
for (let i = 0; i < 60; i++) {
  markers[`x${i}`] = {
    // A name the standard PDF fonts cannot draw still makes a report.
    name: `Item ${i} 中`,
    categoryId: `c${i % 4}`,
    checklistResponses: i % 3 === 0 ? { a: { selection: 'Y' }, b: { selection: 'N' } } : i % 3 === 1 ? { a: { selection: 'Y' } } : {},
  };
}

const pages = async (kitId, input = { template, markers }) => {
  const bytes = await buildSurveyReportPdf(PDFLib, { ...input, documentName: 'Plan A.pdf', kit: getReportKit(kitId) });
  if (process.env.SURVEY_REPORT_PDF_OUT) writeFileSync(`${process.env.SURVEY_REPORT_PDF_OUT}/${kitId}.pdf`, bytes);
  return (await PDFLib.PDFDocument.load(bytes)).getPageCount();
};

test('each report layout draws its blocks; long issue lists page', async () => {
  // Cover, Progress (tiles + bars), By category, Issues (20 items, 2 pages).
  assert.equal(await pages('full-report'), 5);
  assert.equal(await pages('progress-report'), 3);
  assert.equal(await pages('issues-report'), 3);
});

test('an empty survey still makes a report', async () => {
  assert.equal(await pages('full-report', { template, markers: {} }), 3);
  assert.equal(surveyReportPdfFileName({ name: 'A/B: C' }), 'A B C report.pdf');
});

test('an issue row taller than a page is split across pages, nothing dropped', async () => {
  const checklist = Array.from({ length: 120 }, (_, i) => ({ id: `q${i}`, text: `Question number ${i} about the door hardware` }));
  const big = { name: 'Big', modules: [{ id: 'm', name: 'M', categories: [{ id: 'c', name: 'Doors', checklist }] }] };
  const responses = Object.fromEntries(checklist.map((q) => [q.id, { selection: 'N' }]));
  const bytes = await buildSurveyReportPdf(PDFLib, { template: big, markers: { x: { name: 'D-1', categoryId: 'c', checklistResponses: responses } }, kit: getReportKit('issues-report') });
  const doc = await PDFLib.PDFDocument.load(bytes);
  // Cover, then the one tall Issues row over several pages.
  assert.ok(doc.getPageCount() >= 3, `pages: ${doc.getPageCount()}`);
  if (process.env.SURVEY_REPORT_PDF_OUT) writeFileSync(`${process.env.SURVEY_REPORT_PDF_OUT}/tall-row.pdf`, bytes);
});

// KAL-971: names in other scripts printed as "?" in the report.
const drawnText = async (bytes) => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
  let out = '';
  for (let n = 1; n <= doc.numPages; n += 1) {
    out += `${(await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join('')}\n`;
  }
  return out;
};

test('names in other scripts print as typed, and a long one wraps with nothing lost', async () => {
  const long = '消防栓检查记录'.repeat(20);
  const other = {
    name: 'Проверка дверей',
    modules: [{ id: 'm', name: 'M', categories: [{ id: 'c', name: 'Łódź 防火門', checklist: [{ id: 'q', text: 'Замок ✓ → 5″' }] }] }],
  };
  const items = {
    a: { name: 'Θύρα 1', categoryId: 'c', checklistResponses: { q: { selection: 'N' } } },
    b: { name: long, categoryId: 'c', checklistResponses: { q: { selection: 'N' } } },
  };
  const bytes = await buildSurveyReportPdf(PDFLib, { template: other, markers: items, kit: getReportKit('full-report') });
  if (process.env.SURVEY_REPORT_PDF_OUT) writeFileSync(`${process.env.SURVEY_REPORT_PDF_OUT}/scripts.pdf`, bytes);
  const drawn = await drawnText(bytes);
  for (const word of ['Проверка', 'дверей', 'Łódź', '防火門', 'Θύρα', 'Замок', '✓', '→', '″']) {
    assert.ok(drawn.includes(word), `"${word}" is on the page`);
  }
  assert.equal(drawn.match(/[消防栓检查记录]/g).filter((c) => c === '栓').length, 20, 'every character of the long name is drawn');
  assert.ok(!drawn.includes('?'), 'no letter became a "?"');
});

test('a plain Latin report embeds no extra font', async () => {
  const plain = { x: { name: 'Door 1 – naïve “A”', categoryId: 'c0', checklistResponses: { b: { selection: 'N' } } } };
  const bytes = await buildSurveyReportPdf(PDFLib, { template, markers: plain, kit: getReportKit('full-report') });
  assert.ok(bytes.length < 20000, `size: ${bytes.length}`);
});
