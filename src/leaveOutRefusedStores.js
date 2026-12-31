// First import of the app. In a browser set to keep no site data every lock
// and every IndexedDB store answers with a refusal, late, one by one. The app
// has a plain way without each of them, so they are left out at once: a
// document opens without waiting for a store that never comes, and a photo
// goes straight up.
import { browserKeepsNothing } from './utils/browserKeepsNothing.js';

if (browserKeepsNothing()) {
  for (const [owner, name] of [[window, 'indexedDB'], [navigator, 'locks'], [window, 'caches']]) {
    try { Object.defineProperty(owner, name, { configurable: true, value: undefined }); } catch { /* stays as it is */ }
  }
}
