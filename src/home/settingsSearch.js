// Settings' search (KAL-1088, owner 2027-01-02: "if I type something like
// 'link,' I get 'connected services'"). It understands plain words: the other
// names people use, whole questions, families of words and small typos. It is
// a list and a few rules, so it answers at once, works with no internet and
// costs nothing. The list is settingsSections.js. Survey holds the one copy;
// Walkthru and Plot carry it byte for byte. It imports nothing.

// Words that say nothing by themselves.
const FILLER = new Set('a an the my me i im is it its to for of on in at and or do does did can could how what where when which who with from this that these your you we our us be am are was want need would like please get got make set setting settings find go show app thing things some someone something too so much way just there have has why every time thing damn stupid keep keeps being been about into onto as if but not no any all else more will would should must s t im ive cant dont doesnt isnt wont whats hows lets let see look put use using here where wheres his her their them they he she one ones really very please new wrong'.split(' '));

// Words that mean the same here. The first word stands for the rest.
const FAMILIES = [
  'connect link hook attach join integrate pair',
  'disconnect unlink detach unhook',
  'login signin signon logon',
  'logout signout logoff',
  'delete erase remove close destroy',
  'account acct acc',
  'stop disable mute silence block off',
  'photo picture image pic snapshot',
  'audio sound voice recording',
  'internet wifi signal network offline',
  'email mail mails emails',
  'company team organization organisation workspace business',
  'person people coworker member user employee teammate guy crew staff worker',
  'bill billing invoice payment pay',
  'plan subscription membership',
  'phone mobile cell iphone ipad tablet android',
  'computer laptop desktop pc mac',
  'dark night black dim',
  'circle oval round',
  'history activity audit',
  'space storage room',
  'preset palette favorite favourite',
  'bright light white',
  'save saved backup',
  'file document drawing pdf plan',
  'agent ai bot',
  'color colour',
  'meter metre',
  'password passcode pwd pw pass',
];
const FAMILY = new Map(FAMILIES.flatMap((line) => { const words = line.split(' '); return words.map((word) => [word, words[0]]); }));

/** Small letters, no accents, no marks: "Two-step" and "two step" are one. */
export const plain = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9@]+/g, ' ').trim();

// One form for "photos" and "photo", "syncing" and "sync".
function stem(word) {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3).replace(/(.)\1$/, '$1');
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}
const family = (word) => FAMILY.get(word) || FAMILY.get(stem(word)) || '';
const sameFamily = (a, b) => Boolean(family(a)) && family(a) === family(b);

/** Slips between two words (a swap of neighbours is one), or `most` + 1 once it is past that. */
export function slips(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    if (Math.min(...next) > most) return most + 1;
    before = row;
    row = next;
  }
  return row[b.length];
}
const allowed = (word) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** How well one typed word fits one word of a name: 1 the same, 0 not at all. */
function fit(typed, word, typos) {
  if (typed === word) return 1;
  if (stem(typed) === stem(word)) return 0.95;
  // "pass" is the start of "password". One or two letters must start a short word.
  if (word.startsWith(typed) && (typed.length > 2 || word.length - typed.length < 4)) return 0.8;
  if (sameFamily(typed, word)) return 0.6;
  if (typos && allowed(typed) && word.length > 3 && typed[0] === word[0] && slips(typed, word, allowed(typed)) <= allowed(typed)) return 0.7;
  return 0;
}

/** How well the words typed fit one name, 0 to 1: how much of what was typed it has, and how much of it was typed. A word few settings have counts for more. */
function fitName(typed, name, typos, weigh) {
  if (!typed.length || !name.length) return 0;
  let asked = 0;
  let hit = 0;
  let all = 0;
  const used = new Set();
  for (const word of typed) {
    let best = 0;
    let at = -1;
    name.forEach((one, i) => { const score = used.has(i) ? 0 : fit(word, one, typos.has(word)); if (score > best) { best = score; at = i; } });
    if (at >= 0) used.add(at);
    hit += best;
    asked += best * weigh(word);
    all += weigh(word);
  }
  const typedShare = asked / all;
  const nameShare = Math.min(1, hit / name.length);
  return typedShare * 0.75 + nameShare * 0.25;
}

// "Stop", "off" and the like say which way, not what: they count for little
// beside another word.
const WAY = new Set('stop off turn disable enable change changing turned switch add remove edit update help'.split(' '));

const words = (text) => plain(text).split(' ').filter(Boolean);
const telling = (list) => { const left = list.filter((word) => !FILLER.has(word)); return left.length ? left : list; };

// The names are cut into words once for each list.
const READY = new WeakMap();
function ready(entries) {
  let list = READY.get(entries);
  if (!list) {
    list = entries.map((entry, at) => ({
      entry, at,
      name: plain(entry.label),
      names: [entry.label, ...(entry.words || [])].map((text, i) => ({ text, whole: plain(text), joined: plain(text).replace(/ /g, ''), words: telling(words(text)), own: i === 0 })),
    }));
    READY.set(entries, list);
  }
  return list;
}

// The place of an entry for the words typed: { score, by }, `by` being the
// other name that found it ('' when its own did).
function place({ entry, names }, whole, typed, typos, weigh) {
  let best = { score: 0, by: '' };
  const joined = whole.replace(/ /g, '');
  const take = (score, name) => { if (score > best.score) best = { score, by: name.own ? '' : name.text }; };
  for (const name of names) {
    if (name.whole === whole) take(name.own ? 100 : 98, name);
    else if (name.joined === joined) take(96, name); // "darkmode", "tool chest"
    else if (name.own && name.whole.startsWith(whole)) take(90, name);
    else if (whole.length > 1) {
      const share = fitName(typed, name.words, typos, weigh);
      if (share >= 0.5) take((name.own ? 84 : 78) * share, name);
    }
  }
  // A whole sentence seldom fits one name, so its words also count together.
  if (typed.length > 1) {
    const every = names.flatMap((name) => name.words);
    let hit = 0;
    let all = 0;
    for (const word of typed) {
      hit += Math.max(0, ...every.map((one) => fit(word, one, typos.has(word)))) * weigh(word);
      all += weigh(word);
    }
    if (hit / all > 0.3) take((entry.kind === 'section' ? 38 : 44) + 40 * (hit / all), { own: true });
  }
  // A section stands over its own rows when both fit as well; what is not in Settings comes last.
  return { ...best, score: best.score + (entry.kind === 'section' ? 1 : 0) };
}

const MOST = 8;
const MOST_ELSEWHERE = 3;

/**
 * What fits `text`, best first: { results, elsewhere, away, typos }, each an entry
 * with `by` (the other name that found it). At most 8, and 3 from outside
 * Settings. A word is read as a typo only when no setting has it.
 */
export function searchSettings(text, entries) {
  const whole = plain(text);
  if (!whole) return { results: [], elsewhere: [], away: false, typos: false };
  const typed = telling(words(whole));
  const list = ready(entries);
  // A word few settings have says more than a common one. A word none has is
  // read as a typo, and says little.
  const weight = new Map();
  const lost = new Set();
  for (const word of typed) {
    const many = list.filter(({ names }) => names.some((name) => name.words.some((one) => fit(word, one, false)))).length;
    if (!many) lost.add(word);
    weight.set(word, (WAY.has(word) || WAY.has(stem(word)) ? 0.3 : 1) * (many ? 1 / Math.sqrt(1 + many) : 0.35));
  }
  const found = list
    .map((one) => ({ one, ...place(one, whole, typed, lost, (word) => (typed.length > 1 ? weight.get(word) : 1)) }))
    .filter(({ score }) => score >= 42)
    .sort((a, b) => b.score - a.score || a.one.at - b.one.at);
  // Far behind the best of its kind is noise, unless it has the very name.
  const inSettings = ({ one }) => one.entry.kind !== 'elsewhere';
  const top = found.find(inSettings)?.score || 0;
  const topOutside = found.find((each) => !inSettings(each))?.score || 0;
  const inside = found.filter((each) => inSettings(each) && (each.score >= top * 0.72 || each.score >= 84));
  // Something outside Settings shows beside real results only when it fits as well.
  const outside = found.filter((each) => !inSettings(each) && each.score >= topOutside * 0.72 && each.score >= top * 0.9);
  const give = ({ one, by }) => ({ ...one.entry, by });
  return {
    results: inside.slice(0, MOST).map(give),
    elsewhere: outside.slice(0, MOST_ELSEWHERE).map(give),
    /** What was asked for is outside Settings: say that first. */
    away: outside.length > 0 && topOutside > top * 1.08,
    typos: lost.size > 0,
  };
}

/** Up to three names near `text`, for when nothing fits. */
export function nearSettings(text, entries) {
  const typed = words(text).filter((word) => word.length > 2);
  const near = (a, b) => { const many = slips(a, b, 3); return many > 3 ? 0 : 1 - many / Math.max(a.length, b.length); };
  return ready(entries)
    .map((one) => ({ one, score: Math.max(0, ...one.names.flatMap((name) => name.words.map((word) => Math.max(0, ...typed.map((t) => near(t, word)))))) }))
    .filter(({ one, score }) => one.entry.kind !== 'elsewhere' && score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ one }) => one.entry);
}

/** The label in pieces, [text, matched], for the words typed. */
export function markMatches(label, text) {
  const typed = words(text);
  return label.split(/(\s+|-)/).filter(Boolean).flatMap((piece) => {
    const bare = plain(piece);
    const hit = bare && typed.map((word) => (word.length > 1 || typed.length === 1) && bare.startsWith(word) ? word.length : 0).sort((a, b) => b - a)[0];
    if (!hit) return [[piece, false]];
    return hit >= piece.length ? [[piece, true]] : [[piece.slice(0, hit), true], [piece.slice(hit), false]];
  });
}
