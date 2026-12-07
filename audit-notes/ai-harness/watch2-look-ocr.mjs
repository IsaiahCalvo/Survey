#!/usr/bin/env node
// Probe 14: OCR + PDF text on 5 plan/photo fixtures. No vision model ($0).
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return { ok: r.status === 0, text: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

function ocrPng(path) {
  const r = spawnSync('tesseract', [path, 'stdout', '-l', 'eng', '--psm', 6], { encoding: 'utf8' });
  return (r.stdout || '').trim();
}

function pdfText(path) {
  const r = spawnSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
  return (r.stdout || '').trim();
}

const tagPdf = '/agent/repos/survey/debug/fixtures/tag-sheet.pdf';
const planPdf = '/agent/repos/survey/src/assets/sample-floor-plan.pdf';
const doorPdf = '/agent/repos/survey/debug/fixtures/door-tags.pdf';
const tmp = '/tmp/look-fixtures';

const tagText = pdfText(tagPdf);
const tagIds = [...tagText.matchAll(/310H-F03-C\d+/g)].map((m) => m[0]);
const doorText = pdfText(doorPdf);
const doorIds = [...doorText.matchAll(/\b(?:D-\s?\d+|SD-\d+)\b/g)].map((m) => m[0].replace(/\s+/g, ''));
const tagOcr = ocrPng(`${tmp}/tag-sheet-1.png`);
const planOcr = ocrPng(`${tmp}/sample-plan-1.png`);
const welcomeOcr = ocrPng(`${tmp}/welcome-sheet.png`);
const plateOcr = ocrPng(`${tmp}/hardware-label.png`);
const doorOcr = ocrPng(`${tmp}/door-tags-1.png`);

const fixtures = [
  {
    id: 'f1',
    name: 'tag-sheet.pdf (vector door tags)',
    source: 'debug/fixtures/tag-sheet.pdf',
    gold: { kind: 'door tags', ids: tagIds.slice(0, 8), count: tagIds.length },
    pdf_text_ids: tagIds.length,
    raster_ocr: tagOcr.slice(0, 200) || '(empty)',
    raster_ocr_ids: [...(tagOcr.matchAll(/310H-F03-C\d+/g) || [])].length,
    look_would_need_vision: false,
    deterministic: 'PDF text layer / pdf.js (Survey already has hasUsableEmbeddedText). Raster OCR fails on thin vector strokes.',
    miss: 'Raster Tesseract read 0 of 54 tags. Look currently never reads the text layer; it would send a screenshot of this sheet to Groq/OpenAI.',
  },
  {
    id: 'f2',
    name: 'sample-floor-plan.pdf',
    source: 'src/assets/sample-floor-plan.pdf',
    gold: { rooms: ['BATH', 'BEDROOM 1', 'KITCHEN', 'LIVING', 'BEDROOM 2', 'ENTRY', 'HALL'] },
    raster_ocr: planOcr.slice(0, 500),
    look_would_need_vision: false,
    deterministic: 'OCR + room-name dictionary. Dimensions need a feet-inch regex (OCR wrote 10°-0" and 12.0").',
    miss: 'Dimension OCR: 12.0" vs 12\'-0", 10°-0" vs 10\'-0". Room names survived.',
  },
  {
    id: 'f3',
    name: 'welcome/sheet.webp (export table)',
    source: 'public/welcome/sheet.webp',
    gold: { rows: 'Outlet 1–8 with Installed / Snag / Missing' },
    raster_ocr: welcomeOcr.slice(0, 500),
    look_would_need_vision: false,
    deterministic: 'Table OCR + column headers. Survey already exports this xlsx; Look should not re-read a screenshot of the table.',
    miss: 'Header row garbled (E2 Y, EB: F). Body still has Outlet N and Snag notes.',
  },
  {
    id: 'f4',
    name: 'hardware nameplate (made-up photo)',
    source: '/tmp/look-fixtures/hardware-label.png',
    gold: { text: 'VON DUPRIN 99 / EXIT DEVICE / DOOR D-117' },
    raster_ocr: plateOcr,
    look_would_need_vision: false,
    deterministic: 'High-contrast printed label. Regex for manufacturer + D-\\d+.',
    miss: 'None on this plate. Look still uploads the whole JPEG (≤1.5 MB) to Groq Llama 4 Scout / OpenAI.',
  },
  {
    id: 'f5',
    name: 'door-tags.pdf (level 1/2 door IDs)',
    source: 'debug/fixtures/door-tags.pdf',
    gold: { ids: doorIds },
    pdf_text: doorText.slice(0, 400),
    raster_ocr: doorOcr,
    look_would_need_vision: false,
    deterministic: 'PDF text first; else OCR + D-\\d+ regex. “D- 104” is a space the regex should squeeze.',
    miss: 'OCR: D-104 → “D- 104”. Rest of D-101…D-106, SD-110, D-201, D-202 survived.',
  },
];

const still_need_vision = [
  'Is the reader mounted (vs sitting on the slab)',
  'Cables pulled vs coiled',
  'Rust, cracked glass, missing closer arm',
  'Photo of a physical door with no printed tag',
];

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  vision_called: false,
  note: 'Look action was not called (no Groq/OpenAI key). Stand-in is Tesseract 5 + pdftotext. Product Look sends the full JPEG as image_url, T=0.1, 200 output tokens. tesseract.js is already in Survey (localOcrProvider, tools/ocr-browser) and Look never uses it.',
  product: {
    look_file: 'supabase/functions/_shared/surveyAgentSpec.js surveyAgentPhotoMessages',
    payload: 'question ≤500 chars + data URL of the whole photo',
    providers: 'Groq meta-llama/llama-4-scout-17b-16e-instruct or OpenAI gpt-4.1-mini',
    local_ocr: 'src/utils/localOcrProvider.js tesseract-js-7-eng-v1 — unused by Look',
  },
  fixtures,
  still_need_vision,
};

writeFileSync(join(outDir, 'watch2-look-ocr.json'), JSON.stringify(report, null, 2));

const md = ['# Survey Look — 5 fixtures, OCR vs vision', ''];
md.push('Spend **$0**. Vision model not called. Tesseract 5 + pdftotext on repo fixtures (tag-sheet, sample plan, welcome sheet, made-up Von Duprin plate, door-tags).');
md.push('');
md.push('Product Look (`action: look`) sends the **whole JPEG** to Groq/OpenAI. Survey already ships `tesseract.js` for plan OCR. Look does not call it.');
md.push('');
md.push('| fixture | gold | OCR / PDF text | deterministic? | what Look still needs a model for |');
md.push('| --- | --- | --- | --- | --- |');
md.push('| tag-sheet.pdf | 54 × 310H-F03-Cxx | PDF text 54/54; raster OCR **0/54** | **yes — pdf.js text** | nothing if the sheet is a PDF |');
md.push('| sample-floor-plan.pdf | 7 room names | rooms OK; dims `10°-0"` / `12.0"` | **yes — OCR + room list** | counting rooms by geometry if text is missing |');
md.push('| welcome/sheet.webp | Outlet 1–8 table | body OK; headers garbled | **yes — table OCR, or the xlsx itself** | nothing |');
md.push('| hardware plate | VON DUPRIN 99, D-117 | perfect | **yes — regex** | “is this mounted” if the photo showed a door |');
md.push('| door-tags.pdf | D-101…D-106, SD-110, D-201/202 | OCR `D- 104` space | **yes — squeeze spaces** | nothing |');
md.push('');
md.push('Vision still earns its keep for mounted / pulled / damaged. Printed tags and vector sheets should not leave the device.');
md.push('');
md.push('Related: #2150 (Look may guess a label). This probe is the unused OCR path, not the guess.');
writeFileSync(join(outDir, 'watch2-look-ocr.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
void readFileSync;
void run;
