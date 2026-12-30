// The Template rule (KAL-1005): which Survey Category a device from a walk or
// a job file gets, and which Template that Category comes from. Every way in
// uses it (Send, New / Import, the dialogs), and so does a Template that is
// assigned, or a Category that is added, after the devices are here.
//
// A Category is looked for in this order, over every Module of the Template:
//   1. the same library entry;
//   2. a link kept before for this Project;
//   3. the same name, whatever its case and with or without a plural s. The
//      device's own Category name first, then the name it had in Walkthru
//      (Plot passes that on as an alias).
// A device that finds none waits (walkthruHandoff.js isWaitingMarker).
//
// Pure, so the Node tests run it as it is.
import { WAITING_MODULE_ID, isWaitingMarker, keepsToItsOwn, sameCategoryName } from './walkthruHandoff.js';
import { categoryRenames, hasOtherCategory } from './categoryChange.js';
import { saysStep } from '../../supabase/functions/_shared/suite/stepWords.js';

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const lower = (value) => (clean(value) || '').toLowerCase();

const modulesOf = (template) => template?.modules || template?.spaces || template?.config?.modules || [];

/** Every named Category of the Template, with its Module. */
export function templateCategories(template) {
  return modulesOf(template).filter((mod) => mod?.id != null).flatMap((mod) => (mod.categories || mod.cats || [])
    .filter((category) => category?.id != null && clean(category.name))
    .map((category) => ({ category, moduleId: mod.id })));
}

// A Plot door type (KAL-1012) goes by its own name first: a Template with a
// Category for each door type gets each door in its own.
/** What a type is called on screen. A door type has the code its bubble shows on the plan: "A7 Card Reader Door, …". */
export const typeLabel = (type) => (clean(type?.doorType) ? [clean(type.doorCode), clean(type.doorType)].filter(Boolean).join(' ') : clean(type?.name) || '');

const namesOf = (type) => [type?.doorType, type?.name, ...(type?.aliases || [])].map(clean).filter(Boolean);

/** Every Category that fits one incoming type, by the first rule that finds any. */
function fitsFor(type, entries, kept) {
  const doorType = clean(type?.doorType);
  if (doorType) {
    const links = [kept?.[lower(doorType)] || []].flat();
    const at = (link) => entries.filter(({ category, moduleId }) => category.id === link.categoryId && (link.moduleId == null || moduleId === link.moduleId));
    const picked = links.flatMap(at);
    // Where the others of its door type are may only be the Category for all doors.
    if (picked.length) return { how: 'kept', fits: picked, broad: links.every((link) => link.seen || !at(link).length) };
    // The same code and name first; then the name alone, as another job may number it differently.
    for (const same of [
      (name) => lower(name) === lower(typeLabel(type)),
      (name) => lower(name) === lower(doorType) || lower(name.trim().replace(/^[a-z]+\d+\s+/i, '')) === lower(doorType),
    ]) {
      const own = entries.filter(({ category }) => same(category.name));
      if (own.length) return { how: 'name', fits: own };
    }
  }
  // From here on a door type goes by the name of all doors, not by its own.
  const broad = Boolean(doorType);
  const libraryId = clean(type?.library_entry_id ?? type?.libraryEntryId);
  const linked = libraryId ? entries.filter(({ category }) => clean(category.libraryEntryId) === libraryId) : [];
  if (linked.length) return { how: 'library', fits: linked, broad };
  const names = namesOf(type);
  for (const name of names) {
    for (const link of [kept?.[lower(name)] || []].flat()) {
      const fits = entries.filter(({ category, moduleId }) => category.id === link.categoryId
        && (link.moduleId == null || moduleId === link.moduleId));
      if (fits.length) return { how: 'kept', fits, broad };
    }
  }
  for (const name of names) {
    const same = entries.filter(({ category }) => lower(category.name) === lower(name));
    if (same.length) return { how: 'name', fits: same, broad };
    const plural = entries.filter(({ category }) => sameCategoryName(category.name, name));
    if (plural.length) return { how: 'name', fits: plural, broad };
  }
  return null;
}

/**
 * Each type's place in one Template. When two Modules both have a "Camera",
 * the one that fits the most devices gets them, so they stay together.
 * @param {Array<{id:string,name:string,library_entry_id?:string|null,aliases?:string[]}>} types
 * @param {object} template
 * @param {{kept?:Record<string,object|object[]>, counts?:Map<string,number>}} [options]
 *   kept: lowercased name -> its link {categoryId, moduleId}, or several, best first; counts: type id -> devices
 * @returns {{categoryFor:Record<string,{categoryId:string,moduleId:string,broad?:true}>, how:Record<string,string>, devices:number}}
 *   broad: a door type that only the Category for all doors fits
 */
export function matchTypes(types, template, { kept = null, counts = null } = {}) {
  const entries = templateCategories(template);
  const countOf = (type) => counts?.get(type.id) ?? 1;
  const found = (types || []).filter((type) => type?.id != null)
    .map((type) => ({ type, hit: fitsFor(type, entries, kept) })).filter(({ hit }) => hit);
  const perModule = new Map();
  for (const { type, hit } of found) {
    for (const moduleId of new Set(hit.fits.map((fit) => fit.moduleId))) {
      perModule.set(moduleId, (perModule.get(moduleId) || 0) + countOf(type));
    }
  }
  const categoryFor = {};
  const how = {};
  let devices = 0;
  for (const { type, hit } of found) {
    const best = hit.fits.reduce((a, b) => (perModule.get(b.moduleId) > perModule.get(a.moduleId) ? b : a));
    categoryFor[type.id] = { categoryId: best.category.id, moduleId: best.moduleId, ...(hit.broad ? { broad: true } : {}) };
    how[type.id] = hit.how;
    devices += countOf(type);
  }
  return { categoryFor, how, devices };
}

/** The incoming devices with a Category, by type id. */
export function deviceCounts(walk) {
  const counts = new Map();
  for (const floor of walk?.floors || []) {
    for (const node of floor?.nodes || []) {
      if (node?.node_type_id != null) counts.set(node.node_type_id, (counts.get(node.node_type_id) || 0) + 1);
    }
  }
  return counts;
}

/** The Template holding this Category (in this Module when one is named), or null. */
export function templateOfCategory(templates, categoryId, moduleId = null) {
  if (categoryId == null) return null;
  const has = (template, inModule) => templateCategories(template)
    .some((entry) => entry.category.id === categoryId && (!inModule || entry.moduleId === moduleId));
  return (moduleId != null && (templates || []).find((template) => has(template, true)))
    || (templates || []).find((template) => has(template, false)) || null;
}

/**
 * What the Project already says about these devices, read from its markers.
 * @param {Iterable<object>} markers  the Project's markers
 * @returns {{kept:Record<string,{categoryId:string,moduleId:string}>, sameJob:Map<string,number>, settled:Set<string>}}
 *   kept: a Category name of this job -> the Category most of its devices
 *   have (`seen` on a door type's: no person picked it); sameJob: Template id -> how many of this job's devices use it;
 *   settled: shared ids of the devices that already have a Category
 */
export function projectAnswers(walk, markers, templates) {
  const typeOf = new Map((walk?.nodeTypes || []).map((type) => [type.id, type]));
  const typeByDevice = new Map();
  for (const floor of walk?.floors || []) {
    for (const node of floor?.nodes || []) {
      const id = clean(node?.suite_device_id) || node?.id;
      if (id && typeOf.has(node.node_type_id)) typeByDevice.set(String(id), typeOf.get(node.node_type_id));
    }
  }
  const votes = new Map();
  const sameJob = new Map();
  const settled = new Set();
  const doors = new Set();
  const renames = categoryRenames(walk, markers);
  for (const marker of markers) {
    if (!marker || marker.deleted || marker.deletedAt || !marker.categoryId || isWaitingMarker(marker)) continue;
    const type = typeByDevice.get(marker.suiteId);
    if (type) {
      settled.add(marker.suiteId);
      const template = templateOfCategory(templates, marker.categoryId, marker.moduleId);
      if (template) sameJob.set(template.id, (sameJob.get(template.id) || 0) + 1);
    }
    // A door type speaks for itself only, never for every "Card reader". A device that
    // got another Category there still has the old one here, which says nothing of the new.
    const from = type && !hasOtherCategory(marker, type, renames) ? type : marker.suiteCategory;
    if (clean(from?.doorType)) doors.add(lower(from.doorType));
    for (const name of new Set((clean(from?.doorType) ? [from.doorType] : namesOf(from)).map(lower))) {
      const byCategory = votes.get(name) || new Map();
      const key = JSON.stringify([marker.categoryId, marker.moduleId ?? null]);
      byCategory.set(key, (byCategory.get(key) || 0) + 1);
      votes.set(name, byCategory);
    }
  }
  const kept = {};
  for (const [name, byCategory] of votes) {
    const [[key]] = [...byCategory].sort((a, b) => b[1] - a[1]);
    const [categoryId, moduleId] = JSON.parse(key);
    kept[name] = { categoryId, ...(moduleId != null ? { moduleId } : {}), ...(doors.has(name) ? { seen: true } : {}) };
  }
  return { kept, sameJob, settled };
}

/**
 * Which Template an incoming walk or job uses, and what waits.
 *   - the one this Project's devices from the same walk or job already use;
 *   - else one the Project already uses;
 *   - else the one that holds the most of the devices; a tie goes to the first.
 * A Template that holds none of them is never picked.
 * @param {object} input
 * @param {string[]} [input.projectTemplateIds]  Templates the Project's files use
 * @param {object} [input.kept]  links the person kept for this Project
 * @param {object} [input.olderLinks]  links kept for a Module before there was one list a Project
 * @returns {{template:object|null, categoryFor:object, how:object, waiting:Array<object>, devices:number, matched:number}}
 */
export function planArrival({ walk, templates = [], markers = [], projectTemplateIds = [], kept: savedLinks = {}, olderLinks = {} }) {
  const counts = deviceCounts(walk);
  const types = (walk?.nodeTypes || []).filter((type) => counts.has(type.id));
  const answers = projectAnswers(walk, markers, templates);
  // What the person picked for this Project comes before what the markers show.
  const kept = {};
  for (const links of [savedLinks, answers.kept, olderLinks]) {
    for (const [name, link] of Object.entries(links)) kept[name] = [...(kept[name] || []), ...[link].flat()];
  }
  const scored = (templates || []).map((template) => ({ template, ...matchTypes(types, template, { kept, counts }) }));
  const best = (list, score) => list.reduce((a, b) => (score(b) > (a ? score(a) : 0) ? b : a), null);
  const usedHere = new Set(projectTemplateIds);
  const pick = best(scored, ({ template }) => answers.sameJob.get(template.id) || 0)
    || best(scored.filter(({ template }) => usedHere.has(template.id)), ({ devices }) => devices)
    || best(scored, ({ devices }) => devices);
  const devices = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const categoryFor = pick?.categoryFor || {};
  // A device that already has a Category here needs no answer.
  const open = new Map();
  for (const floor of walk?.floors || []) {
    for (const node of floor?.nodes || []) {
      if (node?.node_type_id == null || categoryFor[node.node_type_id]) continue;
      const id = clean(node.suite_device_id) || node.id;
      if (id && answers.settled.has(String(id))) continue;
      open.set(node.node_type_id, (open.get(node.node_type_id) || 0) + 1);
    }
  }
  const waiting = types.filter((type) => open.has(type.id)).map((type) => ({ ...type, count: open.get(type.id) }));
  return {
    template: pick?.template || null,
    categoryFor,
    how: pick?.how || {},
    kept,
    waiting,
    devices,
    matched: devices - waiting.reduce((sum, type) => sum + type.count, 0),
  };
}

/** What a waiting marker waits for: its Category's name and other names. */
export function waitingTypeOf(marker) {
  const id = String(marker?.categoryId ?? '').replace(/^suite:/, '');
  const name = clean(marker?.suiteCategory?.name) || clean(/^name:(.+)$/s.exec(id)?.[1]);
  return {
    id,
    name: name || '',
    aliases: marker?.suiteCategory?.aliases || [],
    ...(clean(marker?.suiteCategory?.doorType) ? { doorType: clean(marker.suiteCategory.doorType), doorCode: clean(marker.suiteCategory.doorCode) } : {}),
    library_entry_id: clean(marker?.libraryEntryId) || clean(/^entry:(.+)$/s.exec(id)?.[1]),
  };
}

const waits = (marker) => Boolean(marker) && !marker.deleted && !marker.deletedAt && isWaitingMarker(marker);

const NO_NAME = 'No Category';

/** "Network drop" -> its waiting markers, biggest group first. */
export function waitingGroups(markers) {
  const groups = new Map();
  for (const [id, marker] of Object.entries(markers || {})) {
    if (!waits(marker)) continue;
    const name = typeLabel(waitingTypeOf(marker)) || NO_NAME;
    const group = groups.get(lower(name)) || { name, markers: [] };
    group.markers.push({ ...marker, id });
    groups.set(lower(name), group);
  }
  return [...groups.values()].sort((a, b) => b.markers.length - a.markers.length || a.name.localeCompare(b.name));
}

/** The answers a device waited with, under this Category's own steps where the words are the same. */
function answersFor(responses, category) {
  const items = (category?.checklist || category?.items || []).filter((item) => item && typeof item === 'object');
  const out = { ...responses };
  for (const [id, { label, ...answer }] of Object.entries(responses || {}).filter(([, one]) => clean(one?.label))) {
    const own = items.some((item) => String(item.id) === id) ? id
      : items.find((item) => saysStep(item, label))?.id;
    if (own == null) continue;
    delete out[id];
    out[own] = out[own]?.selection == null ? { ...out[own], ...answer } : out[own];
  }
  return out;
}

/**
 * The waiting markers this Template has a Category for, each with its new
 * Category and Module; everything else about them stays.
 * @returns {Record<string,object>}  only the markers that change, by key
 */
export function connectWaiting(markers, template, { kept = null } = {}) {
  const waiting = Object.entries(markers || {}).filter(([, marker]) => waits(marker));
  if (!waiting.length || !template) return {};
  const types = new Map();
  const typeKey = (marker) => { const type = waitingTypeOf(marker); return JSON.stringify([type.library_entry_id, type.name, type.aliases, type.id, type.doorType, type.doorCode]); };
  const counts = new Map();
  for (const [, marker] of waiting) {
    const key = typeKey(marker);
    types.set(key, { ...waitingTypeOf(marker), id: key });
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const { categoryFor } = matchTypes([...types.values()], template, { kept, counts });
  const entries = templateCategories(template);
  const byId = new Map(entries.map(({ category, moduleId }) => [`${moduleId} ${category.id}`, category]));
  // The very Category it had is back (its Template was restored): that one, whatever its name.
  const hadBefore = ({ suiteLeft }) => {
    const same = suiteLeft?.categoryId ? entries.filter(({ category }) => category.id === suiteLeft.categoryId) : [];
    const back = same.find(({ moduleId }) => moduleId === suiteLeft.moduleId) || same[0];
    return back ? { categoryId: back.category.id, moduleId: back.moduleId } : null;
  };
  const out = {};
  for (const [key, marker] of waiting) {
    const { broad, ...target } = hadBefore(marker) || categoryFor[typeKey(marker)] || {};
    if (!target.categoryId || (broad && keepsToItsOwn(marker))) continue;
    const { name, aliases } = waitingTypeOf(marker);
    const { suiteLeft: _left, ...rest } = marker;
    out[key] = {
      ...rest,
      ...target,
      ...(marker.suiteWalkBaseline ? { suiteWalkBaseline: { ...marker.suiteWalkBaseline, category: target.categoryId } } : {}),
      libraryEntryId: clean(byId.get(`${target.moduleId} ${target.categoryId}`)?.libraryEntryId) || marker.libraryEntryId || null,
      ...(marker.checklistResponses ? { checklistResponses: answersFor(marker.checklistResponses, byId.get(`${target.moduleId} ${target.categoryId}`)) } : {}),
      ...(name && !marker.suiteCategory ? { suiteCategory: { name, ...(aliases.length ? { aliases } : {}) } } : {}),
    };
  }
  return out;
}

/**
 * The markers whose Category moved to another Module of this Template, each in the Module it is in now. The page and
 * the panel show one Module at a time, so one left in the old Module is seen in none.
 * @returns {Record<string,object>}  only the markers that change, by key
 */
export function inMovedModule(markers, template) {
  const homes = new Map();
  for (const { category, moduleId } of templateCategories(template)) homes.set(category.id, [...(homes.get(category.id) || []), moduleId]);
  const out = {};
  for (const [key, marker] of Object.entries(markers || {})) {
    const at = marker && !marker.deleted && marker.moduleId != null ? homes.get(marker.categoryId) : null;
    if (at?.length !== 1 || at[0] === marker.moduleId) continue;
    out[key] = { ...marker, moduleId: at[0], ...(marker.spaceId === marker.moduleId ? { spaceId: at[0] } : {}) };
  }
  return out;
}

const PROJECT_LINKS_KEY = 'survey.suite.projectCategoryLinks.v1';

const readLinks = (storage) => {
  try {
    const all = JSON.parse(storage?.getItem(PROJECT_LINKS_KEY) || '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
};
const browserStorage = () => (typeof localStorage === 'undefined' ? null : localStorage);

/**
 * The person's picks for one arrival, under every name the Category came with:
 * a "Data outlets" of Plot that was "Network drop" in the walk is found by a
 * later direct walk too.
 */
export function linksToKeep(links, walk) {
  const typeOf = new Map((walk?.nodeTypes || []).map((type) => [type.id, type]));
  const link = (name, { categoryId, moduleId }) => ({ name, categoryId, moduleId });
  // Own names last: a later one in the list wins.
  return [
    ...(links || []).filter((pick) => !clean(typeOf.get(pick.nodeTypeId)?.doorType))
      .flatMap((pick) => (typeOf.get(pick.nodeTypeId)?.aliases || []).map((name) => link(name, pick))),
    ...(links || []).map((pick) => link(clean(typeOf.get(pick.nodeTypeId)?.doorType) || pick.nodeTypeName, pick)),
  ];
}

/** The links a person kept for this Project on this device: name -> Category. */
export function loadProjectLinks(projectId, storage = browserStorage()) {
  return projectId ? { ...(readLinks(storage)[projectId] || {}) } : {};
}

export function saveProjectLinks(projectId, links, storage = browserStorage()) {
  if (!projectId || !storage || !links?.length) return;
  const all = readLinks(storage);
  const own = { ...all[projectId] };
  for (const { name, categoryId, moduleId } of links) if (lower(name) && categoryId) own[lower(name)] = { categoryId, moduleId };
  try {
    storage.setItem(PROJECT_LINKS_KEY, JSON.stringify({ ...all, [projectId]: own }));
  } catch { /* a full store only means the person is asked again */ }
}

/**
 * The Module to open a Template on: its first one that has devices here, else
 * its first. A Template with no Module opens on the devices that wait.
 */
export function moduleToOpen(template, markers, options) {
  const all = { ...markers, ...connectWaiting(markers, template, options) };
  const used = new Set(Object.values(all).map((marker) => marker?.moduleId).filter(Boolean).map(String));
  const modules = template?.modules || template?.spaces || [];
  return (modules.find((mod) => used.has(String(mod?.id))) || modules[0])?.id
    || (Object.values(markers || {}).some(waits) ? WAITING_MODULE_ID : null);
}

/** "5 devices wait for a Category: Network drop", or '' when none wait. */
export function waitingWords(groups) {
  const total = groups.reduce((sum, group) => sum + group.markers.length, 0);
  if (!total) return '';
  const names = groups.map((group) => group.name).filter((name) => name !== NO_NAME);
  return `${total} ${total === 1 ? 'device waits' : 'devices wait'} for a Category${names.length ? `: ${names.join(', ')}` : ''}`;
}
