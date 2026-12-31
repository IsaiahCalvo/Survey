// The live sheet's Changed Date is the people's day, not the server's (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkerRowValues, changedDay, knownTimeZone } from '../supabase/functions/_shared/markerRowValues.js';
import { buildSyncLayout } from '../supabase/functions/_shared/sheetSync/layout.js';
import { defaultKit, door, setup, template } from './helpers/sheetSyncHarness.mjs';

// 9:30 pm on December 30 in New York is already December 31 on the server.
const EVENING = '2026-12-31T02:30:00.000Z';
const NEW_YORK = 'America/New_York';

test('a day in the evening stays that day', () => {
  assert.equal(changedDay(EVENING, NEW_YORK), '12/30/2026');
  assert.equal(changedDay(EVENING, 'UTC'), '12/31/2026');
  assert.equal(buildMarkerRowValues({ marker: { changedDate: EVENING }, timeZone: NEW_YORK }).changedDate, '12/30/2026');
});

test('a value that is only a day is that day everywhere, and no nonsense is written', () => {
  for (const zone of [NEW_YORK, 'Pacific/Auckland', null]) {
    assert.equal(changedDay('2026-12-30', zone), '12/30/2026');
    assert.equal(changedDay('12/30/2026', zone), '12/30/2026');
    assert.equal(changedDay('not a date', zone), '');
    assert.equal(changedDay('', zone), '');
  }
});

test('only a real time zone is taken', () => {
  assert.equal(knownTimeZone(NEW_YORK), NEW_YORK);
  for (const bad of ['Mars/Base', '', null, 7, 'x'.repeat(90)]) assert.equal(knownTimeZone(bad), null);
});

test('a sheet linked before gets its dates put right once, and then nothing moves', async () => {
  const layout = buildSyncLayout({ template: template(), kit: defaultKit });
  const ctx = await setup({ layout: { ...layout, timeZone: 'UTC' }, markers: { d1: door('d1', 'D-101', { changedDate: EVENING, changedBy: 'IC' }) } });
  const dateIn = async () => {
    const sheet = await ctx.sheet();
    return sheet.rows[1][sheet.rows[0].indexOf('Changed Date')];
  };
  await ctx.round();
  assert.equal(await dateIn(), '12/31/2026');
  ctx.link.layout = { ...layout, timeZone: NEW_YORK };
  await ctx.round();
  assert.equal(await dateIn(), '12/30/2026');
  assert.equal(ctx.markers.d1.changedDate, EVENING, 'the marker itself is not touched');
  const quiet = await ctx.round();
  assert.deepEqual(quiet.summary, { toSheet: 0, toApp: 0, created: 0, appended: 0, deleted: 0, conflicts: 0 });
});

test('the survey agent is told the day when a line takes a date, and not otherwise', async () => {
  const { createSurveyAgentToolbox, todayWords } = await import('../src/agent/surveyAgentTools.js');
  const contextOf = async (checklist) => {
    const bridge = { template: { name: 'Fire', modules: [{ id: 'm', name: 'Inspection', categories: [{ id: 'c', name: 'Extinguisher', checklist }] }] }, markers: {}, documentId: 'doc', canEdit: true };
    return JSON.parse((await createSurveyAgentToolbox({ getBridge: () => bridge }).run('get_survey_context', {})).content);
  };
  assert.equal(todayWords(new Date(2026, 11, 31, 23, 50)), '2026-12-31 (Thursday)');
  assert.match((await contextOf([{ id: 'd', text: 'Filled on', kind: 'date' }])).today, /^\d{4}-\d\d-\d\d \(\w+day\)$/);
  assert.equal((await contextOf([{ id: 'ok', text: 'Mounted' }])).today, undefined);
});
