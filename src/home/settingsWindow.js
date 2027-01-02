/**
 * Settings' window, for all three apps (KAL-1088): the sections, the search
 * over them, the page's title, and the way to one setting. Owner, 2027-01-02:
 * every section in view at once, nobody "has to click around aimlessly", and a
 * search that takes plain words.
 *
 * The app gives the dialog round it (`.kvset-scrim`, `.kvset-dialog`), the
 * icons and the rows; the look is settingsWindow.css. The app draws a
 * section's rows into `page`, each with data-setting="<id>". Survey holds the
 * one copy; Walkthru and Plot carry it byte for byte. Its neighbours here are
 * the list (settingsSections.js) and the rules (settingsSearch.js).
 */
import { settingsSectionByKey, settingsSectionIcon } from './settingsSections.js';
import { markMatches, nearSettings, searchSettings } from './settingsSearch.js';

const PHONE = '(max-width: 640px), (max-height: 500px)';
const LIT = 1200; // how long a found setting stays lit
const LATE = 4000; // a card that comes from the server
const COLUMN = 4; // a phone on its side

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child != null && child !== ''));
  return node;
}

/** One of the suite's icons (utils/suiteIcons.js) as an SVG element. */
export function settingsIcon({ box, body }, size) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: box, width: size, height: size, 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(name, value);
  svg.innerHTML = body;
  return svg;
}

let made = 0;

/**
 * Draws Settings in `root`. `o`:
 *   app        'survey', 'walkthru' or 'plot'
 *   sections   settingsSections(app, …)
 *   entries    settingsEntries(app, …), the ones this person has a row for
 *   icon       (name, size) => an SVG element
 *   shown      the section to open on; `asked` when somebody asked for it, so
 *              a phone goes straight to it
 *   onSection  (id) => the app draws that section into `page`
 *   onClose    the X
 *   value      (settingId) => a word for what it is set to, or ''
 *   state      (sectionId) => a word for the phone's list: a string, or
 *              { text, bad }
 *   signIn     for a setting that needs an account
 * Answers { page, show, update, refresh, back, escape, focus, destroy }.
 */
export function mountSettings(root, o) {
  made += 1;
  const ids = `kvset-${made}`;
  const phoneQuery = globalThis.matchMedia?.(PHONE);
  const isPhone = () => Boolean(phoneQuery?.matches);
  const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');
  let { sections, entries } = o;
  let shown = o.shown;
  let found = { results: [], elsewhere: [] };
  let offered = []; // what the arrows and Enter go through
  let at = -1;
  let looking = false; // the results show; off once one is picked
  let landing = null;
  let saidTimer = 0;

  const close = (extra) => el('button', { type: 'button', class: `kvset-icon-btn ${extra}`, 'aria-label': 'Close', onclick: () => o.onClose() }, o.icon('close', 16));
  const input = el('input', {
    class: 'kvset-search__input', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${ids}-results`, 'aria-autocomplete': 'list',
  });
  const clear = el('button', { type: 'button', class: 'kvset-icon-btn is-small kvset-search__clear', 'aria-label': 'Clear search', hidden: true, onclick: () => { wipe(); input.focus(); } }, o.icon('close', 12));
  const hint = el('span', { class: 'kvset-search__hint', 'aria-hidden': 'true' }, mac ? '⌘F' : 'Ctrl F');
  const list = el('nav', { class: 'kvset-list', 'aria-label': 'Settings sections' });
  const results = el('div', { class: 'kvset-results', id: `${ids}-results`, hidden: true });
  const said = el('div', { class: 'kvset-hidden', role: 'status' });
  const side = el('div', { class: 'kvset-side' },
    el('div', { class: 'kvset-top' }, el('div', { class: 'kvset-top__title' }, 'Settings'), close('')),
    el('div', { class: 'kvset-search', role: 'search' }, el('span', { class: 'kvset-search__icon' }, o.icon('search', 16)), input, hint, clear),
    list);

  const title = el('h2', { class: 'kvset-title', tabindex: '-1' });
  const about = el('p', { class: 'kvset-about' });
  const page = el('div', { class: 'kvset-page' });
  const scroll = el('div', { class: 'kvset-scroll' }, page);
  const main = el('div', { class: 'kvset-main' },
    el('header', { class: 'kvset-head' },
      el('button', { type: 'button', class: 'kvset-icon-btn kvset-head__back', 'aria-label': 'Back to all settings', onclick: () => back() }, o.icon('chevronLeft', 20)),
      el('div', { class: 'kvset-head__words' }, title, about),
      el('button', { type: 'button', class: 'kvset-icon-btn kvset-head__find', 'aria-label': 'Search settings', onclick: () => { view('list'); input.focus(); input.select(); } }, o.icon('search', 18)),
      close('kvset-head__close')),
    scroll);
  root.classList.add('kvset');
  root.dataset.app = o.app;
  root.dataset.still = '';
  root.replaceChildren(side, main, said);

  const label = (id) => sections.find((one) => one.id === id)?.label || '';
  const word = (give, id) => { const got = give?.(id); return typeof got === 'string' ? { text: got } : got || { text: '' }; };

  function view(next) {
    root.dataset.view = next;
    const phone = isPhone();
    // What is off the screen can't be reached with Tab or read out.
    side.toggleAttribute('inert', phone && next === 'page');
    main.toggleAttribute('inert', phone && next === 'list');
  }

  function drawList() {
    const held = list.contains(document.activeElement);
    const groups = [...new Set(sections.map((one) => one.group))];
    const hits = new Set(found.results.map((one) => one.section));
    list.replaceChildren(...groups.map((group) => {
      const items = sections.filter((one) => one.group === group);
      return el('div', { class: 'kvset-group', style: `--kvset-rows: ${items.length}` }, ...items.map((one) => {
        const state = word(o.state, one.id);
        const index = sections.indexOf(one);
        return el('button', {
          type: 'button', class: 'kvset-item', 'data-section': one.id, 'aria-current': one.id === shown && !(looking && !isPhone()) ? 'page' : null, tabindex: isPhone() || one.id === shown ? '0' : '-1',
          'data-dim': looking && !hits.has(one.id), 'data-col-first': index % COLUMN === 0, 'data-col-last': index % COLUMN === COLUMN - 1 || index === sections.length - 1,
          onclick: () => { wipe(); show(one.id); },
        }, o.icon(one.icon, 16), el('span', { class: 'kvset-item__name' }, one.label), state.text ? el('span', { class: `kvset-item__state${state.bad ? ' is-bad' : ''}` }, state.text) : null, mark(o.icon('chevronRight', 14)));
      }));
    }));
    if (held) list.querySelector('[aria-current]')?.focus();
  }
  function mark(icon) { icon.classList.add('kvset-item__go'); return icon; }

  function heading() {
    const overPage = looking && !isPhone();
    const one = sections.find((each) => each.id === shown);
    title.textContent = overPage ? 'Results' : one?.label || '';
    about.textContent = overPage ? '' : one?.line || '';
    about.hidden = !about.textContent;
  }

  /** Opens a section, and with `setting` goes on to that row and lights it. */
  function show(id, setting = '') {
    const changed = id !== shown;
    shown = id;
    drawList();
    heading();
    if (changed) { scroll.scrollTop = 0; delete root.dataset.scrolled; }
    o.onSection(id);
    view('page');
    landing?.();
    landing = null;
    if (setting) landing = land(setting);
    else if (isPhone()) title.focus({ preventScroll: true });
    say(isPhone() ? label(id) : '');
  }

  /** Waits for the row, brings it to the middle, lights it once. Its control is never pressed. */
  function land(setting) {
    const timers = [];
    let over = false;
    let row = null;
    const middle = (behavior) => row?.isConnected && row.scrollIntoView({ block: 'center', behavior });
    // Anything the person does ends it: it must never take the keyboard from them.
    const DOES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => { over = true; watch.disconnect(); timers.forEach(clearTimeout); DOES.forEach((name) => root.removeEventListener(name, stop, true)); row?.classList.remove('is-found'); };
    const look = () => {
      if (over || row) return;
      const found1 = page.querySelector(`[data-setting="${setting}"]`);
      if (!found1) return;
      row = found1;
      watch.disconnect();
      if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
      row.classList.add('is-found');
      middle('instant');
      row.focus({ preventScroll: true });
      // A card above it that loads late pushes it away: bring it back.
      for (const ms of [150, 400, 900]) timers.push(setTimeout(() => { if (!over) middle('instant'); }, ms));
      const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      timers.push(setTimeout(stop, still ? 2000 : LIT));
    };
    const watch = new MutationObserver(look);
    watch.observe(page, { childList: true, subtree: true });
    DOES.forEach((name) => root.addEventListener(name, stop, { passive: true, capture: true }));
    look();
    timers.push(setTimeout(() => {
      if (row) return;
      stop();
      if ([document.body, input].includes(document.activeElement)) title.focus({ preventScroll: true });
    }, LATE));
    return stop;
  }

  function say(text) {
    clearTimeout(saidTimer);
    said.textContent = '';
    if (!text) return;
    saidTimer = setTimeout(() => { said.textContent = text; }, 500);
  }

  const marked = (text) => markMatches(text, input.value).map(([piece, hit]) => (hit ? el('b', {}, piece) : piece));

  let picked = '';
  function pick(one) {
    picked = one.id;
    if (one.locked) { o.signIn?.(); return; }
    // A computer shows the page in the results' place and keeps the words, so
    // the next result is one press on the box away.
    if (!isPhone()) { looking = false; results.hidden = true; page.hidden = false; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    show(one.section, one.kind === 'setting' ? one.id : '');
    if (one.kind === 'section' && !isPhone()) title.focus({ preventScroll: true });
  }

  function drawResults() {
    const text = input.value.trim();
    looking = Boolean(text);
    clear.hidden = !text;
    hint.hidden = Boolean(text);
    input.setAttribute('aria-expanded', String(Boolean(text)));
    if (!text) { say(''); offered = []; found = { results: [], elsewhere: [] }; results.hidden = true; list.hidden = false; page.hidden = false; input.removeAttribute('aria-activedescendant'); drawList(); heading(); return; }
    found = searchSettings(text, entries);
    const phone = isPhone();
    const row = (one, index) => {
      const value = one.kind === 'setting' && !one.locked ? word(o.value, one.id).text : '';
      const where = one.locked ? 'Sign in to use this' : one.kind === 'section' ? 'Everything in this section' : label(one.section);
      return el('button', { type: 'button', class: 'kvset-found', id: `${ids}-r${index}`, role: phone ? null : 'option', tabindex: phone ? '0' : '-1', 'aria-selected': phone ? null : String(index === at), 'data-found': one.id, onclick: () => pick(one) },
        o.icon(iconOf(one), 16), el('span', { class: 'kvset-found__words' }, el('span', { class: 'kvset-found__name' }, ...marked(one.label)), el('span', { class: 'kvset-found__where' }, where)), value ? el('span', { class: 'kvset-found__value' }, value) : null);
    };
    const card = (ones, name) => el('div', { class: 'kvset-card', role: phone ? null : 'listbox', 'aria-label': name }, ...ones.map(row));
    const near = found.results.length || found.elsewhere.length ? [] : nearSettings(text, entries);
    offered = found.results.length ? found.results : near;
    at = offered.length && !phone ? 0 : -1;
    const inside = found.results.length ? card(found.results, 'Settings found') : null;
    const away = found.elsewhere.length ? el('div', { class: 'kvset-part' }, el('h3', { class: 'kvset-heading' }, 'Not in Settings'),
      el('div', { class: 'kvset-card' }, ...found.elsewhere.map((one) => el('div', { class: 'kvset-found', 'data-found': one.id }, el('span', { class: 'kvset-found__words' }, el('span', { class: 'kvset-found__name' }, ...marked(one.label)), el('span', { class: 'kvset-found__where' }, one.where)))))) : null;
    const none = inside || away ? null : el('div', { class: 'kvset-card' },
      el('div', { class: 'kvset-none' }, `You searched for \u201c${text.length > 60 ? `${text.slice(0, 60)}\u2026` : text}\u201d. We found no setting for it.`,
        el('button', { type: 'button', class: 'kvset-btn', onclick: () => { wipe(); input.focus(); } }, 'Clear search')));
    const maybe = near.length ? el('div', { class: 'kvset-part' }, el('h3', { class: 'kvset-heading' }, 'Maybe one of these'), card(near, 'Maybe one of these')) : null;
    const parts = (found.away ? [away, inside] : [inside, away, none, maybe]).filter(Boolean);
    results.replaceChildren(...parts);
    results.hidden = false;
    if (phone) { side.append(results); list.hidden = true; page.hidden = false; results.scrollTop = 0; } else { scroll.append(results); list.hidden = false; page.hidden = true; scroll.scrollTop = 0; }
    choose(at);
    drawList();
    heading();
    const first = found.results[0];
    const outside = found.elsewhere[0];
    say(first && !found.away ? `${found.results.length} ${found.results.length === 1 ? 'result' : 'results'}. First: ${first.label}.`
      : outside ? `Not in Settings. ${outside.label}: ${outside.where}` : near.length ? `No setting found. Maybe ${near[0].label}.` : 'No setting found.');
  }
  const iconOf = (one) => settingsSectionIcon(one.section) || 'search';

  function choose(next) {
    const rows = [...results.querySelectorAll('[role="option"]')];
    at = rows.length ? (next + rows.length) % rows.length : -1;
    rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === at)));
    if (rows[at]) { input.setAttribute('aria-activedescendant', rows[at].id); rows[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  }

  function wipe() {
    if (!input.value && results.hidden) return;
    landing?.();
    input.value = '';
    drawResults();
  }

  /** One step back on a phone: the page, then the list. False when there is none left. */
  function back() {
    if (!isPhone() || root.dataset.view !== 'page') {
      if (isPhone() && input.value) { wipe(); return true; }
      return false;
    }
    landing?.();
    if (!input.value) drawList(); // a word beside a section may have changed
    view('list');
    const row = input.value ? results.querySelector(`[data-found="${picked}"]`) || results.querySelector('[data-found]') : list.querySelector(`[data-section="${shown}"]`);
    row?.focus({ preventScroll: true });
    return true;
  }

  /** Escape: clears the search first. False when the window should close. */
  function escape() {
    if (input.value.trim()) { wipe(); input.focus(); return true; }
    input.value = '';
    return false;
  }

  input.addEventListener('input', () => drawResults());
  input.addEventListener('click', () => { if (input.value.trim() && !looking) drawResults(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (input.value.trim() && !looking) { event.preventDefault(); drawResults(); return; }
      if (!input.value.trim()) { if (event.key === 'ArrowDown') { event.preventDefault(); list.querySelector('[aria-current], .kvset-item')?.focus(); } return; }
      event.preventDefault();
      if (isPhone()) { if (event.key === 'ArrowDown') results.querySelector('button')?.focus(); } else choose(at + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter') {
      if (event.isComposing) return;
      event.preventDefault();
      if (input.value.trim() && !looking) { drawResults(); return; }
      const one = offered[Math.max(0, at)];
      if (isPhone()) input.blur();
      if (one) pick(one);
    }
  });
  list.addEventListener('keydown', (event) => {
    const from = event.target.closest?.('[data-section]')?.dataset.section;
    const next = from && settingsSectionByKey(event.key, from, sections);
    if (next) {
      event.preventDefault();
      if (isPhone()) { list.querySelector(`[data-section="${next}"]`)?.focus(); return; }
      wipe();
      show(next);
      list.querySelector(`[data-section="${next}"]`)?.focus();
    } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // A letter typed on the list goes into the search.
      input.focus();
    }
  });
  // Ctrl+F, and "/" outside a field: the words there are picked, so typing starts afresh.
  const onKey = (event) => {
    const key = event.key.toLowerCase();
    const find = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'f';
    const slash = key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && root.contains(document.activeElement) && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!find && !slash) return;
    const held = document.activeElement?.closest?.('[role="dialog"], [role="alertdialog"]');
    // Pressed twice: the browser's own. A question over Settings keeps the keyboard.
    if (document.activeElement === input || !root.isConnected || root.closest('[inert]') || (held && !held.contains(root))) return;
    event.preventDefault();
    event.stopPropagation();
    landing?.();
    view('list');
    if (input.value.trim()) drawResults();
    input.focus();
    input.select();
  };
  document.addEventListener('keydown', onKey, true);
  scroll.addEventListener('scroll', () => root.toggleAttribute('data-scrolled', scroll.scrollTop > 0), { passive: true });
  results.addEventListener('touchmove', () => { if (document.activeElement === input) input.blur(); }, { passive: true });
  const onSize = () => { view(looking ? 'list' : root.dataset.view); if (looking) drawResults(); else { drawList(); heading(); } };
  phoneQuery?.addEventListener?.('change', onSize);
  // The phone keyboard covers the foot of the results: leave room under them.
  const keys = globalThis.visualViewport;
  const onKeys = () => root.style.setProperty('--kvset-keys', `${Math.max(0, Math.round(globalThis.innerHeight - keys.height - keys.offsetTop))}px`);
  keys?.addEventListener('resize', onKeys);

  drawList();
  heading();
  view(o.asked ? 'page' : 'list');
  const settle = setTimeout(() => { delete root.dataset.still; }, 50);

  return {
    page,
    show,
    /** New sections or settings: somebody signed in, or a list arrived. */
    update(next) {
      if (next.sections) sections = next.sections;
      if (next.entries) entries = next.entries;
      if (!sections.some((one) => one.id === shown)) { shown = sections[0].id; o.onSection(shown); }
      if (looking) drawResults(); else { drawList(); heading(); }
    },
    /** The words beside the sections may have changed. */
    refresh: () => { if (!looking) drawList(); },
    back,
    escape,
    /** Where the keyboard starts: the section on screen, never the search, so a phone shows no keyboard. */
    focus: () => (list.querySelector('[aria-current]') || title).focus({ preventScroll: true }),
    destroy() {
      clearTimeout(settle);
      clearTimeout(saidTimer);
      landing?.();
      document.removeEventListener('keydown', onKey, true);
      phoneQuery?.removeEventListener?.('change', onSize);
      keys?.removeEventListener('resize', onKeys);
      root.replaceChildren();
    },
  };
}
