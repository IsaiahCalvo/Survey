// Templates made with no account stay on this device, as device files do
// (services/deviceFiles.js), until the person signs in and brings them along
// or deletes them. They used to be written and then wiped at the next start.
//
// The key sits under `survey.templatesDraft.` on purpose: public/get-app.js
// (one file for all three apps) counts those keys as work only this browser has.
const KEY = 'survey.templatesDraft.device';
const ASKED_KEY = 'survey.deviceTemplatesAsked';

const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function readDeviceTemplates(storage = store()) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((t) => t && typeof t === 'object' && t.id) : [];
  } catch {
    return [];
  }
}

/** Keep this list. Throws when the device has no room, so the editor keeps the edits. */
export function keepDeviceTemplates(templates, storage = store()) {
  if (!storage) throw new Error('This browser keeps nothing on the device.');
  if (templates?.length) storage.setItem(KEY, JSON.stringify(templates));
  else storage.removeItem(KEY);
}

/** The templates to offer this account: none once it has been asked since signing in. */
export function deviceTemplatesToOffer(userId, storage = store()) {
  if (!userId || !storage || storage.getItem(ASKED_KEY) === userId) return [];
  return readDeviceTemplates(storage);
}
export function markDeviceTemplatesAsked(userId, storage = store()) {
  try { if (userId) storage?.setItem(ASKED_KEY, userId); else storage?.removeItem(ASKED_KEY); } catch { /* asks again */ }
}
