import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { chromeInsetVars, getChromeInsets, subscribeChromeInsets } from '../../utils/chromeInsets.js';

/**
 * Puts what is inside over the whole window, not only over the document tab's
 * own layers: a picked mark's bar and the rails stand above the tab. It still
 * knows the bars' and rails' edges, as the notice above the page does.
 */
export function OverTheDocument({ children }) {
  const insets = useSyncExternalStore(subscribeChromeInsets, getChromeInsets, getChromeInsets);
  return createPortal(<div style={{ display: 'contents', ...chromeInsetVars(insets) }}>{children}</div>, document.body);
}
