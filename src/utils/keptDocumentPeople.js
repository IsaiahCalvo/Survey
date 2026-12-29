// The names of the people on each document this device has opened, so marks and
// comments keep their names with no internet (KAL-1038): everyone else read
// "Former member" there. Sign-out clears them (forgetAccountTraces.js).
const PREFIX = 'survey.documentPeople.v1:';
const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function keepDocumentPeople(documentId, people, storage = local()) {
  try {
    const next = JSON.stringify(people);
    if (people.length && storage?.getItem(PREFIX + documentId) !== next) storage?.setItem(PREFIX + documentId, next);
  } catch { /* storage full or off: names come back online */ }
}

export function keptDocumentPeople(documentId, storage = local()) {
  try {
    const people = JSON.parse(storage?.getItem(PREFIX + documentId) || 'null');
    return Array.isArray(people) && people.length ? people : null;
  } catch {
    return null;
  }
}

export function forgetDocumentPeople(storage = local()) {
  try {
    Array.from({ length: storage?.length || 0 }, (_, i) => storage.key(i))
      .filter((key) => key?.startsWith(PREFIX))
      .forEach((key) => storage.removeItem(key));
  } catch { /* storage off */ }
}
