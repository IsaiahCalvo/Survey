// The plain words of an HTML email, for the text part that goes beside it.
// Spam filters mark down a mail that has only HTML, and some mail readers
// show only the text part. Works on the simple HTML our own templates write
// (emailLayout.ts and small hand-written bodies), not on any web page.

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', middot: '\u00b7',
};

// One pass, so an escaped entity in a person's own text (&amp;lt;) stays text.
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

export function emailPlainText(html) {
  const seenLinks = new Set();
  const text = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1>/gi, '')
    // The hidden inbox preview line repeats the mail; the text part skips it.
    .replace(/<(div|span)\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (whole, href, inner) => {
      const label = inner.replace(/<[^>]+>/g, '').trim();
      if (!/^https?:/i.test(href)) return label;
      if (label === href || label === href.replace(/^https?:\/\//i, '').replace(/\/$/, '')) {
        seenLinks.add(href);
        return href;
      }
      if (!label) return '';
      if (seenLinks.has(href)) return label;
      seenLinks.add(href);
      return `${label}: ${href}`;
    })
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|table|ul|ol|blockquote)>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/td>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text)
    .replace(/[\u200b-\u200d\u2060\ufeff\u034f\u00ad]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
