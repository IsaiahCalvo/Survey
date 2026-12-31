import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cloudDocumentSelectionBlock, duplicateSelection, documentMoreItems, documentRegisterItems, confirmedTransferFiles } from '../src/home/documentSelectionShare.js';
import { selectModeActionState } from '../src/utils/disabledActions.js';
import { activateOrExplain } from '../src/utils/disabledReasonToast.js';

const source = readFileSync(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
const a = { id: 'a', name: 'One.pdf' };
const b = { id: 'b', name: 'Two.pdf' };
const local = { id: 'device-one', device_file: true, name: 'Only here.pdf' };
const local2 = { ...local, id: 'device-two' };
const unsupported = [[local], [local, local2], [local, a], [a, local], [b, local, a]];

test('Duplicate copies only cloud files, explains skips and blocks device-only selections', () => {
  for (const docs of [...unsupported, [a], [a, b], [local, b, local2, a]]) {
    const { files, reason, notice } = duplicateSelection(docs, 'me');
    assert.deepEqual(files, docs.filter((file) => !file.device_file));
    assert.equal(selectModeActionState('duplicate', 'Duplicate', { count: docs.length, can: reason }).enabled, files.length > 0);
    if (files.length === docs.length) assert.equal(notice, null);
    else assert.ok(notice.startsWith(`Skipped ${docs.length - files.length} file`));
  }
  assert.match(duplicateSelection([local, a], null).reason, /sign in/i);
  assert.match(source, /onDuplicate=\{duplicateSelected\}/);
  assert.match(source, /cloudActionProps\(duplicateSelected, duplicate.reason\)/);
  assert.match(source, /label: 'Duplicate', reason: duplicate.reason, onClick: duplicateSelected/);
});

test('Move, copy to project and drag never act on only the cloud subset', () => {
  for (const docs of [...unsupported, [a], [a, b]]) {
    const reason = cloudDocumentSelectionBlock(docs, 'me');
    const enabled = !docs.some((d) => d.device_file);
    for (const verb of ['move', 'copy']) {
      const state = selectModeActionState(verb, verb, { count: docs.length, can: reason });
      assert.equal(state.enabled, enabled);
      if (!enabled) assert.match(state.tooltip, /save .*account.*deselect/i);
    }
  }
  assert.match(cloudDocumentSelectionBlock([local], null), /sign in and save/i);
  assert.match(source, /move: moveBlock\(selectedRaw\), copy: copyOutBlock\(selectedRaw\), duplicate: duplicate.reason/);
  // Move also stops for a locked document (KAL-1001).
  assert.match(source, /const moveBlock = \(raws\) => cloudDocumentSelectionBlock\(raws, user\?\.id\) \|\| manageSelectionBlock\(raws, user\?\.id, 'move'\)/);
  assert.ok(source.includes("label: 'Move to project…', reason: moveBlock(selectedRaw)"));
  // Copy also stops for a project they can only view: the copy can't go there.
  assert.match(source, /const copyOutBlock = \(raws\) => cloudDocumentSelectionBlock\(raws, user\?\.id\) \|\| copyBlock\(raws, user\?\.id\)/);
  assert.ok(source.includes("label: 'Copy to project…', reason: copyOutBlock(selectedRaw)"));
  for (const label of ['Merge into one PDF', 'Add labels…']) {
    assert.ok(source.includes("label: '" + label + "', reason: cloudBlock"));
  }
  assert.match(source, /cloudDocumentSelectionBlock\(ids.length > 1 \? selectedRaw : \[d.raw\]/);
  assert.match(source, /if \(list.length !== ids.length\)/);
});

test('More appears only when it would have rows, including with just PDF tools enabled', () => {
  const tools = (docs) => documentMoreItems({ docs, merge() {}, registerItems: [] });
  for (const docs of [[], [a], [local]]) assert.deepEqual(tools(docs), []);
  assert.equal(tools([a, b])[0].label, 'Merge into one PDF');
  assert.deepEqual(documentMoreItems({ docs: [a, b], registerItems: [] }), []);
  assert.match(source, /\{moreItems.length > 0 && \(/);
  assert.match(source, /!moreItems.length \|\| !matchesSelection\(bulkMenu.ids\)/);
});

test('labels, register changes and merge explain unsupported targets while CSV keeps the entire list', () => {
  for (const docs of [...unsupported, [a], [a, b]]) {
    const reason = cloudDocumentSelectionBlock(docs, 'me');
    const calls = [];
    const messages = [];
    const registerItems = documentRegisterItems({
      docs, reason, reviewOn: true,
      open: (key, ids) => calls.push([key, ids]),
      exportCsv: () => calls.push(['csv', docs.map((doc) => doc.id)]),
    });
    const items = documentMoreItems({
      docs, reason, registerItems,
      addLabels: () => calls.push(['labels']),
      merge: () => calls.push(['merge']),
    });
    for (const item of items) activateOrExplain(item.reason, item.onClick, (toast) => messages.push(toast.message));
    const ids = docs.map((doc) => doc.id);
    if (reason) {
      assert.deepEqual(calls, [['csv', ids]]);
      assert.deepEqual(messages, Array(items.length - 1).fill(reason));
    } else {
      assert.deepEqual(calls, [['labels'], ['status', ids], ['assign', ids], ['discipline', ids], ['csv', ids], ...(docs.length > 1 ? [['merge']] : [])]);
    }
  }
  assert.deepEqual(documentRegisterItems({ docs: [] }), []);
  assert.deepEqual(documentRegisterItems({ docs: [a], reviewOn: false }).map((it) => it.key), ['discipline', 'csv']);
  assert.match(source, /exportCsv: \(\) => exportRegisterCsv\(selectedDocs\)/);
  assert.match(source, /const rows = list.map\(\(d\) =>/);
  assert.match(source, /cloudActionProps\(it.onClick, it.reason \?\? null\)/);
});

test('Move and Copy keep one target list from opening through confirmation, including swipe', async () => {
  assert.match(source, /activateOrExplain\(mode === 'move' \? moveBlock\(files\) : copyOutBlock\(files\), \(\) => setTransfer\(\{ mode, files \}\)\)/);
  assert.match(source, /count=\{transferFiles.length\}/);
  assert.match(source, /const files = confirmedTransferFiles\(transferFiles, docOrder\);[\s\S]{0,200}if \(blocked\) throw new Error\(blocked\);\s*await onMoveCopy\?\.\(files, destId, mode, \{ tells: false \}\)/);
  for (const mode of ['move', 'copy']) {
    assert.ok(source.includes("startTransfer('" + mode + "', [d.raw])"));
    const calls = [];
    const run = async (files, order) => calls.push([confirmedTransferFiles(files, order), 'dest', mode]);
    await assert.rejects(run([a, b], ['a']), /select the files again/);
    assert.equal(calls.length, 0);
    await run([a, b], ['b', 'a', local.id]);
    await run([b], ['a', 'b']);
    assert.deepEqual(calls, [[[a, b], 'dest', mode], [[b], 'dest', mode]]);
  }
});

test('a move or copy that fails is told once, in the window (KAL-1018)', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  assert.match(read('home/BulkModals.jsx'), /\{submitError\}\s*<\/div>/);
  assert.match(read('home/ProjectsFolderTree.jsx'), /onMoveCopyDocuments\(targets, destId, mode, \{ tells: false \}\)/);
  assert.match(read('Dashboard.jsx'), /if \(tells\) showToast\(failureWords\(`Couldn’t \$\{mode\} the/);
});
