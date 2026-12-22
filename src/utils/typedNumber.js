/**
 * typedNumber.js — read a number the way people type it.
 *
 * Half the world writes 2,5 for two and a half, and a plan may say 1,000. A
 * browser number box drops the comma without a word, so 8,5 became 85
 * (KAL-975). Rules: with both marks in it the last one is the decimal mark
 * (1,000.5 and 1.000,5); a lone comma is a thousands mark only in front of
 * exactly three digits (1,000), else a decimal mark (2,5 and 0,125).
 */

const GROUPED = { ',': /^[1-9]\d{0,2}(?:,\d{3})+$/, '.': /^[1-9]\d{0,2}(?:\.\d{3})+$/ };

// "1,000.5" -> "1000.5"; null when the marks make no sense ("1,2,3").
function plainDigits(token) {
  const comma = token.lastIndexOf(',');
  const dot = token.lastIndexOf('.');
  if (comma < 0 && token.indexOf('.') === dot) return token;
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? ',' : '.';
    const cut = Math.max(comma, dot);
    const whole = token.slice(0, cut);
    if (whole.includes(decimal) || !GROUPED[decimal === ',' ? '.' : ','].test(whole)) return null;
    return `${whole.replace(/[.,]/g, '')}.${token.slice(cut + 1)}`;
  }
  const mark = comma >= 0 ? ',' : '.';
  if (GROUPED[mark].test(token)) return token.split(mark).join('');
  return mark === ',' && token.indexOf(',') === comma ? token.replace(',', '.') : null;
}

/** Every number in the text with a plain dot and no thousands marks: `8,5 ft` -> `8.5 ft`. */
export function plainNumberMarks(text) {
  return String(text ?? '')
    .replace(/(^|[^\d.,])([1-9]\d{0,2}(?:[\u00a0\u202f ]\d{3})+)(?![\d/])/g, (all, before, number) => before + number.replace(/\D/g, ''))
    .replace(/[.,]?\d+(?:[.,]\d+)*/g, (token) => plainDigits(token) ?? token);
}

/** The number typed, or null when the text is not one number. */
export function parseTypedNumber(text) {
  const plain = plainNumberMarks(String(text ?? '').trim().replace(/^[\u2212\u2013]/, '-'));
  return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}
