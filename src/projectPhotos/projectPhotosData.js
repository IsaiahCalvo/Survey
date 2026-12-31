/* Data for the project Photos tab (projectPhotos.js has the rules). Reads and
   writes public.project_photos and public.project_photo_links (migration
   20261114120000_project_photos.sql) and the private `project-photos`
   bucket. Signed URLs are cached per path for most of their life. */
import { inIdChunks } from '../utils/inIdChunks.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { normalizeMediaMime, preparePhotoForUpload } from '../services/surveyMediaService';
import { writeRefusedError } from '../lib/writeRefused.js';
import { onSurveyMediaQueueChange } from '../services/surveyMediaUploadQueue.js';
import { showToast } from '../utils/toast';
import { failureWords } from '../utils/failureWords.js';
import {
  PHOTO_LIVE_TABLES, applyLivePhoto, applyLivePhotoLink, applySavedMarkup,
} from '../projectItems/projectLiveSync.js';
import { useProjectLive } from '../projectItems/useProjectLive.js';
import {
  PHOTO_MAX_BYTES, PROJECT_PHOTOS_BUCKET, isUuid, markedPhotoPath, photoMimeAllowed, shownPath,
} from './projectPhotos.js';
import {
  PHOTO_COLUMNS, deviceOnline, flushWaitingProjectPhotos, listWaitingProjectPhotos, mergeWaitingPhotos,
  deleteWaitingProjectPhotos, isWaitingPhotoDeleted, onWaitingPhotoUploaded, pendingPhotoRow, photoQueueId,
  holdProjectPhotoWhileSending, sendProjectPhoto,
} from './projectPhotosOffline.js';
const SIGNED_SECONDS = 3600;
const urlCache = new Map(); // path -> { url, until }

const pendingUrls = new Map(); // waiting photo id -> object URL of its blob

// Who is adding, for "Uploaded by" on a photo still waiting. Read from the
// saved session; never waits long for a signal.
// A queued photo whose row already reached the server, and the server delete
// did not go through (no signal, or refused).
const WAITING_DELETE_FAILED = 'This photo is already uploaded and could not be deleted just now. Try again when you have signal.';

async function sessionUserId(client) {
  try {
    const res = await Promise.race([
      client.auth.getSession(),
      new Promise((resolve) => { setTimeout(() => resolve(null), 1000); }),
    ]);
    return res?.data?.session?.user?.id || null;
  } catch (_e) {
    return null;
  }
}

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

/** Signed URLs for many paths in one call; cached until 5 minutes before expiry. */
export async function signPhotoUrls(paths, { client = defaultClient } = {}) {
  const now = Date.now();
  const out = new Map();
  const need = [];
  for (const p of new Set((paths || []).filter(Boolean))) {
    const hit = urlCache.get(p);
    if (hit && hit.until > now) out.set(p, hit.url);
    else need.push(p);
  }
  for (let i = 0; i < need.length; i += 100) {
    const chunk = need.slice(i, i + 100);
    const { data, error } = await client.storage.from(PROJECT_PHOTOS_BUCKET).createSignedUrls(chunk, SIGNED_SECONDS);
    if (error) continue;
    for (const row of data || []) {
      if (!row?.signedUrl || !row.path) continue;
      urlCache.set(row.path, { url: row.signedUrl, until: now + (SIGNED_SECONDS - 300) * 1000 });
      out.set(row.path, row.signedUrl);
    }
  }
  return out;
}

export function useProjectPhotos({ projectId, enabled = true, client = defaultClient } = {}) {
  const live = Boolean(enabled && isUuid(projectId) && client && isSupabaseAvailable());
  const [photos, setPhotos] = useState([]);
  const [links, setLinks] = useState([]); // { photo_id, item_id }
  const [urls, setUrls] = useState(() => new Map());
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState(null);
  // Photos added with no signal, waiting on this device (#2457).
  const [waiting, setWaiting] = useState([]);
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  // Waiting photos that just reached the server: a list read that started
  // before their row or link was added must not hide them again
  // (id -> { row, itemId, at }).
  const justUploaded = useRef(new Map());
  const photosRef = useRef(photos);
  photosRef.current = photos;
  // A project can be closed and reopened before its old requests finish.
  // Track each visit separately, including client and access changes.
  const visit = useMemo(() => ({ active: false, read: 0, version: 0, waitingRead: 0, photoVersion: 0, rows: [], writes: new Map() }),
    [client, live, projectId]);
  const replaceLinks = useCallback((rows) => {
    if (!visit.active) return;
    visit.rows = rows;
    visit.version++;
    setLinks(rows);
  }, [visit]);

  const signFor = useCallback(async (rows) => {
    const map = await signPhotoUrls(rows.map(shownPath), { client });
    if (!visit.active) return;
    setUrls((cur) => {
      const next = new Map(cur);
      for (const [k, v] of map) next.set(k, v);
      // null: asked for and not given (no signal), so the tile stops waiting.
      for (const row of rows) { const path = shownPath(row); if (path && !next.has(path)) next.set(path, null); }
      return next;
    });
  }, [client, visit]);

  const reload = useCallback(async () => {
    if (!live || !visit.active) return;
    const forProject = projectId;
    const read = ++visit.read;
    const version = visit.version;
    const photoVersion = visit.photoVersion;
    // Preserve live changes during this read without dropping the other rows.
    const changes = [];
    visit.changes = changes;
    try {
      const [ph, ln] = await Promise.all([
        client.from('project_photos').select(PHOTO_COLUMNS).eq('project_id', forProject)
          .order('created_at', { ascending: false }).limit(5000),
        client.from('project_photo_links').select('photo_id, item_id').eq('project_id', forProject).limit(20000),
      ]);
      if (!visit.active || read !== visit.read) return;
      if (ph.error) { setError(ph.error.message || 'load failed'); setLoading(false); return; }
      setError(ln.error ? ln.error.message || 'Photo links could not be loaded.' : null);
      const nextPhotos = (ph.data || []).filter(Boolean);
      const nextLinks = ln.error ? [] : (ln.data || []).filter(Boolean);
      const onServer = new Set(nextPhotos.map((p) => p.id));
      for (const [id, { row, itemId, at }] of justUploaded.current) {
        const linkSeen = !itemId || nextLinks.some((l) => l.photo_id === id && l.item_id === itemId);
        if (row.project_id !== forProject || Date.now() - at > 60000 || isWaitingPhotoDeleted(id) || (onServer.has(id) && linkSeen)) {
          justUploaded.current.delete(id);
          continue;
        }
        if (!onServer.has(id)) nextPhotos.unshift(row);
        if (!linkSeen) nextLinks.push({ photo_id: id, item_id: itemId });
      }
      let currentPhotos = nextPhotos;
      let currentLinks = nextLinks;
      for (const [table, payload] of changes) {
        if (table === 'project_photos') currentPhotos = applyLivePhoto(currentPhotos, payload, { projectId }).photos;
        currentLinks = applyLivePhotoLink(currentLinks, table, payload, { projectId });
      }
      if (photoVersion === visit.photoVersion) setPhotos(currentPhotos);
      if (!ln.error && version === visit.version) replaceLinks(currentLinks);
      setLoading(false);
      signFor(currentPhotos).catch(() => {});
    } catch (err) {
      if (!visit.active || read !== visit.read) return;
      setError(err?.message || 'load failed');
      setLoading(false);
    } finally {
      if (visit.changes === changes) visit.changes = null;
    }
  }, [client, live, projectId, signFor, visit, replaceLinks]);

  const refreshWaiting = useCallback(async () => {
    const forProject = projectId;
    if (!visit.active) return;
    const read = ++visit.waitingRead;
    const items = live ? await listWaitingProjectPhotos(forProject) : [];
    if (!visit.active || read !== visit.waitingRead) return;
    const rows = items.map((item) => pendingPhotoRow(forProject, item));
    setWaiting(rows);
    setUrls((cur) => {
      let next = cur;
      for (const row of rows) {
        if (next.get(row.path) || !row._blob) continue;
        let url = pendingUrls.get(row.id);
        if (!url) {
          try { url = URL.createObjectURL(row._blob); } catch (_e) { continue; }
          pendingUrls.set(row.id, url);
        }
        if (next === cur) next = new Map(cur);
        next.set(row.path, url);
      }
      return next;
    });
  }, [live, projectId, visit]);

  const flushWaiting = useCallback(() => {
    if (!live || !deviceOnline()) return;
    flushWaitingProjectPhotos(projectId, {
      client,
      onDropped: (_item, err) => showToast(failureWords('Survey couldn’t upload a photo that was waiting', err, { alwaysSay: true }), 'error'),
      onLinkDropped: () => showToast('A photo that was waiting is in project Photos, but Survey could not add it to its issue or task.', 'error'),
    }).catch(() => {});
  }, [client, live, projectId]);

  useEffect(() => {
    setPhotos([]); setLinks([]); setWaiting([]); setError(null); setUrls(new Map());
    justUploaded.current.clear();
    visit.rows = [];
    if (!live) { setLoading(false); return undefined; }
    visit.active = true;
    setLoading(true);
    reload();
    refreshWaiting();
    flushWaiting();
    const onVisible = () => { if (document.visibilityState === 'visible') { reload(); flushWaiting(); } };
    const onOnline = () => { reload(); flushWaiting(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    // A signal can come back without an online event (a captive portal, a
    // server hiccup): try again now and then while photos wait.
    const timer = setInterval(() => { if (waitingRef.current.length) flushWaiting(); }, 30000);
    const offQueue = onSurveyMediaQueueChange((docId) => { if (docId === photoQueueId(projectId)) refreshWaiting(); });
    const offUploaded = onWaitingPhotoUploaded((forProject, row, itemId, blob) => {
      if (!visit.active || forProject !== projectId || !row || isWaitingPhotoDeleted(row.id)) return;
      justUploaded.current.set(row.id, { row, itemId: itemId || null, at: Date.now() });
      setPhotos((cur) => [row, ...cur.filter((p) => p.id !== row.id)]);
      if (itemId && !visit.rows.some(l => l.photo_id === row.id && l.item_id === itemId)) {
        replaceLinks([...visit.rows, { photo_id: row.id, item_id: itemId }]);
      }
      // Keep showing the blob on hand: no blank tile while a signed URL loads.
      const url = pendingUrls.get(row.id) || (blob ? (() => { try { return URL.createObjectURL(blob); } catch (_e) { return null; } })() : null);
      pendingUrls.delete(row.id);
      if (url) setUrls((cur) => new Map(cur).set(row.path, url));
      else signFor([row]).catch(() => {});
    });
    return () => {
      visit.active = false;
      visit.read++;
      visit.waitingRead++;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
      offQueue();
      offUploaded();
    };
  }, [live, reload, refreshWaiting, flushWaiting, projectId, signFor, visit, replaceLinks]);

  // In the upload queue. Such a photo shows as waiting even once its row has
  // reached the server, until the queue lets go of it, so a delete or unlink
  // of it always goes through dropWaiting.
  const stillWaiting = useCallback((id) => waitingRef.current.some((p) => p.id === id), []);

  /** A waiting photo deleted here: off the device, and off the server and
     this list too if it reached the server a moment ago. */
  const dropWaiting = useCallback(async (ids) => {
    if (!ids.length) return [];
    const onServer = photosRef.current.filter((p) => ids.includes(p.id)).map((p) => p.id);
    const { kept = [] } = (await deleteWaitingProjectPhotos(client, projectId, ids, { onServer })) || {};
    // A photo already on the server that the delete did not take stays, as a
    // normal photo, so the person can try again.
    const gone = ids.filter((id) => !kept.includes(id));
    if (!visit.active) return kept;
    visit.photoVersion++;
    for (const id of gone) justUploaded.current.delete(id);
    setPhotos((cur) => cur.filter((p) => !gone.includes(p.id)));
    replaceLinks(visit.rows.filter((l) => !gone.includes(l.photo_id)));
    return kept;
  }, [client, projectId, visit, replaceLinks]);

  // Keep confirmed links visible while saving. Overlapping edits wait for
  // each other and recheck membership. Independent photos can save in parallel.
  const changeLinks = useCallback(async (ids, itemId, adding) => {
    if (!live || !visit.active || !itemId) return { error: 'Open the project and try again.' };
    const photos = [...new Set((ids || []).filter(Boolean))];
    const keys = photos.map(id => itemId + ':' + id);
    const pending = Promise.all(keys.map(key => visit.writes.get(key))).then(async () => {
      if (!visit.active) return { error: 'The project changed.' };
      const have = new Set(visit.rows.filter(row => row.item_id === itemId).map(row => row.photo_id));
      const changed = new Set(photos.filter(id => have.has(id) !== adding));
      if (!changed.size) return { error: null };
      const rows = [...changed].map(photo_id => ({ photo_id, item_id: itemId }));
      const table = client.from('project_photo_links');
      const result = adding
        ? await table.insert(rows.map(row => ({ ...row, project_id: projectId })))
        : await table.delete().eq('project_id', projectId).eq('photo_id', photos[0]).eq('item_id', itemId)
          .select('photo_id, item_id');
      const error = adding ? result.error : writeRefusedError(result);
      if (error) throw error;
      if (!adding && !result.data?.some(row => row.photo_id === photos[0] && row.item_id === itemId)) {
        return { error: 'The link was not removed. Check your access and try again.' };
      }
      if (!visit.active) return { error: null };
      // A reload or another edit may have completed during the request.
      const rest = visit.rows.filter(row => row.item_id !== itemId || !changed.has(row.photo_id));
      if (!adding) {
        const fresh = justUploaded.current.get(photos[0]);
        if (fresh?.itemId === itemId) justUploaded.current.set(photos[0], { ...fresh, itemId: null });
      }
      replaceLinks(adding ? [...rest, ...rows] : rest);
      return { error: null };
    }).catch(err => ({ error: err?.message || 'Try again.' }));
    for (const key of keys) visit.writes.set(key, pending);
    try {
      return await pending;
    } finally {
      for (const key of keys) if (visit.writes.get(key) === pending) visit.writes.delete(key);
    }
  }, [client, live, projectId, visit, replaceLinks]);

  const link = useCallback((photoIds, itemId) => {
    if (photoIds?.some(stillWaiting)) return { error: 'Wait for these photos to upload first.' };
    return changeLinks(photoIds, itemId, true);
  }, [changeLinks, stillWaiting]);

  const unlink = useCallback(async (photoId, itemId) => {
    if (!live || !visit.active) return { error: 'Open the project and try again.' };
    if (stillWaiting(photoId)) {
      const kept = await dropWaiting([photoId]);
      return { error: kept.length ? WAITING_DELETE_FAILED : null };
    }
    return changeLinks([photoId], itemId, false);
  }, [live, visit, stillWaiting, dropWaiting, changeLinks]);

  // Photos other people add, mark up or delete show live (projectLiveSync.js).
  // A photo deleted here while it was still waiting is never put back by its
  // own late insert. A picture this screen already shows (a photo added here
  // shows its own blob) is not signed again.
  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  useProjectLive({
    client, projectId, enabled: live, tables: PHOTO_LIVE_TABLES, reload,
    onChange: (table, payload) => {
      if (!visit.active) return;
      if (table === 'project_photos') {
        const id = payload?.new?.id;
        if (id && isWaitingPhotoDeleted(id)) return;
        const { sign } = applyLivePhoto(photosRef.current, payload, { projectId });
        setPhotos((cur) => applyLivePhoto(cur, payload, { projectId }).photos);
        const need = sign.filter((p) => !urlsRef.current.has(shownPath(p)));
        if (need.length) signFor(need).catch(() => {});
      }
      visit.changes?.push([table, payload]);
      const cur = visit.rows;
      const next = applyLivePhotoLink(cur, table, payload, { projectId });
      if (next !== cur) {
        visit.rows = next;
        setLinks(next);
      }
    },
  });

  /** Shrink (max edge per survey media rules, GPS stripped), upload, add the
     row; when itemId is given, link it too. With no signal the photo waits on
     this device and uploads later. Returns { photo, queued? } or { error }. */
  const add = useCallback(async (file, { itemId } = {}) => {
    if (!live || !visit.active) return { error: 'offline' };
    const mime0 = normalizeMediaMime(file?.type, file?.name);
    if (!String(mime0 || '').startsWith('image/')) return { error: `"${file?.name || 'That file'}" is not a photo.` };
    const unreadable = { error: `"${file?.name || 'This photo'}" could not be read on this device. Try a JPEG or PNG.` };
    let prepared;
    try {
      prepared = await preparePhotoForUpload(file, mime0);
    } catch {
      return unreadable; // an SVG's canvas refuses to be read back (#2580)
    }
    const { blob, mime, width, height } = prepared;
    // No size means nothing here could decode it: a cut-off JPEG, or text
    // named .jpg, would only ever show a blank tile (#2558).
    if (!photoMimeAllowed(mime) || !width || !height) return prepared.noReader ? { error: prepared.noReader } : unreadable;
    if (blob.size > PHOTO_MAX_BYTES) return { error: `"${file?.name || 'This photo'}" is over 10 MB.` };
    const id = newId();
    const copy = holdProjectPhotoWhileSending({
      projectId, photoId: id, itemId: itemId || null, blob, mime, width, height, uploadedBy: await sessionUserId(client),
    });
    const sent = deviceOnline()
      ? await sendProjectPhoto(client, { projectId, photoId: id, blob, mime, width, height })
      : { error: 'offline', noSignal: true };
    if (sent.error && sent.noSignal) {
      // No signal: keep it on this device (same id, so a file the try did
      // store is found again), show it now, upload on reconnect.
      try {
        const row = await copy.wait();
        await refreshWaiting();
        return { photo: row, queued: true };
      } catch (e) {
        return { error: e?.message || sent.error };
      }
    }
    if (sent.error) { void copy.sent(); return { error: sent.error }; }
    const data = sent.row;
    const path = data.path;
    if (visit.active) {
      visit.photoVersion++;
      setPhotos((cur) => [data, ...cur.filter((p) => p.id !== data.id)]);
      // The blob is on hand: show it at once, no signed-URL round trip.
      try {
        const local = URL.createObjectURL(blob);
        setUrls((cur) => new Map(cur).set(path, local));
      } catch (_e) { signFor([data]); }
    }
    if (itemId) {
      const linked = await link([id], itemId);
      void copy.sent();
      if (linked.error) return { photo: data, error: 'The photo is in the project gallery. It was not attached to the item. ' + linked.error };
    } else void copy.sent();
    return { photo: data };
  }, [client, live, projectId, refreshWaiting, signFor, visit, link]);

  /** Save markup as a new marked copy (PNG blob), then drop the old copy. */
  const saveMarkup = useCallback(async (photoId, pngBlob) => {
    const before = photosRef.current.find((p) => p.id === photoId);
    if (!live || !before) return { error: 'offline' };
    const next = markedPhotoPath(projectId, photoId, before.marked_path);
    const up = await client.storage.from(PROJECT_PHOTOS_BUCKET).upload(next, pngBlob, { contentType: 'image/png', upsert: true });
    if (up.error) return { error: up.error.message || 'upload failed' };
    const answer = await client.from('project_photos').update({ marked_path: next })
      .eq('id', photoId).select(PHOTO_COLUMNS).single();
    const { data } = answer;
    const err = writeRefusedError(answer);
    if (err) {
      await client.storage.from(PROJECT_PHOTOS_BUCKET).remove([next]).catch(() => {});
      return { error: err.message || 'save failed' };
    }
    if (before.marked_path && before.marked_path !== next) {
      client.storage.from(PROJECT_PHOTOS_BUCKET).remove([before.marked_path]).catch(() => {});
    }
    if (!visit.active) return { photo: data };
    visit.photoVersion++;
    // Laid on only while the row still shows the copy this save replaced
    // (applySavedMarkup), so the old file deleted above never stays on screen.
    setPhotos((cur) => applySavedMarkup(cur, data, { was: before.marked_path }));
    try { setUrls((cur) => new Map(cur).set(next, URL.createObjectURL(pngBlob))); } catch (_e) { signFor([data]); }
    return { photo: data };
  }, [client, live, projectId, signFor, visit, replaceLinks]);

  /** Back to the clean photo (the original was never touched). */
  const clearMarkup = useCallback(async (photoId) => {
    const before = photosRef.current.find((p) => p.id === photoId);
    if (!live || !before?.marked_path) return { error: null };
    const answer = await client.from('project_photos').update({ marked_path: null })
      .eq('id', photoId).select(PHOTO_COLUMNS).single();
    const { data } = answer;
    const err = writeRefusedError(answer);
    if (err) return { error: err.message || 'save failed' };
    client.storage.from(PROJECT_PHOTOS_BUCKET).remove([before.marked_path]).catch(() => {});
    if (!visit.active) return { photo: data };
    visit.photoVersion++;
    setPhotos((cur) => applySavedMarkup(cur, data, { was: before.marked_path }));
    signFor([data]);
    return { photo: data };
  }, [client, live, signFor, visit]);

  /** Delete rows first (links go with them), then their files. */
  const remove = useCallback(async (allIds) => {
    if (!live || !allIds?.length) return { error: null };
    // A deleted photo is never put back by a list read that started earlier.
    for (const id of allIds) justUploaded.current.delete(id);
    // A photo still waiting on this device: drop it here (and on the server,
    // in case its row got there a moment ago).
    const onDevice = allIds.filter(stillWaiting);
    const ids = allIds.filter((id) => !onDevice.includes(id));
    const kept = await dropWaiting(onDevice);
    const keptError = kept.length ? WAITING_DELETE_FAILED : null;
    if (!ids.length) return { error: keptError };
    const before = photosRef.current;
    const gone = before.filter((p) => ids.includes(p.id));
    // The panel already hides pending rows. Preserve photos and links until
    // the server confirms which deletes succeeded, even if a reload fails.
    const { data, error: err } = await inIdChunks(ids, (chunk) => client.from('project_photos').delete().in('id', chunk).select('id'));
    const deleted = new Set((data || []).map((r) => r.id));
    if (deleted.size && visit.active) {
      visit.photoVersion++;
      setPhotos((cur) => cur.filter((p) => !deleted.has(p.id)));
      replaceLinks(visit.rows.filter((l) => !deleted.has(l.photo_id)));
    }
    if (err || deleted.size !== ids.length) {
      await reload();
      if (deleted.size) {
        const files = gone.filter((p) => deleted.has(p.id)).flatMap((p) => [p.path, p.marked_path].filter(Boolean));
        if (files.length) client.storage.from(PROJECT_PHOTOS_BUCKET).remove(files).catch(() => {});
      }
      return { error: err?.message || 'Only the person who added a photo, or the project owner, can delete it.' };
    }
    const files = gone.flatMap((p) => [p.path, p.marked_path].filter(Boolean));
    if (files.length) client.storage.from(PROJECT_PHOTOS_BUCKET).remove(files).catch(() => {});
    return { error: keptError };
  }, [client, dropWaiting, live, reload, stillWaiting, replaceLinks, visit]);

  // Waiting photos show beside the server's, with their item links.
  const shownPhotos = useMemo(
    () => mergeWaitingPhotos(photos, waiting).filter((p) => !isWaitingPhotoDeleted(p.id)),
    [photos, waiting],
  );
  const shownLinks = useMemo(() => {
    const extra = waiting
      .filter((p) => p.pendingItemId && !links.some((l) => l.photo_id === p.id && l.item_id === p.pendingItemId))
      .map((p) => ({ photo_id: p.id, item_id: p.pendingItemId }));
    return extra.length ? [...links, ...extra] : links;
  }, [links, waiting]);

  return {
    live, photos: shownPhotos, links: shownLinks, urls, loading, error, reload, add, saveMarkup, clearMarkup, remove, link, unlink,
  };
}

/** Fetch a photo's bytes (for download / zip). */
export async function downloadPhotoBlob(path, { client = defaultClient } = {}) {
  const { data, error } = await client.storage.from(PROJECT_PHOTOS_BUCKET).download(path);
  return error ? { error: error.message } : { blob: data };
}
