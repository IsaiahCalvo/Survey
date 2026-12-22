// Nightly 'survey-report': the PowerPoint survey report.
import test from 'node:test';
import assert from 'node:assert/strict';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import {
  buildSurveyReport, surveyReportFileName, surveyReportPlan,
} from '../src/services/surveyReportPptx.js';

const template = {
  name: 'Door Hardware',
  answerSet: [{ value: 'Pass', tone: 'good' }, { value: 'Fail', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  modules: [{ id: 'm', name: 'Installation', categories: [
    { id: 'door', name: 'Door', checklist: [{ id: 'a', text: 'Lock works' }, { id: 'h', text: 'Height', kind: 'number', unit: 'ft' }] },
    { id: 'cam', name: 'Camera', checklist: [{ id: 'c', text: 'Aimed' }] },
    { id: 'empty', name: 'Unused', checklist: [{ id: 'z', text: 'Z' }] },
  ] }],
};
const marker = (name, categoryId, responses) => ({ name, moduleId: 'm', categoryId, checklistResponses: Object.fromEntries(Object.entries(responses).map(([k, v]) => [k, { selection: v }])) });

test('the plan holds the totals, a chart row per used category and the issues', () => {
  const markers = {
    d1: marker('D-1', 'door', { a: 'Pass', h: '8' }),
    d2: marker('D-2', 'door', { a: 'Fail', h: '7' }),
    d3: marker('D-3', 'door', { a: 'Pass' }),
    c1: marker('C-1', 'cam', {}),
  };
  const plan = surveyReportPlan({ template, markers, documentName: 'L2.pdf', when: new Date('2026-10-22T12:00:00') });
  assert.equal(plan.title, 'Door Hardware report');
  assert.match(plan.subtitle, /^L2\.pdf · /);
  assert.deepEqual(plan.tiles.map((t) => t.value), [4, 2, 1, 1, 1]);
  assert.deepEqual(plan.chart.categories, ['Door', 'Camera']);
  assert.deepEqual(plan.chart.series.map((s) => s.values), [[2, 0], [1, 0], [0, 1]]);
  assert.deepEqual(plan.issueRows.map(({ id, ...row }) => row), [{ category: 'Door', item: 'D-2', lines: 'Lock works: Fail', tracking: '', note: '', followUp: '' }]);
  assert.equal(plan.hasFollowUp, false);
});

const slideFiles = (zip) => Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
const build = async (t, markers) => JSZip.loadAsync(await buildSurveyReport(PptxGenJS, { template: t, markers }).write({ outputType: 'nodebuffer' }));

test('issues split over slides by height; the deck is a real PowerPoint file', async () => {
  const markers = {};
  for (let i = 0; i < 30; i++) markers[`d${i}`] = marker(`D-${i}`, 'door', { a: 'Fail' });
  assert.equal(surveyReportPlan({ template, markers }).issueRows.length, 30);
  const zip = await build(template, markers);
  // Cover, progress, by category, then the issues table over more than one slide.
  assert.ok(slideFiles(zip).length >= 5, `got ${slideFiles(zip).length} slides`);
  assert.ok(Object.keys(zip.files).some((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)), 'a native chart');
});

test('one item with very many problem lines carries on to the next slide', async () => {
  const checklist = Array.from({ length: 80 }, (_, i) => ({ id: `q${i}`, text: `Check number ${i} on the door frame and closer` }));
  const big = { ...template, modules: [{ id: 'm', name: 'Installation', categories: [{ id: 'door', name: 'Door', checklist }] }] };
  const zip = await build(big, { d: marker('D-1', 'door', Object.fromEntries(checklist.map((c) => [c.id, 'Fail']))) });
  assert.ok(slideFiles(zip).length >= 5, `got ${slideFiles(zip).length} slides`);
});

test('an empty survey still makes a deck, and file names are safe', async () => {
  const buffer = await buildSurveyReport(PptxGenJS, { template, markers: {} }).write({ outputType: 'nodebuffer' });
  const zip = await JSZip.loadAsync(buffer);
  assert.equal(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length, 3);
  assert.equal(surveyReportFileName({ name: 'A/B: "C"' }), 'A B C report.pptx');
  assert.equal(surveyReportFileName(null), 'Survey report.pptx');
});

test('report kits: every built-in kit is valid and draws a real deck', async () => {
  const { BUILT_IN_REPORT_KITS, listReportKits, reportKitFor, validateReportKit, DEFAULT_REPORT_KIT_ID } = await import('../src/services/reportKits/index.js');
  assert.equal(listReportKits()[0].id, DEFAULT_REPORT_KIT_ID);
  assert.equal(reportKitFor({}).id, DEFAULT_REPORT_KIT_ID);
  assert.equal(reportKitFor({ reportKitId: 'issues-report' }).id, 'issues-report');
  assert.equal(reportKitFor({ reportKitId: 'gone' }).id, DEFAULT_REPORT_KIT_ID, 'an unknown kit falls back to the full report');
  const markers = { d1: marker('D-1', 'door', { a: 'Pass' }), d2: marker('D-2', 'door', { a: 'Fail' }), c1: marker('C-1', 'cam', {}) };
  const slides = {};
  for (const kit of BUILT_IN_REPORT_KITS) {
    assert.deepEqual(validateReportKit(kit), [], kit.id);
    const zip = await JSZip.loadAsync(await buildSurveyReport(PptxGenJS, { template: { ...template, reportKitId: kit.id }, markers }).write({ outputType: 'nodebuffer' }));
    const charts = await Promise.all(Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).map((f) => zip.file(f).async('string')));
    slides[kit.id] = { count: slideFiles(zip).length, charts };
  }
  // Full: cover, progress (tiles + bar chart), table, issues.
  assert.equal(slides['full-report'].count, 4);
  assert.match(slides['full-report'].charts[0], /<c:barChart>/);
  // Progress: cover, progress (tiles + pie), table.
  assert.equal(slides['progress-report'].count, 3);
  assert.match(slides['progress-report'].charts[0], /<c:pieChart>/);
  // Issues list: cover, issues; no chart.
  assert.equal(slides['issues-report'].count, 2);
  assert.equal(slides['issues-report'].charts.length, 0);
});

test('a report kit only names blocks the engine can draw', async () => {
  const { validateReportKit } = await import('../src/services/reportKits/index.js');
  const ok = { id: 'my-kit', kind: 'reportKit', version: '1.0.0', minEngine: 1, label: 'Mine', blocks: [{ type: 'chart', style: 'pie' }] };
  assert.deepEqual(validateReportKit(ok), []);
  assert.match(validateReportKit({ ...ok, blocks: [{ type: 'script' }] }).join(), /type unknown/);
  assert.match(validateReportKit({ ...ok, blocks: [{ type: 'chart', style: 'radar' }] }).join(), /stacked or pie/);
  assert.match(validateReportKit({ ...ok, blocks: [] }).join(), /1 to 10 blocks/);
  assert.match(validateReportKit({ ...ok, kind: 'exportKit' }).join(), /reportKit/);
  // A chart drawn on its own gets its own Progress slide.
  const zip = await JSZip.loadAsync(await buildSurveyReport(PptxGenJS, { template, markers: { d: marker('D-1', 'door', { a: 'Pass' }) }, kit: ok }).write({ outputType: 'nodebuffer' }));
  assert.equal(slideFiles(zip).length, 1);
});

test('an issue carries its follow-up: status, who has it, due date and note', async () => {
  const { surveyReportPlan, itemFollowUp } = await import('../src/services/surveyReportPptx.js');
  const template = { name: 'T', modules: [{ id: 'm', name: 'M', categories: [{ id: 'c', name: 'Door', checklist: [{ id: 'a', text: 'Lock works' }] }] }] };
  const people = [{ id: 'u1', name: 'Eddie Editor', email: 'eddie@example.com' }];
  const markers = {
    d1: { name: 'D-1', categoryId: 'c', checklistResponses: { a: { selection: 'N' } }, note: { text: ' Strike plate  bent ' }, tracking: { status: 'in-progress', assigneeId: 'u1', due: '2026-11-08' } },
    d2: { name: 'D-2', categoryId: 'c', checklistResponses: { a: { selection: 'N' } } },
  };
  const plan = surveyReportPlan({ template, markers, people, when: new Date(2026, 10, 9) });
  assert.equal(plan.hasFollowUp, true);
  const d1 = plan.issueRows.find((r) => r.item === 'D-1');
  assert.equal(d1.tracking, 'In progress · Eddie Editor · 1 day late');
  assert.equal(d1.note, 'Strike plate bent');
  assert.equal(d1.followUp, 'In progress · Eddie Editor · 1 day late\nStrike plate bent');
  assert.equal(plan.issueRows.find((r) => r.item === 'D-2').followUp, '');
  assert.equal(itemFollowUp({ tracking: { status: 'done', due: '2026-11-03' } }, { today: '2026-11-09' }).tracking, 'Done · Was due Nov 3');
  assert.equal(itemFollowUp({ tracking: { status: 'open', assigneeId: 'gone' } }, { people }).tracking, 'Open · Former member');
  assert.equal(itemFollowUp({ note: 'plain string note' }).note, 'plain string note');
});

test('the Issues table keeps its rows whole, repeats its heading, and never stretches rows', async () => {
  const markers = {};
  for (let i = 0; i < 30; i++) markers[`d${i}`] = { ...marker(`North tower level 14 electrical closet ${i}`, 'door', { a: 'Fail' }), note: { text: 'Needs a second visit. '.repeat(i % 6) } };
  const zip = await build(template, markers);
  const slides = await Promise.all(slideFiles(zip).map((f) => zip.file(f).async('string')));
  const issues = slides.filter((s) => s.includes('Lines with a problem answer'));
  assert.ok(issues.length > 1);
  assert.equal(issues.filter((s) => s.includes('Issues (continued)')).length, issues.length - 1);
  const words = issues.map((s) => [...s.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('|')).join('|');
  for (let i = 0; i < 30; i++) assert.ok(words.includes(`|North tower level 14 electrical closet ${i}|`), `item ${i} is on one slide`);
  assert.ok(issues.every((s) => [...s.matchAll(/<a:tr h="(\d+)"/g)].every((m) => Number(m[1]) < 914400 / 2)));
});
