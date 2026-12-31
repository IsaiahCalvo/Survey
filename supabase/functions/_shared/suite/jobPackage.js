// A Kal Voe job file (.kvjob) -> a Survey Project (KAL-617, Nightly 'suite').
//
// The job file is the suite's offline hand-off (spec KAL-584, format on
// KAL-558): a zip holding
//   package.json   format "kalvoe.job", version 1: job, pages[], items[],
//                  annotations[], media[], plot { schedules, riser }
//   pages/*.pdf    the drawings
//   media/*        photos, audio, video
//   library.json   the Categories and Category Types the items use
//
// Plot writes one before it joins the shared database; any app may. Survey
// reads it into the same shape a Walkthru walk has (walkthruHandoffRun.js),
// so the Template and Module pick, the side-by-side Category screen and the
// arrival rule are the same code for both:
//   - each item with a Category becomes a node with that Category;
//   - an item or annotation with no Category stays out, counted;
//   - each Category is keyed by its library id, else by its exact name.
//
// Spots: `position` is a 0-1 fraction of the page, top-left origin, the same
// as Walkthru's x_pct / y_pct (the page as drawn, before any page rotation).
// Survey turns it into page points with the same rule (pageToPoint).
//
// Pure apart from jszip, so the Node tests run it as it is.


export const JOB_FORMAT = 'kalvoe.job';
export const JOB_VERSION = 1;

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const list = (value) => (Array.isArray(value) ? value : []);
const fraction = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Where the walk's page a Plot sheet was made from sits on that sheet (Plot kvjob.ts `plan.walk`). Null when it doesn't say.
 * `turn`: degrees clockwise that Plot turned it, about the middle of the box; the box and the size are from before the turn.
 */
function walkPageBox(walk) {
  const { x, y, width, height } = walk?.box || {};
  const { widthPt, heightPt } = walk || {};
  if (![x, y].every(Number.isFinite) || ![width, height, widthPt, heightPt].every((n) => Number.isFinite(n) && n > 0)) return null;
  const turn = Number(walk.turn) || 0;
  return { box: { x, y, width, height }, widthPt, heightPt, ...(turn ? { turn } : {}), ...([0, 90, 180, 270].includes(walk.rotate) ? { rotate: walk.rotate } : {}) };
}

/**
 * The drawing here that a Plot sheet's plan started as, "<document id>:<page>" as surveyJobExport.js named it: sent to
 * Plot itself, or through a walk. A walk's own page is "walkthru:<page>": the same walk may have made a drawing here.
 * Null for another sheet.
 */
function pageStartedHere(walk) {
  const page = clean(walk?.page) || '';
  const [, own] = /^survey:(.+)$/.exec(page) || [];
  return clean(walk?.fromSurvey) || own || (/^walkthru:./.test(page) ? page : null);
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`This job file's ${what} can't be read.`);
  }
}

/**
 * Open a job file. Accepts a File, Blob, ArrayBuffer or Uint8Array.
 * @returns {Promise<{manifest:object, library:Array<object>, zip:JSZip}>}
 */
export async function openJobFile(input, loadZip = () => import('jszip')) {
  // jszip loads when a job file opens: jobLeftOut here is read by the
  // Walkthru hand-off, which is part of the first load (size budget, KAL-652).
  const { default: JSZip } = await loadZip();
  let zip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    throw new Error('This is not a job file. Pick a .kvjob file made by Plot, Walkthru or Survey.');
  }
  const manifestFile = zip.file('package.json');
  if (!manifestFile) throw new Error('This is not a Kal Voe job file.');
  const manifest = parseJson(await manifestFile.async('string'), 'package.json');
  if (manifest?.format !== JOB_FORMAT) throw new Error('This is not a Kal Voe job file.');
  if (Number(manifest.version) > JOB_VERSION) {
    throw new Error('This job file was made by a newer app. Update Survey, then open it again.');
  }
  const libraryFile = zip.file('library.json');
  const libraryJson = libraryFile ? parseJson(await libraryFile.async('string'), 'library.json') : [];
  const library = list(Array.isArray(libraryJson) ? libraryJson : libraryJson?.entries);
  return { manifest, library, zip };
}

/** The key a job Category travels under: its library id, else its exact name. */
export function jobCategoryKey(item) {
  const entryId = clean(item?.library?.categoryEntryId);
  if (entryId) return `entry:${entryId}`;
  const name = clean(item?.library?.categoryName);
  return name ? `name:${name}` : null;
}

function appName(app) {
  const known = { plot: 'Plot', walkthru: 'Walkthru', survey: 'Survey' };
  return known[String(app || '').toLowerCase()] || clean(app) || null;
}

/**
 * The job as a walk (the shape sendWalkToProject takes), plus what it left
 * out. Each PDF file is one "floor"; an item finds its file through its page.
 *
 * @returns {{
 *   walk: {id:string|null, name:string},
 *   nodeTypes: Array<{id:string,name:string,library_entry_id:string|null}>,
 *   floors: Array<{id:string,name:string,asset:{storage_path:string,format:string}|null,nodes:Array<object>}>,
 *   source: string|null,
 *   extras: {media:number, photos:number, schedules:number, riser:boolean, noPage:number}
 * }}
 */
const LEGACY_PLOT_FLOOR_LABELS = Object.freeze({
  '1000': 'R',
  '1.5': 'M1',
  '-0.5': 'LL',
  '0': 'G',
  '-1': 'P1',
  '-2': 'P2',
  '-3': 'P3',
});

/**
 * Normalize legacy numeric Plot floor codes ("1000" -> "R", "1.5" -> "M1",
 * "-0.5" -> "LL", "0" -> "G", "-1" -> "P1") while keeping canonical labels
 * untouched (#1598).
 */
export function normalizeJobFloorLabel(value) {
  const cleaned = clean(value);
  if (!cleaned) return null;
  return LEGACY_PLOT_FLOOR_LABELS[cleaned] || cleaned;
}

/**
 * The Typicals that stand apart from their Category (KAL-1015), as
 * "category key|code". The last step of a checklist is what proves the work:
 * a speaker "plays a page", an amplifier under the same Category doesn't.
 * Most devices in a Category name its proof, and a Typical that ends another
 * way gets a Category of its own, or the two would share only the steps both have.
 */
function typicalsOnTheirOwn(manifest, typicals) {
  const byCategory = new Map();
  for (const item of list(manifest?.items)) {
    const key = jobCategoryKey(item);
    const typical = typicals.get(clean(item?.typicalCode));
    const proof = typical && !typical.door ? typical.checklist.at(-1) : null;
    if (!key || !proof) continue;
    const proofs = byCategory.get(key) || new Map();
    const same = proofs.get(proof) || { count: 0, codes: new Set() };
    same.count += 1;
    same.codes.add(typical.code);
    byCategory.set(key, proofs.set(proof, same));
  }
  return new Set([...byCategory].flatMap(([key, proofs]) => [...proofs.values()].sort((a, b) => b.count - a.count).slice(1)
    .flatMap(({ codes }) => [...codes].map((code) => `${key}|${code}`))));
}

/** The page of another app's job a walk's plan was made from (Walkthru brought-media.ts `CameFrom`). Null when it doesn't say. */
export function pageCameFrom(from) {
  const [app, jobId, nativeId] = [clean(from?.app), clean(from?.jobId), clean(from?.nativeId)];
  return app && jobId && nativeId ? { app, jobId, nativeId, ...(from.part === 'plan' ? { part: 'plan' } : {}) } : null;
}

/** The same from the walk itself: Walkthru keeps it in the drawing's `client_id` (brought-media.ts `broughtPageClientId`). */
export function floorCameFrom(clientId) {
  const [, said] = String(clientId || '').match(/^job-page:(.*)$/s) || [];
  if (!said) return null;
  try {
    const [app, jobId, nativeId, part] = JSON.parse(said);
    return pageCameFrom({ app, jobId, nativeId, part });
  } catch {
    return null;
  }
}

export function jobToWalk(manifest, library = []) {
  const job = manifest?.job || {};
  const entries = new Map(list(library).filter((e) => clean(e?.entryId)).map((e) => [clean(e.entryId), e]));
  const pages = list(manifest?.pages).filter((p) => clean(p?.pageId));
  const pageById = new Map(pages.map((p) => [clean(p.pageId), p]));

  const floors = [];
  const floorByFile = new Map();
  const floorFor = (page) => {
    const file = clean(page.file) || `pages/${clean(page.pageId)}.pdf`;
    let floor = floorByFile.get(file);
    if (!floor) {
      floor = {
        id: file,
        name: clean(page.title) || normalizeJobFloorLabel(page.floor) || file.replace(/^.*\//, '').replace(/\.pdf$/i, ''),
        asset: /\.pdf$/i.test(file) ? { storage_path: file, format: 'pdf' } : { storage_path: file, format: 'image' },
        nodes: [],
        // The page of a job this plan was made from, in a walk of that job.
        ...(manifest?.sourceApp === 'walkthru' && pageCameFrom(page.cameFrom) ? { cameFrom: pageCameFrom(page.cameFrom) } : {}),
      };
      floorByFile.set(file, floor);
      floors.push(floor);
    }
    return floor;
  };
  // Every page gets its floor, in the file's order, even with nothing on it.
  for (const page of pages) floorFor(page);
  // Which page of its PDF a page is. Plot writes one PDF per page and counts
  // pageIndex across the whole job (B01 is pageIndex 3 in pages/B01.pdf), so
  // a page is placed by its order among the pages that share its file.
  const pageInFile = new Map();
  const byFile = new Map();
  for (const page of pages) {
    const file = clean(page.file) || `pages/${clean(page.pageId)}.pdf`;
    const group = byFile.get(file) || [];
    group.push(page);
    byFile.set(file, group);
  }
  for (const group of byFile.values()) {
    const order = Number.isInteger(group[0]?.pageIndex) && group.every((p) => Number.isInteger(p.pageIndex))
      ? [...group].sort((a, b) => a.pageIndex - b.pageIndex)
      : group;
    order.forEach((page, index) => pageInFile.set(page, index));
  }
  // A page's own place, for one with no device to say it (KAL-1055). One with none says so too: it may have had one.
  for (const page of pages) {
    const floor = floorFor(page);
    (floor.pageLocations ??= []).push({
      floor_id: floor.id, page_index: pageInFile.get(page), building: clean(page.building), wing: clean(page.wing), floor_label: normalizeJobFloorLabel(page.floor),
    });
  }
  // Plot's own Sheets keep the page id Plot knows them by, for the send back.
  if (manifest?.sourceApp === 'plot' && clean(job.suiteJobId)) {
    for (const page of pages) {
      const nativeId = clean(page.source?.nativeId);
      const onSheet = walkPageBox(page.plan?.walk);
      const startedAs = pageStartedHere(page.plan?.walk);
      if (startedAs) floorFor(page).startedAs ??= startedAs;
      const drawn = clean(page.plan?.drawn);
      if (drawn) floorFor(page).drawn = drawn;
      const ofWalk = clean(page.plan?.walk?.page);
      if (ofWalk) floorFor(page).walkPage = ofWalk;
      (floorFor(page).plotPages ??= []).push({
        pageNumber: pageInFile.get(page) + 1,
        pageId: clean(page.pageId),
        ...(nativeId ? { nativeId } : {}),
        ...(onSheet ? { walk: onSheet } : {}),
      });
    }
  }

  // Plot keeps the name a device's Category had in Walkthru (library.aliases).
  // A device added in Plot to the same Category takes it too, when every
  // device there that came from a walk shares one (KAL-1005).
  const aliasesOf = (item) => list(item?.library?.aliases).map(clean).filter(Boolean);
  const aliasSets = new Map();
  for (const item of list(manifest?.items)) {
    const key = jobCategoryKey(item);
    const aliases = aliasesOf(item);
    if (key && aliases.length) aliasSets.set(key, (aliasSets.get(key) || new Map()).set(aliases.join('\n'), aliases));
  }
  // Plot's Typicals (KAL-1012): each has a checklist, and a door type is a
  // Category of its own in Survey.
  const typicals = new Map(list(manifest?.typicals).filter((t) => clean(t?.code)).map((t) => [clean(t.code), {
    code: clean(t.code), name: clean(t.name) || clean(t.code), door: t.door === true,
    checklist: list(t.checklist).map(clean).filter(Boolean),
  }]));
  const hasTypicals = Array.isArray(manifest?.typicals);
  const standsAlone = typicalsOnTheirOwn(manifest, typicals);
  const nodeTypes = new Map();
  let noPage = 0;
  const addNode = (raw, { tracked }) => {
    const page = pageById.get(clean(raw?.pageId));
    if (!page) { noPage += 1; return; }
    const ownKey = tracked ? jobCategoryKey(raw) : null;
    const sets = aliasSets.get(ownKey);
    const aliases = sets?.size === 1 ? [...sets.values()][0] : aliasesOf(raw);
    // Two walk Categories Plot put in one stay two here: each finds its own.
    const baseKey = ownKey && sets?.size > 1 && aliases.length ? `${ownKey}|${aliases.join('|')}` : ownKey;
    const typical = tracked ? typicals.get(clean(raw.typicalCode)) : null;
    const key = baseKey && typical && (typical.door || standsAlone.has(`${ownKey}|${typical.code}`)) ? `${baseKey}|door:${typical.code} ${typical.name}` : baseKey;
    if (key && !nodeTypes.has(key)) {
      const entryId = clean(raw.library?.categoryEntryId);
      nodeTypes.set(key, {
        id: key,
        name: clean(entries.get(entryId)?.name) || clean(raw.library?.categoryName) || '',
        library_entry_id: entryId,
        ...(aliases.length ? { aliases } : {}),
        ...(key !== baseKey ? { doorType: typical.name, doorCode: typical.code } : {}),
        ...(hasTypicals ? { checklists: [] } : {}),
      });
    }
    // One list for each Typical in this Category; suiteArrival.js joins them.
    const lists = key ? nodeTypes.get(key).checklists : null;
    if (lists && !lists.some((one) => one.code === (typical?.code ?? null))) lists.push({ code: typical?.code ?? null, items: typical?.checklist ?? [] });
    if (lists && !typical && Object.values(raw.landing || {}).some(clean)) lists.find((one) => one.code === null).lands = true;
    const suiteId = tracked ? clean(raw.suiteId) : null;
    const description = tracked ? clean(raw.description) : null;
    floorFor(page).nodes.push({
      id: clean(raw.source?.nativeId) || suiteId || null,
      page_index: pageInFile.get(page) ?? 0,
      x_pct: fraction(raw.position?.x),
      y_pct: fraction(raw.position?.y),
      node_type_id: key,
      library_type_entry_id: tracked ? clean(raw.library?.typeEntryId) : null,
      library_type_name: tracked ? clean(raw.library?.typeName) : null,
      title: tracked ? clean(raw.tag) : null,
      ...(tracked && (typeof raw.notes === 'string' || Array.isArray(raw.notes)) ? { notes: raw.notes } : {}),
      ...(description ? { description } : {}),
      suite_device_id: suiteId,
      ...(tracked && list(raw.checklistAnswers).length ? { checklist_answers: raw.checklistAnswers } : {}),
      // The item's own place wins; the page gives the rest.
      building: clean(raw.building) || clean(page.building),
      wing: clean(raw.wing) || clean(page.wing),
      floor_label: normalizeJobFloorLabel(raw.floor) || normalizeJobFloorLabel(page.floor),
      location: clean(raw.location),
      // Where its cable lands: Plot's own, shown and never edited (KAL-1012).
      ...(tracked && hasTypicals ? { landing: { closet: clean(raw.landing?.closet), panel: clean(raw.landing?.panel), port: clean(raw.landing?.port) } } : {}),
      // Where Plot had it, so a send back can tell what the field changed
      // (KAL-758). Only job files carry it.
      origin_page_id: tracked ? clean(page.pageId) : null,
      ...(tracked && raw.taken && typeof raw.taken === 'object' ? { taken: raw.taken } : {}),
      // What the walk last told Plot of it, and when, for a walk that comes here by itself too.
      ...(tracked && clean(job.walkSentAt?.[raw.walk?.from]) ? { walk_said: { id: clean(job.walkIds?.[raw.walk.from]), at: clean(job.walkSentAt[raw.walk.from]), location: clean(raw.walk.location) || '', note: clean(raw.walk.note) || '', ...(Array.isArray(raw.walk.media) ? { media: raw.walk.media.map(clean).filter(Boolean), mediaAt: clean(job.walkMediaAt?.[raw.walk.from]) || clean(job.walkSentAt[raw.walk.from]) } : {}) } } : {}),
    });
  };
  for (const item of list(manifest?.items)) addNode(item, { tracked: true });
  // Plot redlines use the annotation editor. Legacy devices still count as Default nodes.
  for (const mark of list(manifest?.annotations)) {
    if (mark?.kind !== 'markup') {
      addNode(mark, { tracked: false });
      continue;
    }
    const page = pageById.get(clean(mark.pageId));
    if (!page) { noPage += 1; continue; }
    const floor = floorFor(page);
    // A link to a page of the same file goes by that page's number (KAL-1000).
    const target = pageById.get(clean(mark.link?.pageId));
    const linkPage = target && floorFor(target) === floor ? (pageInFile.get(target) ?? 0) + 1 : undefined;
    const linkTo = target && !linkPage ? { floorId: floorFor(target).id, pageNumber: (pageInFile.get(target) ?? 0) + 1 } : null;
    (floor.markups ??= []).push({ mark, pageNumber: (pageInFile.get(page) ?? 0) + 1, ...(linkPage ? { linkPage } : {}), ...(linkTo ? { linkTo } : {}) });
  }
  // A page's plan scale travels with its marks, so it stays on its page.
  for (const page of pages) {
    const inPerRealIn = page.inPerRealIn ?? page.plan?.inPerRealIn;
    if (!page.scale && !(inPerRealIn > 0)) continue;
    (floorFor(page).markups ??= []).push({ mark: { shape: 'pageScale', pageId: clean(page.pageId), scale: page.scale, inPerRealIn }, pageNumber: (pageInFile.get(page) ?? 0) + 1 });
  }

  const schedules = list(manifest?.plot?.schedules).length;
  const photoKeys = new Set(jobPhotos(manifest).map((photo) => photo.key));
  const recordings = jobRecordings(manifest);
  const broughtIn = new Set([...photoKeys, ...recordings.map((recording) => recording.key)]);
  return {
    walk: { id: clean(job.suiteJobId), name: clean(job.name) || 'Job file', ...(clean(job.note) ? { note: clean(job.note) } : {}),
      // The walk this one was duplicated from.
      ...(clean(job.copiedFrom) ? { copiedFrom: clean(job.copiedFrom), gone: list(job.gone).map(clean).filter(Boolean) } : {}),
      // The walks a Plot job was made from.
      ...(list(job.walkIds).some(clean) ? { walkIds: list(job.walkIds).map(clean).filter(Boolean) } : {}) },
    nodeTypes: [...nodeTypes.values()],
    floors,
    source: appName(manifest?.sourceApp || job.source),
    ...(clean(manifest?.exportedAt) ? { sentAt: clean(manifest.exportedAt) } : {}),
    extras: {
      // Photos go to the Project's Photos tab (KAL-960) and their device, and
      // voice notes and videos to their device (KAL-1005).
      media: list(manifest?.media).filter((m) => !broughtIn.has(clean(m?.mediaId) || clean(m?.id))).length,
      photos: photoKeys.size,
      schedules,
      riser: Boolean(manifest?.plot?.riser),
      // Plot owns the closets: Survey says they stay behind.
      ...(list(manifest?.closets).length ? { closets: manifest.closets.length } : {}),
      noPage,
    },
  };
}

/**
 * A whole Project in one job file (Walkthru's "Whole Project" send): each page
 * names the document it came from in `job`. One manifest for each of those, so
 * a document sent this way lands as it does when it is sent by itself. A job
 * file with one document comes back as it is.
 * @returns {object[]}
 */
export function splitJob(manifest) {
  const pages = list(manifest?.pages);
  const jobs = new Map();
  for (const page of pages) {
    const id = clean(page?.job?.suiteJobId);
    if (!id) return [manifest];
    if (!jobs.has(id)) jobs.set(id, { job: page.job, pages: [] });
    jobs.get(id).pages.push(page);
  }
  if (jobs.size < 2) return [manifest];
  const allMediaIds = list(manifest.media).map((entry) => clean(entry?.mediaId) || clean(entry?.id)).filter(Boolean);
  return [...jobs.values()].map(({ job, pages: own }) => {
    const ids = new Set(own.map((page) => clean(page.pageId)));
    const here = (entry) => ids.has(clean(entry?.pageId));
    const items = list(manifest.items).filter(here);
    const media = new Set(items.flatMap((item) => list(item.mediaIds)));
    return {
      ...manifest, job, pages: own, items,
      annotations: list(manifest.annotations).filter(here),
      media: list(manifest.media).filter((entry) => media.has(entry?.mediaId)),
      allMediaIds,
    };
  });
}

/** One answer for the documents of a split job, in the shape one job gives. */
export function joinJobResults(results) {
  const sum = (key) => results.reduce((total, result) => total + (Number(result[key]) || 0), 0);
  const missing = new Map();
  for (const entry of results.flatMap((result) => list(result.notInModule))) {
    const seen = missing.get(entry.nodeTypeId);
    missing.set(entry.nodeTypeId, seen ? { ...seen, count: seen.count + entry.count } : entry);
  }
  const photos = results.map((result) => result.photos).filter(Boolean);
  return {
    ...results[0],
    documents: results.flatMap((result) => list(result.documents)),
    skippedFloors: results.flatMap((result) => list(result.skippedFloors)),
    notInModule: [...missing.values()],
    added: sum('added'), updated: sum('updated'), marks: sum('marks'), marksChanged: sum('marksChanged'), goneMarks: sum('goneMarks'), scales: sum('scales'), answersLeft: sum('answersLeft'), unchanged: sum('unchanged'),
    ...(results.some((result) => result.drawings != null) ? { drawings: sum('drawings') } : {}), waiting: sum('waiting'), defaultNodes: sum('defaultNodes'), unplaced: sum('unplaced'),
    gone: [...new Set(results.flatMap((result) => list(result.gone)))], mediaOff: results.flatMap((result) => list(result.mediaOff)), mediaFailed: results.flatMap((result) => list(result.mediaFailed)),
    otherCategory: results.flatMap((result) => list(result.otherCategory)),
    deletedHere: results.flatMap((result) => list(result.deletedHere)), goneDrawings: results.flatMap((result) => list(result.goneDrawings)), closets: sum('closets'), note: results.map((result) => result.note).filter(Boolean).join(' ') || null,
    ...(results.some((result) => result.templateNotLinked) ? { templateNotLinked: true } : {}),
    ...(photos.length ? { photos: { ...photos[0], added: photos.reduce((n, p) => n + (p.added || 0), 0), failed: photos.reduce((n, p) => n + (p.failed || 0), 0) } } : {}),
  };
}

/**
 * Copies of a device share its shared id, so what one of them has says whose it is by that app's own id for it.
 * @returns {(key:string)=>({deviceIds?:string[]})} only for a device that is in the job more than once
 */
function mediaDevices(manifest) {
  const times = new Map();
  for (const item of list(manifest?.items)) times.set(clean(item?.suiteId), (times.get(clean(item?.suiteId)) || 0) + 1);
  const owners = new Map();
  for (const item of list(manifest?.items)) {
    const id = clean(item?.source?.nativeId);
    if (!id || !(times.get(clean(item.suiteId)) > 1)) continue;
    for (const key of list(item.mediaIds).map(clean).filter(Boolean)) owners.set(key, [...(owners.get(key) || []), id]);
  }
  return (key) => (owners.has(key) ? { deviceIds: owners.get(key) } : {});
}

/**
 * What a job file says each device has, to know a photo that went from one since the last send.
 * `all`: every id it lists. `out`: the ids it left out for their size or because they could not be
 * read; null when the file doesn't say, and then one that is missing may only have been left out.
 * @returns {{devices: Map<string, Array<{key:string, from:string|null}>>, all: Set<string>, out: Set<string>|null}}
 */
export function jobMediaSaid(manifest) {
  const several = mediaDevices(manifest);
  const devices = new Map();
  for (const item of list(manifest?.items)) {
    const suiteId = clean(item?.suiteId);
    if (!suiteId) continue;
    const said = list(item.mediaIds).map(clean).filter(Boolean).map((key) => ({ key, from: several(key).deviceIds ? clean(item?.source?.nativeId) : null }));
    devices.set(suiteId, [...(devices.get(suiteId) || []), ...said]);
  }
  const all = list(manifest?.media).map((media) => clean(media?.mediaId) || clean(media?.id)).concat(list(manifest?.allMediaIds)).filter(Boolean);
  return { devices, all: new Set(all), out: Array.isArray(manifest?.mediaLeftOut) ? new Set(manifest.mediaLeftOut.map(clean).filter(Boolean)) : null };
}

/** The voice notes and videos a job file holds, each with its device; a video says so in `kind`. */
export function jobRecordings(manifest) {
  const devicesOf = mediaDevices(manifest);
  const deviceByMedia = new Map(list(manifest?.items).flatMap((item) => list(item?.mediaIds).map((id) => [clean(id), clean(item?.suiteId)])));
  return list(manifest?.media).flatMap((media) => {
    const key = clean(media?.mediaId) || clean(media?.id);
    const file = clean(media?.file);
    const suiteId = clean(media?.suiteId) || deviceByMedia.get(key);
    const kind = clean(media?.kind)?.toLowerCase();
    if (!['audio', 'video'].includes(kind) || !key || !suiteId || !file || !/^media\//.test(file) || file.includes('..')) return [];
    const nativeId = media?.source?.app === 'walkthru' ? clean(media.source.nativeId) : null;
    return [{ key, file, suiteId, ...devicesOf(key), ...(kind === 'video' ? { kind } : {}), ...(nativeId ? { walkthruId: nativeId } : {}), ...(clean(media?.capturedAt) ? { createdAt: clean(media.capturedAt) } : {}) }];
  });
}

const PHOTO_FILE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;

/**
 * The photos a job file holds, in its order: each media entry of kind
 * "photo" (or with no kind and a picture file) whose file is in media/. The
 * caption is the Tag of the device it belongs to (KAL-960).
 * @returns {Array<{key:string, file:string, caption:string, suiteId?:string}>}
 */
export function jobPhotos(manifest) {
  const devicesOf = mediaDevices(manifest);
  const tagBySuiteId = new Map();
  const tagByMediaId = new Map();
  const suiteIdByMediaId = new Map();
  for (const item of list(manifest?.items)) {
    const tag = clean(item?.tag);
    const suiteId = clean(item?.suiteId);
    for (const id of list(item?.mediaIds)) if (suiteId && clean(id)) suiteIdByMediaId.set(clean(id), suiteId);
    if (!tag) continue;
    if (suiteId && !tagBySuiteId.has(suiteId)) tagBySuiteId.set(suiteId, tag);
    for (const id of list(item?.mediaIds)) {
      const mediaId = clean(id);
      if (mediaId && !tagByMediaId.has(mediaId)) tagByMediaId.set(mediaId, tag);
    }
  }
  const out = [];
  const seen = new Set();
  for (const media of list(manifest?.media)) {
    const key = clean(media?.mediaId) || clean(media?.id);
    const file = clean(media?.file);
    if (!key || !file || seen.has(key) || !/^media\//.test(file) || file.includes('..')) continue;
    const kind = clean(media?.kind)?.toLowerCase();
    if (kind ? kind !== 'photo' && kind !== 'image' : !PHOTO_FILE.test(file)) continue;
    seen.add(key);
    const caption = [tagByMediaId.get(key), tagBySuiteId.get(clean(media?.suiteId)), clean(media?.caption)].find(Boolean) || '';
    const suiteId = clean(media?.suiteId) || suiteIdByMediaId.get(key);
    out.push({ key, file, caption: caption.slice(0, 500), ...(suiteId ? { suiteId } : {}), ...devicesOf(key) });
  }
  return out;
}

/** download(path) for sendWalkToProject, reading from the job file. */
export function jobFileDownload(zip) {
  return async (path) => {
    const file = zip.file(path);
    if (!file) return { data: null, error: { message: `${path} is missing from the job file` } };
    const bytes = await file.async('uint8array');
    const data = typeof Blob === 'function' ? new Blob([bytes], { type: 'application/pdf' }) : bytes;
    return { data, error: null };
  };
}

/** What the job file held that Survey doesn't bring in yet, as one line. */
export function jobLeftOut(extras) {
  if (!extras) return '';
  const parts = [];
  if (extras.media) parts.push(`${extras.media} ${extras.media === 1 ? 'media file' : 'media files'}`);
  if (extras.schedules) parts.push(extras.schedules === 1 ? 'the Schedule' : `${extras.schedules} Schedules`);
  if (extras.riser) parts.push('the Riser');
  if (extras.noPage) parts.push(`${extras.noPage} ${extras.noPage === 1 ? 'item' : 'items'} with no page`);
  return parts.join(', ');
}
