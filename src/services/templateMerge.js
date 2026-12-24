// Two people (or one person on two devices) can edit one template at the same
// time. A save used to write its whole copy of the template, so the last one
// wiped out the other's work (KAL-971). A save now says what it started from
// (`base`), and only what changed since then goes onto the copy the database
// holds now (`theirs`).
//
// Plain rules, no guessing:
//  - only one side changed a thing: that change is kept;
//  - both changed the very same field: the later save wins, as before;
//  - modules, categories, checklist lines, entities and tag shapes are matched
//    by id, so two new lines both stay;
//  - a thing one side deleted and the other side changed is kept: deleting it
//    again is one tap, typing it again is not.

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The same text for the same value, whatever the key order; undefined = missing. */
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
const same = (a, b) => a === b || (a === undefined) === (b === undefined) && stableJson(a) === stableJson(b);

const idsOf = (list) => {
  const ids = new Set();
  for (const item of list) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || ids.has(item.id)) return null;
    ids.add(item.id);
  }
  return ids;
};

// The order: the side that moved things decides it, and what only the other
// side has goes in after the item it followed there.
function orderIds(baseIds, mineIds, theirIds, keep) {
  const common = (list) => list.filter((id) => baseIds.includes(id) && mineIds.includes(id) && theirIds.includes(id)).join('\n');
  const mineMoved = common(mineIds) !== common(baseIds);
  const [lead, other] = mineMoved ? [mineIds, theirIds] : [theirIds, mineIds];
  const out = lead.filter((id) => keep.has(id));
  other.forEach((id, index) => {
    if (!keep.has(id) || out.includes(id)) return;
    let at = 0;
    for (let i = index - 1; i >= 0; i -= 1) {
      const found = out.indexOf(other[i]);
      if (found >= 0) { at = found + 1; break; }
    }
    out.splice(at, 0, id);
  });
  return out;
}

function mergeLists(base, mine, theirs, raw) {
  const byId = (list) => new Map(list.map((item) => [item.id, item]));
  const [b, m, t] = [byId(base), byId(mine), byId(theirs)];
  const r = Array.isArray(raw) && idsOf(raw) ? byId(raw) : b;
  const merged = new Map();
  for (const id of new Set([...m.keys(), ...t.keys()])) {
    const [was, ours, now] = [b.get(id), m.get(id), t.get(id)];
    if (ours && now) merged.set(id, mergeValue(was, ours, now, r.get(id)));
    else if (!was) merged.set(id, ours || now); // added by one side
    else if (ours) { if (!same(ours, was)) merged.set(id, ours); } // they deleted it
    else if (!same(now, r.get(id) ?? was)) merged.set(id, now); // I deleted it
  }
  return orderIds([...b.keys()], [...m.keys()], [...t.keys()], merged).map((id) => merged.get(id));
}

function mergeValue(base, mine, theirs, raw = base) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (isObject(mine) && isObject(theirs)) {
    const was = isObject(base) ? base : {};
    const wasRaw = isObject(raw) ? raw : was;
    const out = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = mergeValue(was[key], mine[key], theirs[key], wasRaw[key]);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const was = Array.isArray(base) ? base : [];
    if (idsOf(was) && idsOf(mine) && idsOf(theirs)) return mergeLists(was, mine, theirs, raw);
  }
  return mine;
}

// Things that only make sense together: half of one Excel link and half of
// another would point nowhere.
const TOGETHER = [
  ['linkedExcelPath', 'parkedOwnerExcelPath', 'isOneDrive', 'oneDriveApiPath', 'oneDriveFileId',
    'isSharePoint', 'sharePointDriveId', 'graphDriveId', 'graphDriveType', 'excelWorkbookFrom'],
  ['exportKitId', 'ownExportKit'],
];
const pick = (from, keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

const modulesOf = (config) => (Array.isArray(config.modules) ? config.modules : Array.isArray(config.spaces) ? config.spaces : []);
const homeOfCategories = (modules) => {
  const home = new Map();
  for (const mod of modules) for (const cat of mod?.categories || []) if (cat?.id && !home.has(cat.id)) home.set(cat.id, mod.id);
  return home;
};

// A category one side moved to another module: put it in that module in all
// three copies first, so an edit the other side made to it moves along and it
// never ends up in both modules.
function followCategoryMoves(base, mine, theirs) {
  const lists = [base, mine, theirs].map((mods) => mods.map((mod) => (isObject(mod) ? { ...mod, categories: [...(mod.categories || [])] } : mod)));
  if (!lists.every(idsOf)) return [base, mine, theirs];
  const [inBase, inMine, inTheirs] = lists.map(homeOfCategories);
  for (const [catId, from] of inBase) {
    if (!inMine.has(catId) || !inTheirs.has(catId)) continue;
    const to = inMine.get(catId) !== from ? inMine.get(catId) : inTheirs.get(catId);
    if (to === from && inTheirs.get(catId) === from) continue;
    const target = lists[1].find((mod) => mod.id === to) || lists[2].find((mod) => mod.id === to);
    lists.forEach((mods, i) => {
      const now = [inBase, inMine, inTheirs][i].get(catId);
      if (now === to) return;
      const source = mods.find((mod) => mod.id === now);
      const cat = source.categories.find((c) => c?.id === catId);
      source.categories = source.categories.filter((c) => c !== cat);
      let dest = mods.find((mod) => mod.id === to);
      if (!dest) { dest = { ...target, categories: [] }; mods.push(dest); }
      dest.categories.push(cat);
    });
  }
  return lists;
}

const withoutStamp = ({ updatedAt: _stamp, ...rest }) => rest;
/** Same template, not counting the time of the last save. */
export const sameTemplateContent = (a, b) => same(withoutStamp(a || {}), withoutStamp(b || {}));

/**
 * What to store: `mine`'s changes since `base`, on top of `theirs`.
 * All are template configs in the app's shape. `raw` is the stored copy `base`
 * was read from, when the editor tidied it on the way in (so a tidied field is
 * not taken for somebody's change).
 */
export function mergeTemplateConfig({ base, mine, theirs, raw = base }) {
  if (!isObject(theirs)) return mine;
  if (!isObject(base) || same(theirs, base)) return mine;
  if (sameTemplateContent(mine, base)) return theirs;
  const strip = ({ modules: _m, spaces: _s, ...rest }) => rest;
  const out = mergeValue(strip(base), strip(mine), strip(theirs), strip(raw));
  for (const keys of TOGETHER) {
    const [was, ours, now] = [base, mine, theirs].map((c) => pick(c, keys));
    const from = same(ours, was) ? now : ours;
    for (const key of keys) {
      if (from[key] === undefined) delete out[key];
      else out[key] = from[key];
    }
  }
  const [bm, mm, tm] = followCategoryMoves(modulesOf(base), modulesOf(mine), modulesOf(theirs));
  const modules = mergeValue(bm, mm, tm, modulesOf(raw));
  if (mine.modules || theirs.modules) out.modules = modules;
  if (mine.spaces || theirs.spaces) out.spaces = modules;
  const stamps = [mine.updatedAt, theirs.updatedAt].filter(Boolean).sort();
  if (stamps.length) out.updatedAt = stamps.at(-1);
  return out;
}

/** A stored row's config in the app's shape (older rows leave some of it out). */
export function configOfRow(row) {
  const { ballInCourtEntities, sharedFrom: _sharedFrom, ...config } = isObject(row?.config) ? row.config : {};
  return {
    ...config,
    name: config.name || row?.name || 'Untitled Template',
    ...(config.entities || ballInCourtEntities ? { entities: config.entities ?? ballInCourtEntities } : {}),
  };
}

const MAX_TRIES = 5;
export const TEMPLATE_CHANGED_MESSAGE = 'Template changed since it was read';
export const TEMPLATE_REFUSED_MESSAGE = 'You can’t save changes to this template';
export const isTemplateChangedError = (err) => String(err?.message || '').includes(TEMPLATE_CHANGED_MESSAGE);

/**
 * Save one template row: read it, put my changes on it, and write only if
 * nobody wrote in between (else read again). `updates.config` is the whole
 * config as edited; `base` is the config the edit started from.
 */
export async function saveTemplateRow({ client, id, updates, base, raw = base }) {
  let lastSeen = null;
  for (let attempt = 1; ; attempt += 1) {
    const { data: row, error: readError } = await client
      .from('templates').select('id, name, config, updated_at').eq('id', id).single();
    if (readError) throw readError;
    // Nobody wrote since the last try, so the database refused this person
    // (the Free plan, or a role that may only look). Trying again can't help.
    if (lastSeen !== null && row.updated_at === lastSeen) throw new Error(TEMPLATE_REFUSED_MESSAGE);
    lastSeen = row.updated_at;
    const theirs = configOfRow(row);
    const config = mergeTemplateConfig({ base, mine: updates.config, theirs, raw });
    const { data, error } = await client
      .from('templates')
      .update({ ...updates, ...(updates.name ? { name: config.name || updates.name } : {}), config })
      .eq('id', id)
      .eq('updated_at', row.updated_at)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
    if (attempt >= MAX_TRIES) throw new Error(TEMPLATE_CHANGED_MESSAGE);
  }
}

/**
 * Saves of one row from one screen, one after another. A save that failed
 * (offline) is not forgotten: the next one, which starts from it, also sends
 * its changes.
 */
export function createTemplateRowSaver(save = saveTemplateRow) {
  const rows = new Map(); // id -> { last, failed: { base, mine } | null }
  return ({ client, id, updates, base }) => {
    const entry = rows.get(id) || { last: Promise.resolve(), failed: null };
    rows.set(id, entry);
    const run = async () => {
      const { failed } = entry;
      const from = failed && sameTemplateContent(base, failed.mine) ? failed.base : base;
      try {
        const row = await save({ client, id, updates, base: from });
        entry.failed = null;
        return row;
      } catch (err) {
        entry.failed = { base: from, mine: updates.config };
        throw err;
      }
    };
    const result = entry.last.then(run, run);
    entry.last = result.catch(() => undefined);
    return result;
  };
}
