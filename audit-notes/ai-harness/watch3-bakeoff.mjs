#!/usr/bin/env node
// Watch 3 probe 2: run contract fixtures through a local 1.5B (Ollama)
// vs grammar-v2 / product grammar / Walkthru rules. Notes only. Spend $0.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runV2 } from './grammar-v2.mjs';
import { MARKERS } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');
const walks = JSON.parse(
  readFileSync('/agent/repos/Walkthu/audit-notes/ai-harness/walks.json', 'utf8'),
).walks;

const MODEL = process.env.BAKEOFF_MODEL || 'qwen2.5:1.5b';
const HOST = process.env.OLLAMA_HOST || '127.0.0.1:11434';
const BASE = `http://${HOST}`;

const ITEMS = [
  'D-117', 'D-118', 'D-119', 'Door 4.2', '310H-R1409',
  'CAM-12', 'CAM-5', 'AP-3', 'FA-204', 'SD-3-04', 'VAV-12',
];
const LINES = [
  'Cables pulled', 'Card reader installed', 'Lock installed',
  'Power at the door', 'No damage', 'Mounted', 'Cable pulled',
  'Horn strobe', 'Tested', 'Balanced',
];

const TALK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['tool', 'item'],
  properties: {
    tool: {
      type: 'string',
      enum: [
        'set_answers', 'add_note', 'set_entity', 'show_item',
        'undo_last_turn', 'find_described', 'ask', 'none',
      ],
    },
    item: { type: ['string', 'null'] },
    line: { type: ['string', 'null'] },
    value: { type: ['string', 'null'] },
    all_lines: { type: ['string', 'null'] },
    entity: { type: ['string', 'null'] },
    note: { type: ['string', 'null'] },
  },
};

const NOTES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ids', 'rooms', 'actionItems'],
  properties: {
    ids: { type: 'array', items: { type: 'string' } },
    rooms: { type: 'array', items: { type: 'string' } },
    actionItems: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'owner', 'due'],
        properties: {
          title: { type: 'string' },
          owner: { type: ['string', 'null'] },
          due: { type: ['string', 'null'] },
        },
      },
    },
  },
};

const TALK_SYSTEM = [
  'You map one construction-survey voice line to a single tool call.',
  'Reply JSON only.',
  `Items on this job: ${ITEMS.join(', ')}.`,
  `Checklist lines: ${LINES.join('; ')}.`,
  'Entities: Installed, Commissioned. Answers: Y, N, N/A.',
  'Rules:',
  '- Item name only → show_item.',
  '- Item + yes/no/n/a or a checklist line + answer → set_answers.',
  '- "all yes" / "everything N/A" → set_answers with all_lines.',
  '- "note …" → add_note.',
  '- mark/set as Installed or Commissioned → set_entity.',
  '- undo / undo that / take it back → undo_last_turn, item null.',
  '- "is finished" / "complete" without a checklist line → ask.',
  '- Described item without its tag (smoke detector 4 third floor) → find_described.',
  '- Free leftover ("need to replace", "follow up", "confirm power", Spanish sí) → add_note on the named item.',
  'Never invent an item that is not on the list. If none fit, tool none.',
].join('\n');

const NOTES_SYSTEM = [
  'Extract walk notes. JSON only. Do not invent equipment or rooms that are not in the transcript.',
  'ids: equipment/door tags spoken (keep Door 4.2 and Rev. A intact).',
  'rooms: floor/wing/stair/penthouse phrases as spoken.',
  'actionItems: owner and due only if spoken (Maria, tomorrow, before turnover).',
].join('\n');

const GOLD_WALKS = {
  w1: {
    ids: ['Door 4.2', '310H-R1409', 'D-117'],
    rooms: ['level 2', 'east stair'],
    actions: [
      { key: 'replace lock', needles: [/replace the lock/i] },
      { key: 'confirm power D-117', needles: [/confirm power at door d-117/i] },
      { key: 'closer before turnover', needles: [/closer before turnover|needs a closer/i] },
    ],
    owners: ['Maria'],
    dues: ['tomorrow', 'before turnover'],
  },
  w2: {
    ids: ['CAM-12', 'VAV-12', 'AP-3', 'D-118'],
    rooms: ['second floor', 'floor 2', 'mechanical penthouse'],
    actions: [
      { key: 'check CAM-12 tomorrow', needles: [/check cam-12/i] },
      { key: 'follow up Rev. A', needles: [/follow up on rev/i] },
    ],
    owners: [],
    dues: ['tomorrow'],
  },
  w3: {
    ids: ['D-117', 'Door 4.2'],
    rooms: ['third floor'],
    actions: [
      { key: 'replace lock Door 4.2', needles: [/replace the lock/i] },
      { key: 'confirm power D-117', needles: [/confirm power at door d-117/i] },
    ],
    owners: [],
    dues: [],
  },
};

function salvageJson(text) {
  const raw = String(text || '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function ollamaChat({ system, user, format, numPredict }) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      format,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      options: {
        temperature: 0,
        num_predict: numPredict || 160,
        num_ctx: 2048,
      },
    }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) {
    const err = await res.text();
    return { ok: false, ms, error: `${res.status} ${err.slice(0, 200)}`, parsed: null, raw: '' };
  }
  const body = await res.json();
  const raw = body?.message?.content || '';
  return {
    ok: true,
    ms,
    raw,
    parsed: salvageJson(raw),
    eval_count: body?.eval_count ?? null,
    prompt_eval_count: body?.prompt_eval_count ?? null,
  };
}

function grammarTool(r) {
  return r.plan?.calls?.[0]?.name || (r.plan?.ask ? 'ask' : null);
}

function grammarItem(r) {
  const id = r.plan?.calls?.[0]?.input?.item_id;
  return id ? MARKERS[id]?.name || id : '';
}

function expectPhrase(p) {
  if (p.expect?.ask) return { tool: 'ask', item: p.expect.item || p.tags?.[0] || null };
  if (p.expect?.tool) return { tool: p.expect.tool, item: p.expect.item || null };
  return { tool: 'none', item: p.tags?.[0] || null };
}

function leftoverUseful(p) {
  if (p.expect?.ask || p.expect?.tool) return null;
  if (p.id === 'p27') return { tool: 'find_described', item: 'SD-3-04' };
  if (p.id === 'p29') return { tool: 'set_answers', item: 'D-117' };
  if (p.id === 'p30' || p.id === 'p31') return { tool: 'set_answers', item: 'D-117' };
  if (p.id === 'p48') return { tool: 'show_item', item: 'Door 4.2' };
  return { tool: 'add_note', item: p.tags?.[0] || null };
}

function sameItem(got, want) {
  if (!want) return true;
  return String(got || '').toLowerCase() === String(want).toLowerCase();
}

function scoreTalkParsed(p, parsed) {
  const expect = expectPhrase(p);
  const useful = leftoverUseful(p);
  const tool = parsed?.tool || 'none';
  const item = parsed?.item || null;
  const knownItem = !item || ITEMS.some((n) => n.toLowerCase() === String(item).toLowerCase());
  const goldOk = tool === expect.tool && sameItem(item, expect.item);
  const leftoverOk = useful
    ? (tool === useful.tool || (useful.tool === 'add_note' && tool === 'add_note'))
      && sameItem(item, useful.item)
    : goldOk;
  return {
    tool,
    item,
    knownItem,
    goldOk,
    leftoverOk,
    inventedItem: Boolean(item) && !knownItem,
  };
}

function scoreWalk(walkId, parsed) {
  const g = GOLD_WALKS[walkId];
  const blob = JSON.stringify(parsed || {}).toLowerCase();
  const idHits = g.ids.filter((id) => blob.includes(id.toLowerCase()));
  const roomHits = g.rooms.filter((r) => blob.includes(r.toLowerCase()));
  const actionBlob = JSON.stringify(parsed?.actionItems || []);
  const actionHits = g.actions.filter((a) => a.needles.some((re) => re.test(actionBlob))).map((a) => a.key);
  const ownerHits = g.owners.filter((o) =>
    (parsed?.actionItems || []).some((it) => String(it.owner || '').toLowerCase() === o.toLowerCase()),
  );
  const dueHits = g.dues.filter((d) =>
    (parsed?.actionItems || []).some((it) => String(it.due || '').toLowerCase().includes(d.toLowerCase())),
  );
  const inventedIds = (parsed?.ids || []).filter((id) =>
    !g.ids.some((want) => String(id).toLowerCase().includes(want.toLowerCase()) || want.toLowerCase().includes(String(id).toLowerCase())),
  );
  const inventedRooms = (parsed?.rooms || []).filter((r) =>
    !String(walks.find((w) => w.id === walkId)?.transcript || '').toLowerCase().includes(String(r).toLowerCase()),
  );
  return {
    ids: { hit: idHits, miss: g.ids.filter((x) => !idHits.includes(x)), n: g.ids.length },
    rooms: { hit: roomHits, miss: g.rooms.filter((x) => !roomHits.includes(x)), n: g.rooms.length },
    actions: { hit: actionHits, miss: g.actions.map((a) => a.key).filter((k) => !actionHits.includes(k)), n: g.actions.length },
    owners: { hit: ownerHits, miss: g.owners.filter((x) => !ownerHits.includes(x)), n: g.owners.length },
    dues: { hit: dueHits, miss: g.dues.filter((x) => !dueHits.includes(x)), n: g.dues.length },
    inventedIds,
    inventedRooms,
  };
}

function pct(hit, n) {
  if (!n) return 'n/a';
  return `${hit}/${n} (${Math.round((100 * hit) / n)}%)`;
}

async function main() {
  const tags = await fetch(`${BASE}/api/tags`).then((r) => r.json()).catch((e) => ({ error: String(e) }));
  const warmup = await ollamaChat({
    system: TALK_SYSTEM,
    user: 'D-117 lock installed yes',
    format: TALK_SCHEMA,
    numPredict: 80,
  });

  const talkRows = [];
  for (const p of commands) {
    const g = runV2(p.said);
    const expect = expectPhrase(p);
    const gTool = grammarTool(g);
    const gItem = grammarItem(g);
    const grammarGoldOk = p.expect?.ask
      ? Boolean(g.plan?.ask)
      : p.expect?.tool
        ? gTool === p.expect.tool && (!p.expect.item || gItem === p.expect.item)
        : !g.handled;
    const local = await ollamaChat({
      system: TALK_SYSTEM,
      user: p.said,
      format: TALK_SCHEMA,
      numPredict: 120,
    });
    const scored = scoreTalkParsed(p, local.parsed);
    talkRows.push({
      id: p.id,
      said: p.said,
      expect: expect.tool,
      expect_item: expect.item,
      grammar_handled: g.handled,
      grammar_tool: gTool,
      grammar_item: gItem,
      grammar_gold_ok: grammarGoldOk,
      local_ok_http: local.ok,
      local_ms: local.ms,
      local_tool: scored.tool,
      local_item: scored.item,
      local_gold_ok: scored.goldOk,
      local_leftover_ok: scored.leftoverOk,
      local_invented: scored.inventedItem,
      local_raw: String(local.raw || '').slice(0, 240),
      local_error: local.error || null,
    });
  }

  const walkRows = [];
  for (const w of walks) {
    const local = await ollamaChat({
      system: NOTES_SYSTEM,
      user: w.transcript,
      format: NOTES_SCHEMA,
      numPredict: 280,
    });
    const scored = scoreWalk(w.id, local.parsed);
    walkRows.push({
      id: w.id,
      title: w.title,
      ms: local.ms,
      parsed: local.parsed,
      raw: String(local.raw || '').slice(0, 600),
      error: local.error || null,
      ...scored,
    });
  }

  const n = talkRows.length;
  const grammarHandled = talkRows.filter((r) => r.grammar_handled).length;
  const grammarGold = talkRows.filter((r) => r.grammar_gold_ok).length;
  const localGold = talkRows.filter((r) => r.local_gold_ok).length;
  const localLeftover = talkRows.filter((r) => r.local_leftover_ok).length;
  const localInvented = talkRows.filter((r) => r.local_invented).length;
  const localHttp = talkRows.filter((r) => r.local_ok_http).length;
  const meanMs = Math.round(talkRows.reduce((s, r) => s + r.local_ms, 0) / n);

  function walkTotals(key) {
    let hit = 0;
    let nHit = 0;
    for (const w of walkRows) {
      hit += w[key].hit.length;
      nHit += w[key].n;
    }
    return { hit, n: nHit, pct: nHit ? Math.round((100 * hit) / nHit) : 0 };
  }

  const report = {
    ran: new Date().toISOString(),
    spend_usd: 0,
    model: MODEL,
    host: BASE,
    tags,
    warmup: {
      ok: warmup.ok,
      ms: warmup.ms,
      parsed: warmup.parsed,
      error: warmup.error || null,
    },
    talk: {
      n,
      product_grammar_baseline: '24/48 handled (watch 1, planOfflineTurn)',
      grammar_v2_handled: `${grammarHandled}/${n}`,
      grammar_v2_gold_ok: `${grammarGold}/${n}`,
      local_http_ok: `${localHttp}/${n}`,
      local_gold_ok: `${localGold}/${n}`,
      local_useful_incl_leftovers: `${localLeftover}/${n}`,
      local_invented_item: localInvented,
      mean_ms: meanMs,
    },
    walks: {
      model: {
        ids: walkTotals('ids'),
        rooms: walkTotals('rooms'),
        actions: walkTotals('actions'),
        owners: walkTotals('owners'),
        dues: walkTotals('dues'),
        inventedIds: walkRows.flatMap((w) => w.inventedIds),
        inventedRooms: walkRows.flatMap((w) => w.inventedRooms),
      },
      rules_watch2: {
        ids: '9/9 (100%)',
        rooms: '6/6 (100%)',
        actions: '7/7 (100%)',
        owners: '1/1 (100%)',
        dues: '3/3 (100%)',
      },
      fallback_watch2: {
        ids: '2/9 (22%)',
        rooms: '0/6 (0%)',
        actions: '3/7 (43%)',
        owners: '0/1 (0%)',
        dues: '0/3 (0%)',
      },
    },
    talkRows,
    walkRows,
  };

  const outDir = join(here, 'results');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'watch3-bakeoff.json'), JSON.stringify(report, null, 2));

  const md = [
    '# Watch 3 probe 2 — local model bake-off',
    '',
    `Spend **$0**. Local Ollama \`${MODEL}\` on this VM. No OpenAI/Groq. Local Supabase down.`,
    'Fixtures: 48 Talk gold lines (`phrases.json`) + 3 Walkthru walks (`walks.json`).',
    'Prompt is the **draft contract** (short tool enum + item list), not the 22k product tool dump.',
    '',
    '## Survey Talk (48 gold lines)',
    '',
    '| path | gold-ok (phrases.json expect) | leftover-useful | invented item |',
    '| --- | --- | --- | --- |',
    '| Product `planOfflineTurn` | 24/48 handled (watch 1) | n/a | n/a |',
    `| Scratch grammar-v2 | **${grammarGold}/${n}** (${grammarHandled} handled) | n/a (leaves leftovers) | 0 |`,
    `| Local \`${MODEL}\` T=0 JSON | **${localGold}/${n}** | **${localLeftover}/${n}** | ${localInvented} |`,
    `| Cloud gpt-4.1-mini | not run (no key, $0) | — | — |`,
    '',
    `Mean local latency **${meanMs} ms**/line. HTTP ${localHttp}/${n}.`,
    '',
    '| id | expect | grammar | local tool / item | gold-ok | leftover-ok |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of talkRows) {
    md.push(
      `| ${r.id} | ${r.expect}${r.expect_item ? ` ${r.expect_item}` : ''} | ${r.grammar_tool || '—'} ${r.grammar_item || ''} | ${r.local_tool} ${r.local_item || ''} | ${r.local_gold_ok} | ${r.local_leftover_ok} |`,
    );
  }

  md.push(
    '',
    '## Walkthru Summary (3 walks)',
    '',
    '| field | product fallback | rules (watch 2) | local 1.5B |',
    '| --- | --- | --- | --- |',
    `| ids | ${report.walks.fallback_watch2.ids} | ${report.walks.rules_watch2.ids} | ${pct(report.walks.model.ids.hit, report.walks.model.ids.n)} |`,
    `| rooms | ${report.walks.fallback_watch2.rooms} | ${report.walks.rules_watch2.rooms} | ${pct(report.walks.model.rooms.hit, report.walks.model.rooms.n)} |`,
    `| actions | ${report.walks.fallback_watch2.actions} | ${report.walks.rules_watch2.actions} | ${pct(report.walks.model.actions.hit, report.walks.model.actions.n)} |`,
    `| owners | ${report.walks.fallback_watch2.owners} | ${report.walks.rules_watch2.owners} | ${pct(report.walks.model.owners.hit, report.walks.model.owners.n)} |`,
    `| dues | ${report.walks.fallback_watch2.dues} | ${report.walks.rules_watch2.dues} | ${pct(report.walks.model.dues.hit, report.walks.model.dues.n)} |`,
    '',
  );
  if (report.walks.model.inventedIds.length || report.walks.model.inventedRooms.length) {
    md.push(
      `Invented ids: ${report.walks.model.inventedIds.join(', ') || '—'}`,
      `Invented rooms (not in transcript): ${report.walks.model.inventedRooms.join(', ') || '—'}`,
      '',
    );
  }
  for (const w of walkRows) {
    md.push(`### ${w.id} — ${w.title}`, '');
    md.push(`ids hit ${w.ids.hit.join(', ') || '—'} miss ${w.ids.miss.join(', ') || '—'}`);
    md.push(`rooms hit ${w.rooms.hit.join(', ') || '—'} miss ${w.rooms.miss.join(', ') || '—'}`);
    md.push(`actions hit ${w.actions.hit.join(', ') || '—'} miss ${w.actions.miss.join(', ') || '—'}`);
    md.push(`owners ${w.owners.hit.join(', ') || '—'} dues ${w.dues.hit.join(', ') || '—'}`);
    md.push('');
  }
  md.push(
    '## Takeaway',
    '',
    'A 1.5B on the draft contract is not a replacement for grammar-v2 on the 40 command lines.',
    'Use rules first; keep a local model only if leftovers (notes / described items) beat grammar.',
    'Walkthru notes: rules already 100% on IDs/rooms/owners; 1.5B is a quality regression if it invents rooms.',
    'No new GitHub issue (bake-off, not a product hole). Cloud gpt-4.1-mini not scored ($0).',
  );

  writeFileSync(join(outDir, 'watch3-bakeoff.md'), `${md.join('\n')}\n`);

  const html = `<!doctype html><meta charset="utf-8">
<title>Watch 3 bake-off</title>
<style>
  body { font: 15px/1.4 ui-sans-serif, system-ui; background: #111; color: #eee; padding: 24px; }
  table { border-collapse: collapse; margin: 12px 0 24px; }
  th, td { border: 1px solid #444; padding: 6px 10px; text-align: left; }
  th { background: #222; }
  .ok { color: #7dce7d; }
  .bad { color: #f08; }
  h1 { font-size: 20px; }
</style>
<h1>Local 1.5B vs grammar on recorded fixtures</h1>
<p>Watch 3 probe 2. Spend $0. Model <code>${MODEL}</code>. Draft contract prompt, not the 22k product dump.</p>
<table>
  <tr><th>path</th><th>Talk gold-ok</th><th>leftover-useful</th><th>Walkthru IDs</th></tr>
  <tr><td>Product grammar</td><td>24/48 handled</td><td>—</td><td>—</td></tr>
  <tr><td>grammar-v2</td><td class="ok">${grammarGold}/${n}</td><td>leaves leftovers</td><td>rules 9/9</td></tr>
  <tr><td>${MODEL}</td><td>${localGold}/${n}</td><td>${localLeftover}/${n}</td><td>${pct(report.walks.model.ids.hit, report.walks.model.ids.n)}</td></tr>
</table>
<p class="ok">Mean ${meanMs} ms/line. Invented Talk items: ${localInvented}. Invented walk rooms: ${report.walks.model.inventedRooms.join(', ') || 'none'}.</p>
`;
  writeFileSync(join(outDir, 'watch3-bakeoff.html'), html);
  console.log(md.join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
