import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../../src/agent/offlineHelper.js';
import { fakeBridge } from '../watch4-drawing.mjs';
import { rewriteTalkTurn } from './talkGrammar.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS = JSON.parse(readFileSync(join(here, 'corpus-100.json'), 'utf8'));

test('rewrite + planOfflineTurn handles 97/100; leftovers are Cat6A and CDM-2-40', () => {
  assert.equal(CORPUS.length, 100);
  const bridge = fakeBridge();
  const leftover = [];
  let handled = 0;
  for (const row of CORPUS) {
    const { text } = rewriteTalkTurn(row.text);
    const plan = planOfflineTurn(text, bridge);
    const path = !plan ? 'leftover' : plan.ask ? 'ask' : 'grammar';
    if (path === 'leftover') leftover.push(row.id);
    else handled += 1;
  }
  assert.equal(handled, 97);
  assert.deepEqual(leftover, [64, 83, 86]);
});
