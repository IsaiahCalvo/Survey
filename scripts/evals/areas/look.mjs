// Every main screen, dark and light, wide and narrow: can all words be read,
// is anything cut off, does anything lie on top of something else.
import { finger } from '../use-look.mjs';

/** Faults a person would see on what is on screen now. */
export const lookAt = (page) => page.evaluate(() => {
  const faults = [];
  const say = (kind, e, extra = '') => faults.push(`${kind}: "${(e.getAttribute?.('aria-label') || e.innerText || e.placeholder || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40)}"${extra ? ` ${extra}` : ''}`);
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; } const s = c.match(/color\(srgb ([^)]+)\)/); if (s) { const v = s[1].split(/[ /]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; } return [0, 0, 0, 0]; };
  const over = (a, b) => { const k = a[3] + b[3] * (1 - a[3]); return k ? [0, 1, 2].map((i) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / k).concat(k) : [0, 0, 0, 0]; };
  const lum = (c) => { const f = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const clip = new Map(); // what every scroll box above a thing leaves of the window
  const seenIn = (e) => { if (!e || e === document.body) return [0, 0, innerWidth, innerHeight]; if (clip.has(e)) return clip.get(e); const c = getComputedStyle(e); let b = c.position === 'fixed' ? [0, 0, innerWidth, innerHeight] : seenIn(e.parentElement); if (c.overflowX !== 'visible' || c.overflowY !== 'visible') { const r = e.getBoundingClientRect(); b = [Math.max(b[0], r.left), Math.max(b[1], r.top), Math.min(b[2], r.right), Math.min(b[3], r.bottom)]; } clip.set(e, b); return b; };
  const shown = (e) => { const r = e.getBoundingClientRect(); const b = seenIn(getComputedStyle(e).position === 'fixed' ? null : e.parentElement); if (r.top >= b[3] - 1 || r.bottom <= b[1] + 1 || r.left >= b[2] - 1 || r.right <= b[0] + 1) return null; if (r.width < 2 || r.height < 2 || r.bottom <= 1 || r.right <= 1 || r.top >= innerHeight - 1 || r.left >= innerWidth - 1) return null; const c = getComputedStyle(e); return c.visibility === 'hidden' || +c.opacity === 0 ? null : r; };
  const onTop = (e, x, y) => { const t = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), Math.min(innerHeight - 1, Math.max(0, y))); return t && (e === t || e.contains(t) || t.contains(e)); };
  const inPage = (e) => e.closest('.survey-pdfjs-page-div,canvas');
  // A row of tabs a finger slides sideways is meant to run on.
  const strip = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(x).overflowX) && x.scrollWidth > x.clientWidth + 1) return true; return false; };
  let checked = 0;
  // Words: contrast, cut off, broken values.
  for (const e of document.querySelectorAll('body *')) {
    if (inPage(e) || e.closest('svg,script,style,[aria-hidden="true"]')) continue;
    const words = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!words.length) continue;
    const r = shown(e); if (!r) continue;
    const range = document.createRange(); range.selectNodeContents(words[0]); const w = range.getBoundingClientRect();
    if (w.width < 2 || !onTop(e, w.x + Math.min(w.width, r.width) / 2, w.y + w.height / 2)) continue;
    checked += 1; const c = getComputedStyle(e); const text = words.map((n) => n.textContent).join(' ').trim();
    if (/\b(undefined|NaN|\[object Object\]|null)\b/.test(text)) say('broken value', e, text.slice(0, 40));
    if (/\b1 (files|pages|marks|documents|projects|people|members|items|comments|photos|days|sheets|markers|templates)\b/.test(text)) say('one of many', e, text.slice(0, 40));
    // Cut off with no "…"
    if (e.scrollWidth > e.clientWidth + 1 && ['hidden', 'clip'].includes(c.overflowX) && c.textOverflow !== 'ellipsis' && e.clientWidth > 0) say('words cut off', e, `${e.scrollWidth} in ${e.clientWidth}`);
    if (e.scrollHeight > e.clientHeight + 3 && ['hidden', 'clip'].includes(c.overflowY) && c.display !== 'inline' && c.webkitLineClamp === 'none') say('words cut off below', e, `${e.scrollHeight} in ${e.clientHeight}`);
    if ((w.right > innerWidth + 1 || w.left < -1) && c.textOverflow !== 'ellipsis' && !strip(e)) say('off the screen', e);
    if (parseFloat(c.fontSize) < 10 && !/^\p{Lu}{1,2}$/u.test(text)) say('tiny words', e, c.fontSize);
    // Contrast against every fill behind it.
    const group = e.parentElement?.parentElement; const near = [...(e.closest('label') || group || e).querySelectorAll('button,input')];
    const off = e.closest('[disabled],[aria-disabled="true"],[inert]') || (near.length && near.every((b) => b.disabled || b.getAttribute('aria-disabled') === 'true')); // the words of a row that is off
    if (off || e.closest('[data-face],[class*=avatar],[class*=swatch]')) continue;
    let back = [0, 0, 0, 0]; let picture = false; let fade = 1;
    for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); fade *= +s.opacity; if (s.backgroundImage !== 'none') { picture = true; break; } back = over(back, parse(s.backgroundColor)); if (back[3] > 0.99) break; }
    if (picture || back[3] < 0.9) continue;
    const ink = over([...parse(c.color).slice(0, 3), parse(c.color)[3] * fade], back); const k = ratio(ink, back); const big = parseFloat(c.fontSize) >= 24 || (parseFloat(c.fontSize) >= 18.66 && +c.fontWeight >= 700);
    if (k < (big ? 3 : 4.5) - 0.05) say('hard to read', e, `${k.toFixed(2)}:1`);
  }
  // Things that float and stay open side by side never lie on each other.
  const floats = [...document.querySelectorAll('.props-panel:not(.props-panel--docked),.sheet-set-bar,.pinned-dock-shell,[data-selection-quick-bar][data-visible="true"]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 8 && r.height > 8);
  for (const [i, [a, p]] of floats.entries()) for (const [b, q] of floats.slice(i + 1)) if (!a.contains(b) && !b.contains(a) && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) say('one bar under another', a, `and ${String(b.className).split(' ')[0]}`);
  // Controls: named, not on top of each other, not under something, not off the screen.
  const controls = [...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=menuitem],[role=switch]')].filter((e) => !inPage(e) && !e.closest('[aria-hidden="true"],[inert]')).map((e) => [e, shown(e)]).filter(([, r]) => r);
  for (const [e, r] of controls) {
    checked += 1;
    const name = e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.innerText?.trim() || e.placeholder || e.labels?.length || e.querySelector('img[alt]')?.alt;
    if (!name && e.type !== 'file') say('no name', e, `${e.tagName} ${String(e.className).slice(0, 40)}`);
    if (e.hasAttribute('title')) say('native hint', e);
    if ((r.right > innerWidth + 1 || r.left < -1) && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"],[class*=scroll],[class*=strip],[class*=tabs]')) say('control off the screen', e, `${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  for (let i = 0; i < controls.length; i += 1) for (let j = i + 1; j < controls.length; j += 1) {
    const [a, p] = controls[i]; const [b, q] = controls[j]; if (a.contains(b) || b.contains(a) || a.closest('[data-sync-badge]') || b.closest('[data-sync-badge]')) continue; // the save dot sits on your picture
    const m = seenIn(a.parentElement); const n = seenIn(b.parentElement); // only what is really on screen
    const w = Math.min(p.right, q.right, m[2], n[2]) - Math.max(p.left, q.left, m[0], n[0]); const h = Math.min(p.bottom, q.bottom, m[3], n[3]) - Math.max(p.top, q.top, m[1], n[1]);
    if (w <= 3 || h <= 3) continue;
    // A small button that sits wholly inside a row is meant to.
    if (w * h > 0.97 * Math.min(p.width * p.height, q.width * q.height)) continue;
    const x = Math.max(p.left, q.left) + w / 2; const y = Math.max(p.top, q.top) + h / 2;
    const layer = (e) => e.closest('[role=dialog],[role=menu],[data-floating],[class*=popover],[class*=flyout],[class*=toast],[class*=card]');
    if (layer(a) !== layer(b)) continue;
    const t = document.elementFromPoint(x, y); if (!t || !(a.contains(t) || b.contains(t))) continue;
    // A control wholly under a floating panel is hidden, not in a clash.
    const seen = (e, r) => { const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return top && (e.contains(top) || top.contains(e)); };
    if (!seen(a, p) || !seen(b, q)) continue;
    if (Math.min(w * h / (p.width * p.height), w * h / (q.width * q.height)) > 0.02 && !a.closest('label')?.contains(b)) say('two controls overlap', a, `and "${(b.getAttribute('aria-label') || b.innerText || b.tagName).trim().slice(0, 30)}"`);
  }
  // A name cut to "…" in a floating bar that had room to grow.
  for (const e of document.querySelectorAll('body *')) {
    if (inPage(e) || e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).textOverflow !== 'ellipsis' || !shown(e)) continue;
    const bar = e.closest('[role=toolbar],[data-floating],[class*=chip]'); if (!bar || !['absolute', 'fixed'].includes(getComputedStyle(bar).position)) continue;
    const room = innerWidth - 32 - bar.getBoundingClientRect().width;
    if (room > Math.min(60, e.scrollWidth - e.clientWidth)) say('a name cut with room to spare', bar, `${e.clientWidth} of ${e.scrollWidth} shown, ${Math.round(room)} free`);
  }
  // A shadow cut off by the box that holds it: it stands beside the thing as grey bars.
  for (const e of document.querySelectorAll('body *')) {
    const m = getComputedStyle(e).boxShadow.match(/^(rgba?\([^)]+\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px(?! inset)/); if (!m || inPage(e) || +m[4] < 6 || parse(m[1])[3] < 0.1 || !shown(e)) continue;
    const r = e.getBoundingClientRect(); const reach = +m[4] / 2 + +m[5];
    for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) {
      if (getComputedStyle(x).position === 'fixed') break;
      if (!['hidden', 'clip'].includes(getComputedStyle(x).overflowX)) continue;
      const b = x.getBoundingClientRect(); const left = r.left - b.left; const right = b.right - r.right;
      if (left > 1 && right > 1 && Math.min(left, right) < reach && b.width < 200) say('a shadow cut off', e, `${Math.round(left)}px of ${reach}`);
      break;
    }
  }
  // Buttons that wrap to rows of odd lengths.
  for (const e of document.querySelectorAll('[role=dialog] *')) {
    const c = getComputedStyle(e); if (c.display !== 'flex' || c.flexWrap !== 'wrap' || !shown(e)) continue;
    const kids = [...e.children]; if (kids.length < 3 || !kids.every((k) => k.matches('button,a') && shown(k))) continue;
    const rows = new Map(); for (const k of kids) { const r = k.getBoundingClientRect(); rows.set(Math.round(r.top), Math.max(rows.get(Math.round(r.top)) || 0, r.right)); }
    const ends = [...rows.values()]; if (ends.length > 1 && Math.max(...ends) - Math.min(...ends) > 24) say('buttons in uneven rows', kids[0], `${ends.map(Math.round).join(', ')}`);
  }
  // A row of equal tiles that wraps and leaves a short last row.
  for (const e of document.querySelectorAll('body *')) {
    if (inPage(e) || e.children.length < 4 || !shown(e)) continue;
    const kids = [...e.children].filter((k) => k.matches('button')); if (kids.length < 4 || !kids.every((k) => k.offsetWidth && Math.abs(k.offsetWidth - kids[0].offsetWidth) < 12 && k.offsetWidth < 90)) continue;
    const rows = []; for (const k of kids) { const mid = k.offsetTop + k.offsetHeight / 2; const row = rows.find((x) => Math.abs(x.mid - mid) < 6); if (row) row.n += 1; else rows.push({ mid, n: 1 }); }
    // Tiles with their names under them are a list, and a list ends where it ends.
    if (rows.length > 1 && rows[0].n > 2 && rows.at(-1).n < rows[0].n && !kids.every((k) => k.innerText.trim().length > 2)) say('a short last row of tiles', kids.at(-1), rows.map((x) => x.n).join(' and '));
  }
  // A colour dot the panel swallows: white on a light panel, black on a dark one.
  for (const e of document.querySelectorAll('[class*=swatch] span,[class*=swatch],[class*=dot],[class*=colour]')) {
    if (inPage(e) || !shown(e) || e.offsetWidth > 40 || e.offsetWidth < 6) continue;
    const c = getComputedStyle(e); const fill = parse(c.backgroundColor); if (fill[3] < 0.95 || c.backgroundImage !== 'none' || c.boxShadow !== 'none' || parseFloat(c.borderTopWidth) > 0 && parse(c.borderTopColor)[3] > 0.2) continue;
    let under = e.parentElement; while (under && parse(getComputedStyle(under).backgroundColor)[3] < 0.95) under = under.parentElement;
    if (under && parse(getComputedStyle(under).backgroundColor).slice(0, 3).every((v, i) => Math.abs(v - fill[i]) < 24) && e.closest('button')) say("a colour you can't see", e.closest('button'));
  }
  // A thin sliver of something bright left beside a drawer that covers it.
  for (const sheet of document.querySelectorAll('.mobile-pdf-sheet,.mobile-pdf-tool-sheet')) {
    const s = shown(sheet); if (!s || !sheet.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    for (const e of document.querySelectorAll('button *,button')) {
      if (sheet.contains(e) || inPage(e) || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const fill = parse(getComputedStyle(e).backgroundColor); const r = e.getBoundingClientRect(); const out = Math.max(s.left - r.left, r.right - s.right);
      if (fill[3] > 0.5 && ratio(fill, parse(getComputedStyle(sheet).backgroundColor)) > 3 && r.bottom > s.top + 8 && r.top < s.bottom - 8 && r.width < 80 && r.left < s.right && r.right > s.left && out > 0 && out < r.width / 2) say('a sliver beside the drawer', e, `${Math.round(out)}px`);
    }
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) faults.push('the whole window scrolls sideways');
  return { faults: [...new Set(faults)], checked };
});

const press = async (t, page, name) => { await t.button(page, name).click(); await t.wait(550); };
const rail = (t, page, name) => page.locator('button').filter({ hasText: new RegExp(`^${name}`) }).filter({ visible: true }).first().click().then(() => t.wait(900));
const LONG = 'Averylongnamewithnospacesinitatallsothatitcannotwrapanywhere and then some more words to follow it.pdf';

async function people(t) {
  const user = await t.makeUser('look', { first: 'Alexandria', last: 'Montgomery-Fitzgerald' });
  const have = (await t.rows('docs', t.admin.from('documents').select('id,name,project_id').eq('user_id', user.id))) || [];
  let doc = have.find((d) => d.name === 'Look sheets.pdf');
  if (!doc) {
    const project = await t.makeProject(user, 'Harbour Tower, a project with a rather long name that goes on and on past the end');
    doc = await t.makeDoc(user, { name: 'Look sheets.pdf', projectId: project });
    await t.makeDoc(user, { name: LONG, projectId: project }); await t.makeDoc(user, { name: 'Small one.pdf', pdf: await t.plainPdf(1) });
  }
  return { user, doc };
}

const HOME = {
  Documents: async () => {},
  Projects: (t, p) => rail(t, p, 'Projects'),
  'One project': async (t, p) => { await rail(t, p, 'Projects'); await p.getByText(/^Harbour Tower/).filter({ visible: true }).first().click(); await t.wait(1000); },
  Templates: (t, p) => rail(t, p, 'Templates'),
  Archive: (t, p) => rail(t, p, 'Archive'),
  'New / Import menu': (t, p) => press(t, p, 'New / Import'),
  'Nothing matches the search': async (t, p) => { await p.locator('input[placeholder^="Search documents"]').first().fill('zzqqzz'); await t.wait(900); },
  'Account menu': (t, p) => press(t, p, 'Open account menu'),
  'Row menu': async (t, p) => { await p.locator('.documents-ledger-row').first().click({ button: 'right', position: { x: 160, y: 12 } }); await t.wait(500); },
};
for (const section of ['General', 'Annotations', 'Connected services', 'Subscription', 'Company', 'Crash reports', 'Privacy']) {
  HOME[`Settings, ${section}`] = async (t, p) => { await press(t, p, 'Open account menu'); await p.getByRole('menuitem', { name: /Settings/ }).click(); await t.wait(800); await p.locator('[role=dialog]').getByText(section, { exact: true }).first().click(); await t.wait(900); };
}
const VIEWER = { 'The document': async () => {} };
for (const panel of ['Pages', 'Search text', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations', 'History', 'Survey', 'Toolbars', 'Keyboard shortcuts', 'View', 'Pin a tool']) VIEWER[panel] = (t, p) => press(t, p, panel);
for (const group of ['Draw', 'Shapes', 'Text', 'Measure', 'Insert']) VIEWER[`${group} row`] = (t, p) => press(t, p, group);
for (const [name, item] of Object.entries({ 'Share window': /^Share…/, 'Export PDF window': /^Export PDF/ })) VIEWER[name] = async (t, p) => { await press(t, p, 'Share or export'); await p.getByRole('menuitem', { name: item }).click(); await t.wait(1200); };
VIEWER['Share menu'] = (t, p) => press(t, p, 'Share or export');
VIEWER['A picked mark'] = async (t, p) => { await t.draw(p, 'r', [0.3, 0.3, 0.5, 0.45]); await t.idle(p); const a = await t.at(p, 0.3, 0.38); await p.mouse.click(a.x, a.y); await t.wait(600); const more = t.button(p, 'Expand menu'); if (await more.count()) { await more.click(); await t.wait(500); } };

// The phone app's own screens, pressed with a finger: bottom drawers, cards and
// full screens a computer never shows.
const tap = async (t, page, name) => { await t.button(page, name).tap(); await t.wait(900); };
const PHONE_HOME = {
  Documents: async () => {},
  'Documents and Projects menu': (t, p) => tap(t, p, 'Documents'),
  Select: (t, p) => tap(t, p, 'Select'),
  Sort: (t, p) => tap(t, p, 'Last edited'),
  'New / Import': (t, p) => tap(t, p, 'New / Import'),
  'Row menu': (t, p) => tap(t, p, 'More'),
  'Account menu': (t, p) => tap(t, p, 'Open account menu'),
  Settings: async (t, p) => { await tap(t, p, 'Open account menu'); await p.getByRole('menuitem', { name: /Settings/ }).tap(); await t.wait(900); },
};
const PHONE_VIEWER = { 'The document': async () => {} };
for (const name of ['Jump to page', 'View', 'Draw', 'Shapes', 'Text', 'Measure', 'Insert', 'Share or export', 'More document options', 'History', /active user/, 'Pin a tool', 'Pinned tools menu', 'Open spaces', 'Open pages, search, and bookmarks', 'Open survey']) PHONE_VIEWER[String(name).replace(/\W+/g, ' ').trim()] = (t, p) => tap(t, p, name);
for (const [name, item] of Object.entries({ 'Share window': /^Share…/, 'Export PDF window': /^Export PDF/ })) PHONE_VIEWER[name] = async (t, p) => { await tap(t, p, 'Share or export'); await p.getByRole('menuitem', { name: item }).tap(); await t.wait(1200); };
PHONE_VIEWER['A picked mark'] = async (t, p) => { await tap(t, p, 'Shapes'); await tap(t, p, 'Rectangle'); const a = await t.at(p, 0.3, 0.4); const b = await t.at(p, 0.6, 0.55); await (await finger(p)).drag([a.x, a.y], [b.x, b.y]); await t.wait(700); };

async function sweep(t, screens, open, tag) {
  const list = Object.entries(screens); let clean = 0; const notes = [];
  for (const [name, go] of list) {
    const page = await open();
    try {
      await go(t, page); const { faults, checked } = await lookAt(page);
      if (process.env.EVAL_PICTURES) await t.picture(page, `look-${tag}-${name}`);
      if (!faults.length && checked) clean += 1;
      else { notes.push(`${name}: ${faults.slice(0, 4).join('; ') || 'nothing on screen'}${faults.length > 4 ? ` +${faults.length - 4}` : ''}`); await t.picture(page, `look-${tag}-${name}`); }
    } catch (error) { notes.push(`${name}: could not open (${error.message.split('\n')[0].slice(0, 90)})`); await t.picture(page, `look-${tag}-${name}`); }
    await page.context().close();
  }
  return { score: clean / list.length, note: notes.length ? notes.join(' || ') : `${list.length} screens clean` };
}

const cases = [];
for (const [theme, width, height] of [['dark', 1440, 900], ['light', 1440, 900], ['dark', 1024, 700], ['dark', 911, 512]]) {
  const tag = `${theme}-${width}`;
  const parts = (screens, size) => { const all = Object.entries(screens); const out = []; for (let i = 0; i < all.length; i += size) out.push(Object.fromEntries(all.slice(i, i + size))); return out; };
  parts(HOME, 8).forEach((part, i) => cases.push({ name: `Home, menus and Settings ${i + 1}, ${theme} ${width}`, kind: 'look', once: true, run: async (t) => { const { user } = await people(t); return sweep(t, part, () => t.openWindow({ user, theme, width, height }), `home-${tag}`); } }));
  parts(VIEWER, 8).forEach((part, i) => cases.push({ name: `a document and its panels ${i + 1}, ${theme} ${width}`, kind: 'look', once: true, run: async (t) => { const { user, doc } = await people(t); return sweep(t, part, async () => { const page = await t.openWindow({ user, theme, width, height }); await t.openDoc(page, doc); return page; }, `doc-${tag}`); } }));
}
for (const theme of ['dark', 'light']) {
  const context = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
  const parts = (screens, size) => { const all = Object.entries(screens); const out = []; for (let i = 0; i < all.length; i += size) out.push(Object.fromEntries(all.slice(i, i + size))); return out; };
  parts(PHONE_HOME, 8).forEach((part, i) => cases.push({ name: `phone, Home ${i + 1}, ${theme}`, kind: 'look', once: true, run: async (t) => { const { user } = await people(t); return sweep(t, part, async () => { const page = await t.openWindow({ user, theme, width: 440, height: 956, context }); await page.goto('/?nativeShell=expo'); await t.button(page, 'New / Import').waitFor(); await t.wait(900); return page; }, `phone-home-${theme}`); } }));
  parts(PHONE_VIEWER, 7).forEach((part, i) => cases.push({ name: `phone, a document ${i + 1}, ${theme}`, kind: 'look', once: true, run: async (t) => { const { user, doc } = await people(t); return sweep(t, part, async () => { const page = await t.openWindow({ user, theme, width: 440, height: 956, context }); await page.goto(`/?docId=${doc.id}&nativeShell=expo`); await t.drawn(page, 1200); return page; }, `phone-doc-${theme}`); } }));
}
// A Galaxy with a pen lists no finger at all, and a phone with a mouse names the
// mouse first. A laptop at 150% does that too, and may have a touch screen.
cases.push({ name: 'phones get the phone layout, pen or not, and small laptops the computer layout', kind: 'works', once: true, run: async (t) => {
  if (t.ENGINE !== 'chromium') return t.right(true, 'set up in Chromium only');
  const wrong = [];
  const devices = [['a phone', 2, 2, 1, 411, 914, 'phone'], ['a phone with a pen', 4, 4, 1, 411, 914, 'phone'], ['the same, sideways', 4, 4, 1, 914, 411, 'phone'], ['a phone with a mouse', 4, 6, 2, 411, 914, 'phone'],
    ['a touch laptop at 150%', 4, 6, 2, 911, 512, 'computer'], ['a laptop at 200%', 4, 4, 2, 960, 540, 'computer'], ['a tablet with a pen', 4, 4, 1, 800, 1280, 'computer']];
  for (const [name, main, any, hover, width, height, want] of devices) { const got = await t.layoutOf({ main, any, hover, width, height }); if (got !== want) wrong.push(`${name} got the ${got} layout`); }
  return { score: 1 - wrong.length / devices.length, note: wrong.join('; ') || `${devices.length} devices` };
} });
export default cases;
