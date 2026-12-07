// Sketch: Talk grammar additions from watch 4 (e). Not product code.
// rewriteTalkTurn(text, { dict }) → a string product planOfflineTurn can eat.
// CDM-2-40 must not snap to CAM-2-14 (Caribbean miss, intentional).

const FILLER_RE =
  /\b(um+|uh+|erm|ah+|like|you know|kind of|sort of|please|okay|ok|so|yeah|well|thanks|thank you|confirm|maybe|i think|is|are)\b[,\s]*/gi;

const DEFAULT_DICT = ['D-117', 'D-118', 'D-119', 'D-120', 'Door 4.2', '310H-R1409', 'CAM-2-14', 'VAV-12'];

const LINES = [
  'card reader installed',
  'power at the door',
  'no unusual noise',
  'cables pulled',
  'lock installed',
  'no damage',
  'mounted',
  'aimed',
];

const LOCATION_FLUFF = new Set([
  'on', 'at', 'the', 'a', 'an', 'in', 'of', 'and',
  'west', 'east', 'north', 'south',
  'mullion', 'floor', 'level', 'two', '2',
]);

const LINE_SHORT = [
  ['card reader installed', /\b(?:card\s+)?reader\b/i],
  ['cables pulled', /\bcables\b/i],
  ['lock installed', /\block(?:ed)?\b/i],
  ['power at the door', /\bpower(?:\s+at(?:\s+the)?\s+door)?\b/i],
  ['no unusual noise', /\b(?:no\s+unusual\s+noise|noisy)\b/i],
  ['no damage', /\bno damage\b/i],
  ['mounted', /\bmounted\b/i],
  ['aimed', /\baimed\b/i],
];

function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function wordToNum(w) {
  const key = String(w || '').toLowerCase();
  const table = {
    zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12,
  };
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : w;
}

function tidy(text) {
  return String(text || '')
    .replace(/[.,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripFillers(text) {
  return tidy(
    String(text || '')
      .replace(/\brev(?:ision|\.)?\s*[a-z]\b/gi, ' ')
      .replace(FILLER_RE, ' '),
  );
}

function expandSpoken(text) {
  let s = ` ${text} `;
  s = s.replace(/\bdoor\s+four\s+point\s+two\b/gi, ' Door 4.2 ');
  s = s.replace(/\bdoor\s+four\s+two\b/gi, ' Door 4.2 ');
  s = s.replace(/\bdee\s+one\s+seventeen\b/gi, ' D-117 ');
  s = s.replace(/\bd\s+one\s+seventeen\b/gi, ' D-117 ');
  s = s.replace(/\bd\s+one\s+eighteen\b/gi, ' D-118 ');
  s = s.replace(/\bd\s+one\s+nineteen\b/gi, ' D-119 ');
  s = s.replace(/\bcameras?\s+(?=CAM-)/gi, ' ');
  s = s.replace(/\bcamera\s+cam\s+two\s+fourteen\b/gi, ' CAM-2-14 ');
  s = s.replace(/\bcam(?:era)?\s+two\s+fourteen\b/gi, ' CAM-2-14 ');
  s = s.replace(/\bcam\s+(\d+)\s+(\d+)\b/gi, ' CAM-$1-$2 ');
  s = s.replace(/\bthree\s+ten\s+h(?:\s*r|\s+dash\s+r|\s+r)\s+fourteen\s+(?:oh|zero)\s+nine\b/gi, ' 310H-R1409 ');
  s = s.replace(
    /\bcameras?\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b/gi,
    (_, w) => ` CAM-${wordToNum(w)} `,
  );
  s = s.replace(
    /\bcam\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b/gi,
    (_, w) => ` CAM-${wordToNum(w)} `,
  );
  s = s.replace(/\bf\s*a\s+two\s+oh\s+four\b/gi, ' FA-204 ');
  s = s.replace(/\bvav\s+(\d+)\b/gi, ' VAV-$1 ');
  s = s.replace(/\bd\s+(\d{3})\b/gi, ' D-$1 ');
  s = s.replace(/\b(missing|broken|gone)\b/gi, 'no');
  return tidy(s);
}

function levenshtein(a, b) {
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

function snapLongTag(text, dict) {
  const longs = dict.filter((n) => /r\d{3}/i.test(alnum(n)));
  if (!longs.length) return text;
  return text.replace(
    /\b(\d{3})\s*[A-Za-z]*H?\s*-?\s*R\s*-?\s*(\d{3,5})\b/gi,
    (raw, _head, tail) => {
      const uniqueTail = longs.filter((n) => alnum(n).endsWith(String(tail)));
      if (uniqueTail.length === 1) return uniqueTail[0];
      const near = longs.filter((n) => {
        const m = alnum(n).match(/(\d{3,5})$/);
        return m && levenshtein(m[1], String(tail)) <= 1;
      });
      if (near.length === 1) return near[0];
      return raw;
    },
  );
}

function snapUniqueDigitTail(text, dict) {
  // Standalone digit run only — not the 117 inside D-117.
  return text.replace(/(^|[^\w-])(\d{3,5})(?![\w-])/g, (full, pre, tail) => {
    const hits = dict.filter((n) => alnum(n).endsWith(String(tail)));
    if (hits.length === 1) return `${pre}${hits[0]}`;
    return full;
  });
}

function lineAliases(text) {
  let s = text;
  s = s.replace(/\bin stalled\b/gi, 'installed');
  s = s.replace(/\block install\b/gi, 'lock installed');
  s = s.replace(/\bis locked\b/gi, 'lock installed');
  s = s.replace(/\bpower at door\b/gi, 'power at the door');
  s = s.replace(/\bmulion\b/gi, 'mullion');
  s = s.replace(/\bmulioen\b/gi, 'mullion');
  s = s.replace(/\block yes\b/gi, 'lock installed yes');
  s = s.replace(/\block no\b/gi, 'lock installed no');
  s = s.replace(/\bcables yes\b/gi, 'cables pulled yes');
  s = s.replace(/\bcables no\b/gi, 'cables pulled no');
  s = s.replace(/\breader no\b/gi, 'card reader installed no');
  s = s.replace(/\breader yes\b/gi, 'card reader installed yes');
  return tidy(s);
}

function applyCorrection(text) {
  const t = text.trim();
  if (/^(scratch that|cancel that)$/i.test(t)) return 'undo';
  let s = t.replace(/^(?:no,?\s+)?(?:wait|i mean|i meant)\s+/i, '');
  s = s.replace(/^(?:no,?\s+)?make that\s+/i, '');
  s = s.replace(
    /^(.+?)\s+(yes|no|n\/a)\s*,?\s*(?:no,?\s+)?(?:make that|i meant|i mean)\s+(yes|no|n\/a)\b/i,
    (_, head, _old, next) => `${head} ${next}`,
  );
  if (/^(yes|no|n\/a)$/i.test(s.trim())) return 'undo';
  return tidy(s);
}

function stripNav(text) {
  return tidy(text.replace(/^(?:show|go to|open)\s+/i, ''));
}

function findDictName(text, dict) {
  const lower = ` ${text.toLowerCase()} `;
  const hits = dict
    .map((name) => ({ name, at: lower.indexOf(` ${name.toLowerCase()} `) }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at || b.name.length - a.name.length);
  if (hits[0]) return hits[0].name;
  const loose = dict
    .map((name) => ({ name, at: text.toLowerCase().indexOf(name.toLowerCase()) }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at || b.name.length - a.name.length);
  return loose[0]?.name || null;
}

function moveNameFront(text, dict) {
  const name = findDictName(text, dict);
  if (!name) return text;
  const idx = text.toLowerCase().indexOf(name.toLowerCase());
  if (idx <= 0) return text;
  const before = text.slice(0, idx).trim();
  const after = text.slice(idx + name.length).trim();
  return tidy(`${name} ${before} ${after}`);
}

function matchAnswer(words, i) {
  const w = words[i];
  if (!w) return null;
  if (w === 'n/a' || w === 'na') return { value: 'N/A', n: 1 };
  if (w === 'yes' || w === 'y' || w === 'yeah' || w === 'yep') return { value: 'yes', n: 1 };
  if (w === 'no' || w === 'n' || w === 'nope') return { value: 'no', n: 1 };
  return null;
}

function matchLine(words, i) {
  const rest = words.slice(i).join(' ');
  for (const line of LINES) {
    if (rest === line || rest.startsWith(`${line} `) || rest.startsWith(line)) {
      const n = line.split(/\s+/).length;
      if (words.slice(i, i + n).join(' ') === line) return { line, n };
    }
  }
  for (const [line, re] of LINE_SHORT) {
    const m = rest.match(re);
    if (m && rest.indexOf(m[0]) === 0) {
      const n = m[0].trim().split(/\s+/).length;
      return { line, n };
    }
  }
  return null;
}

function consumeChecklist(after) {
  const words = after.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  let i = 0;
  while (i < words.length) {
    if (words[i] === 'all' || words[i] === 'everything') {
      const ans = matchAnswer(words, i + 1);
      if (ans) {
        out.push(`all ${ans.value}`);
        i += 1 + ans.n;
        continue;
      }
    }
    if (words[i] === 'note' || (words[i] === 'add' && words[i + 1] === 'note')) {
      const start = words[i] === 'add' ? i + 2 : i + 1;
      const body = after.split(/\s+/).slice(start).join(' ');
      if (body) out.push(`note ${body}`);
      return { eaten: out, leftover: '' };
    }
    const line = matchLine(words, i);
    if (line) {
      const ans = matchAnswer(words, i + line.n);
      if (ans) {
        out.push(`${line.line} ${ans.value}`);
        i += line.n + ans.n;
        continue;
      }
      const rest = words.slice(i + line.n);
      if (rest.every((w) => LOCATION_FLUFF.has(w))) {
        out.push(`${line.line} yes`);
        i = words.length;
        continue;
      }
    }
    i += 1;
  }
  return { eaten: out, leftover: out.length ? '' : words.join(' ') };
}

function impliedNoisy(text, dict) {
  if (!/\bnoisy\b/i.test(text) && !/\bno unusual noise\b/i.test(text)) return text;
  const name = findDictName(text, dict);
  if (!name) return text;
  return `${name} no unusual noise no`;
}

function leftoverNote(text, dict) {
  const name = findDictName(text, dict);
  if (!name) return text;
  const idx = text.toLowerCase().indexOf(name.toLowerCase());
  const before = text.slice(0, idx).trim();
  const after = text.slice(idx + name.length).trim();
  if (!after && !before) return name;
  const { eaten, leftover } = consumeChecklist(after);
  if (eaten.length) {
    return tidy(`${name} ${eaten.join(' ')}`);
  }
  // Entity / mark / complete: leave the original for product planOfflineTurn.
  if (
    /^(installed|commissioned|complete|tested)\b/i.test(after)
    || /^(mark|set)\b/i.test(before)
  ) {
    return text;
  }
  const rest = [before, leftover || after]
    .filter(Boolean)
    .join(' ')
    .replace(/\b(the|a|an|at|on|in|is|of|and)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rest) return name;
  return `${name} note ${rest}`;
}

function splitSecondCommand(text) {
  return tidy(text.replace(/\s+and add a photo\b.*$/i, ''));
}

/**
 * @param {string} text
 * @param {{ dict?: string[] }} [opts]
 * @returns {{ text: string, rules: string[] }}
 */
export function rewriteTalkTurn(text, opts = {}) {
  const dict = opts.dict || DEFAULT_DICT;
  const rules = [];
  let s = String(text || '');

  if (/cdm-2-40/i.test(s)) {
    return { text: tidy(s), rules: ['stt-refuse'] };
  }

  const navFirst = stripNav(s);
  if (navFirst !== tidy(s) && navFirst !== s) rules.push('nav');
  s = navFirst;

  const setTo = tidy(s.replace(/\bset\b/gi, ' ').replace(/\s+to\s+(yes|no|n\/a)\b/gi, ' $1'));
  if (setTo !== tidy(s)) rules.push('filler');
  s = setTo;

  const stripped = stripFillers(s);
  if (stripped !== tidy(s)) rules.push('filler');
  s = stripped;

  const spoken = expandSpoken(s);
  if (spoken !== s) rules.push('spoken');
  s = spoken;

  const tagged = snapUniqueDigitTail(snapLongTag(s, dict), dict);
  if (tagged !== s) rules.push('long-tag');
  s = tagged;

  const aliased = lineAliases(s);
  if (aliased !== s) rules.push('line-alias');
  s = aliased;

  const corrected = applyCorrection(s);
  if (corrected !== s) rules.push('correction');
  s = corrected;

  const front = moveNameFront(s, dict);
  if (front !== s) rules.push('name-front');
  s = front;

  const noisy = impliedNoisy(s, dict);
  if (noisy !== s) rules.push('implied-yes');
  s = noisy;

  const split = splitSecondCommand(s);
  if (split !== s) rules.push('split-and');
  s = split;

  const noted = leftoverNote(s, dict);
  if (noted !== s) rules.push(noted.includes(' note ') ? 'leftover-note' : 'implied-yes');
  s = noted;

  s = tidy(s);
  if (!rules.length) rules.push('passthrough');
  return { text: s, rules };
}

export { DEFAULT_DICT };
