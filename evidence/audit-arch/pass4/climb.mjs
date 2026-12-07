#!/usr/bin/env node
// Pass 4: light counters while climbing; write after every checkpoint; no full heap snapshot.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire('/agent/repos/survey/package.json');
const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:5178';
const OUT = '/tmp/audit-arch-pass4';
mkdirSync(OUT, { recursive: true });
const MODE = process.env.MODE || 'climb'; // climb | try
const TARGET = Number(process.env.INK_N || 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = (name, data) => writeFileSync(join(OUT, name), `${JSON.stringify(data, null, 2)}\n`);

async function waitPdf(page) {
  await page.locator('.survey-pdfjs-page-div').first().waitFor({ state: 'visible', timeout: 90_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('.survey-pdfjs-page-div canvas, .survey-pdfjs-page-canvas');
    return el && el.width > 50 && el.height > 50;
  }, null, { timeout: 90_000 });
}

async function armPen(page) {
  const drawGroup = page.getByRole('button', { name: 'Draw', exact: true });
  if (await drawGroup.count()) {
    try { await drawGroup.first().click({ timeout: 2500 }); } catch { /* open */ }
  }
  await page.getByRole('button', { name: 'Pen', exact: true }).first().click({ timeout: 8000 });
}

async function counts(page, cdp) {
  const pageCounts = await page.evaluate(() => {
    const overlay = document.querySelector('[data-lightweight-annotation-overlay]');
    const svg = document.querySelector('[data-svg-annotation-layer]');
    const registry = globalThis.__ydocRegistry__;
    const ydocs = [];
    if (registry && typeof registry.forEach === 'function') {
      registry.forEach((entry, id) => {
        const doc = entry?.doc;
        let ann = null;
        let yBytes = null;
        let undoHint = null;
        try { ann = doc?.getMap?.('annotations')?.size ?? null; } catch { /* */ }
        try {
          const Y = doc?.constructor;
          if (Y?.encodeStateAsUpdate) yBytes = Y.encodeStateAsUpdate(doc).byteLength;
        } catch { /* */ }
        try {
          const observers = doc?._observers ? [...doc._observers.keys()].map(String) : [];
          undoHint = { observerEvents: observers.length, observers: observers.slice(0, 12) };
        } catch { /* */ }
        ydocs.push({ id: String(id).slice(0, 40), refCount: entry?.refCount ?? null, annotations: ann, yBytes, undoHint });
      });
    }
    const mem = performance.memory ? {
      usedMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(2),
      totalMB: +(performance.memory.totalJSHeapSize / 1e6).toFixed(2),
      limitMB: +(performance.memory.jsHeapSizeLimit / 1e6).toFixed(2),
    } : null;
    return {
      svgMarks: document.querySelectorAll('[data-svg-annotation-layer] [data-annotation-index]').length,
      svgElements: svg ? svg.querySelectorAll('*').length : 0,
      svgPaths: document.querySelectorAll('[data-svg-annotation-layer] path').length,
      allElements: document.querySelectorAll('*').length,
      canvases: [...document.querySelectorAll('canvas')].map((c) => ({
        w: c.width, h: c.height, display: getComputedStyle(c).display,
        renderer: c.dataset.canvasRenderer || null,
      })),
      overlayObjects: Number(overlay?.dataset.lightweightObjectCount || 0),
      ydocAnnotationCount: window.__ydocAnnotationCount ?? null,
      ydocs,
      mem,
    };
  });
  const extra = {};
  try { extra.dom = await cdp.send('Memory.getDOMCounters'); } catch (e) { extra.domError = String(e.message || e); }
  try {
    extra.heapUsage = await cdp.send('Runtime.getHeapUsage');
    extra.heapUsageMB = {
      used: +(extra.heapUsage.usedSize / 1e6).toFixed(2),
      total: +(extra.heapUsage.totalSize / 1e6).toFixed(2),
    };
  } catch (e) { extra.heapError = String(e.message || e); }
  try {
    await cdp.send('Performance.enable');
    const metrics = await cdp.send('Performance.getMetrics');
    const pick = (n) => metrics.metrics.find((m) => m.name === n)?.value;
    extra.metrics = {
      JSHeapUsedSizeMB: pick('JSHeapUsedSize') != null ? +(pick('JSHeapUsedSize') / 1e6).toFixed(2) : null,
      Nodes: pick('Nodes'),
      JSEventListeners: pick('JSEventListeners'),
      LayoutCount: pick('LayoutCount'),
      RecalcStyleCount: pick('RecalcStyleCount'),
    };
  } catch (e) { extra.metricsError = String(e.message || e); }
  try {
    const evaled = await cdp.send('Runtime.evaluate', {
      expression: 'document.querySelector("[data-svg-annotation-layer]")',
      returnByValue: false,
    });
    if (evaled?.result?.objectId) {
      const listeners = await cdp.send('DOMDebugger.getEventListeners', { objectId: evaled.result.objectId });
      const types = {};
      for (const l of listeners.listeners || []) types[l.type] = (types[l.type] || 0) + 1;
      extra.svgListeners = { total: (listeners.listeners || []).length, types };
    }
  } catch (e) { extra.svgListenersError = String(e.message || e); }
  try {
    const profile = await cdp.send('HeapProfiler.getSamplingProfile');
    const acc = new Map();
    const walk = (node) => {
      const name = node.callFrame?.functionName || node.callFrame?.url || '(root)';
      const cur = acc.get(name) || { name, self: 0 };
      cur.self += node.selfSize || 0;
      acc.set(name, cur);
      for (const c of node.children || []) walk(c);
    };
    if (profile?.profile?.head) walk(profile.profile.head);
    extra.sampleHeapTop = [...acc.values()].sort((a, b) => b.self - a.self).slice(0, 10)
      .map((x) => ({ name: x.name, selfMB: +(x.self / 1e6).toFixed(3) }));
  } catch (e) { extra.sampleHeapError = String(e.message || e); }
  return { ...pageCounts, ...extra };
}

async function drawRange(page, box, from, to, onProgress) {
  const t0 = Date.now();
  let last = null;
  let i = from;
  try {
    for (; i < to; i += 1) {
      const col = i % 28;
      const row = Math.floor(i / 28);
      const x = box.x + 36 + col * 16;
      const y = box.y + 48 + (row % 24) * 18;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 28, y + 10, { steps: 2 });
      await page.mouse.up();
      if ((i + 1) % 25 === 0 || i === to - 1) {
        last = await page.evaluate(() => document.querySelectorAll('[data-svg-annotation-layer] [data-annotation-index]').length);
        if (onProgress) onProgress({ i: i + 1, last, wallMs: Date.now() - t0 });
      }
    }
    return { ok: true, from, to, last, wallMs: Date.now() - t0 };
  } catch (e) {
    return { ok: false, from, to, i, last, wallMs: Date.now() - t0, error: String(e.message || e) };
  }
}

async function run(targets) {
  const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  const page = await context.newPage();
  const report = {
    recordedAtUtc: new Date().toISOString(),
    mode: MODE,
    targets,
    crashed: false,
    lastOk: 0,
    samples: [],
    steps: [],
  };
  page.on('crash', () => {
    report.crashed = true;
    report.crashAtUtc = new Date().toISOString();
    save('live.json', report);
  });
  const cdp = await context.newCDPSession(page);
  if (process.env.SKIP_SAMPLE !== '1') {
    try { await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32768 }); } catch { /* optional */ }
  }

  const finish = async () => {
    save('live.json', report);
    try { await context.close(); } catch { /* */ }
    try { await browser.close(); } catch { /* */ }
    return report;
  };

  try {
    await page.goto(`${BASE}/?testPdf=clickable-link-test.pdf&surveyTemplateWorkflowE2E=1`, {
      waitUntil: 'domcontentloaded', timeout: 60_000,
    });
    await waitPdf(page);
    await sleep(500);
    await armPen(page);
    const layer = page.locator('[data-svg-annotation-layer]').first();
    await layer.waitFor({ state: 'visible', timeout: 15_000 });
    const box = await layer.boundingBox();
    report.startMarks = await page.evaluate(() => document.querySelectorAll('[data-svg-annotation-layer] [data-annotation-index]').length);
    report.samples.push({ n: 0, ...(await counts(page, cdp)) });
    save('live.json', report);

    let drawn = 0;
    for (const target of targets) {
      const step = await drawRange(page, box, drawn, target, (p) => {
        report.progress = p;
        save('live.json', report);
      });
      if (!step.ok) {
        report.crashed = true;
        report.error = step.error;
        report.crashedDuring = step;
        break;
      }
      report.steps.push(step);
      drawn = target;
      report.lastOk = target;
      save('live.json', report);
      const sample = { n: target, ...(await counts(page, cdp)) };
      report.samples.push(sample);
      save('live.json', report);
      process.stdout.write(`${JSON.stringify({ n: target, svgMarks: sample.svgMarks, mem: sample.mem, heap: sample.heapUsageMB, dom: sample.dom, listeners: sample.metrics?.JSEventListeners, canvases: sample.canvases?.length })}\n`);
    }
    report.survivedTo = drawn;
  } catch (e) {
    report.crashed = true;
    report.error = String(e.message || e);
  }
  return finish();
}

const targets = MODE === 'try' && TARGET
  ? [TARGET]
  : [500, 750, 1000, 1250, 1500, 1625, 1750, 1875, 2000];
const report = await run(targets);
save(`${MODE}${TARGET || ''}.json`, report);
process.stdout.write(`${JSON.stringify({ crashed: report.crashed, lastOk: report.lastOk, error: report.error, samples: report.samples.map((s) => ({ n: s.n, svgMarks: s.svgMarks, mem: s.mem, heap: s.heapUsageMB, dom: s.dom, listeners: s.metrics?.JSEventListeners, ydoc: s.ydocAnnotationCount, yBytes: s.ydocs?.[0]?.yBytes, canvases: s.canvases?.length, sampleHeapTop: s.sampleHeapTop })) }, null, 2)}\n`);
