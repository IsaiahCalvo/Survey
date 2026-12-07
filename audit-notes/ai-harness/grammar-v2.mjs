#!/usr/bin/env node
// Scratch grammar on top of the real planOfflineTurn. Not product code.
// See grammar-v2-rules.md.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';
import { normalizeItemName } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { ITEM_NAMES, makeBridge, MARKERS, TEMPLATE } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));

const NUMBER_WORDS = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11',
  twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16',
  seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20', thirty: '30',
  forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90',
};

const SPANISH = [
  [/cables jalados/gi, 'cables pulled'],
  [/\bjalados\b/gi, 'cables pulled'],
  [/\blector(?:es)?\b/gi, 'card reader'],
  [/\bmontad[oa]s?\b/gi, 'mounted'],
  [/\bpuertas?\b/gi, 'door'],
  [/revisi[oó]n\s*[a-z]\b/gi, ''],
  [/\bno aplica\b/gi, 'n/a'],
  // \b is ASCII-only; í is not a JS word char, so sí must not use \b.
  [/(?<![\p{L}\p{N}])s[ií](?![\p{L}\p{N}])/giu, 'yes'],
  [/\ben\b/gi, ' '],
];
const SPANISH_NUM = {
  cero: '0', uno: '1', una: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5',
  seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10',
};

function spanishLexicon(text) {
  return SPANISH.reduce((s, [re, to]) => s.replace(re, to), String(text || ''));
}

function stripFillerAndRev(text) {
  return String(text || '')
    .replace(/\brev(?:ision|\.)?\s*[a-z]\b/gi, ' ')
    .replace(/\blike the kind of \w+\b/gi, ' ')
    .replace(/\b(um+|uh+|erm|ah|like|you know|kind of|sort of)\b/gi, ' ');
}

function decimalPoint(text) {
  const num = { ...NUMBER_WORDS, ...SPANISH_NUM, punto: 'point' };
  return String(text || '').replace(
    /\b(zero|oh|one|two|three|four|five|six|seven|eight|nine|cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)\s+(?:point|punto)\s+(zero|oh|one|two|three|four|five|six|seven|eight|nine|cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)\b/gi,
    (_, a, b) => `${num[a.toLowerCase()] ?? a}.${num[b.toLowerCase()] ?? b}`,
  );
}

function missingAsNo(text) {
  return String(text || '').replace(/\b(missing|broken|gone)\b/gi, 'no');
}

export function preprocess(text) {
  let s = spanishLexicon(text);
  s = decimalPoint(s);
  s = stripFillerAndRev(s);
  s = missingAsNo(s);
  return s.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function snapWide(text, names) {
  const five = snapItemNames(text, names);
  const known = new Map();
  for (const name of names || []) {
    const key = normalizeItemName(name);
    if (key && /\d/.test(key) && /[a-z]/.test(key) && !known.has(key)) known.set(key, String(name));
  }
  const words = String(five || text || '').split(/(\s+)/);
  const out = [];
  for (let i = 0; i < words.length;) {
    if (/^\s+$/.test(words[i]) || !words[i]) { out.push(words[i]); i += 1; continue; }
    let hit = null;
    for (let n = 8; n >= 1 && !hit; n -= 1) {
      const end = i + (n - 1) * 2;
      if (end >= words.length) continue;
      const span = words.slice(i, end + 1).join('');
      const core = span.replace(/^[^\w.]+|[^\w.]+$/g, '');
      const key = normalizeItemName(core);
      const name = known.get(key);
      if (name) hit = { text: span.replace(core, name), next: end + 1 };
    }
    if (hit) { out.push(hit.text); i = hit.next; } else { out.push(words[i]); i += 1; }
  }
  let snapped = out.join('');
  if (snapped === five || snapped === text) snapped = five;
  const digitHits = [];
  const nums = [...String(snapped).matchAll(/\b(\d{3,})\b/g)].map((m) => m[1]);
  for (const num of nums) {
    const fits = names.filter((n) => normalizeItemName(n).endsWith(num) || n.replace(/\D/g, '').endsWith(num));
    if (fits.length === 1 && !snapped.includes(fits[0])) digitHits.push({ num, name: fits[0] });
  }
  for (const hit of digitHits) {
    snapped = snapped.replace(new RegExp(`\\b(?:reader|tag)?\\s*${hit.num}\\b`, 'i'), hit.name);
  }
  return snapItemNames(snapped, names);
}

function moveNameFront(text, names) {
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const re = new RegExp(`^(.*?)\\b${escapeRe(name)}\\b(.*)$`, 'i');
    const m = String(text).match(re);
    if (!m) continue;
    const before = m[1].replace(/[,\s]+$/g, '').trim();
    const after = m[2].replace(/^[,\s]+/g, '').trim();
    if (before && !after) return `${name} ${before}`;
  }
  return text;
}

function linesOf(marker) {
  const catId = marker?.categoryId;
  const lines = [];
  for (const mod of TEMPLATE.modules) {
    for (const cat of mod.categories) {
      if (cat.id !== catId) continue;
      for (const row of cat.checklist) {
        if (row.kind && row.kind !== 'choice') continue;
        lines.push({ id: row.id, text: row.text, words: row.text.toLowerCase().split(/\s+/) });
      }
    }
  }
  return lines;
}

function uniquePrefix(words, lines) {
  const hits = lines.filter((line) => line.words.length >= words.length
    && words.every((w, i) => line.words[i] === w));
  return hits.length === 1 ? hits[0] : null;
}

const ASK_STATE = new Set(['complete', 'completed', 'done', 'finished', 'tested']);
const YES_WORDS = new Set(['yes', 'yeah', 'yep', 'y']);
const NO_WORDS = new Set(['no', 'nope', 'n']);
const NA_WORDS = new Set(['n/a', 'na']);

function answerOf(word) {
  if (YES_WORDS.has(word)) return 'Y';
  if (NO_WORDS.has(word)) return 'N';
  if (NA_WORDS.has(word) || word === 'n/a') return 'N/A';
  return null;
}

const CATEGORY_WORDS = new Set(['door', 'doors', 'camera', 'cameras', 'cam', 'puerta', 'puertas']);

function leftoverPlan(text, itemId) {
  const marker = MARKERS[itemId];
  if (!marker) return null;
  const name = marker.name;
  const re = new RegExp(`\\b${escapeRe(name)}\\b`, 'i');
  const rest = String(text).replace(re, ' ').replace(/[,\s]+/g, ' ').trim().toLowerCase();
  const words = rest.split(/\s+/).filter((w) => w && !['is', 'are', 'the', 'a', 'an', 'to', 'as', 'on', ...CATEGORY_WORDS].includes(w));
  if (!words.length) return { calls: [{ name: 'show_item', input: { item_id: itemId } }] };
  if (words.length <= 2 && ASK_STATE.has(words[0]) && words.every((w) => ASK_STATE.has(w) || !w)) {
    return { ask: `Which is "${words.join(' ')}" for ${name}: Installed or Commissioned? Nothing changed.` };
  }
  const lines = linesOf(marker);
  const last = words[words.length - 1];
  const ans = answerOf(last);
  const lineWords = ans ? words.slice(0, -1) : words;
  if (lineWords.length) {
    const line = uniquePrefix(lineWords, lines) || lines.find((l) => l.words.join(' ') === lineWords.join(' '));
    if (line) {
      const value = ans || 'Y';
      return { calls: [{ name: 'set_answers', input: { item_id: itemId, answers: [{ checklist_item_id: line.id, value }], all_lines: null } }] };
    }
  }
  if (ans && !lineWords.length) {
    return { calls: [{ name: 'set_answers', input: { item_id: itemId, answers: null, all_lines: ans } }] };
  }
  // Short leftover only ("no power"). Full walk sentences stay for a model.
  if (rest && rest.split(/\s+/).length <= 4 && !/^(need|follow|confirm|we|the|like)\b/i.test(rest)) {
    const note = rest.charAt(0).toUpperCase() + rest.slice(1);
    return { calls: [{ name: 'add_note', input: { item_id: itemId, text: note } }] };
  }
  return null;
}

function itemIdFromSnap(snapped) {
  const hits = Object.entries(MARKERS).filter(([, m]) => new RegExp(`\\b${escapeRe(m.name)}\\b`, 'i').test(snapped));
  if (hits.length === 1) return hits[0][0];
  const here = hits.filter(([, m]) => m.moduleId === 'mod-1');
  return here.length === 1 ? here[0][0] : hits[0]?.[0] || null;
}

export function runV2(text) {
  const steps = [];
  const cleaned = cleanTranscript(preprocess(text));
  steps.push(['preprocess', cleaned]);
  const snapped = snapWide(cleaned, ITEM_NAMES);
  steps.push(['snap', snapped]);
  const front = moveNameFront(snapped, ITEM_NAMES);
  steps.push(['front', front]);
  const bridge = makeBridge();
  let plan = planOfflineTurn(front, bridge) || planOfflineTurn(snapped, bridge);
  if (plan) return { cleaned, snapped: front, plan, handled: true, via: 'planOfflineTurn', steps };
  const implied = /\b(yes|no|yep|nope|n\/a)$/i.test(front) ? front : `${front} yes`;
  plan = planOfflineTurn(implied, bridge);
  if (plan) return { cleaned, snapped: implied, plan, handled: true, via: 'implied_yes', steps };
  const itemId = itemIdFromSnap(front);
  plan = leftoverPlan(front, itemId);
  if (plan) return { cleaned, snapped: front, plan, handled: true, via: 'leftover', steps };
  return { cleaned, snapped: front, plan: null, handled: false, via: null, steps };
}

function isMain() {
  try {
    return resolve(process.argv[1] || '') === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');
  const rows = commands.map((p) => {
    const gold = runV2(p.said);
    const expectTool = p.expect?.tool;
    const expectAsk = Boolean(p.expect?.ask);
    const itemOf = (plan) => MARKERS[plan?.calls?.[0]?.input?.item_id]?.name || null;
    const tool = gold.plan?.calls?.[0]?.name || (gold.plan?.ask ? 'ask' : null);
    const item = itemOf(gold.plan);
    const designed = expectAsk || expectTool;
    const goldOk = expectAsk ? Boolean(gold.plan?.ask)
      : expectTool ? tool === expectTool && (!p.expect?.item || item === p.expect.item)
        : !gold.handled;
    return {
      id: p.id,
      said: p.said,
      expect: expectAsk ? 'ask' : (expectTool || 'model'),
      designed,
      gold_handled: gold.handled,
      gold_ok: goldOk,
      gold_tool: tool,
      gold_item: item,
      via: gold.via,
      gold_snap: gold.snapped,
    };
  });

  const goldHandled = rows.filter((r) => r.gold_handled).length;
  const goldOk = rows.filter((r) => r.gold_ok).length;
  const designed = rows.filter((r) => r.designed);
  const report = {
    baseline: '24/48',
    commands: rows.length,
    gold_handled: goldHandled,
    gold_ok: goldOk,
    coverage_of_all_commands: `${goldHandled}/${rows.length}`,
    coverage_of_expected_no_model: `${designed.filter((r) => r.gold_ok).length}/${designed.length}`,
    newly_handled: rows.filter((r) => r.gold_handled).map((r) => r.id),
    still_unhandled: rows.filter((r) => !r.gold_handled).map((r) => ({ id: r.id, said: r.said, expect: r.expect })),
    rows,
  };

  mkdirSync(join(here, 'results'), { recursive: true });
  writeFileSync(join(here, 'results/grammar-v2.json'), JSON.stringify(report, null, 2));
  const lines = [
    '# Scratch grammar v2 vs the same 48 commands',
    '',
    `Baseline product grammar: **24/48**. This scratch path: **${goldHandled}/${rows.length}**.`,
    `Matched the original expected tool/ask/leave-for-model: **${goldOk}/${rows.length}**.`,
    '',
    '| id | expect | handled | ok | via | tool | item |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    lines.push(`| ${r.id} | ${r.expect} | ${r.gold_handled} | ${r.gold_ok} | ${r.via || ''} | ${r.gold_tool || ''} | ${r.gold_item || ''} |`);
  }
  if (report.still_unhandled.length) {
    lines.push('', 'Still unhandled:', '');
    for (const r of report.still_unhandled) lines.push(`- ${r.id} (${r.expect}): ${r.said}`);
  }
  writeFileSync(join(here, 'results/grammar-v2.md'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
}
