// A template made in the viewer ("Save as new template") starts with a local
// id (`tpl-<time>`) and only gets its database id when the cloud create
// returns. A follow-up save to that template ("Modify current template") must
// use the database id: the local one is not a uuid, and the save was refused
// with "invalid input syntax for type uuid" (#1893). The tracker remembers
// each in-flight create, so a save that comes before the create returns waits
// for it instead of failing.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function createTemplateCloudIdTracker() {
  const pending = new Map();
  return {
    /** Remember a create for `localId`; `promise` resolves the database row (or null). */
    track(localId, promise) {
      const idPromise = Promise.resolve(promise)
        .then((row) => (isUuid(row?.id) ? row.id : null), () => null);
      pending.set(localId, idPromise);
      return idPromise;
    },
    /** The database id to save `template` to, or null when it has none. */
    async resolve(template) {
      if (!template) return null;
      if (isUuid(template.supabaseId)) return template.supabaseId;
      if (isUuid(template.id)) return template.id;
      const waiting = pending.get(template.id);
      return waiting ? waiting : null;
    },
  };
}
