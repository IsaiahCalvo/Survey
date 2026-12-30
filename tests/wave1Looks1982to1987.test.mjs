// Wave 1 looks fixes (#1982, #1983, #1984, #1987): under the suite look
// (Nightly 'one-look') the chrome follows SUITE-RULES: a caution toast leads
// with an icon, chrome buttons fill on hover and press with no scale, action
// menus and the annotation drop-downs slide 8px at --motion-menu and fade out
// at --motion-menu-exit, and phone menu rows use the shared menu text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('#1982: a warn toast leads with the caution icon in the warn colour', () => {
  const jsx = read('src/components/ToastHost.jsx');
  assert.match(jsx, /t\.type === 'warn' \? \(\s*<span className="app-toast__icon"[^>]*aria-hidden="true">\s*<Icon name="warningTriangle"/);
  const css = read('src/components/ToastHost.css');
  assert.match(css, /\.app-toast__icon \{[^}]*color: var\(--warning\);/);
});

test('#1983: suite chrome buttons fill on hover over the state time, press at once, never scale', () => {
  const css = read('src/styles/states.css');
  const at = css.indexOf('#1983, suite look');
  assert.ok(at > 0, 'the suite block is there');
  const block = css.slice(at, css.indexOf('/* WORD BUTTONS PRESS LIKE THE ICONS', at));
  assert.match(block, /html\[data-look="suite"\] [^{]*> :not\(\[data-anchored-tooltip\]\),\s*html\[data-look="suite"\] \[data-press-label\] > span[^{]*\{\s*scale: none !important;/);
  assert.match(block, /transition: var\(--state-all\);/);
  assert.match(block, /@media \(hover: hover\) and \(pointer: fine\) \{[^}]*:not\(\.btn-active, \.is-active[^}]*:hover:not\(:active\) \{\s*background-color: var\(--hover\) !important;/);
  assert.match(block, /:active \{\s*background-color: var\(--pressed\) !important;\s*transition-duration: 0s;/);
  // The phone dock's round buttons keep their own plate.
  assert.match(block, /:not\(\.mobile-pdf-dock__side\):not\(\.mobile-pdf-dock__center\)/);
});

test('#1984: suite action menus slide in at --motion-menu, fade out at --motion-menu-exit, rows come with the card', () => {
  const hub = read('src/home/hub.css');
  const at = hub.indexOf('#1984 / #1987, suite look');
  const block = hub.slice(at, hub.indexOf('/* The phone Templates module strip', at));
  assert.match(block, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(block, /html\[data-look="suite"\] \.hub-menu \{\s*animation: sv-menu-in var\(--motion-menu\) var\(--ease-out\);/);
  assert.match(block, /html\[data-look="suite"\] \.hub-menu\.opens-up \{\s*animation-name: sv-menu-in-up;/);
  assert.match(block, /html\[data-look="suite"\] \.hub-menu\[data-motion-state="closing"\] \{\s*animation: sv-fade-out var\(--motion-menu-exit\) var\(--ease-in\) forwards;/);
  assert.match(block, /> :is\(\[role="menuitem"\], \[role="option"\]\) \{\s*animation: none;/);
});

test('#1984: the Share / Export menu stays for its exit, marked closing, inert', () => {
  const jsx = read('src/components/ExportMenu.jsx');
  assert.match(jsx, /import \{ exitMs \} from '\.\.\/utils\/motion\.js';/);
  assert.match(jsx, /setTimeout\(\(\) => setPresence\('closed'\), exitMs\('menu'\)\)/);
  assert.match(jsx, /\(open \|\| closing\) && \(/);
  assert.match(jsx, /'data-motion-state': 'closing', 'data-motion-kind': 'menu', 'aria-hidden': 'true', inert: true/);
});

test('#1984: suite phone menu rows use the shared menu text, inset and gap', () => {
  const hub = read('src/home/hub.css');
  const phone = hub.slice(hub.indexOf('@media screen and (max-device-width: 599px) and (pointer: coarse), screen and (max-device-height: 599px) and (pointer: coarse), screen and (max-device-width: 599px) and (hover: none), screen and (max-device-height: 599px) and (hover: none), screen and (max-device-width: 599px) and (any-pointer: coarse) and (max-device-aspect-ratio: 5/9), screen and (max-device-height: 599px) and (any-pointer: coarse) and (min-device-aspect-ratio: 9/5) {\n  .hub-menu__item {'));
  assert.match(phone, /html\[data-look="suite"\] \.hub-menu__item \{\s*gap: var\(--menu-item-gap\);\s*padding: 0 var\(--menu-item-pad-x\);\s*font: var\(--menu-font\);/);
  const tokens = read('src/styles/tokens.css');
  assert.match(tokens, /--menu-font: 400 13px\/16px var\(--font-ui\);/);
  assert.match(tokens, /--menu-item-pad-x: 10px;/);
  assert.match(tokens, /--menu-item-gap: 10px;/);
});

test('#1987: suite annotation drop-downs (pen, opacity) slide 8px from their side and fade out', () => {
  const css = read('src/components/AnnotationDropdown.css');
  assert.match(css, /@keyframes annotation-dropdown-suite-in \{\s*from \{ opacity: 0; translate: 0 calc\(var\(--motion-menu-shift, 8px\) \* -1\); \}/);
  assert.match(css, /html\[data-look="suite"\] \.annotation-dropdown__popover \{\s*animation: annotation-dropdown-suite-in var\(--motion-menu\) var\(--ease-out\);/);
  assert.match(css, /\[data-side='top'\] \{\s*animation-name: annotation-dropdown-suite-in-up;/);
  assert.match(css, /html\[data-look="suite"\] \.annotation-dropdown__popover\[data-state='closed'\] \{\s*animation: annotation-dropdown-suite-out var\(--motion-menu-exit\) var\(--ease-in\) forwards;/);
  // Reduced motion: nothing moves, and Radix drops the card at once.
  const reduce = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduce, /html\[data-look="suite"\] \.annotation-dropdown__popover\[data-state\] \{ animation: none; \}/);
});
