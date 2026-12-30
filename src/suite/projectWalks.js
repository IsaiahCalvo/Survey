// Walkthru walks inside a Survey Project (KAL-595, Nightly flag 'suite').
//
// "Add from Walkthru" (KAL-594) records the walk on the Project in
// public.project_walkthroughs. The Project then shows a Walkthru tab: each walk
// with its photos, audio, video, notes and next actions, read only, and a link
// that opens the whole walk in Walkthru's read-only viewer. Everyone in the
// Project can read it, whether or not they can open the walk in Walkthru: the
// two database functions below check the Project, not the walk.

import { walkthruAppUrl } from './suiteApps.js';
import { extractWalkthruNoteText } from './walkthruNoteText.js';
import { isDrawing, isPicture } from '../../supabase/functions/_shared/suite/picturePage.js';

export const PROJECT_WALKS_EVENT = 'survey:project-walks-changed';
export const WALKTHRU_ASSETS_BUCKET = 'walkthrough-assets';

/** Remember that a walk went into a Project (sending it again just touches it). */
export async function recordProjectWalk(supabase, projectId, walkthroughId, now = new Date().toISOString()) {
  if (!supabase || !projectId || !walkthroughId) return false;
  const { error } = await supabase
    .from('project_walkthroughs')
    .upsert({ project_id: projectId, walkthrough_id: walkthroughId, updated_at: now }, { onConflict: 'project_id,walkthrough_id' });
  if (error) throw new Error(`Could not add the walk to the Project: ${error.message || error}`);
  return true;
}

export function announceProjectWalks(projectId) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PROJECT_WALKS_EVENT, { detail: { projectId } }));
}

/** The walks of one Project, newest added first, with what each holds. */
export async function listProjectWalks(supabase, projectId) {
  if (!supabase || !projectId) return [];
  const { data, error } = await supabase.rpc('list_project_walkthroughs', { p_project_id: projectId });
  if (error) throw new Error(error.message || String(error));
  return (data || []).map((row) => ({
    id: row.walkthrough_id,
    name: row.name || 'Walkthru walk',
    address: row.address || '',
    updatedAt: row.updated_at || null,
    addedAt: row.added_at || null,
    counts: {
      floors: row.floors || 0,
      nodes: row.nodes || 0,
      plainNodes: row.plain_nodes || 0,
      photos: row.photos || 0,
      videos: row.videos || 0,
      audio: row.audio || 0,
      notes: row.notes || 0,
      nextActions: row.next_actions || 0,
    },
  }));
}

/** The walks with the project each one is in, so two of one name can be told
 *  apart. A project this person can't see, or a failed read, names nothing. */
export async function nameWalkProjects(supabase, walks, projects) {
  const names = new Map((projects || []).map((project) => [project.id, project.name]));
  if (!walks.length || !names.size) return walks;
  const { data } = await Promise.resolve(supabase
    .from('project_walkthroughs')
    .select('project_id, walkthrough_id')).catch(() => ({ data: null }));
  const byWalk = new Map();
  for (const row of data || []) {
    const name = names.get(row.project_id);
    if (name) byWalk.set(row.walkthrough_id, [...(byWalk.get(row.walkthrough_id) || []), name]);
  }
  return walks.map((walk) => (byWalk.has(walk.id) ? { ...walk, projectName: byWalk.get(walk.id).join(', ') } : walk));
}

/** One walk's read-only bundle (the same shape a Walkthru share link reads). */
export async function readProjectWalk(supabase, projectId, walkthroughId) {
  const db = typeof supabase?.schema === 'function' ? supabase.schema('walkthru') : null;
  if (!db) throw new Error('This copy of Survey cannot read Walkthru walks.');
  const { data, error } = await db.rpc('get_project_walkthrough', {
    p_project_id: projectId,
    p_walkthrough_id: walkthroughId,
  });
  if (error) throw new Error(error.message || String(error));
  const row = Array.isArray(data) ? data[0] : data;
  return row?.walkthrough ? row : null;
}

const asList = (value) => (Array.isArray(value) ? value : []);

function nodeLabel(nodesById, nodeId) {
  const node = nodeId ? nodesById.get(nodeId) : null;
  const title = String(node?.title || '').trim();
  return title || null;
}

function recordingLabel(recording, index, total) {
  return total > 1 ? `Recording ${total - index}` : 'Recording';
}

function audioClipLabel(nodeName) {
  return nodeName ? `Audio at ${nodeName}` : 'Audio clip';
}

/**
 * The walk sorted into the tab's folders. Pure: dates stay as given, the
 * panel formats them.
 * @returns {{photos:Array, video:Array, audio:Array, notes:Array, nextActions:Array}}
 */
export function projectWalkFolders(bundle) {
  const nodes = asList(bundle?.nodes);
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const media = asList(bundle?.media_assets);
  const byKind = (kind) => media
    .filter((m) => m?.kind === kind)
    .map((m) => ({
      id: m.id,
      node: nodeLabel(nodesById, m.node_id),
      capturedAtMs: m.captured_at_ms ?? null,
      storagePath: m.storage_path || null,
    }));
  const recordings = asList(bundle?.audio_recordings);
  const recordingItems = recordings.map((r, i) => ({
    id: r.id,
    kind: 'recording',
    label: recordingLabel(r, i, recordings.length),
    node: null,
    startedAt: r.started_at || null,
    durationMs: r.duration_ms ?? null,
    storagePath: r.storage_path || null,
    signedUrl: r.signedUrl || r.url || null,
  }));
  const nodeAudioItems = media
    .filter((m) => m?.kind === 'audio')
    .map((m) => {
      const node = nodeLabel(nodesById, m.node_id);
      return {
        id: m.id,
        kind: 'node-audio',
        label: audioClipLabel(node),
        node,
        capturedAtMs: m.captured_at_ms ?? null,
        startedAt: m.created_at || null,
        durationMs: m.duration_ms ?? null,
        storagePath: m.storage_path || null,
        signedUrl: m.signedUrl || m.url || null,
      };
    });
  return {
    photos: byKind('photo'),
    video: byKind('video'),
    audio: [...recordingItems, ...nodeAudioItems],
    notes: asList(bundle?.notes)
      .map((n) => ({
        id: n.id,
        text: extractWalkthruNoteText(n?.text),
        node: nodeLabel(nodesById, n.node_id),
        updatedAt: n.updated_at || null,
      }))
      .filter((n) => n.text.length > 0),
    nextActions: asList(bundle?.action_items)
      .filter((a) => String(a?.title || '').trim())
      .map((a) => ({ id: a.id, title: String(a.title).trim(), done: a.status === 'done' || a.status === 'completed' })),
  };
}

function normalizeBasePdfName(name) {
  return String(name || '')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/\s+\(\d+\)$/, '')
    .trim()
    .toLowerCase();
}

/** Count visible PDF pages represented by a Walkthru page_order array. */
export function visiblePageCountFromOrder(pageOrder) {
  const entries = asList(pageOrder).filter((entry) => entry && typeof entry === 'object' && entry.hidden !== true);
  if (!entries.length) return 0;
  return entries.length;
}

function pagesFromProjectDocuments(walk, documents) {
  const docs = asList(documents);
  const walkBase = normalizeBasePdfName(walk?.name);
  if (!docs.length || !walkBase) return 0;

  const exactMatches = [];
  const floorMatches = [];
  for (const doc of docs) {
    const pageCount = Number(doc?.page_count ?? doc?.pageCount);
    if (!Number.isInteger(pageCount) || pageCount <= 0) continue;
    const base = normalizeBasePdfName(doc?.name);
    if (!base) continue;
    if (base === walkBase) exactMatches.push({ base, pageCount });
    else if (base.startsWith(`${walkBase} - `)) floorMatches.push({ base, pageCount });
  }

  const floors = Number(walk?.counts?.floors) || 0;
  if (floors <= 1 && exactMatches.length > 0) {
    return exactMatches[0].pageCount;
  }
  if (floorMatches.length > 0) {
    const uniqueByName = new Map();
    for (const item of floorMatches) {
      if (!uniqueByName.has(item.base)) uniqueByName.set(item.base, item.pageCount);
    }
    // Each of the walk's drawings is one "<walk> - <drawing>" file. More such
    // files than drawings means they are another app's sheets (Plot sends its
    // whole set under the walk's name), not the walk's pages (#2631).
    if (floors > 0 && uniqueByName.size > floors) return 0;
    let total = 0;
    for (const count of uniqueByName.values()) total += count;
    if (total > 0) return total;
  }
  if (exactMatches.length > 0) return exactMatches[0].pageCount;
  return 0;
}

/**
 * Resolve the Walkthru tab card's page/drawing summary (#1874).
 * Never mislabels `counts.floors` as "1 page" when the imported PDF has
 * multiple pages (or when page count is unknown).
 * @returns {{ floors: number, pages: number|null, label: string }}
 */
export function resolveWalkPageSummary({ walk, bundle = null, documents = [] } = {}) {
  const floors = Math.max(
    Number(walk?.counts?.floors) || 0,
    asList(bundle?.floors).length,
  );
  const explicitPages = Number(walk?.counts?.pages);
  const docPages = pagesFromProjectDocuments(walk, documents);
  const orderPages = visiblePageCountFromOrder(bundle?.walkthrough?.page_order ?? walk?.pageOrder);
  const resolvedPages = (Number.isInteger(explicitPages) && explicitPages > 0)
    ? explicitPages
    : (docPages > 0 ? docPages : (orderPages > 0 ? orderPages : null));

  if (resolvedPages != null) {
    const pagePart = `${resolvedPages} ${resolvedPages === 1 ? 'page' : 'pages'}`;
    const label = floors > 1
      ? `${floors} ${floors === 1 ? 'drawing' : 'drawings'} · ${pagePart}`
      : pagePart;
    return { floors, pages: resolvedPages, label };
  }

  return {
    floors,
    pages: null,
    label: `${floors} ${floors === 1 ? 'drawing' : 'drawings'}`,
  };
}

/** Create a signed URL for a Walkthru media asset or audio recording. */
export async function getWalkthruMediaSignedUrl(client, storagePath, ttlSeconds = 3600) {
  if (!client?.storage || !storagePath) return null;
  const { data, error } = await client.storage
    .from(WALKTHRU_ASSETS_BUCKET)
    .createSignedUrl(storagePath, ttlSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/**
 * The walk's own page count, from its drawings (#2631): a walk that came
 * through Plot has only Plot's sheets in the Project, and Walkthru saves a
 * page order only once a page changed. Reads each PDF's page tree by range,
 * not the whole file. Null when a drawing can't be read.
 */
export async function countWalkPages(client, bundle, loadPdfjs) {
  const floors = asList(bundle?.floors).map((floor) => ({
    ...floor,
    asset: asList(floor?.floor_assets).find((asset) => asset?.id === floor.active_asset_id) || null,
  })).filter((floor) => isDrawing(floor.asset));
  if (!floors.length) return null;
  try {
    const [{ summarizeWalkPreview }, pdfjsLib] = await Promise.all([import('./walkthruHandoff.js'), loadPdfjs()]);
    const counted = await Promise.all(floors.map(async (floor) => {
      if (isPicture(floor.asset)) return { ...floor, page_count: 1 };
      const url = await getWalkthruMediaSignedUrl(client, floor.asset.storage_path);
      if (!url) throw new Error('This drawing cannot be read.');
      const task = pdfjsLib.getDocument({ url, disableAutoFetch: true, disableStream: true, isEvalSupported: false });
      try {
        return { ...floor, page_count: (await task.promise).numPages };
      } finally {
        await task.destroy();
      }
    }));
    // Pages hidden, copied or added in Walkthru count as the walk shows them.
    return summarizeWalkPreview({ floors: counted, pageOrder: bundle.walkthrough?.page_order }).pages || null;
  } catch {
    return null;
  }
}

/** Where the walk opens: Walkthru's read-only viewer for Project members. */
export function projectWalkUrl(channel, projectId, walkthroughId) {
  return `${walkthruAppUrl(channel)}/survey-projects/${encodeURIComponent(projectId)}/walks/${encodeURIComponent(walkthroughId)}`;
}

/** "3:05" from milliseconds; '' when unknown. */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
