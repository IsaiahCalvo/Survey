import assert from 'node:assert/strict';
import test from 'node:test';
import { browserKeepsNothing } from '../src/utils/browserKeepsNothing.js';

const page = (keeps, protocol, framed) => {
  let jar = '';
  const document = { get cookie() { return jar; }, set cookie(v) { if (keeps) jar = /max-age=0/.test(v) ? '' : v.split(';')[0]; } };
  const w = { document, location: { protocol } }; w.top = framed ? {} : w; return w;
};

test('says so only for a web page of its own whose browser keeps no site data', () => {
  assert.equal(browserKeepsNothing(page(false, 'https:')), true);
  assert.equal(browserKeepsNothing(page(true, 'https:')), false);
  const fine = page(true, 'https:'); browserKeepsNothing(fine); assert.equal(fine.document.cookie, '', 'leaves nothing behind');
  assert.equal(browserKeepsNothing(page(false, 'file:')), false, 'the desktop app');
  assert.equal(browserKeepsNothing(page(false, 'https:', true)), false, 'inside Teams');
  assert.equal(browserKeepsNothing(undefined), false);
});
