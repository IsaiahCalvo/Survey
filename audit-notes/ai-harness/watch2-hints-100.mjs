#!/usr/bin/env node
// Probe 20: Talk Whisper hints on a 100-item sheet. $0. No live STT.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcriptionHints, nameRanges } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));
const SERVER_HINT_CHARS = 40;
const SERVER_HINT_CAP = 60;

function markersFrom(names) {
  return Object.fromEntries(names.map((name, i) => [`m${i}`, { name }]));
}

function template() {
  return {
    modules: [{
      categories: [{
        name: 'Door',
        checklist: [
          { text: 'Lock' }, { text: 'Card reader' }, { text: 'REX' },
          { text: 'Door contact' }, { text: 'Frame' }, { text: 'Cables pulled' },
        ],
      }],
    }],
    entities: [{ name: 'Installed' }, { name: 'Commissioned' }],
  };
}

function expandHint(hint) {
  const m = String(hint).match(/^(.*) to \1(\d+)$/);
  // "D-100 to D-159"
  const range = String(hint).match(/^(.*?[^\d])(\d+) to \1(\d+)$/);
  if (!range) return [hint];
  const prefix = range[1];
  const a = Number(range[2]);
  const b = Number(range[3]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a > 500) return [hint];
  const width = range[2].startsWith('0') ? range[2].length : 0;
  const pad = (n) => (width ? String(n).padStart(width, '0') : String(n));
  const out = [];
  for (let n = a; n <= b; n += 1) out.push(`${prefix}${pad(n)}`);
  return out;
}

function coveredBy(hints, names) {
  const expanded = new Set(hints.flatMap(expandHint).map((h) => h.toLowerCase()));
  const hit = names.filter((n) => expanded.has(n.toLowerCase()) || hints.some((h) => h.toLowerCase() === n.toLowerCase()));
  return { hit: hit.length, miss: names.length - hit.length, missed: names.filter((n) => !hit.includes(n)) };
}

function serverHints(client) {
  return client.filter((h) => typeof h === 'string').map((h) => h.slice(0, SERVER_HINT_CHARS)).slice(0, SERVER_HINT_CAP);
}

const sheets = {
  sequential_100: Array.from({ length: 100 }, (_, i) => `D-${101 + i}`),
  mixed_100: [
    ...Array.from({ length: 40 }, (_, i) => `D-${101 + i}`),
    ...Array.from({ length: 20 }, (_, i) => `CAM-${i + 1}`),
    ...Array.from({ length: 20 }, (_, i) => `Room ${i + 1}`),
    ...Array.from({ length: 20 }, (_, i) => `Level 2 North Wing Door ${200 + i}`),
  ],
  long_prefix_100: Array.from({ length: 100 }, (_, i) => `Level 2 - North Wing - Door ${101 + i}`),
};

const recentFar = ['m90', 'm91', 'm92']; // last doors on a 100 sheet
const selected = 'm99';

const rows = Object.entries(sheets).map(([id, names]) => {
  const bridge = { template: template(), markers: markersFrom(names), selectedMarkerId: selected };
  const client = transcriptionHints(bridge, { recent: recentFar });
  const server = serverHints(client);
  const covClient = coveredBy(client, names);
  const covServer = coveredBy(server, names);
  const rangeHints = client.filter((h) => / to /.test(h));
  const slicedRanges = rangeHints.filter((h) => h.length > SERVER_HINT_CHARS || server.includes(h.slice(0, SERVER_HINT_CHARS)) && h.length > SERVER_HINT_CHARS);
  return {
    id,
    item_count: names.length,
    client_hint_count: client.length,
    server_hint_count: server.length,
    range_hints: rangeHints,
    longest_range_chars: Math.max(0, ...rangeHints.map((h) => h.length)),
    server_slices_range: rangeHints.some((h) => h.length > SERVER_HINT_CHARS),
    sliced_range_example: rangeHints.find((h) => h.length > SERVER_HINT_CHARS) || null,
    sliced_to: rangeHints.find((h) => h.length > SERVER_HINT_CHARS)?.slice(0, SERVER_HINT_CHARS) || null,
    client_names_covered: `${covClient.hit}/${names.length}`,
    server_names_covered: `${covServer.hit}/${names.length}`,
    client_miss_sample: covClient.missed.slice(0, 8),
    server_miss_sample: covServer.missed.slice(0, 8),
    last_hints: client.slice(-6),
    selected_in_client: client.includes(names[99]),
    selected_in_server: server.includes(names[99]) || expandHint(server.find((h) => / to /.test(h)) || '').includes(names[99]),
  };
});

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  client_caps: { maxNames: 12, maxWords: 16, maxLikely: 4 },
  server_caps: { maxHints: SERVER_HINT_CAP, maxChars: SERVER_HINT_CHARS },
  rows,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-hints-100.json'), JSON.stringify(report, null, 2));

const md = [
  '# Probe 20 — Talk Whisper hints on a 100-item sheet',
  '',
  'Spend **$0**. No live STT. Client `transcriptionHints` (maxNames 12) then server `slice(0, 40).slice(0, 60)`.',
  '',
  '| sheet | items | client hints | longest range | server slices range? | names covered client | names covered after 40-char slice |',
  '| --- | --- | --- | --- | --- | --- | --- |',
];
for (const r of rows) {
  md.push(`| ${r.id} | ${r.item_count} | ${r.client_hint_count} | ${r.longest_range_chars} | ${r.server_slices_range} | ${r.client_names_covered} | ${r.server_names_covered} |`);
}
md.push('');
for (const r of rows) {
  if (r.sliced_range_example) {
    md.push(`- **${r.id}** range \`${r.sliced_range_example}\` (${r.sliced_range_example.length} chars) becomes \`${r.sliced_to}\` on the server.`);
  }
}
writeFileSync(join(outDir, 'watch2-hints-100.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
console.log(JSON.stringify(rows.map((r) => ({
  id: r.id,
  covered_client: r.client_names_covered,
  covered_server: r.server_names_covered,
  longest: r.longest_range_chars,
  sliced: r.server_slices_range,
  sliced_to: r.sliced_to,
  last: r.last_hints,
})), null, 2));
