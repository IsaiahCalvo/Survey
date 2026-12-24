import { configOfRow, isTemplateChangedError, mergeTemplateConfig, sameTemplateContent } from '../services/templateMerge.js';
import { isNetworkFailure } from '../services/offlineDocuments.js';
import { templateFingerprint } from '../utils/surveyTemplateBinding.js';
import { parkForeignLocalExcelPath, sharedFromRow, unparkLocalExcelPath } from '../services/sharedTemplates.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const deterministicTemplateRowId = (ownerId, logicalId) => {
  const input = `${ownerId}:${logicalId}`;
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const hex = [h1, h2, h3, h4]
    .map((part) => (part >>> 0).toString(16).padStart(8, '0'))
    .join('')
    .split('');
  hex[12] = '5';
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const compact = hex.join('');
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
};

/* Templates are a Pro feature in the database (has_feature_access
   'templates'): on Free every snapshot save is turned down. Before, the
   server said "Template row does not belong to the signed-in user" and the
   editor said only "Could not save" (tester walk, Nov 17). */
/** Said before New template, Duplicate or the library's Add them on Free. */
export const TEMPLATES_PRO_NOTE = 'Templates are part of Pro, so template changes can’t be saved on Free.';
export const TEMPLATE_PLAN_MESSAGE = 'Saving templates needs the Pro plan. Your edits are still here.';
const SAVE_FAILED_MESSAGE = 'Could not save templates. Your edits are still here; try again.';

export function templatePlanError() {
  const err = new Error(TEMPLATE_PLAN_MESSAGE);
  err.planLimit = true;
  return err;
}

export function isTemplatePlanError(err) {
  return Boolean(err?.planLimit) || /needs the Pro plan/.test(String(err?.message || ''));
}

/** The editor's words for a failed template save. */
export function templateSaveErrorText(err) {
  return isTemplatePlanError(err) ? TEMPLATE_PLAN_MESSAGE : SAVE_FAILED_MESSAGE;
}

export function buildAtomicTemplatePayload(templates, { ownerId } = {}) {
  if (!Array.isArray(templates)) {
    throw new TypeError('Template snapshot must be an array.');
  }
  if (typeof ownerId !== 'string' || ownerId.trim() === '') {
    throw new TypeError('Template snapshot owner id is required.');
  }

  return templates.map((template) => {
    if (!template || typeof template !== 'object' || Array.isArray(template)) {
      throw new TypeError('Template snapshot entries must be objects.');
    }
    if (typeof template.id !== 'string' || template.id.trim() === '') {
      throw new TypeError('Template snapshot entries require a logical template id.');
    }
    if (typeof template.name !== 'string' || template.name.trim() === '') {
      throw new TypeError('Template snapshot entries require a template name.');
    }

    // `sharedFrom` is this session's note that a template was shared with me;
    // it is never part of the stored template.
    const { supabaseId, sharedFrom: _sharedFrom, ...parkedConfig } = template || {};
    const config = unparkLocalExcelPath(parkedConfig);
    if (supabaseId != null && !UUID_PATTERN.test(supabaseId)) {
      throw new TypeError('Template snapshot row id must be a UUID.');
    }
    return {
      // New rows get a deterministic, owner-scoped UUID before the first RPC.
      // If the transaction commits but its response is lost, the retry updates
      // this same row instead of inserting a replacement and cascading deletes.
      supabase_id: supabaseId || deterministicTemplateRowId(ownerId, template.id),
      name: template.name.trim(),
      config,
    };
  });
}

const MAX_TRIES = 5;
const configOf = (template) => {
  const { supabaseId: _row, sharedFrom: _shared, ...config } = template || {};
  return unparkLocalExcelPath(config);
};

/**
 * Save my templates in one go.
 *
 * `bases` says what each template was when its editing started, by template id:
 * `{ base, raw }` (both in the app's shape; `raw` is the stored copy before the
 * editor tidied it). A template that did not change since then is left alone,
 * so this device's old copy of it never lands on newer work. A changed one is
 * put on top of what the database holds now (`readRows`), and the server turns
 * the save down if someone writes in between, so it is read and put together
 * again. `onMerged(names)` hears which templates also held someone else's
 * changes. A template with no base (a new one) is saved as it is.
 *
 * `offline`: `{ mustWait(rowIds), queue(entries) }`. With no connection the
 * changed templates wait on this device, with what they started from, and are
 * sent later by the same rules (services/offlineLibrary.js).
 *
 * Answers the owner's rows, or null when nothing had to be saved.
 */
export async function persistTemplateSnapshot({ ownerId, templates, persist, bases = null, readRows = null, onMerged = null, offline = null }) {
  if (typeof persist !== 'function') {
    throw new TypeError('Template snapshot persistence function is required.');
  }
  const payload = buildAtomicTemplatePayload(templates, { ownerId });
  const baseOf = (index) => {
    const entry = templates[index].supabaseId ? bases?.[templates[index].id] : null;
    return entry?.base ? { base: configOf(entry.base), raw: configOf(entry.raw || entry.base) } : null;
  };
  const entries = payload.map((entry, index) => ({ entry, from: readRows ? baseOf(index) : null }))
    .filter(({ entry, from }) => !from || !sameTemplateContent(entry.config, from.base));
  if (payload.length > 0 && entries.length === 0) return null;

  if (offline) {
    const keepHere = () => offline.queue(entries.map(({ entry, from }) => (
      { id: entry.supabase_id, name: entry.name, config: entry.config, base: from?.base || null, raw: from?.raw || null })));
    if (offline.mustWait(entries.map(({ entry }) => entry.supabase_id))) return keepHere();
    try {
      return await persistTemplateSnapshot({ ownerId, templates, persist, bases, readRows, onMerged });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return keepHere();
    }
  }

  const changedIds = entries.filter(({ from }) => from).map(({ entry }) => entry.supabase_id);
  for (let attempt = 1; ; attempt += 1) {
    const stored = new Map((changedIds.length ? await readRows(changedIds) : []).map((row) => [row.id, row]));
    const merged = [];
    const toSend = entries.map(({ entry, from }) => {
      const row = from ? stored.get(entry.supabase_id) : null;
      if (!row) return entry;
      const theirs = configOfRow(row);
      const config = mergeTemplateConfig({ ...from, mine: entry.config, theirs });
      if (templateFingerprint(theirs) !== templateFingerprint(from.raw)) merged.push(config.name);
      return { ...entry, name: String(config.name || '').trim() || entry.name, config, expected_updated_at: row.updated_at };
    });
    let rows;
    try {
      rows = await persist(toSend);
    } catch (err) {
      if (attempt < MAX_TRIES && isTemplateChangedError(err)) continue;
      throw err;
    }
    if (!Array.isArray(rows)) throw new Error('Template persistence returned no authoritative rows.');
    if (merged.length) onMerged?.(merged);
    return rows;
  }
}

export function mapAuthoritativeTemplateRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const config = row?.config && typeof row.config === 'object' ? row.config : {};
    const { ballInCourtEntities, sharedFrom: _storedSharedFrom, ...currentConfig } = config;
    // A row shared with me carries who shared it (never read from config).
    const sharedFrom = sharedFromRow(row);
    return parkForeignLocalExcelPath({
      ...currentConfig,
      ...(sharedFrom ? { sharedFrom } : {}),
      entities: currentConfig.entities ?? ballInCourtEntities ?? [],
      id: currentConfig.id || row.id,
      supabaseId: row.id,
      name: currentConfig.name || row.name || 'Untitled Template',
      createdAt: currentConfig.createdAt || row.created_at || row.updated_at,
      updatedAt: currentConfig.updatedAt || row.updated_at || currentConfig.createdAt || row.created_at,
    });
  });
}

export async function reloadTemplatesAfterPendingSave({ pendingSave, reload, apply }) {
  await Promise.resolve(pendingSave).catch(() => undefined);
  const authoritative = await reload();
  apply(authoritative);
  return authoritative;
}
