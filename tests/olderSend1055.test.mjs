import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { olderSend, olderSendAsk } from '../src/suite/olderSend.js';
import { jobToWalk } from '../src/suite/jobPackage.js';

const at = (minutes) => new Date(Date.UTC(2026, 11, 30, 18, minutes)).toISOString();
const send = (id, minutes) => ({ walk: { id, name: 'Harbor' }, sentAt: at(minutes) });
const files = [{ id: 'd1', sentAt: { job: at(10) } }, { id: 'd2', sentAt: { job: at(30), other: at(50) } }, { id: 'd3', sentAt: null }, { id: 'd4' }];

test('a job file says when it was made', () => {
  const manifest = { format: 'kalvoe.job', version: 1, sourceApp: 'plot', exportedAt: at(5), job: { suiteJobId: 'job', name: 'Harbor' }, pages: [], items: [] };
  assert.equal(jobToWalk(manifest, null).sentAt, at(5));
  assert.equal('sentAt' in jobToWalk({ ...manifest, exportedAt: undefined }, null), false);
});

test('only a send older than the newest one of the same job is asked about', () => {
  assert.deepEqual(olderSend({ walk: send('job', 20), files }), { name: 'Harbor', here: Date.parse(at(30)), sent: Date.parse(at(20)) });
  assert.equal(olderSend({ walk: send('job', 30), files }), null, 'the same send again');
  assert.equal(olderSend({ walk: send('job', 40), files }), null, 'a newer one');
  assert.equal(olderSend({ walk: send('new', 1), files }), null, 'another job');
  assert.equal(olderSend({ walk: { walk: { id: 'job' } }, files }), null, 'a walk read straight from Walkthru');
  assert.equal(olderSend({ walk: send('job', 1), files: undefined }), null);
});

test('one older part of a whole Project is enough to ask', () => {
  const walk = { ...send('job', 60), parts: [send('job', 60), send('other', 40)] };
  assert.equal(olderSend({ walk, files }).here, Date.parse(at(50)));
});

test('the question names the job and says what happens', () => {
  const ask = olderSendAsk(olderSend({ walk: send('job', 20), files }));
  assert.match(ask.message, /“Harbor”/);
  assert.match(ask.message, /Dec 30, 2026 at/);
  assert.equal(ask.confirmLabel, 'Use the older one');
});

test('a no to an older version leaves the drawings of another Project where they are', () => {
  const source = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const asks = source.slice(source.indexOf('const askMoved = async'), source.indexOf('const asOneUpload ='));
  const older = asks.indexOf('if (!await olderIsFine(walk, [...(here?.files || []), ...moved.drawings])) return false;');
  assert.ok(older > 0 && older < asks.indexOf('hubMoveCopyDocuments('), 'asked before anything moves');
});
