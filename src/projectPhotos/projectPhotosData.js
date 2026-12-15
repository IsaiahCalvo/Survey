/* Data for the project Photos tab (projectPhotos.js has the rules). Reads and
   writes public.project_photos and public.project_photo_links (migration
   20261114120000_project_photos.sql) and the private `project-photos`
   bucket. Signed URLs are cached per path for most of their life. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { normalizeMediaMime, preparePhotoForUpload } from '../services/surveyMediaService';
import { writeRefusedError } from '../lib/writeRefused.js';
import { onSurveyMediaQueueChange } from '../services/surveyMediaUploadQueue.js';
import { showToast } from '../utils/toast';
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
  queueProjectPhoto, sendProjectPhoto,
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
  const projectRef = useRef(projectId);
  projectRef.current = projectId;

  const signFor = useCallback(async (rows) => {
    const map = await signPhotoUrls(rows.map(shownPath), { client });
    setUrls((cur) => {
      const next = new Map(cur);
      for (const [k, v] of map) next.set(k, v);
      return next;
    });
  }, [client]);

  const reload = useCallback(async () => {
    if (!live) return;
    const forProject = projectId;
    try {
      const [ph, ln] = await Promise.all([
        client.from('project_photos').select(PHOTO_COLUMNS).eq('project_id', forProject)
          .order('created_at', { ascending: false }).limit(5000),
        client.from('project_photo_links').select('photo_id, item_id').eq('project_id', forProject).limit(20000),
      ]);
      if (projectRef.current !== forProject) return;
      if (ph.error) { setError(ph.error.message || 'load failed'); setLoading(false); return; }
      setError(null);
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
      setPhotos(nextPhotos);
      setLinks(nextLinks);
      setLoading(false);
      signFor(nextPhotos).catch(() => {});
    } catch (err) {
      if (projectRef.current !== forProject) return;
      setError(err?.message || 'load failed');
      setLoading(false);
    }
  }, [client, live, projectId, signFor]);

  const refreshWaiting = useCallback(async () => {
    const forProject = projectId;
    const items = live ? await listWaitingProjectPhotos(forProject) : [];
    if (projectRef.current !== forProject) return;
    const rows = items.map((item) => pendingPhotoRow(forProject, item));
    setWaiting(rows);
    setUrls((cur) => {
      let next = cur;
      for (const row of rows) {
        if (next.has(row.path) || !row._blob) continue;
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
  }, [live, projectId]);

  const flushWaiting = useCallback(() => {
    if (!live || !deviceOnline()) return;
    flushWaitingProjectPhotos(projectId, {
      client,
      onDropped: (_item, err) => showToast(`Survey could not upload a photo that was waiting. ${err?.message || ''}`.trim(), 'error'),
      onLinkDropped: () => showToast('A photo that was waiting is in project Photos, but Survey could not add it to its issue or task.', 'error'),
    }).catch(() => {});
  }, [client, live, projectId]);

  useEffect(() => {
    setPhotos([]); setLinks([]); setWaiting([]);
    if (!live) { setLoading(false); return undefined; }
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
      if (forProject !== projectRef.current || !row || isWaitingPhotoDeleted(row.id)) return;
      justUploaded.current.set(row.id, { row, itemId: itemId || null, at: Date.now() });
      setPhotos((cur) => [row, ...cur.filter((p) => p.id !== row.id)]);
      if (itemId) setLinks((cur) => (cur.some((l) => l.photo_id === row.id && l.item_id === itemId) ? cur : [...cur, { photo_id: row.id, item_id: itemId }]));
      // Keep showing the blob on hand: no blank tile while a signed URL loads.
      const url = pendingUrls.get(row.id) || (blob ? (() => { try { return URL.createObjectURL(blob); } catch (_e) { return null; } })() : null);
      pendingUrls.delete(row.id);
      if (url) setUrls((cur) => new Map(cur).set(row.path, url));
      else signFor([row]).catch(() => {});
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
      offQueue();
      offUploaded();
    };
  }, [live, reload, refreshWaiting, flushWaiting, projectId, signFor]);

  // Photos other people add, mark up or delete show live (projectLiveSync.js).
  // A photo deleted here while it was still waiting is never put back by its
  // own late insert. A picture this screen already shows (a photo added here
  // shows its own blob) is not signed again.
  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  useProjectLive({
    client, projectId, enabled: live, tables: PHOTO_LIVE_TABLES, reload,
    onChange: (table, payload) => {
      if (table === 'project_photos') {
        const id = payload?.new?.id;
        if (id && isWaitingPhotoDeleted(id)) return;
        const { sign } = applyLivePhoto(photosRef.current, payload, { projectId });
        setPhotos((cur) => applyLivePhoto(cur, payload, { projectId }).photos);
        const need = sign.filter((p) => !urlsRef.current.has(shownPath(p)));
        if (need.length) signFor(need).catch(() => {});
      }
      setLinks((cur) => applyLivePhotoLink(cur, table, payload, { projectId }));
    },
  });

  /** Shrink (max edge per survey media rules, GPS stripped), upload, add the
     row; when itemId is given, link it too. With no signal the photo waits on
     this device and uploads later. Returns { photo, queued? } or { error }. */
  const add = useCallback(async (file, { itemId } = {}) => {
    if (!live) return { error: 'offline' };
    const mime0 = normalizeMediaMime(file?.type, file?.name);
    if (!String(mime0 || '').startsWith('image/')) return { error: `"${file?.name || 'That file'}" is not a photo.` };
    let prepared;
    try {
      prepared = await preparePhotoForUpload(file, mime0);
    } catch (e) {
      return { error: e?.message || 'This photo could not be read.' };
    }
    const { blob, mime, width, height } = prepared;
    if (!photoMimeAllowed(mime)) return { error: `"${file?.name || 'This photo'}" could not be read on this device. Try a JPEG or PNG.` };
    if (blob.size > PHOTO_MAX_BYTES) return { error: `"${file?.name || 'This photo'}" is over 10 MB.` };
    const id = newId();
    const sent = deviceOnline()
      ? await sendProjectPhoto(client, { projectId, photoId: id, blob, mime, width, height })
      : { error: 'offline', noSignal: true };
    if (sent.error && sent.noSignal) {
      // No signal: keep it on this device (same id, so a file the try did
      // store is found again), show it now, upload on reconnect.
      try {
        const row = await queueProjectPhoto({
          projectId, photoId: id, itemId: itemId || null, blob, mime, width, height, uploadedBy: await sessionUserId(client),
        });
        await refreshWaiting();
        return { photo: row, queued: true };
      } catch (e) {
        return { error: e?.message || sent.error };
      }
    }
    if (sent.error) return { error: sent.error };
    const data = sent.row;
    const path = data.path;
    if (projectRef.current === projectId) {
      setPhotos((cur) => [data, ...cur.filter((p) => p.id !== data.id)]);
      // The blob is on hand: show it at once, no signed-URL round trip.
      try {
        const local = URL.createObjectURL(blob);
        setUrls((cur) => new Map(cur).set(path, local));
      } catch (_e) { signFor([data]); }
    }
    if (itemId) {
      const linked = await client.from('project_photo_links').insert({ photo_id: id, item_id: itemId, project_id: projectId });
      if (!linked.error) setLinks((cur) => [...cur, { photo_id: id, item_id: itemId }]);
    }
    return { photo: data };
  }, [client, live, projectId, refreshWaiting, signFor]);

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
    // Laid on only while the row still shows the copy this save replaced
    // (applySavedMarkup), so the old file deleted above never stays on screen.
    setPhotos((cur) => applySavedMarkup(cur, data, { was: before.marked_path }));
    try { setUrls((cur) => new Map(cur).set(next, URL.createObjectURL(pngBlob))); } catch (_e) { signFor([data]); }
    return { photo: data };
  }, [client, live, projectId, signFor]);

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
    setPhotos((cur) => applySavedMarkup(cur, data, { was: before.marked_path }));
    signFor([data]);
    return { photo: data };
  }, [client, live, signFor]);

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
    for (const id of gone) justUploaded.current.delete(id);
    setPhotos((cur) => cur.filter((p) => !gone.includes(p.id)));
    setLinks((cur) => cur.filter((l) => !gone.includes(l.photo_id)));
    return kept;
  }, [client, projectId]);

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
    setPhotos((cur) => cur.filter((p) => !ids.includes(p.id)));
    setLinks((cur) => cur.filter((l) => !ids.includes(l.photo_id)));
    const { data, error: err } = await client.from('project_photos').delete().in('id', ids).select('id');
    const deleted = new Set((data || []).map((r) => r.id));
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
  }, [client, dropWaiting, live, reload, stillWaiting]);

  const link = useCallback(async (photoIds, itemId) => {
    if (!live || !itemId) return { error: null };
    const have = new Set(links.filter((l) => l.item_id === itemId).map((l) => l.photo_id));
    // A photo still waiting on this device can't be linked on the server yet.
    for (const p of waitingRef.current) if (stillWaiting(p.id)) have.add(p.id);
    const add2 = (photoIds || []).filter((id) => !have.has(id));
    if (!add2.length) return { error: null };
    setLinks((cur) => [...cur, ...add2.map((photo_id) => ({ photo_id, item_id: itemId }))]);
    const { error: err } = await client.from('project_photo_links')
      .insert(add2.map((photo_id) => ({ photo_id, item_id: itemId, project_id: projectId })));
    if (err) { setLinks((cur) => cur.filter((l) => !(l.item_id === itemId && add2.includes(l.photo_id)))); return { error: err.message }; }
    return { error: null };
  }, [client, links, live, projectId, stillWaiting]);

  const unlink = useCallback(async (photoId, itemId) => {
    if (!live) return { error: null };
    // A waiting photo added from this item goes with its link.
    if (stillWaiting(photoId)) {
      const kept = await dropWaiting([photoId]);
      return { error: kept.length ? WAITING_DELETE_FAILED : null };
    }
    // A link removed here is never put back by a list read that started earlier.
    const fresh = justUploaded.current.get(photoId);
    if (fresh?.itemId === itemId) justUploaded.current.set(photoId, { ...fresh, itemId: null });
    setLinks((cur) => cur.filter((l) => !(l.photo_id === photoId && l.item_id === itemId)));
    const err = writeRefusedError(await client.from('project_photo_links').delete().eq('photo_id', photoId).eq('item_id', itemId).select('photo_id'));
    if (err) {
      setLinks((cur) => [...cur, { photo_id: photoId, item_id: itemId }]);
      if (fresh?.itemId === itemId && justUploaded.current.has(photoId)) justUploaded.current.set(photoId, fresh);
      return { error: err.message };
    }
    return { error: null };
  }, [client, dropWaiting, live, stillWaiting]);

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
