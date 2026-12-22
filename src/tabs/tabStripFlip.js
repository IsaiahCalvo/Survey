// src/tabs/tabStripFlip.js
//
// Survey's tab strip glide. How it moves lives in tabStripGlide.js, which
// Walkthru shares; this file only says how Survey marks its tabs.

import { createTabStripGlide } from './tabStripGlide.js';

export const { snapshotTabs, cancelTabFlip, playTabFlip } = createTabStripGlide({
  tabs: '[data-pdf-tab-id], [data-home-tab]',
  keyOf: (node) => (node.hasAttribute('data-home-tab') ? '__home__' : node.dataset.pdfTabId),
  closeButton: 'button',
  strip: ['data-pdf-tab-id', 'data-home-tab'],
});
