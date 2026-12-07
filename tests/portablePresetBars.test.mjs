import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinnedToolsStore, makePin, parsePresetBar, serializePresetBar } from '../src/pinnedTools/pinnedTools.js';

test('named presets retain order and tool styles across devices and reloads', () => {
  const origin = createPinnedToolsStore({ storage: null });
  origin.addPin(makePin('pen', { strokeColor: '#ff0000', strokeWidth: 2 }));
  origin.addPin(makePin('highlighter', { strokeColor: '#ffff00', strokeWidth: 12 }));
  origin.addPin(makePin('pen', { strokeColor: '#1844ee', strokeWidth: 4 }));
  const bar = origin.savePresetBar('  Field notes ');
  const json = serializePresetBar(bar);
  assert.deepEqual(parsePresetBar(json), bar);
  assert.equal(bar.name, 'Field notes');
  assert.ok(bar.pins.every((pin) => !('id' in pin)));

  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  const destination = createPinnedToolsStore({ storage });
  destination.addPin(makePin('pen', { strokeWidth: 9 }));
  destination.importPresetBar(json);
  assert.equal(destination.getState().pins[0].style.strokeWidth, 9);
  assert.equal(destination.importPresetBar(json).name, 'Field notes (2)');
  const reloaded = createPinnedToolsStore({ storage });
  assert.equal(reloaded.applyPresetBar('Field notes'), true);
  assert.deepEqual(reloaded.getState().pins.map(({ kind, style }) => ({ kind, style })), bar.pins);
  assert.equal(new Set(reloaded.getState().pins.map(({ id }) => id)).size, 3);
  reloaded.setPinSet('survey');
  assert.equal(reloaded.applyPresetBar(bar.name), false);
  reloaded.deletePresetBar(bar.name);
  assert.equal(reloaded.getState().presetBars.length, 1);
});

test('rejects invalid files atomically and omits document-specific tools', () => {
  const store = createPinnedToolsStore({ storage: null });
  for (const input of ['garbage', '{}', '{"format":"survey-tool-presets","version":2}',
    '{"format":"survey-tool-presets","version":1,"name":"Bad","pins":[{"kind":"unknown"}]}',
    '{"format":"survey-tool-presets","version":1,"name":"Bad","pins":[{"kind":"survey-marker-rectangle"}]}']) {
    assert.throws(() => store.importPresetBar(input));
    assert.deepEqual(store.getState().presetBars, []);
  }
  assert.throws(() => store.savePresetBar('  '));
  store.savePresetBar('Kept');
  assert.throws(() => store.savePresetBar('Kept'));
  store.importLayout({ pins: [] });
  assert.equal(store.getState().presetBars[0].name, 'Kept');
});

test('strips hostile keys, script URLs and invalid colors from portable presets', () => {
  const json = `{
    "format": "survey-tool-presets",
    "version": 1,
    "name": "Safe tools",
    "__proto__": {"pollutedByPreset": true},
    "pins": [{
      "kind": "rect",
      "constructor": {"prototype": {"pollutedByPreset": true}},
      "style": {
        "__proto__": {"pollutedByPreset": true},
        "constructor": {"prototype": {"pollutedByPreset": true}},
        "prototype": {"pollutedByPreset": true},
        "url": "javascript:alert(1)",
        "strokeColor": "javascript:alert(1)",
        "fillColor": "red",
        "strokeWidth": 4
      }
    }]
  }`;
  const store = createPinnedToolsStore({ storage: null });
  const imported = store.importPresetBar(json);
  assert.deepEqual(imported, {
    name: 'Safe tools',
    pins: [{ kind: 'rect', style: { strokeWidth: 4, lineStyle: 'solid' } }],
  });
  assert.equal(Object.prototype.pollutedByPreset, undefined);
  assert.equal(store.applyPresetBar(imported.name), true);
  assert.deepEqual(store.getState().pins[0].style, imported.pins[0].style);
});

test('caps preset names and rejects oversized files without changing saved bars', () => {
  const store = createPinnedToolsStore({ storage: null });
  const payload = {
    format: 'survey-tool-presets', version: 1, name: 'n'.repeat(200),
    pins: [{ kind: 'pen', style: { strokeColor: '#' + 'a'.repeat(200) } }],
  };
  const bar = store.importPresetBar(JSON.stringify(payload));
  assert.equal(bar.name, 'n'.repeat(80));
  assert.equal(Object.hasOwn(bar.pins[0].style, 'strokeColor'), false);
  assert.throws(() => store.importPresetBar(JSON.stringify({ ...payload, name: 'n'.repeat(1_000_000) })), /too large/);
  assert.deepEqual(store.getState().presetBars, [bar]);
});
