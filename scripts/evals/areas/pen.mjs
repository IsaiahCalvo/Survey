// A pen on a tablet or a touch laptop (Surface Pen, Apple Pencil, Wacom). It
// must do what a mouse does with every tool, a palm on the glass must change
// nothing, and after the first pen stroke a finger moves the page and never draws.
const TOOLS = { Pen: 'p', Highlighter: 'h', Rectangle: 'r', Ellipse: 'o', Line: 'l', Arrow: 'a', Counter: 'c', 'Text box': 't', Callout: 'q' };
const only = (t) => (t.ENGINE && /webkit|firefox/.test(t.ENGINE) ? { score: 1, note: 'pen events need Chrome\'s engine' } : null);
async function begin(t, key) {
  const user = await t.makeUser(key); const doc = await t.makeDoc(user, { name: `Pen ${Date.now() % 1e6}.pdf` });
  const page = await t.openWindow({ user, width: 1180, height: 820, context: { viewport: { width: 1180, height: 820 }, hasTouch: true } }); await t.openDoc(page, doc); await t.wait(900);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, p, { button = 'left', buttons = 1, force = 0.5 } = {}) => cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, pointerType: 'pen', button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1, force, tiltX: 20, tiltY: 10 });
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const stroke = async (a, b, { steps = 8, during, button = 'left', buttons = 1 } = {}) => {
    await send('mouseMoved', a, { button: 'none', buttons: 0, force: 0 }); await send('mousePressed', a, { button, buttons });
    for (let i = 1; i <= steps; i += 1) { await send('mouseMoved', { x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps }, { button, buttons, force: 0.2 + 0.6 * i / steps }); await during?.(i); await t.wait(16); }
    await send('mouseReleased', b, { button, buttons: 0, force: 0 }); await t.wait(350);
  };
  const count = async () => (await t.marks(page)).length;
  const place = () => page.evaluate(() => { const b = document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect(); return [b.x, b.y, b.width].map(Math.round); });
  return { page, stroke, touch, count, place, tap: (p) => stroke(p, p, { steps: 0 }) };
}
export default [
  { name: 'every tool draws, a tap picks, a drag moves', kind: 'works', async run(t) {
    const no = only(t); if (no) return no; const { page, stroke, tap, count } = await begin(t, 'pen-tools'); const share = {}; let i = 0;
    for (const [name, k] of Object.entries(TOOLS)) {
      const x = 0.08 + 0.22 * (i % 4); const y = 0.1 + 0.13 * Math.floor(i / 4); i += 1; const before = await count(); await t.idle(page); await t.key(page, k, 250);
      await stroke(await t.at(page, x, y), await t.at(page, x + 0.14, y + 0.07)); if (k === 't' || k === 'q') { await page.keyboard.type('Door 4'); await t.key(page, 'Escape', 300); } await t.idle(page); share[name] = await count() > before;
    }
    const before = await count(); await t.key(page, 'g', 250); for (const [x, y] of [[0.1, 0.55], [0.25, 0.55], [0.25, 0.63]]) { await tap(await t.at(page, x, y)); await t.wait(120); } await t.key(page, 'Enter', 300); await t.idle(page); share['Polygon by taps'] = await count() === before + 1;
    const shot = JSON.stringify(await t.marks(page)); await t.key(page, 'v', 200); await tap(await t.at(page, 0.52, 0.135)); share['a tap picks'] = await page.locator('[data-resize-handle]').count() > 0;
    await stroke(await t.at(page, 0.52, 0.135), await t.at(page, 0.55, 0.15)); share['a drag moves'] = JSON.stringify(await t.marks(page)) !== shot; share[page.faults.join() || 'no errors'] = !page.faults.length;
    return t.share(share);
  } },
  { name: 'a palm on the glass, a finger after the pen, and the button on its side', kind: 'works', async run(t) {
    const no = only(t); if (no) return no; const { page, stroke, touch, count, place } = await begin(t, 'pen-palm'); const share = {}; const palm = { radiusX: 30, radiusY: 40 };
    await t.key(page, 'p', 250); const a = await t.at(page, 0.2, 0.3); const b = await t.at(page, 0.7, 0.35); const was = await place();
    await stroke(a, b, { steps: 20, during: async (i) => { if (i === 5) await touch('touchStart', [{ x: a.x + 60, y: a.y + 140, ...palm }]); if (i === 10) await touch('touchMove', [{ x: a.x + 80, y: a.y + 110, ...palm }]); } });
    await touch('touchEnd', []); await t.wait(500); const mark = (await t.marks(page))[0]; share['one stroke with a palm down'] = await count() === 1; share['the page stood still'] = String(await place()) === String(was);
    const wide = await page.evaluate((id) => document.querySelector(`[data-annotation-id="${id}"]`)?.getBoundingClientRect().width || 0, mark?.id); share['the stroke is whole'] = wide > (b.x - a.x) * 0.95;
    // Zoomed in, so there is somewhere to go.
    for (let i = 0; i < 4; i += 1) await t.key(page, 'Control+=', 250); await t.wait(400); const from = await t.at(page, 0.5, 0.5); const stood = await place();
    await touch('touchStart', [from]); for (let i = 1; i <= 8; i += 1) { await touch('touchMove', [{ x: from.x - 12 * i, y: from.y - 12 * i }]); await t.wait(16); } await touch('touchEnd', []); await t.wait(900);
    const now = await place(); share['a finger draws nothing'] = await count() === 1; share[`a finger moves the page (${now[0] - stood[0]}, ${now[1] - stood[1]})`] = now[1] < stood[1] - 40;
    const p = { x: 500, y: 500 }; await stroke(p, { x: 560, y: 500 }, { steps: 5, button: 'right', buttons: 2 }); share['the side button draws nothing'] = await count() === 1; share[page.faults.join() || 'no errors'] = !page.faults.length;
    return t.share(share);
  } },
  { name: 'Home by pen: a tap opens a menu, a file and a tab', kind: 'works', async run(t) {
    const no = only(t); if (no) return no; const { page, tap } = await begin(t, 'pen-home'); const share = {}; const mid = async (l) => { const r = await l.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    await tap(await mid(page.getByRole('button', { name: /^Share/ }).filter({ visible: true }).first())); share['Share opens'] = await page.locator('[role=menu]:visible').count() === 1; await t.key(page, 'Escape', 250);
    await tap(await mid(page.locator('.tab-bar').getByText('Home', { exact: true }).first())); await t.homeReady(page); await t.wait(600); const row = page.locator('.documents-desktop-card').getByText(/^Pen \d+/).first(); await row.waitFor();
    share['Home opens'] = true; await tap(await mid(row)); share['the file opens'] = await t.until(async () => page.locator('.survey-pdfjs-page-div').first().isVisible(), 6000) !== null; share[page.faults.join() || 'no errors'] = !page.faults.length;
    return t.share(share);
  } },
];
