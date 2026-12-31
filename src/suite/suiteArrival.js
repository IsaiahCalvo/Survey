// One arrival for a walk or a job, whichever way it comes into a Project
// (KAL-1005): the Project's files and Templates are read first, the Template
// rule (templateRule.js) answers what it can, and the person is asked only
// about the rest. What happened is said in one line.
import { everyRow } from '../../supabase/functions/_shared/suite/everyRow.js';
import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import { WENT_ON_META } from '../../supabase/functions/_shared/suite/wentOnMeta.js';
import { planArrival, loadProjectLinks, templateOfCategory, typeLabel } from './templateRule.js';
import { extractWalkthruNoteText } from '../../supabase/functions/_shared/suite/walkthruNoteText.js';
import { ARRIVED_IN_META, FILED_AS_META, NO_PROJECT, PLAN_DRAWN_META, PLAN_FROM_META, PLOT_JOB_META, PLOT_WALK_PAGE_META, SENT_AT_META, SENT_TO_PLOT_META, WALK_DEVICES_META, WALK_PAGES_META, isWaitingMarker, unseenCategoryIds, withWaitingFor } from './walkthruHandoff.js';
import { askGoneCategories, knownCategoryIds, templateVersions } from './goneCategories.js';
import { JOB_MARKUPS_META } from './jobReturn.js';
import { SENT_PAGES_META } from '../utils/sentPages.js';
import { olderSend } from './olderSend.js';
import { pageSentAs } from './sourcePages.js';
import { markInWalk, pageTitle } from './jobSheets.js';
import { loadSavedJobCategoryLinks } from './categoryLinks.js';
import { checklistItems, sharedChecklist } from './typicalChecklists.js';
import { walkPageId } from './walkthruHandoffRun.js';

/**
 * The Project's current files with their markers, newest first, and the
 * Templates linked to them (templates row id -> a file that has it).
 * `earlierIds` on a file: the versions of it that came before.
 * With no Project, `loose` says whose files and which walk or job: only its own
 * drawings are read, so sending it again brings them up to date and does not
 * add a second set. They are looked for by its name first. A Plot job has a name
 * of its own, and a job can get a new one: a page still not found is looked for
 * by its title, and a file that holds its devices or marks says what the rest of
 * that set is called. A drawing the crew gave another name came in at the same
 * time as the rest, so the files nearest in time are read last.
 * @param {(documentId:string)=>Promise<object>} openDoc
 * @param {Array<object>} [templates]  a file can keep its own older version of these
 * @param {{userId:string, walk:object}} [loose]
 */
export async function readProjectFiles({ supabase, projectId, openDoc, templates = [], loose = null }) {
  const names = loose ? jobNames(loose.walk) : [];
  if (loose && !names.length) return { files: [], linkedTemplates: new Map() };
  const listed = (columns) => {
    const query = supabase.from('documents').select(columns);
    return loose ? query.is('project_id', null).eq('user_id', loose.userId) : query.eq('project_id', projectId);
  };
  const { data, error } = await everyRow(() => listed('id, name, file_path, content_sha256, created_at')
    .eq('archived', false).is('user_archived_at', null).is('superseded_by', null)
    .order('created_at', { ascending: false }));
  if (error) throw new Error(`Could not read ${loose ? 'your' : 'the Project’s'} files. Check your connection and try again.`);
  const linkedTemplates = new Map();
  const read = (rows) => readFiles({ supabase, rows, openDoc, templates, linkedTemplates });
  // What a walk names as the drawing it was made from can have a newer version here by now.
  const { data: before } = await everyRow(() => listed('id, superseded_by, file_path, created_at').not('superseded_by', 'is', null));
  const withEarlier = (files) => {
    const next = new Map((before || []).map((row) => [row.id, row.superseded_by]));
    const pathOf = new Map((before || []).map((row) => [row.id, row.file_path]));
    const byId = new Map(files.map((file) => [file.id, file]));
    for (const id of next.keys()) {
      const seen = new Set();
      let now = id;
      while (next.has(now) && !seen.has(now)) { seen.add(now); now = next.get(now); }
      if (byId.has(now)) (byId.get(now).earlierIds ||= []).push(id);
      if (byId.has(now)) (byId.get(now).earlierPaths ||= {})[id] = pathOf.get(id);
    }
    return files;
  };
  if (!loose) return { files: withEarlier(await read(data || [])), linkedTemplates };

  const isOurs = fromWalk(loose.walk);
  const rows = data || [];
  const opened = new Set();
  const ours = async (wanted) => {
    const some = rows.filter((row) => !opened.has(row.id) && wanted(row));
    some.forEach((row) => opened.add(row.id));
    return withEarlier(await read(some)).filter(isOurs);
  };
  // A drawing made here that went out and is on its way back, under whatever name.
  const made = new Set(floorsOf(loose.walk).map((floor) => String(floor?.startedAs || '').replace(/:[^:]*$/, '')).filter(Boolean));
  const isMade = (row) => made.size > 0 && (withEarlier([{ id: row.id }])[0].earlierIds || []).concat(row.id).some((id) => made.has(id));
  const found = await ours((row) => names.some((name) => isNamedFor(row.name, name)) || isMade(row));
  const titles = titlesNotIn(found, loose.walk);
  if (titles.length) {
    const ofPages = await ours((row) => titles.some((title) => endsWith(row.name, title)));
    const sets = [...new Set(ofPages.map((file) => setName(file.name, titles)).filter(Boolean))];
    found.push(...ofPages, ...(sets.length ? await ours((row) => sets.some((name) => row.name.startsWith(name))) : []));
  }
  const allHere = () => !titlesNotIn(found, loose.walk).length && (loose.walk.source !== 'Plot' || found.length >= floorsOf(loose.walk).length);
  if (!allHere()) {
    // When each file and each earlier version of it came in.
    const cameIn = new Map(rows.map((row) => [row.id, [Date.parse(row.created_at)]]));
    const next = new Map((before || []).map((row) => [row.id, row]));
    for (const row of before || []) {
      let now = row;
      for (let steps = 0; now && steps < 1000; steps += 1) { cameIn.get(now.superseded_by)?.push(Date.parse(row.created_at)); now = next.get(now.superseded_by); }
    }
    const ofTheSet = found.flatMap((file) => cameIn.get(file.id) || []);
    const apart = (row) => Math.min(...cameIn.get(row.id).flatMap((time) => ofTheSet.map((other) => Math.abs(time - other))).filter(Number.isFinite));
    const left = rows.filter((row) => !opened.has(row.id));
    // The first time a job comes in there is nothing to find, so that looks at the newest few only.
    const nearest = found.length ? left.map((row) => [row, apart(row)]).filter(([, ms]) => ms < ONE_SEND_MS).sort((a, b) => a[1] - b[1]).slice(0, 40).map(([row]) => row) : left.slice(0, 10);
    while (nearest.length && !allHere()) {
      const some = new Set(nearest.splice(0, 10));
      found.push(...await ours((row) => some.has(row)));
    }
  }
  const at = new Map(rows.map((row, index) => [row.id, index]));
  return { files: found.sort((a, b) => at.get(a.id) - at.get(b.id)), linkedTemplates };
}

/**
 * The files that came into the Project while the person was still picking, put in `here` the moment they press Send: with
 * the list read when the window opened, a job would bring a colleague's walk in a second time (KAL-1055).
 * `again`: another send just ended, so what is on the files it left in place is old too.
 */
export async function readLateFiles({ supabase, projectId, openDoc, templates = [], here, again = false }) {
  if (!projectId || !here?.files) return here;
  if (!again) {
    const { data, error } = await everyRow(() => supabase.from('documents').select('id').eq('project_id', projectId)
      .eq('archived', false).is('user_archived_at', null).is('superseded_by', null));
    if (error || !data) return here;
    const known = new Set(here.files.map((file) => file.id));
    if (data.length === known.size && data.every((row) => known.has(row.id))) return here;
  }
  const { files, linkedTemplates } = await readProjectFiles({ supabase, projectId, openDoc, templates });
  return { ...here, files, linkedTemplates: new Map([...linkedTemplates, ...(here.linkedTemplates || [])]) };
}

/**
 * A locked drawing takes no changes, and the server turns each one down. So a walk or job with one of its drawings
 * locked stays out as a whole, and the person hears which to unlock: else the rest would come in, and a new plan
 * would take the locked drawing's place with no lock on it (KAL-1055).
 */
export async function refuseLocked({ supabase, projectId = null, userId, walk, here }) {
  if (!here?.files?.length || !walk) return;
  const listed = () => {
    const query = supabase.from('documents').select('id, name, user_id').is('superseded_by', null);
    return projectId ? query.eq('project_id', projectId) : query.is('project_id', null).eq('user_id', userId);
  };
  // Read now, not when the window opened: the person may have unlocked it since. With no answer the send goes on.
  const { data } = await everyRow(() => listed().not('locked_at', 'is', null));
  const locked = new Map((data || []).map((row) => [row.id, row]));
  const shut = here.files.filter(fromWalk(walk)).map((file) => locked.get(file.id)).filter(Boolean);
  if (shut.length) throw new Error(lockedWords(shut, userId));
}

export function lockedWords(rows, userId) {
  const one = rows.length === 1;
  const which = one ? `“${rows[0].name}” is locked` : `${rows.length} of these drawings are locked (${someNames(rows.map((row) => row.name))})`;
  const them = one ? 'it' : 'them';
  const next = rows.every((row) => row.user_id === userId) ? `Unlock ${them}` : `Ask ${one ? 'its owner' : 'their owners'} to unlock ${them}`;
  return `${which}, so nothing was added. ${next}, then send this again.`;
}

/** The sender's own ids for the pages of a floor. */
function pageIdsOf(floor, jobId) {
  if (floor.plotPages) return floor.plotPages.filter(({ nativeId }) => nativeId).map(({ nativeId }) => `${jobId} ${nativeId}`);
  return Array.from({ length: floor.nativeIds?.length || floor.asset?.page_count || floor.page_count || 1 }, (_, index) => walkPageId(floor, index + 1)).filter(Boolean);
}
/** The same of a file here, but for a page that went on to a sheet of its own. A Plot sheet made from a walk's page has the walk's id for it too. */
const pageIdsIn = (file) => new Set([
  ...(file.plotJob?.pages || []).map((page) => `${file.plotJob.jobId} ${page?.nativeId}`),
  ...(file.plotJob ? [String(file.walkPage || '').replace(/^walkthru:/, '')] : Object.values(file.walkPages || {}).flatMap((pages) => Object.entries(pages || {})).filter(([page]) => !file.wentPages?.[page]).map(([, id]) => id)),
].filter(Boolean));

/**
 * The pages of this walk or job with nothing on them, such as a Schedule, that `files` has no drawing of. Each is known
 * by the sender's own id for it, or by its whole title ("G06 Cable and other Schedules" is not the page "Schedules") and
 * the job that sent it (KAL-1055). By its title alone, one renamed since would come in beside the one in Archive.
 */
function barePages(walk, files) {
  const isPage = (file, title) => [file.name, file.filedAs].some((name) => name && endsWith(name, title) && /(^| - )(\S*\d\S* )?$/.test(wholeName(name).slice(0, -title.length)));
  const idsHere = new Set(files.flatMap((file) => [...pageIdsIn(file)]));
  const ids = new Map();
  const bare = new Set();
  for (const part of partsOf(walk)) {
    for (const floor of part?.floors || []) {
      const title = pageTitle(wholeName(floor.name));
      if (!title || devicesOn(floor).length || marksOn(floor).length || pageSentAs(floor.startedAs, files)) continue;
      const own = pageIdsOf(floor, part?.walk?.id);
      if (own.some((id) => idsHere.has(id)) || files.some((file) => isPage(file, title))) continue;
      bare.add(title);
      ids.set(title, [...(ids.get(title) || []), ...own]);
    }
  }
  const jobIds = partsOf(walk).map((part) => part?.walk?.id).filter(Boolean);
  const titleOf = (file) => {
    const has = pageIdsIn(file);
    return [...bare].find((title) => ids.get(title).some((id) => has.has(id)))
      || (jobIds.some((id) => file.sentAt?.[id]) ? [...bare].find((title) => isPage(file, title)) || null : null);
  };
  return { bare, titleOf };
}

/**
 * A drawing of this walk or job that its owner put in Archive comes back out when the walk or job is sent again, with
 * what the crew filled in on it: a second one would have each device twice once the first is taken out by hand
 * (KAL-1055). One whose devices are on another drawing here by now stays where it is, unless its page is on none. Only its owner sees it there.
 * One a newer send made is asked about first, unless the person said yes already (`olderSaid`): `older` names those, and
 * nothing is restored.
 * @returns {Promise<{here:object, names:Array<string>, older?:Array<object>}>}  the files with the ones that came back
 */
export async function bringFromArchive({ supabase, projectId = null, userId, openDoc, templates = [], walk, here, olderSaid = false }) {
  const none = { here, names: [] };
  if (!here?.files || !userId || !walk) return none;
  const { data, error } = await everyRow(() => {
    const query = supabase.from('documents').select('id, name, file_path, content_sha256, created_at, user_id, locked_at').eq('user_id', userId);
    return (projectId ? query.eq('project_id', projectId) : query.is('project_id', null))
      .eq('archived', false).not('user_archived_at', 'is', null).is('archive_group_id', null).is('superseded_by', null)
      .order('created_at', { ascending: false });
  });
  if (error || !data?.length) return none;
  // With no Project it is everything the person has in Archive, so only what has a name of this walk or job is opened.
  const names = jobNames(walk);
  const { bare, titleOf } = barePages(walk, here.files);
  const titles = [...titlesNotIn([], walk), ...bare];
  const rows = projectId ? data : data.filter((row) => names.some((name) => isNamedFor(row.name, name)) || titles.some((title) => endsWith(row.name, title)));
  const isOurs = fromWalk(walk);
  const sent = new Set(floorsOf(walk).flatMap((floor) => [...devicesOn(floor), ...marksOn(floor)]));
  const started = startedIn(walk);
  const holds = (file) => [...[...Object.values(file.markers).filter((marker) => marker && !marker.deleted && !marker.deletedAt).map((marker) => marker.suiteId), ...marksHere(file)]
    .filter((id) => sent.has(id)), ...started(file)];
  const linkedTemplates = new Map();
  const put = (await readFiles({ supabase, rows, openDoc, templates, linkedTemplates })).filter((file) => isOurs(file) || titleOf(file));
  const taken = new Set(here.files.filter(isOurs).flatMap(holds));
  // One that is the very page of this send, on no drawing here, comes back even if one of its devices or marks is on
  // another page by now: else that page would get a second drawing. A file that doesn't know its pages has no say in it.
  const sentPages = new Set(partsOf(walk).flatMap((part) => (part?.floors || []).flatMap((floor) => pageIdsOf(floor, part?.walk?.id))));
  const pagesHere = new Set(here.files.flatMap((file) => [...pageIdsIn(file)]));
  const pageless = new Set(here.files.filter((file) => isOurs(file) && !pageIdsIn(file).size).flatMap(holds));
  const isMissingPage = (file, ids) => {
    const own = [...pageIdsIn(file)].filter((id) => sentPages.has(id));
    return own.length > 0 && !own.some((id) => pagesHere.has(id)) && !ids.some((id) => pageless.has(id));
  };
  const back = [];
  const wanted = (file) => { const ids = holds(file); return ids.length ? !ids.some((id) => taken.has(id)) || isMissingPage(file, ids) : Boolean(titleOf(file)); };
  const shut = put.filter((file) => file.locked_at && wanted(file));
  if (shut.length) throw new Error(lockedWords(shut, userId));
  const older = olderSaid ? [] : put.filter(wanted);
  if (olderSend({ walk, files: older })) return { ...none, older };
  for (const file of put) {
    if (!wanted(file)) continue;
    const ids = holds(file);
    const title = ids.length ? null : titleOf(file);
    const { data: restored, error: failed } = await supabase.rpc('restore_document', { p_document_id: file.id });
    if (failed || restored?.ok !== true) continue;
    back.push(file);
    bare.delete(title);
    ids.forEach((id) => taken.add(id));
    pageIdsIn(file).forEach((id) => pagesHere.add(id));
  }
  if (!back.length) return none;
  const files = [...here.files, ...back].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  return { here: { ...here, files, linkedTemplates: new Map([...linkedTemplates, ...(here.linkedTemplates || [])]) }, names: back.map((file) => file.name) };
}

/**
 * The one Project that already has drawings of this walk or job, for a file opened from Documents: its own name
 * or a page's title, and one of its devices or marks (KAL-1055). Null when none has, or more than one.
 * @param {Array<string>} projectIds  the Projects this person can add to
 * @param {boolean} [inArchive]  these Projects are in Archive, their drawings with them
 * @returns {Promise<string|null>}
 */
export async function projectWithJob({ supabase, projectIds, openDoc, walk, inArchive = false }) {
  if (!projectIds.length) return null;
  const { data, error } = await everyRow(() => {
    const query = supabase.from('documents').select('id, name, file_path, content_sha256, project_id').in('project_id', projectIds).eq('archived', false);
    return (inArchive ? query.not('user_archived_at', 'is', null) : query.is('user_archived_at', null)).is('superseded_by', null);
  });
  if (error) return null;
  const names = jobNames(walk);
  const titles = titlesNotIn([], walk);
  const named = (row) => names.some((name) => isNamedFor(row.name, name));
  const isOurs = fromWalk(walk);
  const rows = data || [];
  for (const some of [rows.filter(named), rows.filter((row) => !named(row) && titles.some((title) => endsWith(row.name, title)))]) {
    const files = (await readFiles({ supabase, rows: some, openDoc, templates: [], linkedTemplates: new Map() })).filter(isOurs);
    const found = new Set(files.map((file) => file.project_id));
    if (found.size) return found.size === 1 ? [...found][0] : null;
  }
  return null;
}

/**
 * The drawings of this walk or job that somebody moved from this Project to another one (KAL-1055). Sent again, each would
 * come in as a new file with none of the crew's work. A set another Project got from a send of its own is not one of
 * these: each drawing keeps where it arrived. One from before that was kept counts when the rest of its set is here.
 * A set that came in with no Project, sent to a Project now, counts too: this person's own (`userId`), and so does one
 * of it filed in a Project when the job is opened with no Project again. A Project with no name is no Project.
 * @returns {Promise<{drawings:Array<object>, projects:Array<{id:string|null, name:string|null}>, all:boolean, ours:Array<object>}|null>}  `all`: none is left here
 */
export async function movedDrawings({ supabase, projectId = null, userId = null, openDoc, walk, here }) {
  if (!here?.files) return null;
  const isOurs = fromWalk(walk);
  const ours = here.files.filter(isOurs);
  const { bare, titleOf } = barePages(walk, here.files);
  const titles = [...titlesNotIn(here.files, walk), ...bare];
  if (!titles.length) return null;
  const { data: mine } = await supabase.rpc('plot_my_projects');
  const others = new Map((mine || []).filter((row) => row.project_id !== projectId && ['owner', 'editor'].includes(row.role)).map((row) => [row.project_id, row.name]));
  const listed = () => supabase.from('documents').select('id, name, file_path, content_sha256, project_id').eq('archived', false).is('user_archived_at', null).is('superseded_by', null);
  // A send put this set here: a loose one beside it is another set.
  const sentHere = ours.some((file) => file.arrivedIn === projectId);
  const [inOthers, inNone] = await Promise.all([
    others.size ? everyRow(() => listed().in('project_id', [...others.keys()])) : { data: [] },
    projectId && userId && !sentHere ? everyRow(() => listed().is('project_id', null).eq('user_id', userId)) : { data: [] },
  ]);
  const names = jobNames(walk);
  const rows = [...(inOthers.data || []), ...(inNone.data || [])].filter((row) => names.some((name) => isNamedFor(row.name, name)) || titles.some((title) => endsWith(row.name, title)));
  if (!rows.length) return null;
  const sent = new Set(floorsOf(walk).flatMap((floor) => [...devicesOn(floor), ...marksOn(floor)]));
  const started = startedIn(walk);
  const holds = (file) => [...[...Object.values(file.markers).filter((marker) => marker && !marker.deleted && !marker.deletedAt).map((marker) => marker.suiteId), ...marksHere(file)]
    .filter((id) => sent.has(id)), ...started(file)];
  const taken = new Set(ours.flatMap(holds));
  const cameHere = ({ project_id: at, arrivedIn }) => {
    if (!projectId) return arrivedIn === NO_PROJECT;
    if (!at) return true;
    return arrivedIn && arrivedIn !== NO_PROJECT ? arrivedIn === projectId : ours.length > 0;
  };
  const drawings = [];
  for (const file of await readFiles({ supabase, rows, openDoc, templates: [], linkedTemplates: new Map() })) {
    const ids = isOurs(file) ? holds(file) : [];
    const title = ids.length ? null : titleOf(file);
    // A copy of a device shares its id, so one id that is here too doesn't say the drawing is.
    if ((ids.every((id) => taken.has(id)) && !title) || !cameHere(file)) continue;
    drawings.push(file);
    bare.delete(title);
    ids.forEach((id) => taken.add(id));
  }
  if (!drawings.length) return null;
  return { drawings, projects: [...new Set(drawings.map((file) => file.project_id))].map((id) => ({ id: id || null, name: others.get(id) || null })), all: !ours.length, ours };
}

/** This person's own Projects in Archive: the only ones they can bring back. Only `id`, when given. */
export async function archivedProjects({ supabase, userId, id = null }) {
  if (!userId) return [];
  const query = supabase.from('projects').select('id, name').eq('user_id', userId);
  const { data } = await (id ? query.eq('id', id) : query).not('user_archived_at', 'is', null);
  return data || [];
}

/** The marks a walk or Plot job put on this file that are still on it: by its id, the ids the sender has for them. */
function marksStillHere(handle) {
  const here = new Set(Object.values(handle.getByPage?.() || {}).flatMap((page) => (page?.objects || []).map((object) => String(object?.data?.id || object?.id || ''))));
  const marks = {};
  for (const { jobId, id, sourceId } of handle.getMeta(JOB_MARKUPS_META) || []) if (sourceId && sourceId !== id && here.has(String(id))) (marks[jobId] ||= []).push(sourceId);
  return marks;
}

/** The marks here that no send or import has on its list. */
function ownMarksOf(handle) {
  if (handle.getMeta(PLOT_JOB_META)) return [];
  const listed = new Set((handle.getMeta(JOB_MARKUPS_META) || []).map((entry) => entry.id));
  return Object.values(handle.getByPage?.() || {}).flatMap((page) => page?.objects || [])
    .map((object) => String(object?.data?.id || object?.id || '')).filter((id) => id && !listed.has(id));
}

async function readFiles({ supabase, rows, openDoc, templates, linkedTemplates }) {
  const ids = rows.map((row) => row.id);
  // Only a file someone has worked on holds markers; the rest need no opening.
  const worked = new Set();
  await fewAtOnce(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100)), async (some) => {
    const [snapshots, updates, links] = await Promise.all([
      supabase.from('annotation_snapshots').select('document_id').in('document_id', some),
      supabase.from('annotation_updates').select('document_id').in('document_id', some).limit(1000),
      supabase.from('document_templates').select('document_id, template_id').in('document_id', some),
    ]);
    const all = snapshots.error || updates.error || (updates.data || []).length >= 1000;
    for (const id of all ? some : [...(snapshots.data || []), ...(updates.data || [])].map((row) => row.document_id)) worked.add(id);
    for (const row of links.data || []) if (!linkedTemplates.has(row.template_id)) linkedTemplates.set(row.template_id, row.document_id);
  });
  return fewAtOnce(rows, async (row) => {
    if (!worked.has(row.id)) return { ...row, markers: {}, plotJob: null, markupJobs: [] };
    const handle = await openDoc(row.id);
    try {
      return {
        ...row,
        markers: handle.getSurveyMarkers() || {},
        plotJob: handle.getMeta(PLOT_JOB_META) || null,
        filedAs: handle.getMeta(FILED_AS_META) || null,
        walkDevices: handle.getMeta(WALK_DEVICES_META) || null,
        sentAt: handle.getMeta(SENT_AT_META) || null,
        arrivedIn: handle.getMeta(ARRIVED_IN_META) || null,
        planFrom: handle.getMeta(PLAN_FROM_META) || null,
        planDrawn: handle.getMeta(PLAN_DRAWN_META) || null,
        walkPage: handle.getMeta(PLOT_WALK_PAGE_META) || null,
        sentToPlot: handle.getMeta(SENT_TO_PLOT_META) || null,
        sentPages: handle.getMeta(SENT_PAGES_META) || null,
        walkPages: handle.getMeta(WALK_PAGES_META) || null,
        markupJobs: (handle.getMeta(JOB_MARKUPS_META) || []).map((entry) => entry.jobId),
        jobMarks: marksStillHere(handle),
        ownMarks: ownMarksOf(handle),
        markPages: Object.fromEntries((handle.getMeta(JOB_MARKUPS_META) || []).filter((entry) => entry.sourceId).map((entry) => [entry.sourceId, entry.pageNumber])),
        wentPages: handle.getMeta(WENT_ON_META)?.pages || null,
        versions: templateVersions(handle, templates),
      };
    } finally {
      await handle.destroy?.();
    }
  }, 6);

}

// A device or mark made here goes out under its own id, and comes back under it.
const ownIdsIn = (walk) => {
  const devices = new Set(floorsOf(walk).flatMap(devicesOn));
  const marks = new Set(floorsOf(walk).flatMap(marksOn));
  return (file) => (file.plotJob ? { devices: [], marks: [] } : {
    devices: Object.entries(file.markers || {}).filter(([, marker]) => marker && !marker.deleted && !marker.deletedAt && !marker.suiteWalkBaseline && !marker.suiteOrigin)
      .map(([key, marker]) => { const own = marker.id || key; return !marker.suiteId || marker.suiteId === own ? own : `${marker.suiteId}:${own}`; }).filter((id) => devices.has(id)),
    marks: (file.ownMarks || []).filter((id) => marks.has(id)),
  });
};

/**
 * The drawings this job was made from that don't say so: what goes to Plot is written on the drawing, and a locked one
 * takes no writing (KAL-1055). An id that another drawing here has too could be from either, and tells nothing.
 * @returns {Map<string, {devices:Array<string>, marks:Array<string>}>}  by document id
 */
function wentUnkept(walk, files) {
  const times = new Map();
  const count = (id) => times.set(id, (times.get(id) || 0) + 1);
  const idsIn = ownIdsIn(walk);
  const found = files.map((file) => [file.id, idsIn(file)]);
  for (const [, { devices, marks }] of found) [...devices, ...marks].forEach(count);
  for (const file of files) {
    new Set(Object.values(file.markers || {}).filter((marker) => marker?.suiteWalkBaseline || marker?.suiteOrigin).map((marker) => marker.suiteId)).forEach(count);
    new Set(marksIn(file)).forEach(count);
  }
  const once = (ids) => ids.filter((id) => times.get(id) === 1);
  return new Map(found.map(([id, { devices, marks }]) => [id, { devices: once(devices), marks: once(marks) }]).filter(([, { devices, marks }]) => devices.length || marks.length));
}

/**
 * Call before a job goes into its drawings. One that went out while it was locked, or from someone who can't edit it,
 * could not keep what went; without that, the job would come in beside it with each device a second time (KAL-1055).
 * So it is written down now, from the drawing as it is today and only for what is in the job.
 * @param {(job:{id:string}, files:Array<object>)=>Promise<object>} pack  what exportSurveyJob's onPacked says of these files
 * @param {(documentId:string)=>Promise<object>} openAsItIs  the drawing as the crew has it, not openOnSourcePages
 */
export async function keepLate({ supabase, projectId = null, openDoc, openAsItIs, templates = [], walk, here, pack }) {
  const unkept = here?.files?.length && walk ? wentUnkept(walk, here.files) : new Map();
  if (!unkept.size) return here;
  const mine = here.files.filter((file) => unkept.has(file.id));
  const { rememberSurveyJob } = await import('./sentJob.js');
  // Sent with no Project, each drawing went as a job of its own.
  for (const files of projectId ? [mine] : mine.map((file) => [file])) {
    const { manifest, ...packed } = await pack({ id: projectId || files[0].id }, files);
    const ids = new Set(files.flatMap((file) => [...unkept.get(file.id).devices, ...unkept.get(file.id).marks]));
    const went = {
      ...manifest,
      items: manifest.items.filter(({ suiteId, source }) => ids.has(source.nativeId) || ids.has(`${suiteId}:${source.nativeId}`)),
      annotations: manifest.annotations.filter((mark) => ids.has(markInWalk(mark?.id))),
    };
    await rememberSurveyJob({ packed: { ...packed, manifest: went }, openDoc: openAsItIs, shaOf: (id) => files.find((file) => file.id === id)?.content_sha256, late: true });
  }
  const linkedTemplates = new Map();
  const fresh = new Map((await readFiles({ supabase, rows: mine, openDoc, templates, linkedTemplates })).map((file) => [file.id, file]));
  return { ...here, files: here.files.map((file) => fresh.get(file.id) || file) };
}

/** The files of one send come in within this time of each other. */
const ONE_SEND_MS = 30 * 60 * 1000;

const partsOf = (walk) => walk?.parts || [walk];
const jobNames = (walk) => partsOf(walk).map((part) => String(part?.walk?.name || '').trim()).filter(Boolean);
const isNamedFor = (fileName, name) => {
  const base = String(fileName || '').replace(/\.pdf$/i, '');
  return base === name || base.startsWith(`${name} - `) || base.startsWith(`${name} (`) || base.startsWith(`${name}, page `);
};

const floorsOf = (walk) => partsOf(walk).flatMap((part) => part?.floors || []);
const devicesOn = (floor) => (floor?.nodes || []).map((node) => node?.suite_device_id || node?.id).filter(Boolean);
const marksOn = (floor) => (floor?.markups || []).map(({ mark }) => markInWalk(mark?.id)).filter(Boolean);
/** The pages of this walk or job that started as this drawing. */
const startedIn = (walk) => {
  const pages = floorsOf(walk).map((floor) => floor?.startedAs).filter(Boolean);
  return (file) => pages.filter((page) => pageSentAs(page, [file]));
};
const marksIn = (file) => Object.keys(file.markPages || {}).map(markInWalk);
/** Those still on it: a page that went on to a sheet of its own keeps a list of its marks, not the marks. */
const marksHere = (file) => Object.entries(file.markPages || {}).filter(([, page]) => !file.wentPages?.[page]).map(([id]) => markInWalk(id));

/** The titles of the pages with a device or mark on them, none of which is in these files. */
function titlesNotIn(files, walk) {
  const here = new Set(files.flatMap((file) => [...Object.values(file.markers).map((marker) => marker?.suiteId), ...marksHere(file)]));
  const missing = floorsOf(walk).filter((floor) => {
    if (pageSentAs(floor.startedAs, files)) return false;
    const on = [...devicesOn(floor), ...marksOn(floor)];
    return on.length && !on.some((id) => here.has(id));
  });
  // A walk of one drawing gives it the walk's name.
  const names = [...missing.map((floor) => floor.name), ...(missing.length && floorsOf(walk).length === 1 ? jobNames(walk) : [])];
  return [...new Set(names.map((name) => pageTitle(wholeName(name))).filter(Boolean))];
}
/** "First Floor" of "First Floor, page 2 (2).pdf": one drawing is a file in one app and a file a page in the other. */
const wholeName = (fileName) => String(fileName || '').replace(/\.pdf$/i, '').replace(/ \(\d+\)$/, '').replace(/, page \d+$/, '').toLowerCase();
const endsWith = (fileName, title) => wholeName(fileName) === title || wholeName(fileName).endsWith(` ${title}`);
/** "Harbor - " of "Harbor - B01 First Floor.pdf": how each file of its set starts. */
function setName(fileName, titles) {
  const title = titles.find((one) => endsWith(fileName, one)) || '';
  const end = fileName.slice(0, wholeName(fileName).length - title.length).lastIndexOf(' - ');
  return end > 0 ? fileName.slice(0, end + 3) : null;
}

/**
 * Whether a file came with this walk or job. A Plot sheet says which job it is of: a copy of the job has
 * the same devices and is another job. Else it holds one of the devices or marks, whichever way the walk came in.
 */
function fromWalk(walk) {
  const jobIds = new Set(partsOf(walk).map((part) => part?.walk?.id).filter(Boolean));
  const devices = new Set(floorsOf(walk).flatMap(devicesOn));
  const marks = new Set(floorsOf(walk).flatMap(marksOn));
  const idsIn = ownIdsIn(walk);
  const started = startedIn(walk);
  return (file) => {
    const { jobId } = file.plotJob || {};
    if (jobId && (jobIds.has(jobId) || walk.source === 'Plot')) return jobIds.has(jobId);
    return file.markupJobs.some((id) => jobIds.has(id)) || Object.values(file.markers).some((marker) => devices.has(marker?.suiteId))
      || marksIn(file).some((id) => marks.has(id)) || Object.values(idsIn(file)).some((ids) => ids.length > 0) || started(file).length > 0;
  };
}

/**
 * The files with the devices of deleted Templates and Categories waiting again,
 * so the rule can place them. `gone` is proven; `unseen` are Categories this
 * person only can't see, whose devices are left as they are.
 */
export async function withGoneWaiting({ client, files, templates }) {
  const known = knownCategoryIds(templates);
  const gone = new Set();
  const unseen = new Set();
  await fewAtOnce(files, async (file) => {
    const missing = unseenCategoryIds(file.markers, new Set([...known, ...knownCategoryIds(file.versions)]));
    const proven = await askGoneCategories({ client, documentId: file.id, ids: missing });
    for (const id of missing) (proven.has(id) ? gone : unseen).add(id);
  });
  // Another file here can still use its own older version of the Template.
  for (const id of knownCategoryIds(files.flatMap((file) => file.versions || []))) if (gone.has(id)) unseen.add(id);
  for (const id of unseen) gone.delete(id);
  return { files: files.map((file) => ({ ...file, markers: withWaitingFor(file.markers, gone) })), gone, unseen };
}

/** Links kept before KAL-1005, one list for each Module: name -> [link]. */
function olderJobLinks(templates) {
  const out = {};
  for (const template of templates || []) {
    for (const mod of template?.modules || template?.spaces || []) {
      for (const [name, categoryId] of Object.entries(loadSavedJobCategoryLinks(template.id, mod?.id))) {
        (out[name] ||= []).push({ categoryId, moduleId: mod.id });
      }
    }
  }
  return out;
}

/** The rule's answer for this walk or job in this Project. */
export function planFor({ walk, templates, here, projectId }) {
  const markers = here.files.flatMap((file) => Object.values(file.markers));
  const usedIds = new Set((templates || []).filter((template) => here.linkedTemplates.has(template.supabaseId)).map((template) => template.id));
  for (const marker of markers) {
    if (!marker?.categoryId || marker.deleted || isWaitingMarker(marker)) continue;
    const template = templateOfCategory(templates, marker.categoryId, marker.moduleId);
    if (template) usedIds.add(template.id);
  }
  return planArrival({
    walk, templates, markers, projectTemplateIds: [...usedIds], kept: loadProjectLinks(projectId), olderLinks: olderJobLinks(templates),
  });
}

const ROLES = [['GC', '#e07a5e'], ['Subcontractor', '#7ab7e6'], ['My Company', '#c293e6'], ['100% Complete', '#a6e07a'], ['Removed', '#f0883e']];

/**
 * "Make a Template from this job": named after the job, one Module, one
 * Category for each Category name in it, and the Entities every new Template
 * starts with. From Plot, each door type is its own Category, and each
 * Category has its checklist; from a walk the checklists start empty.
 */
export function templateFromJob(walk, templates, newId) {
  const names = new Map();
  const used = new Set((walk?.floors || []).flatMap((floor) => (floor?.nodes || []).map((node) => node?.node_type_id)));
  for (const type of walk?.nodeTypes || []) {
    const name = typeLabel(type);
    if (!used.has(type?.id) || !name) continue;
    const own = names.get(name.toLowerCase()) || { name, lists: [] };
    own.lists.push(...(type.checklists || []));
    names.set(name.toLowerCase(), own);
  }
  const base = String(walk?.walk?.name || '').trim() || 'New template';
  const taken = new Set((templates || []).map((template) => String(template?.name || '').trim().toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
  const modules = [{ id: newId('m'), name: 'Devices', categories: [...names.values()].map(({ name: category, lists }) => ({
    id: newId('c'), name: category, checklist: checklistItems(sharedChecklist(lists), () => newId('i')),
  })) }];
  const now = new Date().toISOString();
  return {
    id: newId('t'), name, modules, spaces: modules, createdAt: now, updatedAt: now,
    entities: ROLES.map(([role, color]) => ({ id: newId('e'), name: role, color, opacity: 0.35, matchFill: false, borderColor: color, borderOpacity: 0.35 })),
  };
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** ['photo', 'audio'] -> "1 photo and 1 voice note". */
function mediaWords(kinds) {
  const said = [['photo', 'photo'], ['video', 'video'], ['audio', 'voice note']].map(([kind, word]) => [kinds.filter((one) => one === kind).length, word])
    .filter(([n]) => n).map(([n, word]) => count(n, word));
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0];
}

/** The walk's or job's own note, as plain words: Survey keeps notes on devices only, so the import says it. */
export const walkNoteOf = (walk) => walk?.walk?.note || (walk?.notes || [])
  .filter((note) => note && !note.node_id && !note.floor_id).map((note) => extractWalkthruNoteText(note.text)).filter(Boolean).join(' ') || null;

const someNames = (names) => (names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', '));

/**
 * What to say after an import: "14 devices added with the Security template."
 * @returns {{text:string, tone:'success'|'warn'}}
 */
export function arrivalWords(result, { template = null, isWalk = true } = {}) {
  const said = [];
  const { added = 0, waiting = 0, marks = 0, scales = 0 } = result;
  // A file sent again: a device it says nothing new about was not updated.
  const updated = Math.max(0, (result.updated || 0) - (result.unchanged || 0));
  const withTemplate = template?.name && waiting < added + updated ? ` with the ${template.name} template` : '';
  if (added && updated) said.push(`${count(added, 'device')} added and ${updated} updated${withTemplate}.`);
  else if (added) said.push(`${count(added, 'device')} added${withTemplate}.`);
  else if (updated) said.push(`${count(updated, 'device')} updated${withTemplate}.`);
  const more = [
    [added || updated ? 0 : result.drawings ?? (result.updated ? 0 : Math.max(0, (result.documents?.length ?? 0) - (result.alreadyHere?.length || 0))), 'drawing'], [marks, 'annotation'], [scales, 'page scale'],
  ].filter(([n]) => n).map(([n, one]) => count(n, one));
  if (more.length) said.push(`${more.length > 1 ? `${more.slice(0, -1).join(', ')} and ${more.at(-1)}` : more[0]} added.`);
  if (result.marksChanged) said.push(`${count(result.marksChanged, 'annotation')} updated.`);
  // A drawing with a template opens in Survey mode, which hides the drawn marks.
  const toSee = marks + (result.marksChanged || 0);
  if (toSee && template?.name && added + (result.updated || 0)) said.push(`Exit Survey mode to see ${toSee === 1 ? 'the annotation' : 'the annotations'}.`);
  if (result.changed) said.push(`${count(result.changed, 'drawing')} updated.`);
  // The same PDF is not put in twice. Said by name, or the person looks for a
  // new document that was never made. One drawing can be several pages.
  const here = added || updated ? [] : [...new Set(result.alreadyHere || [])];
  if (here.length) said.push(here.length === 1 ? `${here[0]} is already in Survey.` : `${here.length} drawings are already in Survey.`);
  if (!said.length) said.push('Nothing new: all of it was already here.');
  const back = result.fromArchive || [];
  if (back.length) said.push(`${count(back.length, 'drawing')} came back from Archive: ${someNames(back)}.`);
  if (result.answersLeft) said.push(`${count(result.answersLeft, 'checklist answer')} had no matching item in the template.`);
  if (waiting) said.push(`${count(waiting, 'device waits', 'devices wait')} for a Category.`);
  const other = result.otherCategory || [];
  if (other.length) {
    const named = someNames(other.map(({ name, category }) => `${name} (${category})`));
    said.push(other.length === 1
      ? `1 device has another Category in the ${isWalk ? 'walk' : 'job'} now and keeps its own here: ${named}. Change it here if that is right.`
      : `${other.length} devices have another Category in the ${isWalk ? 'walk' : 'job'} now and keep their own here: ${named}. Change them here if that is right.`);
  }
  const gone = result.gone || [];
  if (gone.length) {
    said.push(`${count(gone.length, 'device is', 'devices are')} no longer in the ${isWalk ? 'walk' : 'job'}: ${someNames(gone)}.`);
  }
  const off = result.mediaOff || [];
  if (off.length) {
    const what = mediaWords(off.map((item) => item.kind));
    const from = [...new Set(off.map((item) => item.name).filter(Boolean))];
    said.push(`${what} came off ${from.length ? someNames(from) : count(off.length, 'device')}, as in the ${isWalk ? 'walk' : 'job'}.`);
  }
  if (result.goneMarks) said.push(`${count(result.goneMarks, 'annotation is', 'annotations are')} no longer in the ${isWalk ? 'walk' : 'job'} and ${result.goneMarks === 1 ? 'stays' : 'stay'} in Survey.`);
  const old = result.goneDrawings || [];
  if (old.length) said.push(`${count(old.length, 'drawing is', 'drawings are')} no longer in the ${isWalk ? 'walk' : 'job'} and ${old.length === 1 ? 'stays' : 'stay'} in Survey: ${someNames(old)}.`);
  const kept = result.deletedHere || [];
  if (kept.length) said.push(`${count(kept.length, 'device', 'devices')} deleted in Survey ${kept.length === 1 ? 'stays' : 'stay'} out: ${someNames(kept)}. History can bring ${kept.length === 1 ? 'it' : 'them'} back.`);
  if ((added || result.drawings) && result.closets) said.push(`${count(result.closets, 'closet stays', 'closets stay')} in the ${isWalk ? 'walk' : 'job'}: Survey has no closets.`);
  if ((added || result.drawings) && result.note) said.push(`Its note says: “${result.note.length > 160 ? `${result.note.slice(0, 159).trimEnd()}…` : result.note}”`);
  const skipped = result.skippedFloors?.length || 0;
  if (skipped) said.push(`${count(skipped, 'drawing')} could not be imported.`);
  if (result.templateNotLinked) {
    said.push(`Other people here can’t open these devices until ${template?.sharedFrom?.ownerName || `the owner of the ${template?.name} template`} opens this drawing.`);
  }
  const failed = [...Array(result.photos?.failed || 0).fill('photo'), ...(result.mediaFailed || [])];
  if (failed.length) said.push(`${mediaWords(failed)} could not be added. Send the ${isWalk ? 'walk' : 'job'} again to try once more.`);
  const needAccount = result.mediaNeedsAccount || [];
  if (needAccount.length) said.push(`${mediaWords(needAccount)} ${needAccount.length === 1 ? 'needs' : 'need'} an account. Sign in and open the file again to add ${needAccount.length === 1 ? 'it' : 'them'}.`);
  return { text: said.join(' '), tone: needAccount.length || waiting || other.length || gone.length || result.goneMarks || old.length || kept.length || skipped || result.answersLeft || result.templateNotLinked || failed.length ? 'warn' : 'success' };
}

/** The drawing to open after an import: the first with devices, else the first. */
export function arrivalDocument(result) {
  return (result.documents.find((doc) => doc.added || doc.updated) || result.documents[0])?.documentId || null;
}
