/**
 * The one window that looks through OneDrive, SharePoint and Google Drive
 * (KAL-1082). Owner, 2026-12-31: moving between places was "clunky", lists
 * "load fresh every single time", and he wants it instant, pretty and easy to
 * understand, in every app.
 *
 * So the frame never goes away: places on the left, one box over the list, the
 * way to the folder, and the list. A press changes the list alone. A list seen
 * before shows at once (keptLists.js) and is asked for again behind it; the
 * other places load ahead while the first one is read.
 *
 * The app gives the dialog round it, its button classes, the icons, and what
 * talks to the drives. Survey holds the one copy; Walkthru and Plot carry this
 * file byte for byte, so it imports nothing.
 *
 * What the app hands in may throw an Error with `kind`: 'connect' (no sign-in,
 * or it has ended; `only` when it is for this one place, `again` when there was
 * one) or 'none' (this account has nothing of the kind, and says so).
 */

const FRESH = 15 * 1000; // a list this new is not asked for again
const AHEAD_FRESH = 60 * 1000;
const PEEK = 80; // a pointer that rests on a folder
const TYPING = 250;

/** One web address on its own is a link; anything else is a search. */
export const isLink = (text) => /^https?:\/\/\S+$/i.test(text.trim());

/** "8:04 AM" today, "Dec 30" this year, "Dec 30, 2025" before. */
export function shortDate(value, now = new Date()) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

export function shortSize(bytes) {
  const size = Number(bytes) || 0;
  if (!size) return '';
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  const mb = size / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** What is known already for these words, before the drive answers. */
export function findKept(entries, text, most = 50) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = new Map();
  if (!words.length) return [];
  for (const entry of entries) {
    for (const row of entry.rows) {
      if (found.size >= most) return [...found.values()];
      const name = row.name.toLowerCase();
      if (row.kind !== 'site' && !found.has(row.id) && words.every((word) => name.includes(word))) {
        found.set(row.id, row.where || !entry.way ? row : { ...row, where: entry.way });
      }
    }
  }
  return [...found.values()];
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

/** An icon is the app's own markup, never a file's words. */
function art(markup) {
  const node = el('span', { class: 'file-browser__icon', 'aria-hidden': 'true' });
  node.innerHTML = markup || '';
  return node;
}

let serial = 0;

const keyOf = (step) => `${step.drive}/${step.site || step.folder ? JSON.stringify([step.site, step.folder]) : step.id}`;

// A window and whatever warmed its lists share one ask for each.
const asks = new WeakMap();
const goingFor = (kept) => {
  if (!asks.has(kept)) asks.set(kept, new Map());
  return asks.get(kept);
};

/**
 * @param {{ body: HTMLElement, foot: HTMLElement }} hosts
 * @param {object} o
 * @param {{ id: string, name: string, icon: string, drive: string, empty?: string, note?: string,
 *   more?: { label: string, run: (ask: { signal: AbortSignal, say: (words: string) => void }) => any } }[]} o.places the left side.
 *   `more` is a button beside the place's name; its `run` answers as `open` does
 * @param {string} [o.start] the place it opens on
 * @param {{ get: Function, put: Function, all: Function, drop: Function }} o.kept keptLists for this account
 * @param {(step: object) => Promise<{ rows: object[], more?: boolean }>} o.load a place's list, or a folder's: a row's
 *   `step` with the place's `id` and `drive`. A row: `{ id, name, kind, where?, at?, size?, step? | open? }`
 * @param {(text: string, drive: string) => Promise<{ rows: object[] }>} o.search
 * @param {(url: string) => Promise<object>} [o.link] the row a pasted link stands for
 * @param {(file: any, ask: { signal: AbortSignal, say: (words: string) => void }) => Promise<any>} o.open
 *   the row's `open`; false keeps the window
 * @param {(drive: string, ask: { signal: AbortSignal }) => Promise<boolean | void>} o.connect called inside the press;
 *   false when the page is leaving for the sign-in
 * @param {(host: HTMLElement, drive: string) => (void | (() => void))} [o.connectHelp] under the Connect button
 * @param {Record<string, { company: string, name: string, hint?: string }>} o.drives by a place's `drive`.
 *   `hint` is said over Connect where a sign-in does not last (Plot's Microsoft one)
 * @param {string} o.kinds the files this app opens, as it says them: "PDF, Excel or Visio"
 * @param {Record<string, string>} o.kindWords by a row's `kind`, for a screen reader
 * @param {Record<string, string>} o.icons markup by icon name and by row kind, plus search, back and clear
 * @param {string} [o.note] stands in the foot while nothing else is said
 * @param {(error: any, fallback: string) => string} o.words
 * @param {() => void} o.close
 * @param {(busy: boolean) => void} [o.onBusy] true while a file is on its way
 * @param {{ button: string, primary: string, field: string }} o.classes
 * @param {string} [o.error] said at once (a sign-in that came back refused)
 */
export function mountFileBrowser({ body, foot }, o) {
  const id = `file-browser-${++serial}`;
  const stop = new AbortController();
  const { signal } = stop;
  const { kept } = o;

  const first = o.places.find((place) => place.id === o.start) ?? o.places[0];
  let way = [first]; // the place, then each folder: `{ id, drive, name, ...row.step }`
  let typed = ''; // the words being searched, or a link
  let view = null; // what the list shows: `{ key, rows, more, state, error }`
  let turn = 0;
  let opening = null; // the id of the row on its way
  const connected = {}; // by drive: true | false | undefined
  const going = goingFor(kept); // one ask at a time for each list
  const answers = new Map(); // what each search of this visit found
  const here = () => way[way.length - 1];
  const wayWords = (path) => path.map((step) => step.name).join(' › ');

  // The rail.
  const rail = el('div', { class: 'file-browser__places', role: 'group', 'aria-label': 'Places' });
  for (const [index, place] of o.places.entries()) {
    const word = el('span', { class: 'file-browser__place-word' });
    rail.append(el('button', {
      type: 'button', class: 'file-browser__place', 'data-place': place.id,
      'data-first-of-drive': index > 0 && o.places[index - 1].drive !== place.drive,
      onclick: () => go([place]),
    }, art(o.icons[place.icon]), el('span', { class: 'file-browser__place-name' }, place.name), word));
  }
  rail.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const buttons = [...rail.children];
    const at = buttons.indexOf(document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length].focus();
  });

  // One box: words search, a link opens.
  const finger = globalThis.matchMedia?.('(pointer: coarse), (hover: none)').matches;
  const box = el('input', {
    id: `${id}-find`, type: 'text', inputmode: 'search', enterkeyhint: 'search', class: `file-browser__find ${o.classes.field}`,
    'aria-label': 'Search files or paste a link', placeholder: 'Search or paste a link', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    'data-autofocus': !finger, 'aria-controls': `${id}-list`,
    oninput: () => type(box.value),
    onkeydown: (event) => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); rowButtons()[0]?.focus(); }
      // Only a finished list: what Enter opens is the row the person can read.
      if (event.key === 'Enter') { event.preventDefault(); if (typed && view?.state === 'ready') rowButtons()[0]?.click(); }
      if (event.key === 'Escape' && box.value) { event.preventDefault(); event.stopPropagation(); type(''); }
    },
  });
  const wipe = el('button', { type: 'button', class: 'file-browser__wipe', 'aria-label': 'Clear search', hidden: true, onclick: () => { type(''); box.focus({ preventScroll: true }); } });
  wipe.append(art(o.icons.clear));
  const find = el('div', { class: 'file-browser__box' }, art(o.icons.search), box, wipe);

  // The way to the folder.
  const back = el('button', { type: 'button', class: 'file-browser__back', 'aria-label': 'Back', onclick: () => go(way.slice(0, -1)) }, art(o.icons.back));
  const crumbs = el('nav', { class: 'file-browser__way', 'aria-label': 'Folder' });
  const more = el('button', { type: 'button', class: 'file-browser__more', onclick: () => void runMore() });
  const head = el('div', { class: 'file-browser__head' }, back, crumbs, more);

  const list = el('ul', { class: 'file-browser__list', id: `${id}-list`, 'aria-label': 'Files', tabindex: -1 });
  const side = el('div', { class: 'file-browser__side' }, head, list);
  const root = el('div', { class: 'file-browser', tabindex: finger ? -1 : null, 'data-autofocus': Boolean(finger) },
    find, el('div', { class: 'file-browser__desk' }, rail, side));
  const said = el('span', { class: 'file-browser__said', role: 'status' });
  const again = el('button', { type: 'button', class: 'file-browser__link', onclick: () => { tell(); void read(true); } }, 'Try again');
  const end = el('div', { class: 'file-browser-foot' }, said, again);
  body.append(root);
  foot.append(end);

  function tell(words = '', { bad = false, retry = false } = {}) {
    said.textContent = words || here().note || o.note || '';
    said.toggleAttribute('data-bad', bad);
    said.setAttribute('role', bad ? 'alert' : 'status');
    again.hidden = !retry;
  }

  // ---- rows ------------------------------------------------------------------
  const rowButtons = () => [...list.querySelectorAll('.file-browser__row')];
  const nodes = new Map(); // row id -> { node, mark }

  function rowNode(row) {
    const where = row.where ? el('span', { class: 'file-browser__where' }, row.where) : null;
    const date = shortDate(row.at);
    const size = shortSize(row.size);
    const button = el('button', { type: 'button', class: 'file-browser__row', 'data-kind': row.kind, 'data-row': row.name },
      art(o.icons[row.kind] || o.icons.pdf),
      el('span', { class: 'file-browser__name' },
        el('span', { class: 'file-browser__title' }, row.name), el('span', { class: 'file-browser__hidden' }, `, ${o.kindWords[row.kind] || 'File'}`), where),
      el('span', { class: 'file-browser__date' }, date),
      el('span', { class: 'file-browser__size' }, size));
    button.addEventListener('click', () => press(row));
    if (row.step) {
      let rest;
      const ahead = () => { if (going.size < 3) void peek(stepOf(row)); };
      button.addEventListener('pointerenter', () => { rest = setTimeout(ahead, PEEK); });
      button.addEventListener('pointerleave', () => clearTimeout(rest));
      button.addEventListener('pointerdown', ahead);
    }
    return el('li', {}, button);
  }

  /** Puts these rows in the list, moving only what changed. The row under the pointer or the focus stays where it is. */
  function drawRows(rows, tail = null) {
    const active = document.activeElement?.closest?.('li');
    const hovered = list.querySelector('li:hover');
    const still = (active && list.contains(active) && active) || hovered || null;
    const before = still?.getBoundingClientRect().top;
    const keep = new Set();
    const wanted = rows.map((row) => {
      const mark = JSON.stringify([row, shortDate(row.at)]);
      let entry = nodes.get(row.id);
      if (!entry || entry.mark !== mark) { entry = { node: rowNode(row), mark }; nodes.set(row.id, entry); }
      keep.add(row.id);
      return entry.node;
    });
    for (const key of [...nodes.keys()]) if (!keep.has(key)) nodes.delete(key);
    if (tail) wanted.push(tail);
    const stays = new Set(wanted);
    const lost = list.contains(document.activeElement) && document.activeElement !== list && !stays.has(active);
    for (const child of [...list.children]) if (!stays.has(child)) child.remove();
    wanted.forEach((node, index) => { if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null); });
    if (lost) list.focus({ preventScroll: true });
    if (still?.isConnected && list.contains(still)) list.scrollTop += still.getBoundingClientRect().top - before;
  }

  const waiting = () => Array.from({ length: 6 }, (_, index) => el('li', { class: 'file-browser__wait', 'aria-hidden': 'true' },
    el('i', {}), el('i', { style: `width:${[46, 62, 38, 55, 42, 50][index]}%` })));

  /** One message in the list's place: a line, a sentence, a button. */
  function message(title, words, ...rest) {
    return el('li', { class: 'file-browser__message' }, title ? el('strong', {}, title) : null, words ? el('span', {}, words) : null, ...rest);
  }
  const plainButton = (label, run, primary = false) => el('button', { type: 'button', class: primary ? o.classes.primary : o.classes.button, onclick: run }, label);

  function replaceList(...items) {
    const had = list.contains(document.activeElement);
    nodes.clear();
    list.replaceChildren(...items);
    if (had) list.focus({ preventScroll: true });
  }

  let undoHelp = null;
  function draw() {
    undoHelp?.();
    undoHelp = null;
    const { state, rows = [], error } = view;
    list.setAttribute('aria-busy', String(state === 'loading' || state === 'refreshing'));
    list.toggleAttribute('data-message', false);
    if (state === 'connect') {
      const drive = o.drives[here().drive];
      const help = el('div', { class: 'file-browser__help' });
      list.toggleAttribute('data-message', true);
      const button = plainButton(`Connect ${drive.company}`, () => void connect(), true);
      const only = error?.only;
      replaceList(message(
        error?.again && !only ? `Your ${drive.company} sign-in has ended` : only ? `${here().name} needs one more yes` : `See your ${drive.name} files here`,
        only ? `Say yes to ${here().name} on ${drive.company}’s page. The rest of your files work without it.` : drive.hint || `Connect ${drive.company} once. You stay signed in.`,
        button, help));
      undoHelp = o.connectHelp?.(help, here().drive) || null;
      return;
    }
    if (state === 'loading' && !rows.length) { if (!list.querySelector('.file-browser__wait')) replaceList(...waiting()); return; }
    if (rows.length) {
      list.querySelectorAll(':scope > :is(.file-browser__wait, .file-browser__message)').forEach((node) => node.remove());
      const tail = state === 'loading' ? el('li', { class: 'file-browser__tail' }, 'Still looking…')
        : view.more ? el('li', { class: 'file-browser__tail' }, 'There are more files here. Search to find them.') : null;
      drawRows(rows, tail);
      return;
    }
    list.toggleAttribute('data-message', true);
    if (state === 'failed') {
      replaceList(message(null, o.words(error, typed ? 'The search did not finish. Try again.' : 'This list did not load. Try again.'), plainButton('Try again', () => void read(true))));
    } else if (state === 'none') {
      replaceList(message(null, error.message));
    } else if (typed) {
      replaceList(message(`You searched for “${typed}”.`, `No ${o.kinds} files match in ${o.drives[here().drive].name}.`, plainButton('Clear search', () => { type(''); box.focus({ preventScroll: true }); })));
    } else {
      const place = way.length === 1 ? here() : null;
      replaceList(message(place?.empty ? 'Nothing here yet' : `No ${o.kinds} files here`, place?.empty || 'This place has no folders or files you can open.',
        place?.more ? plainButton(place.more.label, () => void runMore()) : null));
    }
  }

  function paint() {
    let wider = false;
    for (const [index, button] of [...rail.children].entries()) {
      const place = o.places[index];
      const on = place.id === way[0].id;
      button.toggleAttribute('data-on', on);
      if (on) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
      const word = place.drive !== o.places[index - 1]?.drive && connected[place.drive] === false ? 'Connect' : '';
      if (button.lastChild.textContent !== word) { button.lastChild.textContent = word; wider = true; }
    }
    if (wider) showPlace(); // a phone's row of places: a word pushed the chosen one out of sight
    wipe.hidden = !box.value;
    // Survey's dialog takes Escape first; with words in the box it clears them.
    box.toggleAttribute('data-cancel-edit-on-escape', Boolean(box.value));
    back.hidden = way.length < 2 || Boolean(typed);
    const last = way.length - 1;
    if (typed) {
      crumbs.replaceChildren(el('span', { class: 'file-browser__here' }, isLink(typed) ? 'From your link' : `In ${o.drives[here().drive].name}`));
    } else {
      // A long way shows its two ends; the middle is one press.
      const shown = way.map((step, index) => ({ step, index })).filter(({ index }) => way.length <= 3 || index === 0 || index >= last - 1);
      crumbs.replaceChildren(...shown.flatMap(({ step, index }, place) => {
        const node = index === last ? el('span', { class: 'file-browser__here', 'aria-current': 'location' }, step.name)
          : el('button', { type: 'button', class: 'file-browser__crumb', onclick: () => go(way.slice(0, index + 1)) }, step.name);
        const skipped = place > 0 && index - shown[place - 1].index > 1;
        const mark = () => el('span', { class: 'file-browser__mark', 'aria-hidden': 'true' }, '›');
        return [
          ...(place ? [mark()] : []),
          ...(skipped ? [el('button', { type: 'button', class: 'file-browser__crumb', 'aria-label': way[index - 1].name, onclick: () => go(way.slice(0, index)) }, '…'), mark()] : []),
          node,
        ];
      }));
    }
    more.hidden = Boolean(typed) || !here().more || way.length > 1 || view?.state === 'connect';
    more.textContent = here().more?.label || '';
    root.toggleAttribute('data-opening', Boolean(opening));
  }

  const linkPlace = () => (here().drive === 'microsoft' ? way[0] : o.places.find((place) => place.drive === 'microsoft'));

  // ---- lists -----------------------------------------------------------------
  const stepOf = (row, from = here()) => ({ id: from.id, drive: from.drive, name: row.name, ...row.step });

  /** Asks for a list once, however many want it, and keeps the answer. */
  function ask(step, path) {
    const key = keyOf(step);
    if (!going.has(key)) {
      going.set(key, Promise.resolve().then(() => o.load(step)).then((answer) => {
        kept.put(key, { ...answer, way: wayWords(path) });
        return answer;
      }).catch((error) => {
        if (error?.kind === 'connect' && !error.only) kept.drop(`${step.drive}/`);
        else if (error?.kind === 'connect' || error?.kind === 'none') kept.drop(key);
        throw error;
      }).finally(() => going.delete(key)));
    }
    return going.get(key).then((answer) => {
      connected[step.drive] = true;
      return answer;
    }, (error) => {
      if (error?.kind === 'connect' && !error.only) connected[step.drive] = false;
      throw error;
    });
  }

  async function peek(step, path = [...way, step]) {
    const old = kept.get(keyOf(step));
    if (signal.aborted || (old && Date.now() - old.at < AHEAD_FRESH)) return;
    try { await ask(step, path); } catch { /* It says so when it is opened. */ }
  }

  let ahead = false;
  /** The other places, one after another, so the first press on each is instant. */
  async function lookAhead() {
    if (ahead) return;
    ahead = true;
    for (const place of o.places) {
      if (signal.aborted) return;
      if (place.id !== way[0].id && connected[place.drive] !== false) await peek(place, [place]);
    }
    if (!signal.aborted) paint();
  }

  async function read(force = false) {
    const mine = ++turn;
    const live = () => mine === turn && !signal.aborted;
    if (typed) { await look(mine, live, force); return; }
    const step = here();
    const key = keyOf(step);
    const old = kept.get(key);
    const known = old || (view?.key === key && view.rows?.length ? view : null);
    if (connected[step.drive] === false && !force) { view = { key, state: 'connect', error: view?.error }; draw(); paint(); return; }
    view = { key, rows: known?.rows || [], more: known?.more, state: known ? 'refreshing' : 'loading' };
    if (old && !force && Date.now() - old.at < FRESH) view.state = 'ready';
    draw();
    paint();
    if (view.state === 'ready') { void lookAhead(); return; }
    try {
      const answer = await ask(step, way);
      if (!live()) return;
      view = { key, rows: answer.rows, more: answer.more, state: 'ready' };
      draw();
    } catch (error) {
      if (!live()) return;
      const state = error?.kind === 'connect' || error?.kind === 'none' ? error.kind : 'failed';
      view = { key, rows: state === 'failed' ? view.rows : [], more: view.more, state, error };
      draw();
      if (state === 'failed' && view.rows.length) tell('This list may be old. It did not load again.', { bad: true, retry: true });
    }
    paint();
    void lookAhead();
  }

  async function look(mine, live, force) {
    const text = typed;
    const web = isLink(text);
    const { drive } = here();
    if (connected[drive] === false && !web) { view = { state: 'connect' }; draw(); return; }
    const told = answers.get(`${drive} ${text}`);
    if (told && !force) { view = { key: `find ${text}`, rows: told, state: 'ready' }; draw(); return; }
    // The names known already, and what the last words found that still fits.
    const known = web ? [] : findKept([...kept.all(`${drive}/`), { rows: view?.key?.startsWith('find ') ? view.rows : [] }], text);
    view = { key: `find ${text}`, rows: known, state: 'loading' };
    draw();
    if (!force) await new Promise((done) => { setTimeout(done, TYPING); });
    if (!live()) return;
    try {
      const answer = web ? { rows: [await o.link(text)] } : await o.search(text, drive);
      if (!live()) return;
      const has = new Set(known.map((row) => row.id));
      view = { ...view, rows: [...known, ...answer.rows.filter((row) => !has.has(row.id))], state: 'ready' };
      if (!web) answers.set(`${drive} ${text}`, view.rows);
    } catch (error) {
      if (!live()) return;
      if (error?.kind === 'connect') {
        // A pasted link is Microsoft's, whatever place it was pasted in.
        if (web) way = [linkPlace()];
        connected[here().drive] = false;
        view = { state: 'connect', error };
      } else {
        view = { ...view, state: 'failed', error };
        if (view.rows.length) tell('The search did not finish.', { bad: true, retry: true });
      }
    }
    draw();
    paint();
  }

  function type(text) {
    if (opening) { box.value = text; return; }
    box.value = text;
    const next = text.trim();
    if (next === typed) { paint(); return; }
    typed = next;
    tell();
    paint();
    if (!typed) list.scrollTop = 0;
    void read();
  }

  function go(next) {
    if (opening) return;
    const inside = list.contains(document.activeElement) || head.contains(document.activeElement);
    way = next;
    typed = '';
    box.value = '';
    tell();
    paint();
    nodes.clear();
    list.replaceChildren();
    list.scrollTop = 0;
    if (inside) list.focus({ preventScroll: true });
    void read();
    showPlace();
  }
  /** The browser's or Android's Back: clears the search, else goes one folder up. False when only the window is left to shut. */
  function stepBack() {
    if (opening) return false;
    if (box.value) type('');
    else if (way.length > 1) go(way.slice(0, -1));
    else return false;
    return true;
  }
  const showPlace = () => rail.querySelector('[data-on]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

  function press(row) {
    if (opening) return;
    if (row.step) {
      // A folder found by a search or a link opens under the place it was looked for in.
      const from = typed && isLink(typed) ? linkPlace() : way[0];
      go(typed ? [from, stepOf(row, from)] : [...way, stepOf(row)]);
      return;
    }
    void openRow(row);
  }

  /** One file at a time. The window waits for it, then closes; a problem is said and the window stays. */
  async function work(row, words, run, failed) {
    opening = row?.id ?? 'more';
    const node = nodes.get(row?.id)?.node;
    node?.toggleAttribute('data-on', true);
    node?.firstChild.setAttribute('aria-busy', 'true');
    paint();
    tell(words);
    o.onBusy?.(true);
    try {
      const done = await run({ signal, say: (next) => { if (!signal.aborted) tell(next); } });
      if (signal.aborted) return;
      o.onBusy?.(false);
      if (done !== false) { o.close(); return; }
      tell();
    } catch (error) {
      if (signal.aborted) return;
      o.onBusy?.(false);
      if (error?.kind === 'connect') {
        connected[here().drive] = false;
        view = { state: 'connect', error };
        draw();
        tell();
      } else tell(o.words(error, failed), { bad: true });
    }
    opening = null;
    node?.toggleAttribute('data-on', false);
    node?.firstChild.removeAttribute('aria-busy');
    paint();
  }
  const openRow = (row) => work(row, `Opening ${row.name}…`, (ask) => o.open(row.open, ask), `${row.name} did not open. Try again.`);

  /** The place's own button: Google's window, where the app has it. */
  async function runMore() {
    const { more: extra } = here();
    if (opening || !extra) return;
    await work(null, '', (ask) => extra.run(ask), `${o.drives[here().drive].name} did not open. Try again.`);
  }

  async function connect() {
    const { drive } = here();
    const button = list.querySelector('.file-browser__message button');
    button.disabled = true;
    tell(`Waiting for ${o.drives[drive].company}…`);
    try {
      if (await o.connect(drive, { signal }) === false) return;
      if (!signal.aborted) signedIn(drive);
    } catch (error) {
      if (signal.aborted) return;
      button.disabled = false;
      tell(o.words(error, `${o.drives[drive].company} was not connected. Try again.`), { bad: true });
    }
  }

  function signedIn(drive = here().drive) {
    connected[drive] = true;
    ahead = false;
    // Another account may have come back.
    kept.drop(`${drive}/`);
    answers.clear();
    tell();
    paint();
    void read(true);
  }

  list.addEventListener('keydown', (event) => {
    const buttons = rowButtons();
    const at = buttons.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to !== undefined && buttons.length) {
      event.preventDefault();
      if (to < 0) box.focus(); else buttons[Math.min(to, buttons.length - 1)].focus();
    } else if (event.key === 'Backspace' && !typed && way.length > 1) {
      event.preventDefault();
      go(way.slice(0, -1));
    }
  });
  // The connection is back: a list that failed tries again by itself.
  globalThis.addEventListener?.('online', () => { if (view?.state === 'failed') { tell(); void read(true); } }, { signal });

  paint();
  showPlace();
  tell(o.error, { bad: Boolean(o.error) });
  void read();

  return {
    /** The sign-in finished somewhere else (a typed code, another tab). */
    connected: signedIn,
    back: stepBack,
    destroy() {
      stop.abort();
      undoHelp?.();
      root.remove();
      end.remove();
    },
  };
}

/** Loads a place before its window opens, so the first look is instant too. */
export async function warmPlace({ places, load, kept }, id) {
  const place = places.find((each) => each.id === id);
  const key = place && keyOf(place);
  const going = goingFor(kept);
  const old = place && kept.get(key);
  if (!place || going.has(key) || (old && Date.now() - old.at < AHEAD_FRESH)) return;
  going.set(key, Promise.resolve().then(() => load(place)).then((answer) => {
    kept.put(key, { ...answer, way: place.name });
    return answer;
  }).catch((error) => {
    if (error?.kind === 'connect' && !error.only) kept.drop(`${place.drive}/`);
    throw error;
  }).finally(() => going.delete(key)));
  try { await going.get(key); } catch { /* The window says so. */ }
}
