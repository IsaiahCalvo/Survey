import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { emailPlainText } from '../supabase/functions/_shared/emailPlainText.js';
import { emailButton, emailDetailRows, emailQuote, renderEmailLayout } from '../supabase/functions/_shared/emailLayout.ts';

test('a layout email reads as plain words, with its link in full', () => {
  const text = emailPlainText(renderEmailLayout({
    heading: 'Al &amp; Bo shared a document with you',
    preheader: 'Hidden preview line.',
    footerReason: 'Al shared it with this address.',
    bodyHtml: '<p>Al shared <strong>Site &lt;1&gt;.pdf</strong> with you.</p>'
      + emailQuote('Al', 'first\nsecond') + emailDetailRows([['Role', 'Editor']])
      + emailButton('Open document', 'https://survey.kalvoe.com/doc/1?a=1&amp;b=2'),
  }));
  assert.match(text, /Al & Bo shared a document with you\n\nAl shared Site <1>\.pdf with you\./);
  assert.match(text, /first\nsecond/);
  assert.match(text, /Role Editor/);
  assert.match(text, /Open document: https:\/\/survey\.kalvoe\.com\/doc\/1\?a=1&b=2/);
  assert.match(text, /Al shared it with this address\./);
  assert.doesNotMatch(text, /Hidden preview|<\/?[a-z]+|em-|@media|&amp;/);
});

test("a person's own text is decoded once", () => {
  assert.equal(emailPlainText('<p>Use &amp;lt;b&amp;gt; here</p>'), 'Use &lt;b&gt; here');
  assert.equal(emailPlainText(null), '');
});

test('every email sent through Brevo has a text part beside its HTML', () => {
  const dir = new URL('../supabase/functions/', import.meta.url);
  let sends = 0;
  for (const name of readdirSync(dir)) {
    const file = new URL(`${name}/index.ts`, dir);
    if (!existsSync(file)) continue;
    const source = readFileSync(file, 'utf8');
    const count = source.split('https://api.brevo.com/v3/smtp/email').length - 1;
    assert.equal(source.split('textContent: emailPlainText(').length - 1, count, name);
    sends += count;
  }
  assert.ok(sends >= 5);
});
