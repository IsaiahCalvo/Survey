// First import of the app. In a browser set to keep no site data every lock
// and every IndexedDB store answers with a refusal, late, one by one. The app
// has a plain way without each of them, so they are left out at once: a
// document opens without waiting for a store that never comes, and a photo
// goes straight up. Some browsers and frames refuse sooner: only asking whether
// the store is there throws, which stopped a document from opening.
import { browserKeepsNothing } from './utils/browserKeepsNothing.js';

const refusesToSay = (owner, name) => { try { return owner[name] === null; } catch { return true; } };
const keepsNothing = browserKeepsNothing();
for (const [owner, name] of [[window, 'indexedDB'], [navigator, 'locks'], [window, 'caches']]) {
  if (keepsNothing || refusesToSay(owner, name)) {
    try { Object.defineProperty(owner, name, { configurable: true, value: undefined }); } catch { /* stays as it is */ }
  }
}
