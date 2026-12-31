/**
 * Save to OneDrive and Save to Google Drive, the one small window (KAL-1073).
 * Owner, 2026-12-30: a window should be small, hold no clutter, and be the
 * same in all three apps.
 *
 * This draws the window's body and foot and holds every step: pick the file
 * type, name it, see where it goes, change that, save, and answer "that name
 * is taken". The app gives the dialog round it, its button classes, and what
 * talks to the drive. Survey holds the one copy; Walkthru and Plot carry this
 * file byte for byte, so it imports nothing.
 *
 * A place is `{ title, id, save }`: `id` is the app's own, `save` says whether
 * a file can go there (a list of sites can't take one). What the app hands in
 * may throw an Error with `kind`: 'connect' (the sign-in is missing or has
 * ended), 'taken' (the name is in use; `replace: false` when it can't be
 * overwritten) or 'gone' (the folder is no longer there).
 */

const KEEP = 'kalvoe.save-place.';

/** Characters a drive refuses become "-"; the file's own ending is never doubled. */
export function driveFileName(typed, ending = '') {
  let stem = String(typed ?? '').replace(/[\\/:*?"<>|]/g, '-').trim();
  if (ending && stem.toLowerCase().endsWith(ending.toLowerCase())) stem = stem.slice(0, -ending.length);
  stem = stem.replace(/[. ]+$/, '');
  return stem.replace(/[-.\s]/g, '') ? `${stem}${ending}` : null;
}

/** The way to the folder saved to last on this device, else null. */
export function keptPlace(storage, key) {
  try {
    const way = JSON.parse(storage?.getItem(KEEP + key) || 'null');
    const good = Array.isArray(way) && way.length && way.every((place) => typeof place?.title === 'string' && 'id' in place);
    return good && way[way.length - 1].save ? way : null;
  } catch {
    return null;
  }
}

function keepPlace(storage, key, way) {
  try {
    if (way) storage?.setItem(KEEP + key, JSON.stringify(way));
    else storage?.removeItem(KEEP + key);
  } catch { /* A private window: the next save starts in the app's own folder. */ }
}

const FOLDER = 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';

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

function folderIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', FOLDER);
  svg.append(path);
  return svg;
}

let serial = 0;

/**
 * @param {{ body: HTMLElement, foot: HTMLElement }} hosts
 * @param {object} o
 * @param {string} o.drive 'OneDrive' or 'Google Drive', as the person reads it
 * @param {string} o.company 'Microsoft' or 'Google', on the Connect button
 * @param {{ id: string, label: string, name: string, ending: string }[]} o.types
 *   the files this app can make; `name` is what each starts as, no ending
 * @param {{ title: string, id: any, save: boolean }[]} o.start the way to the app's own folder
 * @param {string} [o.keep] keeps the last folder on this device under this name
 * @param {{ id: string, label: string, place?: object, link?: boolean, hidden?: () => boolean }[]} [o.sources]
 *   where a folder can be; none means the place is fixed. `hidden` leaves one out (SharePoint on a personal account)
 * @param {(place: object, ask: { search: string }) => Promise<object[]>} [o.browse] the places inside one
 * @param {(url: string) => Promise<object>} [o.openLink]
 * @param {{ label: string, words: () => string, mount: (host: HTMLElement) => (void | (() => void)), fixed?: (type: string) => boolean }} [o.choices]
 *   the app's own choices about the file (Survey: marks and pages), folded away. `fixed`: this file type gives no choice
 * @param {(type: string) => void} [o.onType] another file type was picked
 * @param {() => Promise<boolean>} o.connected
 * @param {(ask: { signal: AbortSignal }) => Promise<boolean | void>} o.connect called inside the press, so a tab
 *   may open; false when the page is leaving for the sign-in
 * @param {(host: HTMLElement) => (void | (() => void))} [o.connectHelp] under the fields while not connected
 * @param {(type: string, ask: { signal: AbortSignal, say: (words: string) => void }) => Promise<any>} o.make
 *   the file, or null when the person said no
 * @param {(file: any, to: { name: string, place: object, taken: 'ask' | 'replace' | 'copy', signal: AbortSignal,
 *   say: (words: string) => void }) => Promise<{ name: string, url?: string | null }>} o.save
 * @param {(saved: { name: string, url: string | null, place: string }) => void} o.saved tells the person, and closes
 * @param {() => void} o.close
 * @param {(error: any, fallback: string) => string} o.words
 * @param {boolean} [o.stops] whether `save` stops when its signal does; if not, nothing closes the window while it runs
 * @param {(busy: boolean) => void} [o.onBusy] true while nothing may close the window
 * @param {{ button: string, primary: string, field: string }} o.classes
 * @param {string} [o.error] said at once (a sign-in that came back refused)
 * @param {Storage} [o.storage]
 */
export function mountSaveToDrive({ body, foot }, o) {
  const id = `save-drive-${++serial}`;
  const storage = o.storage ?? globalThis.localStorage;
  const stop = new AbortController();
  const { signal } = stop;
  const sources = o.sources ?? [];
  const undo = [];

  let type = o.types[0];
  let typed = null; // the name once the person has changed it
  let way = (o.keep && keptPlace(storage, o.keep)) || o.start;
  let good = way; // the last place a file can go, for a list left on one it can't
  let source = null;
  let open = null; // which fold: 'choices' | 'place'
  let connected = null;
  let busy = false;
  let locked = false;
  let taken = null; // { name, replace }
  let made = null; // { type, file }
  let asked = 0;

  const here = () => way[way.length - 1];
  // The app's own folder, which the first save makes.
  const own = () => way.length === o.start.length && way.every((place, index) => place.title === o.start[index].title && place.id === o.start[index].id);
  let shown = way; // the way to the folder the list shows
  const listed = () => shown[shown.length - 1];

  // The fields.
  const types = el('div', { class: 'save-drive__types', role: 'radiogroup', 'aria-label': 'File type' });
  for (const each of o.types) {
    types.append(el('button', { type: 'button', role: 'radio', class: 'save-drive__type', 'data-type': each.id, onclick: () => pickType(each) }, each.label));
  }
  types.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || busy) return;
    event.preventDefault();
    const next = o.types[(o.types.indexOf(type) + step + o.types.length) % o.types.length];
    pickType(next);
    types.querySelector(`[data-type="${next.id}"]`).focus();
  });
  const name = el('input', {
    id: `${id}-name`, type: 'text', class: `save-drive__name ${o.classes.field}`, 'aria-label': 'File name',
    'data-kind': 'file-name', autocomplete: 'off', spellcheck: 'false',
    oninput: () => { typed = name.value; clear(); },
    onkeydown: (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      go.click();
    },
  });
  const ending = el('span', { class: 'save-drive__ending', 'aria-hidden': 'true' });

  const line = (key, label, words, action) => el('div', { class: 'save-drive__line', 'data-line': key },
    el('span', { class: 'save-drive__label' }, label), words, action);
  const fold = (key, ...inside) => {
    const node = el('div', { class: 'save-drive__fold', id: `${id}-${key}`, 'data-fold': key, inert: true }, el('div', {}, ...inside));
    // In a window too short for it (a phone on its side), the window moves up as it opens.
    if (typeof ResizeObserver === 'function') {
      const grows = new ResizeObserver(() => { if (open === key) node.scrollIntoView({ block: 'nearest' }); });
      grows.observe(node);
      undo.push(() => grows.disconnect());
    }
    return node;
  };
  const opener = (key, label) => el('button', {
    type: 'button', class: 'save-drive__change', 'aria-expanded': 'false', 'aria-controls': `${id}-${key}`, 'aria-label': label,
    onclick: () => unfold(open === key ? null : key),
  }, 'Change');

  const choiceWords = el('span', { class: 'save-drive__words' });
  const choiceHost = el('div', { class: 'save-drive__choices' });
  const choiceOpen = o.choices && opener('choices', `Change ${o.choices.label.toLowerCase()}`);
  const placeWords = el('span', { class: 'save-drive__words save-drive__way' });
  const placeOpen = sources.length ? opener('place', 'Change folder') : null;

  // The folder list.
  const tabs = el('div', { class: 'save-drive__types', role: 'group', 'aria-label': 'Where to look' });
  for (const each of sources) {
    tabs.append(el('button', { type: 'button', class: 'save-drive__type', 'data-source': each.id, onclick: () => pickSource(each) }, each.label));
  }
  const find = el('input', { type: 'search', class: `save-drive__find ${o.classes.field}`, 'aria-label': 'Find a folder', placeholder: 'Find a folder', autocomplete: 'off', spellcheck: 'false', oninput: () => search() });
  const link = el('input', { type: 'url', class: `save-drive__find ${o.classes.field}`, 'aria-label': 'Shared folder link', placeholder: 'Paste the folder’s link', autocomplete: 'off', spellcheck: 'false',
    oninput: () => { linkGo.disabled = !link.value.trim(); } });
  const linkGo = el('button', { type: 'submit', class: o.classes.button, disabled: true }, 'Open');
  const linkForm = el('form', { class: 'save-drive__link', novalidate: true, onsubmit: (event) => { event.preventDefault(); void followLink(); } }, link, linkGo);
  const list = el('ul', { class: 'save-drive__list', 'aria-label': 'Folders', tabindex: -1 });

  const help = el('div', { class: 'save-drive__help' });
  // With a finger the focus rests on the window, so no keyboard comes up before the name is tapped.
  const finger = globalThis.matchMedia?.('(pointer: coarse), (hover: none)').matches;
  const root = el('div', { class: 'save-drive', tabindex: finger ? -1 : null, 'data-autofocus': Boolean(finger) },
    o.types.length > 1 ? types : null,
    el('div', { class: 'save-drive__name-row' }, el('label', { class: 'save-drive__label', for: `${id}-name` }, 'Name'),
      el('div', { class: 'save-drive__name-box' }, name, ending)),
    o.choices ? line('choices', o.choices.label, choiceWords, choiceOpen) : null,
    o.choices ? fold('choices', choiceHost) : null,
    line('place', 'Save in', placeWords, placeOpen),
    sources.length ? fold('place', tabs, find, linkForm, list) : null,
    help);

  // The foot: what is happening, then the answers.
  const say = el('span', { class: 'save-drive__said', role: 'status' });
  const spin = el('span', { class: 'save-drive__spin', 'aria-hidden': 'true' });
  const cancel = el('button', { type: 'button', class: o.classes.button, 'data-cancel': true, onclick: () => o.close() }, 'Cancel');
  const over = el('button', { type: 'button', class: o.classes.button, 'data-replace': true, onclick: () => void save('replace') }, 'Overwrite');
  const goWords = el('span', {});
  const go = el('button', { type: 'button', class: `${o.classes.primary} save-drive__go`, 'data-save': true, onclick: press }, goWords);
  const end = el('div', { class: 'save-drive-foot' }, say, cancel, over, go);

  body.append(root);
  foot.append(end);
  if (o.choices) {
    const off = o.choices.mount(choiceHost);
    if (off) undo.push(off);
  }

  function tell(words = '', bad = false) {
    say.textContent = words;
    say.setAttribute('role', bad ? 'alert' : 'status');
    say.toggleAttribute('data-bad', bad);
  }

  /** A choice changed, so the last answer no longer stands. */
  function clear() {
    taken = null;
    name.removeAttribute('aria-invalid');
    if (!busy) tell(connected === false ? `Connect ${o.company} to save there.` : '');
    paint();
  }

  function paint() {
    for (const button of types.children) {
      const on = button.dataset.type === type.id;
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
    }
    if (typed === null && name.value !== type.name) name.value = type.name;
    ending.textContent = type.ending;
    if (o.choices) choiceWords.textContent = o.choices.words();
    // The way to the folder; each step back is a press while the list is open.
    placeWords.replaceChildren(...way.flatMap((place, index) => {
      const last = index === way.length - 1;
      const step = open === 'place' && !last
        ? el('button', { type: 'button', class: 'save-drive__step', onclick: () => enter(way.slice(0, index + 1)) }, place.title)
        : el('span', last ? { 'aria-current': 'location' } : {}, place.title);
      return index ? [el('span', { 'aria-hidden': 'true' }, ' › '), step] : [step];
    }));
    for (const button of tabs.children) {
      button.setAttribute('aria-pressed', String(button.dataset.source === source?.id));
      button.hidden = Boolean(sources.find((each) => each.id === button.dataset.source).hidden?.());
    }
    find.hidden = Boolean(source?.link);
    linkForm.hidden = !source?.link;
    for (const [key, button] of [['choices', choiceOpen], ['place', placeOpen]]) {
      if (!button) continue;
      button.textContent = open === key ? 'Done' : 'Change';
      button.setAttribute('aria-expanded', String(open === key));
    }
    for (const node of root.querySelectorAll(':scope > [data-fold]')) {
      node.toggleAttribute('data-open', node.dataset.fold === open);
    }
    // A sign-in under way still takes a code typed in the help under the fields.
    for (const node of root.children) node.inert = node !== help && (busy || Boolean(node.dataset.fold && node.dataset.fold !== open));
    if (choiceOpen) choiceOpen.hidden = Boolean(o.choices.fixed?.(type.id));
    // No folder can be listed until the sign-in is there.
    if (placeOpen) placeOpen.hidden = connected === false;
    over.hidden = !taken || taken.replace === false;
    cancel.hidden = Boolean(taken) && !over.hidden;
    goWords.textContent = connected === false ? `Connect ${o.company}` : taken ? 'Save a copy' : 'Save';
    go.disabled = busy || connected === null || (connected && !here().save);
    over.disabled = busy;
    cancel.disabled = locked;
    go.toggleAttribute('aria-busy', busy);
    if (busy) go.prepend(spin); else spin.remove();
    end.toggleAttribute('data-busy', busy);
  }

  function hold(value, lock = false) {
    busy = value;
    if (lock !== locked) o.onBusy?.(lock);
    locked = lock;
    paint();
  }

  function pickType(next) {
    if (busy || next === type) return;
    type = next;
    if (open === 'choices' && o.choices.fixed?.(type.id)) open = null;
    o.onType?.(type.id);
    clear();
  }

  function unfold(next) {
    if (open === 'place' && next !== 'place' && !here().save) { way = good; asked += 1; }
    open = next;
    if (next === 'place' && connected) {
      source ??= sources.find((each) => each.place && each.place.title === way[0].title) ?? sources[0];
      void show();
    }
    clear();
  }

  function pickSource(next) {
    source = next;
    find.value = '';
    if (next.link) {
      asked += 1;
      list.replaceChildren(note('Copy a folder’s link from its Share menu, then paste it here.'));
      paint();
      link.focus({ preventScroll: true });
      return;
    }
    enter([next.place]);
  }

  function enter(next) {
    // The pressed row or step is about to go: the list keeps the focus, so the dialog never throws it to the name.
    const at = document.activeElement;
    if (at && (list.contains(at) || placeWords.contains(at))) list.focus({ preventScroll: true });
    way = next;
    if (here().save) good = way;
    find.value = '';
    clear();
    void show();
  }

  const note = (words, ...rest) => el('li', { class: 'save-drive__note' }, el('span', {}, words), ...rest);

  let later;
  function search() {
    clearTimeout(later);
    // A long list on the server is asked again; a short one here is only narrowed.
    if (listed().search) later = setTimeout(() => void show(), 300);
    else narrow();
  }
  undo.push(() => clearTimeout(later));

  function narrow() {
    const looked = find.value.trim();
    let left = 0;
    for (const row of list.querySelectorAll('[data-place]')) {
      row.hidden = Boolean(looked) && !listed().search && !row.textContent.toLowerCase().includes(looked.toLowerCase());
      if (!row.hidden) left += 1;
    }
    list.querySelector('.save-drive__note')?.remove();
    if (left) return;
    list.append(looked
      ? note(`You searched for “${looked}”.`, el('button', { type: 'button', class: 'save-drive__change', onclick: () => { find.value = ''; if (listed().search) void show(); else narrow(); find.focus(); } }, 'Clear search'))
      : note(shown !== way ? `The ${here().title} folder is made when you save.` : here().save ? 'No folders in here. The file can go here.' : 'Nothing here yet.'));
  }

  async function show(from = way) {
    const turn = ++asked;
    shown = from;
    const place = listed();
    list.setAttribute('aria-busy', 'true');
    list.replaceChildren(...[62, 44, 54, 38].map((width) => el('li', { class: 'save-drive__wait', 'aria-hidden': 'true' }, el('i', { style: `width:${width}%` }))));
    try {
      const places = await o.browse(place, { search: find.value.trim() });
      if (turn !== asked || signal.aborted) return;
      list.replaceChildren(...places.map((next) => el('li', { 'data-place': true },
        el('button', { type: 'button', class: 'save-drive__row', onclick: () => enter([...from, next]) }, folderIcon(), el('span', {}, next.title)))));
      list.scrollTop = 0;
      narrow();
    } catch (error) {
      if (turn !== asked || signal.aborted) return;
      if (error?.kind === 'gone' && from.length > 1) {
        // The app's own folder is made by the first save: until then the list
        // shows what stands beside it, and the file still goes to that folder.
        if (from !== way || own()) await show(from.slice(0, -1));
        else enter(way.slice(0, -1));
        return;
      }
      if (error?.kind === 'connect') { lost(); return; }
      list.replaceChildren(note(o.words(error, 'Could not open this folder.'), el('button', { type: 'button', class: 'save-drive__change', onclick: () => void show() }, 'Try again')));
    } finally {
      if (turn === asked) list.removeAttribute('aria-busy');
    }
  }

  async function followLink() {
    const typed = link.value.trim();
    if (!typed || busy) return;
    // A link copied without its https:// still opens. Words that are no link never leave here.
    const url = /^[\w-]+(\.[\w-]+)+\//.test(typed) ? `https://${typed}` : typed;
    if (!/^https?:\/\/\S+$/i.test(url)) {
      tell('That isn’t a link. Copy it from the folder’s Share menu.', true);
      link.focus({ preventScroll: true });
      return;
    }
    const turn = ++asked;
    linkGo.disabled = true;
    tell('Opening the link…');
    try {
      const place = await o.openLink(url);
      if (turn !== asked || signal.aborted) return;
      link.value = '';
      source = sources.find((each) => !each.link && each.id === place.source) ?? { id: source.id };
      enter([place]);
    } catch (error) {
      if (turn !== asked || signal.aborted) return;
      if (error?.kind === 'connect') lost();
      else tell(o.words(error, 'Could not open that link.'), true);
    } finally {
      linkGo.disabled = !link.value.trim();
    }
  }

  /** The sign-in is missing or has ended: the button connects, and what was picked stays. */
  function lost(words) {
    connected = false;
    if (open === 'place') { open = null; if (!here().save) way = good; }
    if (!help.childNodes.length && o.connectHelp) {
      const off = o.connectHelp(help);
      if (off) undo.push(off);
    }
    help.hidden = false;
    tell(words || `Connect ${o.company} to save there.`, Boolean(words));
    paint();
  }

  function found() {
    connected = true;
    help.hidden = true;
    clear();
    if (open === 'place') unfold('place');
  }

  function press() {
    if (busy) return;
    if (connected === false) void connect();
    else void save(taken ? 'copy' : 'ask');
  }

  async function connect() {
    hold(true);
    tell(`Finish signing in with ${o.company}…`);
    try {
      const done = await o.connect({ signal });
      if (signal.aborted || done === false) return;
      hold(false);
      found();
    } catch (error) {
      if (signal.aborted) return;
      hold(false);
      lost(o.words(error, `Could not connect ${o.company}.`));
    }
  }

  async function save(answer) {
    if (busy) return;
    const fileName = driveFileName(name.value, type.ending);
    if (!fileName) {
      tell('Give the file a name.', true);
      name.setAttribute('aria-invalid', 'true');
      name.focus();
      return;
    }
    const place = here();
    hold(true);
    try {
      if (made?.type !== type.id) {
        tell('Making the file…');
        const file = await o.make(type.id, { signal, say: tell });
        if (signal.aborted) return;
        // The app asked something first (a password) and the person said no.
        if (!file) { hold(false); clear(); return; }
        made = { type: type.id, file };
      }
      hold(true, !o.stops);
      tell('Saving…');
      const saved = await o.save(made.file, { name: fileName, place, taken: answer, signal, say: tell });
      if (signal.aborted) return;
      if (o.keep) keepPlace(storage, o.keep, way);
      hold(false);
      o.saved({ name: saved.name || fileName, url: saved.url || null, place: place.title });
    } catch (error) {
      if (signal.aborted) return;
      hold(false);
      if (error?.kind === 'taken') {
        taken = { replace: error.replace !== false };
        tell('That name is taken.');
        paint();
        go.focus({ preventScroll: true });
      } else if (error?.kind === 'connect') lost(`${o.company} needs you to connect again.`);
      else {
        if (error?.kind === 'gone') {
          if (o.keep) keepPlace(storage, o.keep, null);
          way = good = o.start;
          paint();
          tell(`That folder is gone. Save again to use ${here().title}.`, true);
        } else tell(o.words(error, 'Could not save the file.'), true);
      }
    }
  }

  help.hidden = true;
  paint();
  if (o.error) lost(o.error);
  else {
    Promise.resolve(o.connected()).then(
      (yes) => { if (!signal.aborted && connected === null) { if (yes) found(); else lost(); } },
      // Not known: let the save itself find out, and say why.
      () => { if (!signal.aborted && connected === null) found(); },
    );
  }

  return {
    /** The app's own choices changed, so the file must be made again. */
    changed() { made = null; clear(); },
    /** A code typed elsewhere finished the sign-in. */
    connected() { if (busy) hold(false); found(); },
    destroy() {
      stop.abort();
      for (const off of undo) off();
      root.remove();
      end.remove();
    },
  };
}
