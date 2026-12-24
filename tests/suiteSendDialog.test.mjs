// The Send window (KAL-1001, E54): "Send to Plot" with the file's name, the
// field "Project" from "No project" to "New project…", "What to send" for a
// document in a project, Cancel then Send, and "Sending…" while it runs. Mounted for real; only the drop-down and the shell are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { transformWithOxc } from 'vite';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

async function mount(props) {
  const file = path.join(repoRoot, 'src/components/SuiteSendDialog.jsx');
  const url = (name) => JSON.stringify(pathToFileURL(name).href);
  const swap = (source, from, to) => {
    assert.ok(source.includes(from), `import changed: ${from}`);
    return source.replace(from, to);
  };
  let source = await readFile(file, 'utf8');
  source = swap(source, "from 'react';", `from ${url(require.resolve('react'))};`);
  source = swap(source, "import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from './DialogCard.jsx';", `const DIALOG_FIELD_STYLE = {}; const DIALOG_LABEL_STYLE = {};
const DialogCard = ({ as: Card, title, message, onClose, onScrim, children, footer, cardProps }) => <div data-scrim="" onClick={(e) => { if (e.target === e.currentTarget) onScrim(); }}><Card {...cardProps}><h2>{title}</h2><p data-message="">{message}</p><button type="button" aria-label="Close" onClick={onClose} />{children}<footer>{footer}</footer></Card></div>;`);
  source = swap(source, "import ValueSelect from './ValueSelect.jsx';", `const ValueSelect = ({ label, placeholder, options, value, onChange, disabled }) => <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{placeholder ? <option value="">{placeholder}</option> : null}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;`);
  source = swap(source, "import Spinner from './Spinner';", 'const Spinner = () => <i data-spinner="" />;');
  source = swap(source, "from '../home/projectNameRules.js';", `from ${url(path.join(repoRoot, 'src/home/projectNameRules.js'))};`);
  const { code } = await transformWithOxc(source, file, { lang: 'jsx' });
  const dir = await mkdtemp(path.join(tmpdir(), 'suite-send-'));
  await writeFile(path.join(dir, 'x.mjs'), code.replaceAll('"react/jsx-runtime"', url(require.resolve('react/jsx-runtime'))));
  const Dialog = (await import(pathToFileURL(path.join(dir, 'x.mjs')).href)).default;

  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  const names = ['window', 'document', 'HTMLElement', 'Node', 'Event'];
  const before = names.map((name) => globalThis[name]);
  names.forEach((name) => { globalThis[name] = name === 'window' ? dom.window : dom.window[name]; });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // React looks for a browser when it loads: only now is there one.
  const { createRoot } = await import('react-dom/client');
  const host = dom.window.document.getElementById('root');
  const root = createRoot(host);
  await act(async () => root.render(React.createElement(Dialog, props)));
  const set = (node, value) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new dom.window.Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  return {
    host,
    set,
    pick: (value) => set(host.querySelector('select'), value),
    type: (value) => set(host.querySelector('input'), value),
    submit: () => act(async () => { host.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); }),
    click: (node) => act(async () => { node.dispatchEvent(new dom.window.Event('click', { bubbles: true })); }),
    send: () => host.querySelector('footer button:last-child'),
    done: async () => {
      await act(async () => root.unmount());
      dom.window.close();
      names.forEach((name, k) => { if (before[k] === undefined) delete globalThis[name]; else globalThis[name] = before[k]; });
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
      await rm(dir, { recursive: true, force: true });
    },
  };
}

const projects = [{ id: 'a', name: 'Harbor Tower' }, { id: 'b', name: 'Pier 9' }];

test('the window has the agreed words, and sends the document on its own or to a project', async () => {
  const sent = [];
  let closed = 0;
  let finish;
  const m = await mount({ appName: 'Plot', fileName: 'Plan.pdf', projects, onClose: () => { closed += 1; }, onSend: (pick) => { sent.push(pick); return new Promise((resolve) => { finish = resolve; }); } });
  try {
    assert.equal(m.host.querySelector('h2').textContent, 'Send to Plot');
    assert.equal(m.host.querySelector('[data-message]').textContent, 'Plan.pdf');
    assert.deepEqual([...m.host.querySelectorAll('option')].map((o) => o.textContent), ['No project', 'Harbor Tower', 'Pier 9', 'New project…']);
    assert.deepEqual([...m.host.querySelectorAll('footer button')].map((b) => b.textContent), ['Cancel', 'Send']);
    assert.equal(m.host.querySelector('select').value, 'none');
    assert.equal(m.send().disabled, false);
    await m.submit();
    await act(async () => finish({ problem: 'Not yet.' }));
    assert.deepEqual(sent.splice(0), [{ projectId: null }]);
    await m.pick('b');
    await m.submit();
    await m.submit(); // a second Enter while it runs sends nothing more
    assert.deepEqual(sent, [{ projectId: 'b' }]);
    assert.equal(m.send().textContent, 'Sending…');
    assert.ok(m.host.querySelector('[data-spinner]'));
    await act(async () => finish({ done: true }));
    assert.equal(closed, 1);
  } finally { await m.done(); }
});

test('"New project…" asks its name; a failed send says why and keeps the project it made', async () => {
  const sent = [];
  let closed = 0;
  const m = await mount({ appName: 'Walkthru', fileName: 'Plan.pdf', projects, onClose: () => { closed += 1; }, onSend: async (pick) => { sent.push(pick); return { problem: 'It did not go.', project: { id: 'c', name: 'Dock Street' } }; } });
  try {
    assert.equal(m.host.querySelector('input'), null);
    await m.pick('new');
    assert.equal(m.host.querySelector('label span').textContent, 'Project name');
    assert.equal(m.host.ownerDocument.activeElement, m.host.querySelector('input'));
    assert.equal(m.send().disabled, true);
    await m.type('Dock Street');
    await m.click(m.host.querySelector('[data-scrim]'));
    assert.equal(closed, 0, 'a stray press on the cover keeps the typing');
    await m.submit();
    assert.equal(m.host.querySelector('[role="alert"]').textContent, 'It did not go.');
    assert.equal(m.host.querySelector('select').value, 'c');
    await m.submit();
    assert.deepEqual(sent, [{ newName: 'Dock Street' }, { projectId: 'c' }], 'trying again never makes the project twice');
  } finally { await m.done(); }
});

test('a document in a project can go by itself or with the whole project', async () => {
  const sent = [];
  const m = await mount({ appName: 'Plot', fileName: 'Plan.pdf', projects, projectId: 'a', onClose() {}, onSend: async (pick) => { sent.push(pick); return { problem: 'x' }; } });
  try {
    const [what, project] = m.host.querySelectorAll('select');
    assert.equal(what.getAttribute('aria-label'), 'What to send');
    assert.deepEqual([...what.options].map((o) => o.textContent), ['This document', 'The whole project']);
    assert.equal(project.value, 'a', 'its own project is picked');
    await m.submit();
    await m.set(project, 'none');
    await m.submit();
    await m.set(what, 'project');
    assert.equal(project.value, 'a');
    assert.equal(project.disabled, true, 'a whole project goes as itself');
    await m.submit();
    assert.deepEqual(sent, [{ projectId: 'a' }, { projectId: null }, { projectId: 'a', whole: true }]);
  } finally { await m.done(); }
});

test('Home opens this window, and the project is made inside the send', async () => {
  const dashboard = await readFile(path.join(repoRoot, 'src/Dashboard.jsx'), 'utf8');
  assert.match(dashboard, /<SuiteSendDialog/);
  assert.match(dashboard, /upload: async \(\) => buildAndUploadTransfer\(project \|\| await makeProject\?\.\(\) \|\| null/);
  assert.match(dashboard, /documentId: whole \? null : sent\.document\.id, standalone: !whole && projectId !== sent\.projectId, inWindow: true/);
  assert.doesNotMatch(dashboard, /Shared project|Send document</);
});
