#!/usr/bin/env node
// Offline scorer for any STT or parser. Notes-only. No live key.
//
//   node audit-notes/ai-harness/harness.mjs
//   node audit-notes/ai-harness/harness.mjs --stt /tmp/stt.jsonl
//
// STT JSONL rows: { "id": "p01", "text": "..." } or { "file": "p01_clean.wav", "text": "..." }.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';
import { scoreItemName } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { ITEM_NAMES, makeBridge, MARKERS } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const phrases = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const outDir = join(here, 'results');

const FILLER_WORD_RE = /\b(um+|uh+|erm|ah|like|you know|kind of|sort of)\b[,\s]*/gi;

function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.'-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const m = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i <= a.length; i += 1) m[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + cost);
    }
  }
  return m[a.length][b.length];
}

export function wordErrorRate(ref, hyp) {
  const r = words(ref);
  const h = words(hyp);
  if (!r.length) return h.length ? 1 : 0;
  return levenshtein(r, h) / r.length;
}

const TAG_RE = /\b(?:\d{3}[A-Za-z]-R\d+|[A-Z]{1,4}-\d+(?:-\d+)?|Door\s+\d+\.\d+|Rev\.?\s*[A-Z]|C\s*\d+\s*P\s*\d+|F\s*C\s*\d+\s*P\s*\d+)\b/gi;

function tagsIn(text) {
  return [...String(text || '').matchAll(TAG_RE)].map((m) => m[0].replace(/\s+/g, ' ').trim());
}

function tagHit(expected, heardText, snapped) {
  if (!expected.length) return { needed: 0, found: 0, ok: true };
  const pool = `${heardText} ${snapped}`.toLowerCase().replace(/[^a-z0-9]+/g, '');
  let found = 0;
  for (const tag of expected) {
    const key = tag.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (key && pool.includes(key)) found += 1;
  }
  return { needed: expected.length, found, ok: found === expected.length };
}

function walkthruClean(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(FILLER_WORD_RE, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
}

function walkthruSplitsDecimal(text) {
  return /Door 4\.\s+2|Rev\.\s+A(?!\s+drawings)/.test(
    String(text).split(/(?<=[.!?])\s+/).join(' | '),
  ) || String(text).split(/(?<=[.!?])\s+/).some((s) => /^[A-Z]?$/.test(s.trim()) === false && /^(A|2)$/.test(s.trim()));
}

function findItems(query) {
  const matches = [];
  for (const [id, marker] of Object.entries(MARKERS)) {
    const cat = marker.categoryId === 'cat-cam' ? 'Cameras'
      : marker.categoryId === 'cat-fa' ? 'Fire alarm'
        : marker.categoryId === 'cat-door' || marker.categoryId === 'cat-door-2' ? 'Door'
          : marker.categoryId === 'cat-ap' ? 'Access points'
            : marker.categoryId === 'cat-sd' ? 'Smoke detector'
              : marker.categoryId === 'cat-vav' ? 'VAV' : '';
    const score = scoreItemName(query, marker.name, cat);
    if (score >= 0.5) matches.push({ id, name: marker.name, score });
  }
  matches.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return matches.slice(0, 5);
}

function parseCommand(text) {
  const snapped = snapItemNames(cleanTranscript(text), ITEM_NAMES);
  const bridge = makeBridge();
  const plan = planOfflineTurn(snapped, bridge) || planOfflineTurn(text, bridge);
  const top = findItems(snapped || text)[0] || null;
  return {
    snapped,
    plan,
    tool: plan?.calls?.[0]?.name || null,
    itemId: plan?.calls?.[0]?.input?.item_id || null,
    ask: plan?.ask || null,
    findTop: top,
  };
}

function loadStt(path) {
  if (!path) return new Map();
  const map = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    const row = JSON.parse(line);
    const key = row.id || String(row.file || '').replace(/_clean\.wav$/, '').replace(/\.(wav|json)$/, '');
    map.set(key, String(row.text || ''));
  }
  return map;
}

function judgePhrase(phrase, hyp) {
  const gold = phrase.said;
  const parsed = parseCommand(hyp);
  const itemName = parsed.itemId ? MARKERS[parsed.itemId]?.name : null;
  const expectTool = phrase.expect?.tool ?? null;
  const expectAsk = Boolean(phrase.expect?.ask);
  const expectItem = phrase.expect?.item || null;
  let parser = 'model';
  if (expectAsk) parser = parsed.ask ? 'ok' : (parsed.tool ? 'wrong_tool' : 'miss');
  else if (expectTool) {
    parser = parsed.tool === expectTool && (!expectItem || itemName === expectItem) ? 'ok' : (parsed.tool ? 'wrong_tool' : 'miss');
  } else {
    parser = parsed.tool || parsed.ask ? 'false_hit' : 'ok_needs_model';
  }
  const tag = tagHit(phrase.tags || [], hyp, parsed.snapped);
  const polished = walkthruClean(hyp);
  const fillerEats = (phrase.expect?.walkthru?.filler_eats || []).filter((w) => {
    const re = new RegExp(`\\b${w.replace(/\s+/g, '\\s+')}\\b`, 'i');
    return re.test(gold) && !re.test(polished);
  });
  const split = walkthruSplitsDecimal(gold);
  return {
    id: phrase.id,
    app: phrase.app,
    lang: phrase.lang || 'en',
    said: gold,
    hyp,
    wer: Number(wordErrorRate(gold, hyp).toFixed(3)),
    tags: tag,
    snapped: parsed.snapped,
    tool: parsed.tool,
    item: itemName,
    ask: parsed.ask ? 'yes' : null,
    find: parsed.findTop ? `${parsed.findTop.name}@${parsed.findTop.score}` : null,
    parser,
    no_model: parser === 'ok' || parser === 'ok_needs_model',
    walkthru: {
      polished,
      filler_eats: fillerEats,
      summary_split: split,
    },
  };
}

function summarize(rows) {
  const n = (pred) => rows.filter(pred).length;
  const survey = rows.filter((r) => r.app === 'survey' || r.app === 'both');
  const wantTool = survey.filter((r) => phrases.phrases.find((p) => p.id === r.id)?.expect?.tool);
  return {
    phrases: rows.length,
    mean_wer: Number((rows.reduce((s, r) => s + r.wer, 0) / (rows.length || 1)).toFixed(3)),
    tag_accuracy: `${n((r) => r.tags.ok)}/${rows.length}`,
    survey_commands: survey.length,
    no_model_ok: n((r) => (r.app === 'survey' || r.app === 'both') && r.parser === 'ok'),
    no_model_ok_of_expected: `${n((r) => r.parser === 'ok' && wantTool.some((w) => w.id === r.id))}/${wantTool.length}`,
    needs_model: n((r) => r.parser === 'ok_needs_model' || r.parser === 'miss'),
    wrong_tool: n((r) => r.parser === 'wrong_tool' || r.parser === 'false_hit'),
    filler_eats: n((r) => r.walkthru.filler_eats.length),
  };
}

function isMain() {
  try {
    return resolve(process.argv[1] || '') === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  const sttArg = process.argv.includes('--stt') ? process.argv[process.argv.indexOf('--stt') + 1] : null;
  const stt = loadStt(sttArg);

  function run(label, hypOf) {
    const rows = phrases.phrases.map((p) => judgePhrase(p, hypOf(p)));
    return { label, summary: summarize(rows), rows };
  }

  const gold = run('gold_said', (p) => p.said);
  const heard = run('heard_or_said', (p) => p.heard || p.said);
  const fromStt = stt.size ? run('stt_file', (p) => stt.get(p.id) || p.said) : null;

  mkdirSync(outDir, { recursive: true });
  const report = {
    when: new Date().toISOString(),
    stt_file: sttArg || null,
    gold,
    heard,
    ...(fromStt ? { stt: fromStt } : {}),
  };
  writeFileSync(join(outDir, 'score.json'), JSON.stringify(report, null, 2));

  const md = [];
  md.push('# Construction phrase harness', '');
  md.push(`Phrases: ${phrases.phrases.length}. No live STT. Gold = perfect transcript. Heard = typical STT errors where listed.`, '');
  for (const runRow of [gold, heard, fromStt].filter(Boolean)) {
    md.push(`## ${runRow.label}`, '');
    md.push('| metric | value |', '| --- | --- |');
    for (const [k, v] of Object.entries(runRow.summary)) md.push(`| ${k} | ${v} |`);
    md.push('');
    const misses = runRow.rows.filter((r) => r.parser !== 'ok' && r.parser !== 'ok_needs_model');
    md.push(`Parser misses / wrong (${misses.length}):`, '');
    for (const r of misses.slice(0, 20)) {
      md.push(`- ${r.id}: said “${r.said}” → tool ${r.tool || 'none'} item ${r.item || '-'} (${r.parser})`);
    }
    md.push('');
  }
  writeFileSync(join(outDir, 'score.md'), md.join('\n'));
  console.log(md.join('\n'));
}
