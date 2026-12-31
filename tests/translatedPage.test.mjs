import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><div id="root"></div>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { keepTranslatedPageWhole } = await import('../src/utils/translatedPage.js');

const tick = () => new Promise((done) => { setTimeout(done, 0); });
const h = React.createElement;

// What Chrome leaves: each text swapped for <font><font>words</font></font>.
async function translate(root, { fontFirst = false } = {}) {
  const walk = document.createTreeWalker(root, 4);
  const found = [];
  while (walk.nextNode()) if (walk.currentNode.parentNode.nodeName !== 'FONT') found.push(walk.currentNode);
  for (const text of found) {
    const font = document.createElement('font');
    font.append(document.createElement('font'));
    font.firstChild.textContent = text.data.toUpperCase();
    if (fontFirst) { text.parentNode.insertBefore(font, text); text.remove(); } else text.replaceWith(font);
  }
  await tick();
}

function Row({ busy, count, tail }) {
  return h('p', null, busy ? 'busy ' : null, h('b', null, 'x'), 'Page ', count, tail ? h('i', null, 'end') : null, ' of 9');
}

for (const fontFirst of [false, true]) {
  test(`a translated page keeps up with the app (${fontFirst ? 'new words first' : 'swapped'})`, async () => {
    const stop = keepTranslatedPageWhole(dom.window);
    const box = document.createElement('div');
    document.body.append(box);
    const root = createRoot(box);
    const show = async (props) => { await act(async () => root.render(h(Row, props))); await tick(); };
    try {
      await show({ busy: true, count: 1 });
      await translate(box, { fontFirst });
      assert.equal(box.textContent, 'BUSY XPAGE 1 OF 9');
      await show({ busy: false, count: 1 });
      assert.equal(box.textContent, 'XPAGE 1 OF 9', 'a text taken away goes, and nothing throws');
      await show({ busy: false, count: 2 });
      assert.equal(box.textContent, 'XPAGE 2 OF 9', 'a changed number shows');
      await translate(box, { fontFirst });
      await show({ busy: false, count: 2, tail: true });
      assert.equal(box.textContent, 'XPAGE 2end OF 9', 'something new goes in its own place');
      await translate(box, { fontFirst });
      await show({ busy: true, count: 3, tail: false });
      assert.equal(box.textContent, 'busy XPAGE 3 OF 9');
      await act(async () => root.unmount());
      assert.equal(box.textContent, '');
    } finally { stop(); box.remove(); }
  });
}

test('a page nobody translates keeps the browser’s own functions, and mistakes still show', async () => {
  const own = dom.window.Node.prototype.removeChild;
  const stop = keepTranslatedPageWhole(dom.window);
  const box = document.createElement('div');
  box.append('a', 'b');
  document.body.append(box);
  box.firstChild.remove();
  await tick();
  assert.equal(dom.window.Node.prototype.removeChild, own);
  await translate(box);
  assert.notEqual(dom.window.Node.prototype.removeChild, own);
  assert.throws(() => box.removeChild(document.createElement('p')));
  assert.throws(() => box.removeChild(document.createTextNode('never here')));
  stop();
  assert.equal(dom.window.Node.prototype.removeChild, own);
});
