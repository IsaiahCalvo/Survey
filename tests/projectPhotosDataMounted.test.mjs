import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';

const project = 'aaaa0000-0000-4000-8000-000000000001';
const other = 'aaaa0000-0000-4000-8000-000000000002';
const pair = (photo_id, item_id = 'item') => ({ photo_id, item_id });
const denied = { error: { message: 'Not permitted' } };
const url = new URL('../src/projectPhotos/projectPhotosData.js', import.meta.url);
const source = readFileSync(url, 'utf8')
  .replace("from 'react'", "from '" + import.meta.resolve('react') + "'")
  .replace(/^import .*utils\/toast';$/m, 'const showToast = () => {};')
  .replace(/from '(\.{1,2}\/[^']+\.js)'/g, (_, relative) => "from '" + new URL(relative, url).href + "'")
  .replace(/^import .*supabaseClient';$/m, 'const defaultClient = null, isSupabaseAvailable = () => true;')
  .replace(/^import .*surveyMediaService';$/m,
    'const normalizeMediaMime = t => t, preparePhotoForUpload = async blob => { if (blob.broken) throw blob.broken; return { blob, mime: blob.type, width: blob.width ?? 4, height: 3 }; };');
const { useProjectPhotos } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

async function mount(t, initial = []) {
  const dom = new JSDOM('<main></main>');
  const before = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { document: dom.window.document, window: dom.window, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  });
  const fx = { writes: [], read: id => ({ data: id === project ? initial : [pair('other')] }),
    write: async op => ({ data: op.rows }) };
  const dispatch = op => { fx.writes.push(op); return fx.write(op); };
  const client = {
    storage: { from: () => ({ upload: async () => ({}), createSignedUrls: async () => ({ data: [] }) }) },
    from(table) {
      const filters = {};
      return {
        eq(field, id) { filters[field] = id; return this; },
        select() { return this; }, order() { return this; },
        limit() { return table === 'project_photos' ? { data: [] } : fx.read(filters.project_id); },
        insert(rows) {
          if (table === 'project_photos') return { select: () => ({ single: () => ({ data: rows }) }) };
          return dispatch({ type: 'link', rows: [rows].flat() });
        },
        delete() {
          const remove = () => dispatch({ type: 'unlink', rows: [filters] });
          return { eq: this.eq, select: remove, then: (resolve, reject) => Promise.resolve(remove()).then(resolve, reject) };
        },
      };
    },
  };
  function View({ projectId }) { fx.api = useProjectPhotos({ projectId, client }); return null; }
  fx.show = id => act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(View, { projectId: id }))));
  fx.run = async callback => { let result; await act(async () => { result = await callback(); }); return result; };
  await fx.show(project);
  return fx;
}

for (const thrown of [true, false]) {
  test('failed link and unlink preserve exact associations and allow retry, thrown=' + thrown, async t => {
    const existing = [pair('a'), pair('b', 'another')];
    const fx = await mount(t, existing);
    const success = fx.write;
    fx.write = async () => { if (thrown) throw new Error('Network down'); return denied; };
    for (const action of [() => fx.api.link(['a', 'b', 'b'], 'item'), () => fx.api.unlink('a', 'item')]) {
      assert.equal((await fx.run(action)).error, thrown ? 'Network down' : 'Not permitted');
      assert.deepEqual(fx.api.links, existing);
    }
    fx.write = success;
    assert.equal((await fx.run(() => fx.api.link(['a', 'b', 'b'], 'item'))).error, null);
    assert.deepEqual(fx.api.links, [...existing, pair('b')]);
    assert.deepEqual(fx.writes.at(-1).rows, [{ ...pair('b'), project_id: project }]);
    assert.equal((await fx.run(() => fx.api.unlink('a', 'item'))).error, null);
    assert.deepEqual(fx.api.links, [pair('b', 'another'), pair('b')]);
    assert.deepEqual(fx.writes.at(-1).rows, [{ ...pair('a'), project_id: project }]);
  });
}

test('an unlink denied by row-level security (zero rows) never hides the photo', async t => {
  const fx = await mount(t, [pair('a')]);
  fx.write = async () => ({ data: [], error: null });
  assert.ok((await fx.run(() => fx.api.unlink('a', 'item'))).error);
  assert.deepEqual(fx.api.links, [pair('a')]);
});

test('slow failed unlink from a previous visit cannot restore a link after A to B to A', async t => {
  const fx = await mount(t, [pair('a')]);
  const slow = Promise.withResolvers();
  fx.write = () => slow.promise;
  const stale = fx.api;
  let first;
  await act(async () => { first = stale.unlink('a', 'item'); });
  await fx.show(other);
  assert.deepEqual(fx.api.links, [pair('other')]);
  fx.read = () => ({ data: [pair('changed')] });
  await fx.show(project);
  await fx.run(() => { slow.resolve(denied); return first; });
  assert.deepEqual(fx.api.links, [pair('changed')]);
  await fx.run(() => stale.link(['b'], 'item'));
  assert.equal(fx.writes.length, 1);
});

test('an overlapping retry waits, independent links finish, and a stale reload cannot wipe them', async t => {
  const fx = await mount(t);
  const slow = Promise.withResolvers(), load = Promise.withResolvers();
  fx.read = () => load.promise;
  fx.write = op => fx.writes.length === 1 ? slow.promise : { data: op.rows };
  let first, retry, reading;
  await act(async () => {
    reading = fx.api.reload();
    first = fx.api.link(['a'], 'item');
    retry = fx.api.link(['a'], 'item');
    await fx.api.link(['b'], 'item');
  });
  assert.deepEqual(fx.api.links, [pair('b')]);
  await act(async () => { slow.resolve(denied); assert.ok((await first).error); assert.equal((await retry).error, null); });
  await fx.run(() => { load.resolve({ data: [] }); return reading; });
  assert.deepEqual(fx.api.links, [pair('b'), pair('a')]);
  fx.read = () => denied;
  await fx.run(fx.api.reload);
  assert.deepEqual(fx.api.links, [pair('b'), pair('a')]);
});

test('a repeated add and following remove run once each in order', async t => {
  const fx = await mount(t);
  await fx.run(() => Promise.all([fx.api.link(['a'], 'item'), fx.api.link(['a'], 'item'), fx.api.unlink('a', 'item')]));
  assert.deepEqual(fx.writes.map(w => w.type), ['link', 'unlink']);
  assert.deepEqual(fx.api.links, []);
});

test('a failed attachment keeps the uploaded photo in the gallery and reports the partial save', async t => {
  const fx = await mount(t);
  fx.write = async () => { throw new Error('No access'); };
  const result = await fx.run(() => fx.api.add(new Blob(['x'], { type: 'image/jpeg' }), { itemId: 'item' }));
  assert.match(result.error, /gallery/i);
  assert.equal(fx.api.photos[0].id, result.photo.id);
  assert.deepEqual(fx.api.links, []);
});

test('a file no device can read as a picture is refused in plain words (#2558, #2580)', async t => {
  const fx = await mount(t);
  const said = '"p.jpg" could not be read on this device. Try a JPEG or PNG.';
  const blank = Object.assign(new Blob(['text'], { type: 'image/jpeg' }), { name: 'p.jpg', width: 0 });
  assert.deepEqual(await fx.run(() => fx.api.add(blank)), { error: said });
  const taint = Object.assign(new Blob(['x'], { type: 'image/svg+xml' }), { name: 'p.jpg', broken: new Error("Failed to execute 'convertToBlob' on 'OffscreenCanvas'") });
  assert.deepEqual(await fx.run(() => fx.api.add(taint)), { error: said });
  assert.deepEqual(fx.api.photos, []);
});
