// The page drawing workers (KAL-1002, owner 2026-12-24: the whole set in a
// grid must load at once, zoom smoothly and never hold up the rails).
//
// Most of a page draw is parsing and stroking every line, so a page costs the
// same at 200 px as at full size. With a 99-sheet set in a grid, every sheet
// is on screen at once and the viewer drew them one by one on the page's own
// thread: 40 s, with the rails, zoom and scroll waiting behind each slice.
// Here a few workers share the pages out. A page someone can see goes before
// one drawn ahead of need, and the same draw asked for twice is done once.
import { createPageThumbRenderer } from './pageThumbRenderer.js';

// Each worker holds its own copy of every open file.
export const PAGE_DRAW_POOL_MAX_BYTES = 320 * 1024 * 1024;
export const PAGE_DRAW_POOL_MAX_WORKERS = 5;
// A worker that says nothing for this long is stuck on a page: it is ended
// and that page is left to the viewer.
export const PAGE_DRAW_TIMEOUT_MS = 45_000;
// With nothing to draw for this long, the workers end and free their copies.
// The next draw starts them again (about 0.3 s).
export const PAGE_DRAW_IDLE_MS = 20_000;

const FAILURES_BEFORE_GIVING_UP = 3;
const KIND_RANK = { fill: 0, sharpen: 1, prefetch: 2 };

/** How many workers: one core stays free, and the copies stay in budget. */
export function pageDrawPoolSize(bytes, cores = Number(globalThis.navigator?.hardwareConcurrency) || 2) {
  const byCores = Math.min(PAGE_DRAW_POOL_MAX_WORKERS, cores - 1);
  const byBytes = bytes > 0 ? Math.floor(PAGE_DRAW_POOL_MAX_BYTES / bytes) : byCores;
  return Math.max(1, Math.min(byCores, byBytes));
}

/**
 * pool.addFile(file, bytes) / pool.removeFile(file)
 * pool.draw({ file, pageNumber, scale, rotation, kind, rank, encode, annotations, uniform })
 *   → { promise: Promise<{ bitmap, blob } | null>, cancel() }
 *   `kind` is pageRasterQueue's ('fill' | 'sharpen' | 'prefetch'); `rank()`
 *   orders draws of a kind, lowest first, asked when a worker is free.
 *   Null: this page is the viewer's to draw. The bitmap is shared between
 *   everyone who asked for the same draw, and the pool closes it: copy it
 *   when the promise resolves, and don't close it.
 */
export function createPageDrawPool({
  createRenderer = createPageThumbRenderer,
  rendererOptions = {},
  cores,
  timeoutMs = PAGE_DRAW_TIMEOUT_MS,
  idleMs = PAGE_DRAW_IDLE_MS,
} = {}) {
  const files = new Map(); // file -> bytes
  const slots = []; // { renderer, open: Set<file>, job }
  const jobs = new Map(); // key -> job
  let failures = 0;
  let stopped = false;
  let idleTimer = 0;

  const size = () => {
    let bytes = 0;
    for (const value of files.values()) bytes += value.byteLength || 0;
    return pageDrawPoolSize(bytes, cores);
  };
  const givenUp = () => stopped || failures >= FAILURES_BEFORE_GIVING_UP;
  const endSlots = () => {
    for (const slot of slots.splice(0)) slot.renderer?.destroy();
  };
  const restIfIdle = () => {
    clearTimeout(idleTimer);
    if (jobs.size || !slots.length) return;
    idleTimer = setTimeout(() => { if (!jobs.size) endSlots(); }, idleMs);
  };
  const settle = (job, result) => {
    if (jobs.get(job.key) === job) jobs.delete(job.key);
    job.resolve(result);
    // After every waiting `then` has copied it.
    if (result?.bitmap) setTimeout(() => { try { result.bitmap.close?.(); } catch { /* noop */ } }, 0);
  };
  const failAll = () => { for (const job of [...jobs.values()]) if (!job.slot) settle(job, null); };

  const run = async (slot, job) => {
    slot.job = job;
    job.slot = slot;
    let timer = 0;
    const stuck = new Promise((resolve) => { timer = setTimeout(() => resolve('stuck'), timeoutMs); });
    const work = async () => {
      if (!slot.renderer || slot.renderer.dead) {
        slot.renderer = createRenderer(rendererOptions);
        slot.open.clear();
      }
      if (!slot.renderer) return 'dead';
      if (!slot.open.has(job.file)) {
        const bytes = files.get(job.file);
        if (!bytes) return null;
        // A copy: the worker takes ownership of what it is sent.
        if (!await slot.renderer.openFile(job.file, bytes.slice(0))) return 'dead';
        slot.open.add(job.file);
      }
      const { encode, annotations, uniform } = job;
      const result = await slot.renderer.render(job.file, job.pageNumber, job.scale, job.rotation, { encode, annotations, uniform });
      return result || (slot.renderer.dead ? 'dead' : null);
    };
    const outcome = await Promise.race([work().catch(() => 'dead'), stuck]);
    clearTimeout(timer);
    slot.job = null;
    job.slot = null;
    if (outcome === 'dead' || outcome === 'stuck') {
      slot.renderer?.destroy();
      slot.renderer = null;
      slot.open.clear();
      failures += 1;
      settle(job, null);
      if (givenUp()) { failAll(); endSlots(); }
    } else {
      if (outcome) failures = 0;
      settle(job, outcome);
    }
    pump();
  };

  const nextJob = (slot) => {
    let best = null;
    let bestOrder = null;
    for (const job of jobs.values()) {
      if (job.slot) continue;
      // A worker that has the file open goes on with it: opening costs a parse.
      const order = [KIND_RANK[job.kind], job.rank(), slot.open.has(job.file) ? 0 : 1];
      const at = bestOrder ? order.findIndex((value, i) => value !== bestOrder[i]) : 0;
      if (at >= 0 && (!bestOrder || order[at] < bestOrder[at])) { best = job; bestOrder = order; }
    }
    return best;
  };

  function pump() {
    if (givenUp()) return;
    const limit = size();
    for (;;) {
      let slot = slots.find((s) => !s.job);
      if (!slot && slots.length < limit) slot = { renderer: null, open: new Set(), job: null };
      const job = slot && slots.filter((s) => s.job).length < limit ? nextJob(slot) : null;
      if (!job) break;
      if (!slots.includes(slot)) slots.push(slot);
      run(slot, job);
    }
    restIfIdle();
  }

  return {
    size,
    get dead() { return givenUp(); },
    hasFile: (file) => files.has(file) && !givenUp(),
    addFile(file, bytes) { if (bytes) files.set(file, bytes); },
    removeFile(file) {
      files.delete(file);
      for (const job of [...jobs.values()]) if (job.file === file && !job.slot) settle(job, null);
      for (const slot of slots) if (slot.open.delete(file)) slot.renderer?.closeFile(file);
    },
    draw({
      file, pageNumber, scale, rotation = 0, kind = 'fill', rank = () => 0,
      encode = false, annotations = false, uniform = false,
    }) {
      if (givenUp() || !files.has(file)) return { promise: Promise.resolve(null), cancel() {} };
      const key = [file, pageNumber, scale.toFixed(5), rotation, annotations, uniform].join('|');
      let job = jobs.get(key);
      if (!job) {
        job = { key, file, pageNumber, scale, rotation, kind, rank, encode, annotations, uniform, asks: 0, slot: null };
        job.promise = new Promise((resolve) => { job.resolve = resolve; });
        jobs.set(key, job);
      } else if (KIND_RANK[kind] < KIND_RANK[job.kind]) {
        job.kind = kind;
        job.rank = rank;
      }
      job.asks += 1;
      const mine = job;
      let live = true;
      // After the caller's other asks, so the first worker gets the best page.
      queueMicrotask(pump);
      return {
        promise: job.promise,
        cancel() {
          if (!live) return;
          live = false;
          mine.asks -= 1;
          // A draw under way goes on: the page is likely wanted again.
          if (mine.asks <= 0 && !mine.slot) settle(mine, null);
        },
      };
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(idleTimer);
      for (const job of [...jobs.values()]) settle(job, null);
      endSlots();
      files.clear();
    },
  };
}
