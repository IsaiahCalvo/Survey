import { categoriesOf, checklistOf, entitiesOf, itemText, modulesOf } from './services/templateConfigShape.js';
import { AGENT_FILE_LIMIT } from './workspaceAgentSpec.js';
import { ITEM_ANSWER_KEYS, ITEM_KINDS, itemAnswerFields, validateAnswerSet } from './kitShape.js';

export class WorkspaceToolError extends Error {}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const forbidden = new Set(Object.getOwnPropertyNames(Object.prototype));
const own = (obj, key) => Object.hasOwn(obj, key);
const record = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));

// Keep transport input checks beside the tool metadata. The schema uses this
// subset of JSON Schema on both MCP surfaces.
export function validateWorkspaceInput(schema, value, path = 'arguments') {
  const invalid = () => { throw new WorkspaceToolError(`Invalid ${path}.`); };
  if (schema.anyOf) {
    const errors = [];
    const matches = schema.anyOf.some((candidate) => {
      try { validateWorkspaceInput(candidate, value, path); return true; }
      catch (error) { if (error instanceof WorkspaceToolError) { errors.push([candidate, error]); return false; } throw error; }
    });
    if (matches) return;
    // A value of the right type that fails inside (a line object with a bad
    // kind) gets that branch's own message, which says what to fix.
    const sameType = errors.filter(([candidate]) => candidate.type === (record(value) ? 'object' : Array.isArray(value) ? 'array' : typeof value));
    if (sameType.length === 1) throw sameType[0][1];
    invalid();
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    throw new WorkspaceToolError(`${path} must be one of: ${schema.enum.join(', ')}.`);
  }
  if (own(schema, 'const') && value !== schema.const) {
    if (path === 'arguments.confirm') throw new WorkspaceToolError('Ask the user to confirm archiving this template, then pass confirm: true.');
    invalid();
  }
  switch (schema.type) {
    case 'object':
      if (!record(value)) invalid();
      for (const key of schema.required || []) {
        if (!own(value, key)) throw new WorkspaceToolError(`${path}.${key} is required.`);
      }
      for (const [key, entry] of Object.entries(value)) {
        if (forbidden.has(key)) invalid();
        if (own(schema.properties, key)) validateWorkspaceInput(schema.properties[key], entry, `${path}.${key}`);
        else if (schema.additionalProperties === false) throw new WorkspaceToolError(`Unexpected ${path}.${key}.`);
      }
      break;
    case 'array':
      if (!Array.isArray(value) || value.length > schema.maxItems) invalid();
      value.forEach((entry, index) => validateWorkspaceInput(schema.items, entry, `${path}[${index}]`));
      break;
    case 'string':
      if (typeof value !== 'string' || !value.trim() || value.length > (schema.maxLength ?? Infinity)) invalid();
      if (schema.format === 'uuid' && !uuid.test(value)) invalid();
      if (schema.format === 'date-time' && (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value)))) invalid();
      break;
    case 'integer':
      if (!Number.isInteger(value) || value < schema.minimum || value > schema.maximum) invalid();
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < schema.minimum || value > schema.maximum) invalid();
      break;
    case 'boolean':
      if (typeof value !== 'boolean') invalid();
      break;
  }
}

function safeTemplateTree(value, depth = 0) {
  if (depth > 12) throw new WorkspaceToolError('Template settings are nested too deeply.');
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (record(value) && forbidden.has(key)) throw new WorkspaceToolError('Template settings contain a reserved key.');
      safeTemplateTree(child, depth + 1);
    }
  }
}

function checkAliases(value, current, legacy) {
  if (own(value, current) && own(value, legacy)) {
    throw new WorkspaceToolError(`Provide either ${current} or ${legacy}.`);
  }
}

// warnings collects, in plain words, each answer setting that did not fit its
// line and was left out, so the agent learns it instead of the app quietly
// showing a different line.
export function templatePatch(input, newId = () => crypto.randomUUID(), warnings = []) {
  const fields = {};
  const { name, modules, spaces, entities, answer_set: answerSet } = input;
  const supplied = { name, modules, spaces, entities, answerSet };
  if (JSON.stringify(supplied).length > 300_000) throw new WorkspaceToolError('Template settings exceed 300 KB.');
  safeTemplateTree(supplied);
  if (name != null) fields.name = name.trim();
  if (answerSet !== undefined) {
    const problems = validateAnswerSet(answerSet);
    if (problems.length) throw new WorkspaceToolError(`answer_set: ${problems.join('; ')}.`);
    fields.answerSet = answerSet.map(answerOf);
  }
  checkAliases(input, 'modules', 'spaces');
  const ids = new Set();
  const stableId = (id, kind) => {
    const next = String(id ?? `${kind}-${newId()}`).trim();
    if (forbidden.has(next) || ids.has(next)) throw new WorkspaceToolError('Template ids must be unique and cannot be reserved names.');
    ids.add(next);
    return next;
  };
  if (modules || spaces) {
    fields.modules = modulesOf(input).map((entry) => {
      checkAliases(entry, 'categories', 'cats');
      const { cats: _cats, ...module } = entry;
      return {
        ...module, id: stableId(module.id, 'mod'), name: nameOf(module, 'module'),
        categories: categoriesOf(entry).map((entry) => {
          checkAliases(entry, 'checklist', 'items');
          const { items: _items, ...category } = entry;
          return {
            ...category, id: stableId(category.id, 'cat'), name: nameOf(category, 'category'),
            checklist: checklistOf(entry).map(normalizeLine),
          };
        }),
      };
    });
  }
  if (entities) {
    fields.entities = entitiesOf(input).map((entity) => ({
      ...entity, id: stableId(entity.id, 'entity'), name: nameOf(entity, 'entity'),
    }));
  }
  return fields;

  function normalizeLine(line) {
    if (typeof line !== 'string' && !record(line)) throw new WorkspaceToolError('Every checklist line is text or an object.');
    const raw = itemText(line);
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) throw new WorkspaceToolError('Every checklist line needs text.');
    if (typeof line === 'string') return { id: stableId(undefined, 'item'), text };
    // answer_kind is the name the read tools use for kind. Save kind, the
    // key the app reads, so a line copied from get_survey_context keeps its
    // answer type instead of turning into a pick-one line.
    const { answer_kind: answerKind, ...item } = line;
    if (answerKind != null && item.kind != null && answerKind !== item.kind) {
      throw new WorkspaceToolError(`"${text}" has kind ${item.kind} and answer_kind ${answerKind}. Give one.`);
    }
    const kind = item.kind ?? answerKind;
    if (kind != null && !ITEM_KINDS.includes(kind)) {
      throw new WorkspaceToolError(`"${text}" has kind "${kind}". Use one of: ${ITEM_KINDS.join(', ')}.`);
    }
    if (kind === 'many' && item.options !== undefined) {
      const problems = validateAnswerSet(item.options);
      if (problems.length) throw new WorkspaceToolError(`"${text}" options: ${problems.join('; ')}.`);
    }
    const answer = itemAnswerFields({ ...item, kind });
    for (const key of ITEM_ANSWER_KEYS) {
      if (key !== 'kind' && item[key] !== undefined && answer[key] === undefined) {
        warnings.push(`Left out ${key} on "${text}": it does not fit a ${kind ?? 'choice'} line or is out of range.`);
      }
    }
    const rest = Object.fromEntries(Object.entries(item).filter(([key]) => !ITEM_ANSWER_KEYS.includes(key)));
    return { ...rest, id: stableId(item.id, 'item'), text, ...answer };
  }
}

function nameOf(entry, what) {
  if (!record(entry) || typeof entry.name !== 'string' || !entry.name.trim()) {
    throw new WorkspaceToolError(`Every ${what} needs a name.`);
  }
  return entry.name.trim();
}

function answerOf({ value, tone, means }) {
  const trimmed = typeof means === 'string' ? means.trim() : '';
  return { value: value.trim(), tone, ...(trimmed ? { means: trimmed } : {}) };
}

export function decodeAgentFile(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(AGENT_FILE_LIMIT / 3) * 4
    || !value || value.length % 4 !== 0 || !/^[a-z\d+/]+={0,2}$/i.test(value)) {
    throw new WorkspaceToolError('Send standard base64 file bytes, up to 3 MiB decoded.');
  }
  try {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    throw new WorkspaceToolError('Could not decode the base64 file.');
  }
}

export function encodeAgentFile(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}
