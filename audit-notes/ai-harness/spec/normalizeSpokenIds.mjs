// Sketch: Walkthru STT post-pass for #889. Not product code.
// "CAM two dash fourteen" → CAM-2-14. Never snaps CDM-2-40 → CAM-2-14.
import { extractTags } from './extractTags.mjs';

const SMALL = {
  zero: 0, oh: 0, nought: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function takeBelowThousand(tokens, start) {
  let i = start;
  let n = 0;
  const small = (w) => (Object.hasOwn(SMALL, w) ? SMALL[w] : null);
  const tens = (w) => (Object.hasOwn(TENS, w) ? TENS[w] : null);
  const a = small(tokens[i]);
  if (a != null && a <= 9 && tokens[i + 1] === 'hundred') {
    n = a * 100;
    i += 2;
    if (tokens[i] === 'and') i += 1;
  }
  const t = tens(tokens[i]);
  if (t != null) {
    n += t;
    i += 1;
    const ones = small(tokens[i]);
    if (ones != null && ones <= 9) {
      n += ones;
      i += 1;
    }
  } else {
    const rest = small(tokens[i]);
    if (rest != null && (i === start || n % 100 === 0)) {
      n += rest;
      i += 1;
    }
  }
  return i > start ? { value: n, count: i - start } : null;
}

function parseNumberTokens(tokens) {
  const first = takeBelowThousand(tokens, 0);
  if (!first) return null;
  let i = first.count;
  if (tokens[i] === 'thousand') {
    i += 1;
    if (tokens[i] === 'and') i += 1;
    const rest = takeBelowThousand(tokens, i);
    return { value: first.value * 1000 + (rest ? rest.value : 0), count: rest ? i + rest.count : i };
  }
  return first;
}

function replaceNumberWords(text) {
  const tokens = String(text || '').split(/(\s+)/);
  const out = [];
  for (let i = 0; i < tokens.length; ) {
    if (/^\s+$/.test(tokens[i])) { out.push(tokens[i]); i += 1; continue; }
    const words = [];
    let j = i;
    while (j < tokens.length) {
      if (/^\s+$/.test(tokens[j])) { j += 1; continue; }
      words.push({ i: j, w: tokens[j].toLowerCase().replace(/[.,;:]+$/g, '') });
      const parsed = parseNumberTokens(words.map((x) => x.w));
      if (!parsed || parsed.count < words.length) {
        if (parsed && parsed.count > 0) words.length = parsed.count;
        break;
      }
      j = words[words.length - 1].i + 1;
    }
    const parsed = parseNumberTokens(words.map((x) => x.w));
    if (parsed && parsed.count > 0) {
      const last = words[parsed.count - 1];
      out.push(String(parsed.value));
      i = last.i + 1;
      continue;
    }
    out.push(tokens[i]);
    i += 1;
  }
  return out.join('');
}

function tidy(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

/**
 * Rewrite spoken IDs, then snap unique hits to `dict`.
 * @param {string} hyp
 * @param {string[]} [dict]
 */
export function normalizeSpokenIds(hyp, dict = []) {
  let s = ` ${hyp} `;
  s = s.replace(/\bdash\b/gi, '-');
  s = s.replace(/(?<![\w-])(cam|cm|c\s*m)(?![\w-])/gi, ' CAM ');
  s = s.replace(/\bthe\s+av\b/gi, ' VAV ');
  s = s.replace(/(?<![\w-])av(?![\w-])/gi, ' VAV ');
  s = s.replace(/\bcat\s*[-]?\s*6\s*[-]?\s*a\b/gi, ' Cat6A ');
  s = s.replace(/\bcat\s+six\s+a\b/gi, ' Cat6A ');
  s = replaceNumberWords(s);
  s = s.replace(/\bCAM\s*-+\s*/gi, 'CAM-');
  s = s.replace(/\bCAM\s+(\d+)\s*-\s*(\d+)\b/gi, 'CAM-$1-$2');
  s = s.replace(/\bCAM\s+(\d+)\s+(\d+)\b/gi, 'CAM-$1-$2');
  s = s.replace(/\bCAM-(\d+)\s+(\d+)\b/gi, 'CAM-$1-$2');
  s = s.replace(/\bVAV\s+(\d+)\b/gi, 'VAV-$1');
  s = s.replace(/\bD\s+(\d{2,4})\b/gi, 'D-$1');
  s = s.replace(/\b(\d{3})\s*H\s*R\s*(\d{3,5})\b/gi, '310H-R$2');
  s = s.replace(/\b(\d{3})HR(\d{3,5})\b/gi, '310H-R$2');
  s = tidy(s);

  if (dict.length) {
    const { sources } = extractTags(s, dict);
    for (const { raw, canon } of sources) {
      if (raw && canon && raw !== canon) {
        s = s.replace(new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), canon);
      }
    }
    // Unique digit tail: "117" → D-117 when that tail is unique in dict.
    s = s.replace(/(^|[^\w-])(\d{3,5})(?![\w-])/g, (m, pre, num) => {
      const hits = dict.filter((name) => new RegExp(`${num}$`).test(name.replace(/\D+$/, '')) || name.endsWith(num));
      if (hits.length === 1 && !/^\d+$/.test(hits[0])) return `${pre}${hits[0]}`;
      return m;
    });
  }
  return tidy(s);
}
