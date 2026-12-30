// KAL-1018: a phone app has no print window, so the Share menu's "Print…"
// hands the PDF to the phone's share sheet, as Walkthru's does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { printOnPhone } from '../src/utils/printOnPhone.js';

function page() {
  const said = [];
  const saved = [];
  globalThis.window = {
    dispatchEvent: (event) => said.push([event.type, event.detail.message ?? event.detail.id]),
  };
  globalThis.document = {
    createElement: () => ({ click() { saved.push(this.download); } }),
    body: { appendChild() {}, removeChild() {} },
  };
  return { said, saved };
}

test('Print hands over the PDF with its marks drawn in, once however often it is pressed', async () => {
  const { said, saved } = page();
  const asked = [];
  const make = async (choice) => { asked.push(choice); return { ok: true, bytes: new Uint8Array([1]), fileName: 'Plan.pdf' }; };
  await Promise.all([printOnPhone(make), printOnPhone(make)]);
  assert.deepEqual(asked, [{ mode: 'flattened', deliver: false }]);
  assert.deepEqual(saved, ['Plan.pdf']);
  assert.deepEqual(said, [['app-toast', 'Preparing to print…'], ['app-toast-dismiss', 'print-on-phone']]);
});

test('a failure says so in plain words, and Print works again after it', async () => {
  const { said, saved } = page();
  await printOnPhone(async () => { throw new Error('Failed to fetch'); });
  assert.match(said.at(-1)[1], /^Could not open Print/);
  assert.doesNotMatch(said.at(-1)[1], /fetch/);
  await printOnPhone(async () => ({ ok: true, bytes: new Uint8Array([1]), fileName: 'Plan.pdf' }));
  assert.deepEqual(saved, ['Plan.pdf']);
});

test('the phone apps have the row; everyone else keeps the print window', () => {
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /print: isNativeApp\(\) \? \(exportReady \? \(\) => printOnPhone\(/);
});
