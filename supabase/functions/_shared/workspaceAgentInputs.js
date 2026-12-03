import { categoriesOf, checklistOf, entitiesOf, itemText, modulesOf } from '../../../src/services/templateConfigShape.js';
import { AGENT_FILE_LIMIT } from './workspaceAgentSpec.js';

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
    const matches = schema.anyOf.some((candidate) => {
      try { validateWorkspaceInput(candidate, value, path); return true; }
      catch (error) { if (error instanceof WorkspaceToolError) return false; throw error; }
    });
    if (!matches) invalid();
    return;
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

export function templatePatch(input, newId = () => crypto.randomUUID()) {
  const fields = {};
  const { name, modules, spaces, entities } = input;
  const supplied = { name, modules, spaces, entities };
  if (JSON.stringify(supplied).length > 300_000) throw new WorkspaceToolError('Template settings exceed 300 KB.');
  safeTemplateTree(supplied);
  if (name != null) fields.name = name.trim();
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
        ...module, id: stableId(module.id, 'mod'), name: module.name.trim(),
        categories: categoriesOf(entry).map((entry) => {
          checkAliases(entry, 'checklist', 'items');
          const { items: _items, ...category } = entry;
          return {
            ...category, id: stableId(category.id, 'cat'), name: category.name.trim(),
            checklist: checklistOf(entry).map(normalizeLine),
          };
        }),
      };
    });
  }
  if (entities) {
    fields.entities = entitiesOf(input).map((entity) => ({
      ...entity, id: stableId(entity.id, 'entity'), name: entity.name.trim(),
    }));
  }
  return fields;

  function normalizeLine(line) {
    const text = itemText(line).trim();
    if (!text) throw new WorkspaceToolError('Every checklist line needs text.');
    const item = typeof line === 'string' ? {} : line;
    return { ...item, id: stableId(item.id, 'item'), text };
  }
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
