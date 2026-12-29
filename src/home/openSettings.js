// One window event any screen can send to open Settings on a named page
// (SurveyHub listens). Used by the Free-plan limit toast's See plans.
export const OPEN_SETTINGS_EVENT = 'survey:open-settings';

// Home is inert under an open document, so a Settings it opened there would
// show and take no click: the document opens its own instead. Home asks here
// first; a browser calls window's own listeners in the order they were added,
// so one can't be sure to stop another. DOCUMENT_SHOWN_EVENT is for a Settings
// Home had already opened (from ?settings= in the address, before the last
// drawing was back): Home hands it over.
export const DOCUMENT_SHOWN_EVENT = 'survey:document-shown';
let documentShown = false;
export const isDocumentShown = () => documentShown;
export function setDocumentShown(shown) {
  documentShown = shown;
  if (shown) window.dispatchEvent(new CustomEvent(DOCUMENT_SHOWN_EVENT));
}
