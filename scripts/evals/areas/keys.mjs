// The browser's Back button, Escape, the keyboard, and words half typed.
const start = async (t, name) => {
  const user = await t.makeUser('keys'); const doc = await t.makeDoc(user, { name: `Keys ${name} ${Date.now() % 1e6}.pdf` });
  const page = await t.openWindow({ user });
  // Opened from Home, as a person does, so Back has somewhere to go.
  await page.getByText(doc.name, { exact: true }).filter({ visible: true }).first().dblclick(); await t.drawn(page, 1200);
  return { user, doc, page };
};
const inDocument = (page) => page.evaluate(() => { const c = document.querySelector('.survey-pdfjs-page-canvas'); return !!c && c.getBoundingClientRect().width > 5 && c.checkVisibility({ visibilityProperty: true }); });
const windows = (page) => page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=menu],[role=alertdialog],[role=listbox]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 5 && r.height > 5 && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.05; }).length);
const share = async (t, page, item) => { await t.button(page, 'Share or export').click(); await t.wait(350); if (item) { await page.getByRole('menuitem', { name: item }).filter({ visible: true }).first().click(); await t.wait(700); } };
const OPEN = {
  'Share menu': (t, p) => share(t, p), 'Share window': (t, p) => share(t, p, /^Invite people/), 'Export window': (t, p) => share(t, p, /^Export PDF/),
  Toolbars: (t, p) => t.button(p, 'Toolbars').click(), 'Keyboard shortcuts': (t, p) => t.button(p, 'Keyboard shortcuts').click(), View: (t, p) => t.button(p, 'View').click(),
  'Pin a tool': (t, p) => t.button(p, 'Pin a tool').click(), 'Account menu': (t, p) => t.button(p, 'Open account menu').click(), 'Page menu': (t, p) => p.mouse.click(720, 420, { button: 'right' }),
};
// A key of another keyboard: what it types, and its place on a US one.
const CTRL = 2; const SHIFT = 8;
const foreign = async (t, page) => {
  const cdp = await page.context().newCDPSession(page);
  return async (key, code, modifiers = 0) => {
    const at = { key, code, modifiers, windowsVirtualKeyCode: /^[a-z]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0 };
    await cdp.send('Input.dispatchKeyEvent', { type: modifiers & CTRL ? 'rawKeyDown' : 'keyDown', ...at, ...(modifiers & CTRL ? {} : { text: key }) }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...at }); await t.wait(500);
  };
};
const pageWidth = (page) => page.evaluate(() => Math.round(document.querySelector('.survey-pdfjs-page-canvas').getBoundingClientRect().width));
const KEYBOARDS = {
  German: { tools: [['r', 'KeyR'], ['l', 'KeyL']], undo: ['z', 'KeyY'], redo: ['y', 'KeyZ'], out: ['-', 'Slash'], into: ['+', 'BracketRight'], fit: ['0', 'Digit0'], help: ['/', 'Digit7', SHIFT] },
  French: { tools: [['a', 'KeyQ'], ['r', 'KeyR']], undo: ['z', 'KeyW'], redo: ['y', 'KeyY'], out: ['-', 'Digit6'], into: ['=', 'Equal'], fit: ['à', 'Digit0'], help: ['/', 'Period', SHIFT] },
  Russian: { tools: [['к', 'KeyR'], ['д', 'KeyL']], undo: ['я', 'KeyZ'], redo: ['н', 'KeyY'], out: ['-', 'Minus'], into: ['=', 'Equal'], fit: ['0', 'Digit0'], help: ['.', 'Slash'] },
  Greek: { tools: [['ρ', 'KeyR'], ['λ', 'KeyL']], undo: ['ζ', 'KeyZ'], redo: ['υ', 'KeyY'], out: ['-', 'Minus'], into: ['=', 'Equal'], fit: ['0', 'Digit0'], help: ['/', 'Slash'] },
};
export default [
  ...Object.entries(KEYBOARDS).map(([name, k]) => ({
    name: `a ${name} keyboard: tools, undo, redo, zoom and the shortcuts list by their own keys`, kind: 'works',
    async run(t) {
      if (t.ENGINE !== 'chromium') return t.right(true, 'Chromium only');
      const { page } = await start(t, name); const checks = {}; const press = await foreign(t, page); const many = async () => (await t.marks(page)).length; const help = () => page.locator('[data-keyboard-shortcuts-modal="true"]').filter({ visible: true }).count();
      let n = 0; for (const tool of k.tools) { await press(...tool); await t.drag(page, await t.at(page, 0.1 + n * 0.3, 0.2), await t.at(page, 0.3 + n * 0.3, 0.35)); await t.wait(500); n += 1; checks[`tool key ${tool[0]}`] = await many() === n; if (await many() !== n) break; }
      await press(...k.undo, CTRL); checks.undo = await many() === n - 1; await press(...k.redo, CTRL); checks.redo = await many() === n;
      const w0 = await pageWidth(page); await press(...k.into, CTRL); await t.wait(500); const w1 = await pageWidth(page); checks['zoom in'] = w1 > w0 + 5; await press(...k.out, CTRL); await t.wait(500); checks['zoom out'] = await pageWidth(page) < w1 - 5; checks['no window opened'] = !await help(); await page.keyboard.press('Escape');
      await press(...k.into, CTRL); await press(...k.into, CTRL); await t.wait(400); const big = await pageWidth(page); await press(...k.fit, CTRL); await t.wait(700); checks.fit = Math.abs(await pageWidth(page) - big) > 5;
      await press(k.help[0], k.help[1], CTRL | (k.help[2] || 0)); checks['the shortcuts list'] = !!await help(); await page.keyboard.press('Escape'); checks['no page errors'] = !page.faults.length;
      return t.share(checks);
    },
  })),
  {
    name: 'Back closes what is open and stays in the document', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'back'); const checks = {};
      for (const [name, open] of Object.entries(OPEN)) {
        if (!await inDocument(page)) { await page.goForward().catch(() => {}); await t.wait(1500); }
        await page.keyboard.press('Escape'); await t.wait(250); const none = await windows(page); await open(t, page); await t.wait(600);
        const opened = await windows(page); await page.goBack({ waitUntil: 'commit' }).catch(() => {}); await t.wait(700);
        checks[name] = opened > none && (await windows(page)) <= none && await inDocument(page);
        if (!await inDocument(page)) return t.share({ ...checks, 'stayed in the document': false });
      }
      return t.share(checks);
    },
  },
  {
    name: 'Escape closes each window and gives the keys back to its button', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'escape'); const checks = {};
      for (const [name, open] of Object.entries(OPEN)) {
        if (name === 'Page menu') continue; await open(t, page); await t.wait(600); await page.keyboard.press('Escape'); await t.wait(500);
        const focus = await page.evaluate(() => (document.activeElement === document.body ? 'nothing' : document.activeElement.getAttribute('aria-label') || document.activeElement.innerText || document.activeElement.tagName));
        checks[`${name} (${String(focus).slice(0, 24)})`] = (await windows(page)) === 0 && focus !== 'nothing';
      }
      return t.share(checks);
    },
  },
  {
    // Two windows once let Tab walk out onto the page behind them (Dec 30).
    name: 'Tab stays inside each window, both ways', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'inside'); const checks = {};
      const WINDOWS = {
        'Share window': OPEN['Share window'], 'Export window': OPEN['Export window'], 'Keyboard shortcuts': OPEN['Keyboard shortcuts'],
        'Send window': (x, p) => share(x, p, /^Send to Walkthru/),
        Settings: async (x, p) => { await x.button(p, 'Open account menu').click(); await x.wait(400); await p.getByRole('menuitem', { name: /^Settings/ }).filter({ visible: true }).first().click(); await x.wait(900); },
      };
      for (const [name, open] of Object.entries(WINDOWS)) {
        await open(t, page); await t.wait(700); let out = '';
        for (const press of [...Array(24).fill('Tab'), ...Array(30).fill('Shift+Tab')]) {
          await page.keyboard.press(press); await t.wait(25);
          out ||= await page.evaluate(() => (document.activeElement.closest('[role=dialog],[role=menu],[role=listbox]') ? '' : `${document.activeElement.tagName} ${document.activeElement.getAttribute('aria-label') || ''}`));
        }
        checks[out ? `${name} (left to ${out})` : name] = !out;
        await page.keyboard.press('Escape'); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(300);
      }
      return t.share(checks);
    },
  },
  {
    name: 'a press on the plan ends typing in a side field', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'fields'); await t.draw(page, 'r', [0.3, 0.4, 0.5, 0.5]); await t.idle(page); const checks = {};
      for (const [panel, tool] of [['Search text', 'v'], ['Annotations', 'v'], ['Search text', 'm'], ['Annotations', 'p']]) {
        await t.key(page, tool, 250); await t.button(page, panel).click(); await t.wait(700);
        const field = page.locator('input[type=search],input[placeholder*=earch]').filter({ visible: true }).first(); await field.click(); await field.fill('door'); await t.wait(250);
        const a = await t.at(page, 0.75, 0.3); await page.mouse.click(a.x, a.y); await t.wait(300); await page.keyboard.press('l'); await t.wait(200);
        checks[`${panel} with ${tool}`] = (await field.inputValue().catch(() => 'door')) === 'door' && !(await page.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)));
        await t.idle(page); await t.button(page, panel).click(); await t.wait(400);
      }
      return t.share(checks);
    },
  },
  {
    // A field drawn anew while someone types loses the cursor, and the next
    // letters are taken as tool keys (a fault Walkthru had).
    name: 'a name cleared by hand: the cursor stays and the letters go in', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'cleared'); await t.draw(page, 'r', [0.5, 0.5, 0.7, 0.6]); await t.idle(page); const checks = {};
      const FIELDS = 'input:not([type]),input[type=text],input[type=search],textarea,[contenteditable=true]';
      const clear = async (where) => {
        for (const field of await page.locator(FIELDS).filter({ visible: true }).all()) {
          if (await field.evaluate((e) => !!e.closest('[inert]') || e.readOnly || e.disabled).catch(() => true)) continue;
          const name = await field.evaluate((e) => { window.evalField = e; return e.getAttribute('aria-label') || e.placeholder || 'words'; });
          await field.click(); await t.key(page, 'Control+a', 60); await t.key(page, 'Backspace', 450);
          for (const letter of 'vre') await t.key(page, letter, 90);
          checks[`${where}: ${name}`] = await page.evaluate(() => { const e = document.activeElement; return e === window.evalField && (e.value ?? e.textContent).includes('vre'); });
        }
      };
      for (const [panel, add] of [['Layers', 'Add layer'], ['Bookmarks', 'Add bookmark'], ['Spaces', 'Create space'], ['Annotations', null]]) {
        await t.button(page, panel).click(); await t.wait(450); if (add) await t.button(page, add).click(); await t.wait(450); await clear(panel); await t.key(page, 'Escape'); await t.key(page, 'Escape');
      }
      await t.key(page, 'v'); const edge = await t.at(page, 0.5, 0.55); await page.mouse.click(edge.x, edge.y); await t.wait(500);
      const expand = t.button(page, 'Expand menu'); if (await expand.isVisible().catch(() => false)) await expand.click(); await t.wait(600); await clear('Properties');
      checks['at least 8 fields tried'] = Object.keys(checks).length >= 8;
      return t.share(checks);
    },
  },
  {
    // Japanese: the letters stand underlined until Enter picks the word. That Enter, and Escape, are not the app's.
    name: 'a Japanese word: the Enter and Escape that build it send, close and lose nothing', kind: 'works',
    async run(t) {
      if (t.ENGINE !== 'chromium') return t.right(true, 'Chromium only');
      const { user, page, doc } = await start(t, 'japanese'); const checks = {}; let cdp = await page.context().newCDPSession(page); let at = page;
      const underlined = async (text) => { await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); await t.wait(120); };
      const inside = async (key) => { await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: 229 }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27 }); await t.wait(250); };
      const field = () => at.evaluate(() => { const e = document.activeElement; return e?.matches('input,textarea,[contenteditable]') ? (e.value ?? e.textContent) : null; });
      const build = async (name) => { await underlined('かいぎ'); await inside('Escape'); checks[`${name}: Escape`] = await field() !== null; await underlined('かいぎしつ'); await inside('Enter'); checks[`${name}: Enter`] = await field() !== null; await cdp.send('Input.insertText', { text: '会議室' }); await t.wait(200); checks[`${name}: the word`] = (await field() || '').includes('会議室'); };
      await t.draw(page, 't', [0.2, 0.2, 0.5, 0.28]); await build('text box'); await page.keyboard.press('Escape'); await t.wait(500); checks['on the page once'] = (await page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div')].map((e) => e.textContent).join(' '))).split('会議室').length === 2; await t.idle(page);
      const c = await t.at(page, 0.7, 0.4); await page.keyboard.press('n'); await page.mouse.click(c.x, c.y); await t.wait(700); if (await field() === null) checks['comment: a box to type in'] = false; else { await build('comment'); checks['comment: not sent yet'] = !(await t.admin.from('mark_comments').select('id').eq('document_id', doc.id)).data?.length; } await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await t.wait(400);
      at = await t.openWindow({ user }); await t.homeReady(at); cdp = await at.context().newCDPSession(at); await t.button(at, 'Projects').first().click(); await t.button(at, 'New project').first().click(); await t.wait(500); await at.getByLabel('Project name').filter({ visible: true }).first().focus(); await build('project name');
      return t.share(checks);
    },
  },
  {
    name: 'words half typed are there after Back and after a reload', kind: 'works',
    async run(t) {
      const { page, doc } = await start(t, 'half'); page.on('dialog', (d) => d.accept()); const checks = {};
      const seen = () => page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div')].map((e) => e.textContent).join(' '));
      await t.draw(page, 't', [0.2, 0.2, 0.5, 0.28]); await page.keyboard.type('half before Back'); await t.wait(200); await page.goBack({ waitUntil: 'commit' }); await t.wait(1500);
      if (!await inDocument(page)) await t.openDoc(page, doc); await t.wait(1200); checks.Back = /half before Back/.test(await seen());
      await t.idle(page); await t.draw(page, 'q', [0.3, 0.7, 0.5, 0.55]); await t.wait(400); await page.keyboard.type('half before reload'); await t.wait(200); await page.reload(); await t.wait(1500);
      if (!await inDocument(page)) await t.openDoc(page, doc); await t.wait(1500); checks.reload = /half before reload/.test(await seen());
      return t.share(checks);
    },
  },
  {
    name: 'every control reached with Tab shows its ring', kind: 'look',
    async run(t) {
      const { page } = await start(t, 'ring'); const bad = new Set(); let count = 0;
      for (const where of ['document', 'home']) {
        if (where === 'home') { await page.goto('/'); await t.homeReady(page); }
        await page.mouse.click(720, 8);
        for (let i = 0; i < 45; i += 1) {
          await page.keyboard.press('Tab'); await t.wait(190);
          const r = await page.evaluate(() => {
            const e = document.activeElement; if (!e || e === document.body) return null; const b = e.getBoundingClientRect(); if (b.width < 3 || b.height < 3) return null;
            for (let x = e, i = 0; x && i < 4; x = x.parentElement, i += 1) { const c = getComputedStyle(x); if ((c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 1.5) || /(^|[ ,])(0px 0px 0px [12](\.\d+)?px|inset 0px 0px 0px [12])/.test(c.boxShadow)) return { ok: true }; }
            for (const x of e.querySelectorAll('*')) { const c = getComputedStyle(x); if (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 1.5) return { ok: true }; }
            return { ok: false, name: (e.getAttribute('aria-label') || e.innerText || e.tagName).slice(0, 40) };
          });
          if (r) { count += 1; if (!r.ok) bad.add(`${where}: ${r.name}`); }
        }
      }
      return { score: count ? Math.max(0, 1 - bad.size / count) : 0, note: bad.size ? `no ring on ${[...bad].join(', ')}` : `${count} controls` };
    },
  },
];
