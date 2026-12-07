// Sketch: deterministic tag extractor (watch 4 a + h). Not product code.
// Input: STT hyp + drawing/trade dictionary. Output: canonical tag names.

export function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function levenshtein(a, b) {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) m[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      m[i][j] = Math.min(
        m[i - 1][j] + 1,
        m[i][j - 1] + 1,
        m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return m[a.length][b.length];
}

export function maxDist(canon) {
  const n = alnum(canon).length;
  if (n <= 4) return 0;
  if (n <= 6) return 1;
  return 2;
}

export const TAG_RES = [
  /\bCAM[- ]?\d+[- ]?\d+\b/gi,
  /\bC[A-Z]M[- ]?\d+[- ]?\d+\b/gi,
  /\bD[- ]?\d{2,4}\b/gi,
  /\bDoor\s+\d+\.\d+\b/gi,
  /\b\d{3}H?[- ]?R[- ]?\d{3,5}\b/gi,
  /\bVAV[- ]?\d+\b/gi,
  /\b(?:pol)?cat\s*[-]?\s*6\s*[-]?\s*a\b/gi,
  /\bidf\b/gi,
  /\bmul+[io][oe]?n?\b/gi,
];

function snapToDict(token, dict) {
  const key = alnum(token);
  if (!key) return null;
  const hits = dict
    .map((name) => ({ name, d: levenshtein(key, alnum(name)) }))
    .filter((x) => x.d <= maxDist(x.name))
    .sort((a, b) => a.d - b.d || b.name.length - a.name.length);
  if (!hits.length) return null;
  if (hits[0].d === 0) return hits[0].name;
  if (hits.length === 1 || hits[0].d < hits[1].d) return hits[0].name;
  return null;
}

function regexHits(text) {
  const out = [];
  for (const re of TAG_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) out.push(m[0]);
  }
  return out;
}

/**
 * @param {string} hyp
 * @param {string[]} dict drawing names + trade words
 * @returns {{ tags: string[], sources: { raw: string, canon: string }[] }}
 */
export function extractTags(hyp, dict) {
  const text = String(hyp || '');
  const fromRegex = regexHits(text);
  const tokens = text.split(/[^\p{L}\p{N}.-]+/u).filter(Boolean);
  const canon = new Set();
  const sources = [];
  for (const hit of [...fromRegex, ...tokens]) {
    const name = snapToDict(hit, dict);
    if (name) {
      canon.add(name);
      sources.push({ raw: hit, canon: name });
    }
  }
  for (const name of dict) {
    const key = alnum(name);
    if (key.length >= 4 && alnum(text).includes(key)) canon.add(name);
  }
  return { tags: [...canon], sources };
}
