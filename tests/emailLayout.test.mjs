// Frame invariants for the shared transactional-email layout
// (supabase/functions/_shared/emailLayout.ts, docs/design/email-style-guide.md).
//
// The layout file uses only erasable TS syntax (by design — see its header
// comment) so Node's native type stripping can import it directly. If this
// import ever fails, someone added non-erasable TS syntax (enum, namespace,
// parameter properties) to emailLayout.ts — revert that.
import test from 'node:test';
import assert from 'node:assert/strict';

async function loadLayout() {
  return import(new URL('../supabase/functions/_shared/emailLayout.ts', import.meta.url).href);
}

test('emailLayout frame invariants', async () => {
  const { renderEmailLayout, emailButton, emailFileCard, EMAIL_LOGO_URL } = await loadLayout();

  // Render a representative template through the shared layout, the way
  // send-email's document-shared template does.
  const html = renderEmailLayout({
    heading: 'Alex shared a document with you',
    preheader: 'Open it in Survey.',
    footerReason: "You're receiving this because Alex shared a document with this address.",
    bodyHtml:
      '<p>Alex shared <strong>Site Plan.pdf</strong> with you on Survey.</p>' +
      emailFileCard('Site Plan.pdf', 'Shared by Alex') +
      emailButton('Open document', 'https://survey.kalvoe.com/doc/123'),
  });

  // Logo: absolute hosted URL, explicit dimensions, EMPTY alt (the live-text
  // wordmark beside it already says "Survey"; non-empty alt would read twice).
  // The hosted suite icon set (brand/icons, KAL-915), so a new icon reaches
  // every email without a template change.
  assert.equal(EMAIL_LOGO_URL, 'https://kalvoe.com/kal-voe/brand/icons/survey/icon-192.png');
  assert.ok(html.includes('src="https://kalvoe.com/kal-voe/brand/icons/survey/icon-192.png"'), 'logo img src');
  assert.ok(/img [^>]*alt=""[^>]*width="30" height="30"/.test(html), 'logo alt + attribute dimensions');
  assert.ok(html.includes('>SURVEY<'), 'hardcoded uppercase wordmark (Outlook ignores text-transform)');

  // Suite coral accent present (divider + button background), gold gone
  // (KAL-663: grey and coral in every app, emails included).
  assert.ok(html.includes('#8b6500'), 'coral accent');
  assert.ok(!/#(b6904a|15110a|8a6a2f|f4f1ea|e5e0d4|faf9f6)/i.test(html), 'no old gold or bone colours');
  // Dark mode swaps in the bright coral with dark words, as the apps do.
  assert.ok(/\.em-btn\{background-color:#d8a84e !important;\}/.test(html), 'dark button is the bright coral');
  assert.ok(html.includes('a[href] span{color:#131315 !important;}'), 'dark button words are dark');

  // Card + footer tables, both capped at 600px, table-based layout.
  assert.equal(html.split('max-width:600px').length - 1, 2, 'card + footer 600px tables');
  assert.ok(html.includes('<table'), 'table-based layout');

  // Dark mode: exactly one <style> block (dark overrides ONLY — base styles
  // stay inline), plus the color-scheme metas dark-capable clients require.
  assert.equal(html.split('<style').length - 1, 1, 'single style block');
  assert.ok(html.includes('@media (prefers-color-scheme: dark)'), 'dark-mode media query');
  assert.ok(html.includes('[data-ogsc]'), 'Outlook.com dark selectors');
  assert.ok(html.includes('name="color-scheme" content="light dark"'), 'color-scheme meta');
  assert.ok(html.includes('name="supported-color-schemes"'), 'supported-color-schemes meta');

  // Bulletproof button: bgcolor'd td + padded link, never a <button> element,
  // text color re-declared on an inner span (Gmail dark-mode armor).
  assert.ok(!html.includes('<button'), 'no <button> element');
  assert.ok(/<td bgcolor="#8b6500"[^>]*><a href="https:\/\/survey\.kalvoe\.com\/doc\/123"/.test(html),
    'CTA is a coral bgcolor td wrapping the link');
  assert.ok(/<a href="https:\/\/survey\.kalvoe\.com\/doc\/123"[^>]*background-color:#8b6500[^>]*><span style="color:#ffffff;">/.test(html),
    'button link carries background + span-redeclared text color');

  // Plain-URL fallback under the button (auth emails need it; all get it).
  assert.ok(html.includes('copy and paste this link'), 'plain-URL fallback line');

  // The divider is a height-attributed td (a styled div renders ~15px in Outlook).
  assert.ok(/<td height="2" bgcolor="#8b6500"[^>]*mso-line-height-rule:exactly/.test(html),
    'coral divider is an Outlook-safe td');

  // Body content, heading, file card, and footer reason all made it in.
  assert.ok(html.includes('Alex shared a document with you'), 'heading rendered');
  assert.ok(html.includes('<h1'), 'heading is a real h1');
  assert.ok(html.includes('Site Plan.pdf'), 'file card rendered');
  assert.ok(html.includes('Open document'), 'button label rendered');
  assert.ok(html.includes('because Alex shared a document'), 'footer reason rendered');

  // Preheader is present and hidden.
  assert.ok(/display:none[^>]*>Open it in Survey\./.test(html), 'hidden preheader');
});

test('a code and an inviter message stay readable in dark mode', async () => {
  const { emailCode, emailQuote } = await import('../supabase/functions/_shared/emailLayout.ts');
  // The dark set recolours by class: a tile that turns dark needs ink that
  // turns light, and light ink needs its tile to turn dark.
  assert.match(emailCode('84921066'), /class="em-tile em-ink"/);
  assert.match(emailQuote('Olive', 'Hi'), /^<div class="em-tile"/);
});

test('a mail names a project or a template as what it is, not as a document', async () => {
  const { sharedThing } = await import('../supabase/functions/send-email/policy.js');
  assert.deepEqual(sharedThing('the project "Harbor Tower"'), { word: 'project', name: 'Harbor Tower' });
  assert.deepEqual(sharedThing('the template &quot;Doors &quot;A&quot;&quot;'), { word: 'template', name: 'Doors &quot;A&quot;' });
  assert.deepEqual(sharedThing('Access plan.pdf'), { word: 'document', name: 'Access plan.pdf' });
});
