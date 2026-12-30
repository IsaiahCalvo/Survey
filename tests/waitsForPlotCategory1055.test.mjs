// A device that waits for a Category goes on waiting for the one Plot named, also when the walk has another word for it (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';

const arrive = (from, existing = {}, plotDevices = null) => buildWalkMarkers({
  nodes: [{ id: `n-${from}`, suite_device_id: 'd1', title: 'DO-1', node_type_id: 't', floor_id: 'f', page_index: 0, x_pct: 0.5, y_pct: 0.5, ...(from === 'plot' ? { origin_page_id: 'P1' } : {}) }],
  nodeTypes: [from === 'plot' ? { id: 't', name: 'Data outlet', aliases: ['Data outlets'] } : { id: 't', name: 'Data outlets' }],
  pageSize: () => ({ width: 612, height: 792, rotation: 0 }), existingMarkers: existing, keepWaiting: true, newId: () => 'k1', now: 'now', fromWalkApp: from === 'walk', plotDevices,
}).markers;
const waits = ({ k1 }) => [k1.categoryId, k1.suiteCategory.name, k1.suiteWalkBaseline.category];

test('the walk after its Plot job leaves the name Plot gave', () => {
  const plot = arrive('plot');
  assert.deepEqual(waits(plot), ['suite:name:Data outlet', 'Data outlet', 'suite:name:Data outlet']);
  assert.deepEqual(waits(arrive('walk', plot, { d1: ['Data outlet'] })), waits(plot));
});

test('Plot after the walk gives its own name', () => {
  assert.deepEqual(waits(arrive('plot', arrive('walk'))), ['suite:name:Data outlet', 'Data outlet', 'suite:name:Data outlet']);
});
