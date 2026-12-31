import { PDFDocument, StandardFonts } from 'pdf-lib';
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
  for (const leaf of document.querySelectorAll('body *')) {
    const e = leaf.closest(':not(font)'); // a translated page wraps its words in <font>
    if (inPage(e) || e.closest('svg,script,style,[aria-hidden="true"]')) continue;
    const words = [...leaf.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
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
  // Pictures: an icon that can be used, or that says something, stands out 3:1 from the fill behind it.
  // (A drawn sheet of paper in New / Import has faint lines on purpose; its frame and its name say what it is.)
  for (const e of document.querySelectorAll('svg')) {
    if (inPage(e) || e.closest('[disabled],[aria-disabled="true"],[inert],[data-face],[class*=avatar],[class*=swatch],[data-quick-colour],[data-svg-annotation-layer],.new-import__paper') || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = shown(e); if (!r || r.width < 9 || r.width > 40 || r.height < 9 || !onTop(e, r.x + r.width / 2, r.y + r.height / 2)) continue;
    let back = [0, 0, 0, 0]; let picture = false; let fade = 1;
    for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x); fade *= +c.opacity; if (c.backgroundImage !== 'none') { picture = true; break; } back = over(back, parse(c.backgroundColor)); if (back[3] > 0.99) break; }
    if (picture || back[3] < 0.9) continue;
    let best = 0;
    for (const part of e.querySelectorAll('path,rect,circle,line,polyline,polygon,ellipse')) { const c = getComputedStyle(part); for (const paint of [c.stroke, c.fill]) { if (paint === 'none' || paint.startsWith('url')) continue; const v = parse(paint); const k = v[3] * fade * +c.opacity; if (k > 0.05) best = Math.max(best, ratio(over([...v.slice(0, 3), k], back), back)); } }
    if (!best) continue;
    checked += 1; if (best < 2.95) say('hard to see', e.closest('button,[role],a,label') || e.parentElement, `icon ${best.toFixed(2)}:1`);
  }
  // Things that float and stay open side by side never lie on each other.
  const floats = [...document.querySelectorAll('.props-panel:not(.props-panel--docked),.sheet-set-bar,.pinned-dock,[data-selection-quick-bar][data-visible="true"]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 8 && r.height > 8);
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
  // One of a row that looks picked must say so, not by its colour alone (a red Delete and a coloured button are no pick).
  const filled = (e) => { const v = parse(getComputedStyle(e).backgroundColor); return v[3] > 0.9 && Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]) > 40; };
  const rows = new Map(); const SAID = ['aria-selected', 'aria-pressed', 'aria-checked', 'aria-current', 'aria-expanded'];
  for (const [e, r] of controls) {
    if (!e.matches('button,a,[role=button],[role=tab]') || e.disabled || e.matches('[role=menuitem]') || e.closest('[role=menu],[aria-disabled=true],[data-quick-colour-custom]')) continue;
    const only = e.parentElement.querySelectorAll('button,a,[role=button],[role=tab]').length === 1; const row = only ? e.parentElement.parentElement : e.parentElement; const box = only ? e.parentElement : e;
    const face = [e, box].map((x) => { const c = getComputedStyle(x); return [c.color, c.backgroundColor, c.borderBottomColor].join(); }).join();
    const key = `${only}${e.tagName}${Math.round(r.height)}`; const list = rows.get(row) || rows.set(row, new Map()).get(row); list.set(key, [...(list.get(key) || []), [e, face]]);
  }
  for (const list of rows.values()) for (const row of list.values()) {
    if (row.length < 3 || row.some(([e]) => /, sorted (a|de)scending/.test(e.textContent)) || row.some(([e]) => SAID.some((k) => ![null, 'false'].includes(e.getAttribute(k)) || e.parentElement.hasAttribute(k)) || e.matches(':hover'))) continue;
    const odd = row.filter(([, face]) => row.filter(([, other]) => other === face).length === 1); const wordy = ([e]) => Boolean(e.innerText.trim()); if (odd.length === 1 && row.some((k) => k !== odd[0] && wordy(k) === wordy(odd[0])) && !filled(odd[0][0]) && !/grab/.test(getComputedStyle(odd[0][0]).cursor) && new Set(row.map(([, face]) => face)).size === 2) say('picked, but only by colour', odd[0][0]);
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
// Every tool pinned, with a panel open: the pinned bar at its longest and the page at its narrowest.
async function pinEverything(t, p) {
  for (let i = 0; i < 14; i += 1) {
    if (!(await p.getByPlaceholder('Find a tool').isVisible().catch(() => false))) await press(t, p, 'Pin a tool');
    await p.evaluate((n) => [...document.querySelectorAll('.pinned-dock-menu button')].filter((e) => e.checkVisibility())[n]?.click(), i); await t.wait(120);
  }
  await p.keyboard.press('Escape'); await t.wait(300); await press(t, p, 'Pages');
}
const VIEWER = { 'The document': async () => {} };
for (const panel of ['Pages', 'Search text', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations', 'History', 'Survey', 'Toolbars', 'Keyboard shortcuts', 'View', 'Pin a tool']) VIEWER[panel] = (t, p) => press(t, p, panel);
for (const group of ['Draw', 'Shapes', 'Text', 'Measure', 'Insert']) VIEWER[`${group} row`] = (t, p) => press(t, p, group);
for (const [name, item] of Object.entries({ 'Share window': /^Invite people/, 'Export PDF window': /^Export PDF/ })) VIEWER[name] = async (t, p) => { await press(t, p, 'Share or export'); await p.getByRole('menuitem', { name: item }).click(); await t.wait(1200); };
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
for (const [name, item] of Object.entries({ 'Share window': /^Invite people/, 'Export PDF window': /^Export PDF/ })) PHONE_VIEWER[name] = async (t, p) => { await tap(t, p, 'Share or export'); await p.getByRole('menuitem', { name: item }).tap(); await t.wait(1200); };
PHONE_VIEWER['A picked mark'] = async (t, p) => { await tap(t, p, 'Shapes'); await tap(t, p, 'Rectangle'); const a = await t.at(p, 0.3, 0.4); const b = await t.at(p, 0.6, 0.55); await (await finger(p)).drag([a.x, a.y], [b.x, b.y]); await t.wait(700); };

async function sweep(t, screens, open, tag) {
  const list = Object.entries(screens); let clean = 0; const notes = [];
  for (const [name, go] of list) {
    const page = await open();
    try {
      await go(t, page); await t.until(() => page.evaluate(() => !document.getAnimations().some((a) => a.id === 'list-glide' && a.playState === 'running')), 3000); let { faults, checked } = await lookAt(page);
      // A row may still be opening (its count of marks came in late): what counts is what stays.
      if (faults.length) { await t.wait(700); ({ faults, checked } = await lookAt(page)); }
      if (process.env.EVAL_PICTURES) await t.picture(page, `look-${tag}-${name}`);
      if (!faults.length && checked) clean += 1;
      else { notes.push(`${name}: ${faults.slice(0, 4).join('; ') || 'nothing on screen'}${faults.length > 4 ? ` +${faults.length - 4}` : ''}`); await t.picture(page, `look-${tag}-${name}`); }
    } catch (error) { notes.push(`${name}: could not open (${error.message.split('\n')[0].slice(0, 90)})`); await t.picture(page, `look-${tag}-${name}`); }
    await page.context().close();
  }
  return { score: clean / list.length, note: notes.length ? notes.join(' || ') : `${list.length} screens clean` };
}

const cases = [];

/** Every button of `selector` that something else lies over, by what covers it. */
const covered = (page, selector) => page.evaluate((sel) => {
  const box = [...document.querySelectorAll(sel)].find((el) => el.checkVisibility({ visibilityProperty: true }));
  if (!box) return ['not on screen'];
  const frame = box.getBoundingClientRect(); const out = [];
  for (const el of box.querySelectorAll('button, input, a')) {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (r.width < 2 || y > frame.bottom || y < frame.top || y > innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (top && !box.contains(top)) out.push(`${el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24) || 'a button'} under ${top.closest('[aria-label]')?.getAttribute('aria-label') || top.tagName}`);
  }
  return out;
}, selector);

for (const width of [1440, 1024, 911]) {
  cases.push({
    name: `nothing covers the pinned tools or the Survey panel: Properties, Stamp, Signature, a picked mark’s bar, ${width} wide`, kind: 'look',
    async run(t) {
      const user = await t.makeUser('cards');
      const doc = await t.makeDoc(user, { name: 'Cards.pdf' });
      const page = await t.openWindow({ user, width, height: width === 911 ? 512 : 800 });
      await t.openDoc(page, doc);
      const checks = {}; let a0;
      const look = async (card, survey) => {
        await t.wait(500);
        const shown = await page.evaluate(() => [...document.querySelectorAll('.props-panel')].some((el) => el.checkVisibility()));
        const over = [...await covered(page, '.pinned-dock'), ...(survey ? await covered(page, '#survey-rail-panel') : [])];
        checks[`${card}${survey ? ', Survey panel open' : ''}${over.length ? ` (${over.slice(0, 2).join('; ')})` : ''}`] = shown && over.length === 0;
      };
      for (const survey of [false, true]) {
        if (survey) { await press(t, page, 'Survey'); await t.wait(500); }
        for (const card of ['Stamp', 'Signature']) {
          await press(t, page, 'Insert').catch(() => {});
          if (!await t.button(page, card).isVisible().catch(() => false)) await press(t, page, 'Text');
          await press(t, page, card); await look(card, survey);
          await t.button(page, 'Close').click().catch(() => {}); await t.wait(250);
        }
        await t.idle(page);
        if (!survey) await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.45]);
        await t.idle(page); a0 = await t.at(page, 0.3, 0.38);
        await page.evaluate(() => { const seen = []; let on = true; const step = () => { const card = [...document.querySelectorAll('.props-panel')].find((el) => el.checkVisibility()); if (card) seen.push(card.getBoundingClientRect().left); if (on) requestAnimationFrame(step); }; step(); window.opened = () => { on = false; return seen.length ? Math.max(...seen) - Math.min(...seen) : 0; }; });
        await page.mouse.click(a0.x, a0.y); await t.wait(500);
        const more = t.button(page, 'Expand menu'); if (await more.isVisible().catch(() => false)) await more.click();
        await look('Properties', survey);
        const flew = Math.round(await page.evaluate(() => window.opened())); checks[`Properties opens in its place${survey ? ', Survey panel open' : ''} (moved ${flew} px)`] = flew <= 12;
        const behind = await page.evaluate(() => { const bar = document.querySelector('[data-selection-quick-bar]'); const card = [...document.querySelectorAll('.props-panel')].find((el) => el.checkVisibility()); if (bar?.dataset.visible !== 'true' || !card) return false; const b = bar.getBoundingClientRect(); const c = card.getBoundingClientRect(); return b.right > c.left + 1 && b.left < c.right - 1 && b.bottom > c.top && b.top < c.bottom; });
        checks[`the mark’s bar and Properties apart${survey ? ', Survey panel open' : ''}`] = !behind;
        await t.idle(page);
      }
      // Properties shut again: now the bar over a picked mark, close to the pins.
      await press(t, page, 'Survey'); await t.wait(700);
      a0 = await t.at(page, 0.3, 0.38); await page.mouse.click(a0.x, a0.y); await t.wait(500);
      const less = t.button(page, 'Collapse menu'); if (await less.isVisible().catch(() => false)) await less.click();
      for (const y of [0.12, 0.35, 0.5, 0.65]) {
        await t.draw(page, 'r', [0.84, y - 0.03, 0.95, y + 0.03]); await t.idle(page);
        const edge = await t.at(page, 0.84, y); await page.mouse.click(edge.x, edge.y); await t.wait(450);
        const bar = await page.evaluate(() => document.querySelector('[data-selection-quick-bar]')?.dataset.visible === 'true');
        const over = await covered(page, '.pinned-dock');
        checks[`the bar at ${y}${bar ? '' : ' (not shown)'}${over.length ? ` (${over[0]})` : ''}`] = bar && !over.length;
        await t.idle(page);
      }
      return t.share(checks);
    },
  });
}
for (const [theme, width, height] of [['dark', 1440, 900], ['light', 1440, 900], ['dark', 1024, 700], ['dark', 911, 512]]) {
  const tag = `${theme}-${width}`;
  const parts = (screens, size) => { const all = Object.entries(screens); const out = []; for (let i = 0; i < all.length; i += size) out.push(Object.fromEntries(all.slice(i, i + size))); return out; };
  parts(HOME, 8).forEach((part, i) => cases.push({ name: `Home, menus and Settings ${i + 1}, ${theme} ${width}`, kind: 'look', once: true, run: async (t) => { const { user } = await people(t); return sweep(t, part, () => t.openWindow({ user, theme, width, height }), `home-${tag}`); } }));
  parts(VIEWER, 8).forEach((part, i) => cases.push({ name: `a document and its panels ${i + 1}, ${theme} ${width}`, kind: 'look', once: true, run: async (t) => { const { user, doc } = await people(t); return sweep(t, part, async () => { const page = await t.openWindow({ user, theme, width, height }); await t.openDoc(page, doc); return page; }, `doc-${tag}`); } }));
  cases.push({ name: `every tool pinned, ${theme} ${width}`, kind: 'look', once: true, run: async (t) => { const { user, doc } = await people(t); return sweep(t, { 'Every tool pinned': pinEverything }, async () => { const page = await t.openWindow({ user, theme, width, height }); await t.openDoc(page, doc); return page; }, `pins-${tag}`); } });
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
// Every menu and window a person can open from the frame, in a short window (a
// laptop at 150%): nothing cut off by the window, nothing lying over a control.
/** The open menus and windows with a control the window cuts, or another part covers. */
const cutOrCovered = (page) => page.evaluate(() => {
  const POP = '[role=menu],[role=dialog],[class*=popover],[class*=-card],[class*=flyout],.left-rail__panel'; const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest('[inert],[aria-hidden=true]'); const wrong = []; let open = 0;
  for (const pop of document.querySelectorAll(POP)) {
    if (!seen(pop) || pop.getBoundingClientRect().width < 60 || pop.parentElement.closest(POP) || pop.matches('.documents-desktop-card')) continue; open += 1;
    for (const c of pop.querySelectorAll('button,input,select,[role^=menuitem],a')) {
      const r = c.getBoundingClientRect(); if (!r.width || !seen(c)) continue;
      let scrolled = false; for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) { const q = p.getBoundingClientRect(); if (r.bottom > q.bottom + 1 || r.top < q.top - 1) scrolled = true; }
      if (scrolled) continue; const name = (c.getAttribute('aria-label') || c.textContent.trim()).slice(0, 24);
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1) wrong.push(`${name} is cut off`);
      else { const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (top && !c.contains(top) && !top.contains(c) && !c.closest('label')?.contains(top)) wrong.push(`${name} is covered`); }
    }
  }
  return { open, wrong };
});
for (const [part, opens, opener = null] of [
  ['the rails and the page', ['Share or export', 'Toolbars', 'Keyboard shortcuts', 'History', 'Open account menu', 'Pin a tool', 'Pinned tools menu', 'View', 'corner']],
  ['Share or export', ['Invite people', 'Send to Walkthru', 'Send to Plot', 'Export PDF…', 'Export PowerPoint', 'Save to OneDrive…', 'Save to Google Drive…'], 'Share or export'],
  ['the account menu', ['Settings', 'Connected Storage', 'Help & support'], 'Open account menu'],
]) cases.push({ name: `every menu and window fits a short window: ${part}`, kind: 'look', run: async (t) => {
  const user = await t.makeUser('look-short'); const doc = await t.makeDoc(user, { name: `Short ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) }); const page = await t.openWindow({ user, width: 911, height: 512 }); await t.openDoc(page, doc); await t.drawn(page); const checks = {};
  for (const name of opens) {
    const spots = name === 'corner' ? [[0.03, 0.03], [0.97, 0.03], [0.03, 0.95], [0.97, 0.95]] : [null];
    for (const spot of spots) {
      if (spot) { const q = await t.at(page, ...spot); await page.mouse.click(q.x, q.y, { button: 'right' }); } else { await t.button(page, opener || name).click(); if (opener) { await t.wait(300); await page.getByRole('menuitem').filter({ hasText: name }).filter({ visible: true }).first().click(); await t.wait(500); } }
      await t.wait(400); const { open, wrong } = await cutOrCovered(page); checks[`${name}${spot ? ` ${spot.join(' ')}` : ''}: ${open ? wrong.slice(0, 2).join(', ') || 'fits' : 'nothing opened'}`] = open > 0 && !wrong.length;
      for (let i = 0; i < 2; i += 1) await t.key(page, 'Escape', 200);
      const shut = page.locator('.left-rail__close').filter({ visible: true }).first(); if (await shut.isVisible().catch(() => false)) { await shut.click(); await t.wait(300); }
    }
  }
  return t.share(checks);
} });
cases.push({ name: 'the bar over a picked mark shows wherever the mark lies: corners, a tiny one, one that fills the page, zoomed in', kind: 'look', run: async (t) => {
  const user = await t.makeUser('look-bar'); const doc = await t.makeDoc(user, { name: `Bar ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(2) }); const checks = {};
  const page = await t.openWindow({ user, width: 1200, height: 760 }); await t.openDoc(page, doc); await t.drawn(page);
  const seen = async (name) => { const at = await t.until(() => page.evaluate(() => { const bar = document.querySelector('.selection-quick-bar[data-visible=true]'); const r = bar?.getBoundingClientRect();
    if (!r?.width) return false; const b = bar.querySelector('button').getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && bar.contains(top); }), 2500); checks[name] = at !== null; };
  const pick = async ([x0, y0, , y1]) => { const p = await t.at(page, x0 + 0.001, (y0 + y1) / 2); await page.mouse.click(p.x, p.y); };
  for (const [name, box] of [['top left', [0.01, 0.01, 0.06, 0.07]], ['top right', [0.93, 0.01, 0.99, 0.07]], ['bottom left', [0.01, 0.86, 0.06, 0.93]], ['bottom right', [0.93, 0.86, 0.99, 0.93]], ['tiny', [0.45, 0.45, 0.47, 0.47]], ['fills the page', [0.02, 0.02, 0.98, 0.96]]]) {
    await t.draw(page, 'r', box); await t.key(page, 'v', 300); await pick(box); await seen(name);
    if (name === 'fills the page') { await page.mouse.move(600, 420); await page.keyboard.down('Control'); for (let i = 0; i < 8; i += 1) { await page.mouse.wheel(0, -120); await t.wait(60); } await page.keyboard.up('Control'); await t.wait(900); await seen('zoomed in on it'); }
    else { await t.key(page, 'Delete', 300); await t.key(page, 'Escape', 200); }
  }
  return t.share(checks);
} });
// Dec 30: "Could not reach Google Drive." lay over the Google Drive row itself.
cases.push({ name: 'New / Import: a message covers no row', kind: 'look', run: async (t) => {
  const user = await t.makeUser('look-said'); const page = await t.openWindow({ user, width: 1280, height: 800 });
  await t.button(page, 'New / Import').click(); await page.locator('.new-import__row').first().waitFor();
  await page.evaluate(() => { const two = new DataTransfer(); for (const name of ['One.pdf', 'Two.pdf']) two.items.add(new File(['%PDF-1.4'], name, { type: 'application/pdf' })); const on = document.querySelector('.new-import__row'); for (const kind of ['dragenter', 'dragover', 'drop']) on.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: two })); });
  await page.locator('.new-import__said [role="alert"]').waitFor(); await t.wait(400);
  const over = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.new-import__row')].filter((r) => r.checkVisibility()).map((r) => r.getBoundingClientRect().bottom)) - document.querySelector('.new-import__said p').getBoundingClientRect().top);
  return { score: over <= 1 ? 1 : 0, note: over <= 1 ? '' : `the message lies ${Math.round(over)} px over the last row` };
} });
cases.push({ name: 'New / Import opens at its top in a short window', kind: 'look', run: async (t) => {
  const user = await t.makeUser('look-new'); await t.makeDoc(user, { name: 'One.pdf' }); const page = await t.openWindow({ user, width: 911, height: 420 }); await t.homeReady(page); await t.button(page, 'New / Import').click(); await t.wait(700);
  const at = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('[data-home-new-sheet], [data-home-new-sheet] *')].map((e) => e.scrollTop))); return t.right(at === 0, `scrolled down ${at} px`);
} });
// A small laptop with enlarged text: every button is in the window, or in something a wheel can move (the right rail's last ones were not, KAL-1053).
const CUT = () => [...document.querySelectorAll('button,a[href],input,select,textarea,[role=menuitem],[role=option],[role=tab],[role=radio]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => {
  const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || e.closest('.survey-pdfjs-page-div,[inert],[aria-hidden=true]')) return ''; const mid = [r.left + r.width / 2, r.top + r.height / 2]; let box = [0, 0, innerWidth, innerHeight]; let held = getComputedStyle(e).position === 'fixed';
  for (let p = e.parentElement; p && !held; p = p.parentElement) { const s = getComputedStyle(p); const b = p.getBoundingClientRect(); if (/auto|scroll/.test(s.overflowY + s.overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) { const seen = Math.min(b.bottom, innerHeight) - Math.max(b.top, 0); if (b.height < 24) return `${e.getAttribute('aria-label') || e.innerText.trim().slice(0, 30)} (its list is ${Math.round(b.height)} px high)`; if (seen >= 24) return ''; } if (/hidden|clip/.test(s.overflowY + s.overflowX) && b.height > 0) box = [Math.max(box[0], b.left), Math.max(box[1], b.top), Math.min(box[2], b.right), Math.min(box[3], b.bottom)]; held = s.position === 'fixed'; }
  return mid[0] < box[0] || mid[0] > box[2] || mid[1] < box[1] || mid[1] > box[3] ? e.getAttribute('aria-label') || e.innerText.trim().slice(0, 30) || e.tagName : '';
}).filter(Boolean);
for (const [width, height] of [[960, 400], [911, 512], [683, 384], [683, 330]]) cases.push({ name: `a low window (${width} by ${height}): every button can be reached`, kind: 'look', run: async (t) => {
  const user = await t.makeUser(`look-low${height}`); const project = await t.makeProject(user, 'Low'); const doc = await t.makeDoc(user, { name: 'Low.pdf', projectId: project }); const page = await t.openWindow({ user, width, height }); page.setDefaultTimeout(5000); const checks = {};
  const see = async (what, open) => { if (open) await open().catch((e) => { checks[what] = `not opened: ${String(e.message).split('\n')[0].slice(0, 80)}`; }); await t.wait(500); checks[what] ||= [...new Set(await page.evaluate(CUT))].slice(0, 8).join(', '); if (process.env.EVAL_SHOTS) await t.picture(page, `low-${height}-${what.replace(/\W+/g, '-')}`); };
  const shut = async () => { await page.keyboard.press('Escape'); await t.wait(300); }; const press = (name) => () => t.button(page, name).first().click();
  await t.homeReady(page); await see('Home'); await see('New / Import', press('New / Import')); await shut(); await see('Projects', press('Projects')); await see('New project', press('New project')); await shut(); await see('Templates', press('Templates')); await see('Library', press('Library')); await see('Documents', press(/^Documents/));
  await see('the account menu', press('Open account menu')); await see('Settings', () => page.getByRole('menuitem', { name: /^Settings/ }).first().click()); await shut(); await shut();
  await t.openDoc(page, doc); await t.drawn(page); await see('a document');
  for (const panel of ['Pages', 'Search text', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations', 'History', 'Toolbars', 'Keyboard shortcuts']) { await see(panel, press(panel)); if (/Toolbars|Keyboard/.test(panel)) await shut(); }
  await see('Survey', press('Survey')); await press('Survey')().catch(() => {}); await see('View', press('View')); await shut(); await see('Share', press('Share or export')); await shut(); await see('Pin a tool', press('Pin a tool')); await shut();
  for (const key of ['p', 't', 'r', 'c']) await see(`tool ${key}`, () => t.key(page, key, 300)); await t.draw(page, 'r', [0.3, 0.3, 0.6, 0.6]); await t.key(page, 'v', 200); const at = await t.at(page, 0.3, 0.45); await page.mouse.click(at.x, at.y); await see('a picked mark'); await see('its panel', press('Expand menu'));
  const bad = Object.entries(checks).filter(([, v]) => v); return { score: 1 - bad.length / Object.keys(checks).length, note: bad.map(([k, v]) => `${k}: ${v}`).join('; ') };
} });
// Words picked near every edge of the page, and beside the pinned tools.
cases.push({ name: 'the menu over picked words stays in the window, off the words and off the pinned tools', kind: 'look', run: async (t) => {
  const file = await PDFDocument.create(); const font = await file.embedFont(StandardFonts.Helvetica); const sheet = file.addPage([792, 612]); const checks = {};
  const spots = [[30, 588, 'Top left words'], [660, 588, 'Top right words'], [672, 330, 'By tools'], [664, 290, 'Near tools'], [30, 14, 'Bottom left words'], [660, 14, 'Bottom right words']]; for (const [x, y, words] of spots) sheet.drawText(words, { x, y, size: 13, font });
  const user = await t.makeUser('look-words'); const pdf = Buffer.from(await file.save());
  for (const [width, height] of [[1440, 900], [911, 640]]) {
    const doc = await t.makeDoc(user, { name: `Words ${width}.pdf`, pdf }); const page = await t.openWindow({ user, width, height }); await t.openDoc(page, doc); await t.drawn(page); await t.button(page, 'View').last().click(); await t.wait(400); await page.getByRole('radio', { name: 'Fit width', exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await t.key(page, 'Escape', 300); await t.key(page, 'm');
    for (const [x, y, words] of spots) {
      const a = await t.at(page, (x + 1) / 792, 1 - (y + 5) / 612); const z = await t.at(page, (x + font.widthOfTextAtSize(words, 13) - 1) / 792, 1 - (y + 5) / 612); if (a.y < 90 || a.y > height - 12) continue;
      await page.mouse.move(a.x - 3, a.y); await page.mouse.move(a.x, a.y); await t.wait(480); await t.drag(page, a, z); await t.wait(450);
      const bad = await page.evaluate(([y0, x0, x1]) => {
        const menu = [...document.querySelectorAll('.text-selection-quick-menu')].find((e) => e.dataset.visible === 'true'); if (!menu) return `no menu for "${getSelection()}"`; const m = menu.getBoundingClientRect();
        const pins = [...document.querySelectorAll('.pinned-dock')].find((e) => e.checkVisibility())?.getBoundingClientRect(); const over = (r) => r && m.right > r.left && m.left < r.right && m.bottom > r.top && m.top < r.bottom;
        return [over(pins) && 'over the pinned tools', over({ left: x0, right: x1, top: y0 - 5, bottom: y0 + 5 }) && 'over the words', (m.left < 0 || m.top < 0 || m.right > innerWidth || m.bottom > innerHeight) && 'cut off'].filter(Boolean).join(', ');
      }, [a.y, a.x, z.x]); checks[`${words} at ${width}: ${bad || 'fine'}`] = !bad; await t.key(page, 'Escape', 200);
    }
  }
  return t.share(checks);
} });
// A notice over the foot of the page, with each side panel open, in a small window (KAL-1053: "No scale set" ran under the Pages panel).
cases.push({ name: 'a typed signature writes every European letter in its own hand', kind: 'look', async run(t) {
  const user = await t.makeUser('look-hands'); const doc = await t.makeDoc(user, { name: 'Hands.pdf' }); const page = await t.openWindow({ user }); await t.openDoc(page, doc);
  await t.button(page, 'Insert').click(); await t.wait(300); await t.button(page, 'Signature').click(); await t.wait(400); await page.locator('.signature-card__add').click(); await t.wait(300); await page.getByRole('tab', { name: 'Type' }).click(); await t.wait(300);
  const letters = 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝŸŒŠŽŁĆŃŚŹŻČŇŘĚĎŤŐŰŮĄĘĞİŞĀĒĪŪàáâãäåæçèéêëìíîïñòóôõöøùúûüýÿœšžłćńśźżčňřěďťőűůąęğışāēīū';
  await page.getByRole('dialog').getByRole('textbox').first().fill(letters.slice(0, 40)); await t.wait(400);
  const checks = await page.evaluate(async (all) => {
    const ctx = document.createElement('canvas').getContext('2d'); const out = {}; const hands = [...document.querySelectorAll('[role=dialog] *')].filter((e) => !e.children.length && /^ÀÁ/.test(e.textContent)).map((e) => getComputedStyle(e).fontFamily.split(',')[0]);
    for (const hand of new Set(hands)) {
      await document.fonts.load(`40px ${hand}`, all); const wide = (letter, other) => { ctx.font = `40px ${hand}, ${other}`; return ctx.measureText(letter).width; };
      // A letter the hand lacks takes the width of whichever stand-in follows it.
      const lacks = [...all].filter((letter) => wide(letter, 'monospace') !== wide(letter, 'serif')); out[`${hand}${lacks.length ? ` lacks ${lacks.join('')}` : ''}`] = !lacks.length;
      const ink = (letter) => { ctx.font = `400px ${hand}`; const m = ctx.measureText(letter); return m.actualBoundingBoxAscent; };
      const squashed = ['úu', 'ùu', 'áa', 'ée', 'óo'].filter(([accented, plain]) => ink(accented) < ink(plain) * 1.34); out[`${hand}: an accent stands over its letter${squashed.length ? `, not on ${squashed.join(' ')}` : ''}`] = !squashed.length;
    } return out;
  }, letters);
  checks['three hands to pick from'] = Object.keys(checks).length === 6; await page.close(); return t.share(checks);
} });

cases.push({ name: 'a notice over the page stands beside an open panel, never under it', kind: 'look', async run(t) {
  const checks = {}; const user = await t.makeUser('look-notice'); const doc = await t.makeDoc(user, { name: `Notice ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) });
  for (const [width, height] of [[920, 760], [1280, 800]]) {
    const page = await t.openWindow({ user, width, height }); await t.openDoc(page, doc);
    const look = async (when) => {
      const bad = await page.evaluate(() => {
        const e = document.querySelector('.measure-no-scale-chip'); if (!e) return 'no notice'; const r = e.getBoundingClientRect(); const sheet = document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect();
        const hid = [0.02, 0.5, 0.98].some((f) => !e.contains(document.elementFromPoint(r.x + r.width * f, r.y + r.height / 2))); const off = Math.round((r.x + r.right - sheet.x - sheet.right) / 2);
        return [hid && 'part of it is hidden', Math.abs(off) > 4 && `${off} px off the middle`, r.height > 40 && 'on two lines'].filter(Boolean).join(', ');
      }); checks[`${when} at ${width}: ${bad || 'fine'}`] = !bad;
    };
    await t.button(page, /^Measure/).first().click(); await t.wait(600); await look('no panel');
    await t.button(page, /^Pages/).first().click(); await t.wait(900); await look('Pages open');
    await t.button(page, /^Survey$/).first().click(); await t.wait(1000); await t.button(page, /^Measure/).first().click(); await t.wait(600); await look('Survey open');
    await page.close();
  }
  return t.share(checks);
} });
cases.push({ name: 'every left panel starts at the same edge: words under its title, fields and buttons four pixels before it', kind: 'look', async run(t) {
  const checks = {}; const user = await t.makeUser('look-edge'); const doc = await t.makeDoc(user, { name: `Edge ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) }); const page = await t.openWindow({ user }); await t.openDoc(page, doc);
  await t.draw(page, 'r', [0.2, 0.3, 0.4, 0.45]); await t.idle(page); await t.key(page, 'Escape', 200); await t.key(page, 'Escape', 200);
  for (const name of ['Search text', 'Layers', 'Library', 'Annotations', 'History']) {
    await t.button(page, name).first().click(); await t.wait(700);
    const at = await page.evaluate((title) => {
      const words = (e) => { const n = [...e.childNodes].find((x) => x.nodeType === 3 && x.data.trim()); if (!n) return null; const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
      const panel = document.querySelector('#left-rail-panel'); const box = panel.getBoundingClientRect(); const all = [...panel.querySelectorAll('*')].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      const head = words(all.find((e) => words(e) && e.textContent.trim() === title)); const under = (r) => r && r.width > 6 && r.top > head.bottom && r.left < box.left + 60; const min = (list) => (list.length ? Math.round(Math.min(...list)) : null);
      const paints = (e) => { const s = getComputedStyle(e); return parseFloat(s.borderLeftWidth) > 0 || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== getComputedStyle(panel).backgroundColor); };
      const fields = all.map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => under(r) && r.height >= 22 && r.height <= 44 && r.width < box.width - 4 && paints(e)).map(([, r]) => r.left - head.left);
      const loose = all.filter((e) => !e.closest('button,input,[role=option],[role=row],[role=group]') && getComputedStyle(e).textAlign !== 'center').map(words).filter(under).map((r) => r.left - head.left);
      return { fields: min(fields), words: min(loose) };
    }, name);
    if (at.fields != null) checks[`${name}: fields ${at.fields} from the title`] = Math.abs(at.fields + 4) <= 1;
    if (at.words != null) checks[`${name}: words ${at.words} from the title`] = Math.abs(at.words) <= 1;
    await t.button(page, name).first().click().catch(() => {}); await t.wait(250);
  }
  return t.share(checks);
} });
export default cases;
