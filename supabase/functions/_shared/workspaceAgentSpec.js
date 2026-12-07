const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const label = { type: 'string', minLength: 1, maxLength: 240 };
const id = { type: 'string', format: 'uuid' };
const nestedId = { ...label, description: 'Optional stable id. Keep existing ids when editing a template.' };
const entries = (items, maxItems = 250) => ({ type: 'array', items, maxItems });
const line = {
  anyOf: [
    label,
    { ...object({ id: nestedId, text: label, name: label }), additionalProperties: true },
  ],
};
const category = {
  ...object({ id: nestedId, name: label, checklist: entries(line), items: entries(line) }, ['name']),
  additionalProperties: true,
};
const module = {
  ...object({ id: nestedId, name: label, categories: entries(category), cats: entries(category) }, ['name']),
  additionalProperties: true,
};
const structure = {
  modules: entries(module, 100),
  spaces: entries(module, 100),
  entities: entries({
    ...object({ id: nestedId, name: label, color: label, borderColor: label, matchFill: { type: 'boolean' } }, ['name']),
    additionalProperties: true,
  }),
};
const templateId = { ...id, description: 'Cloud row id from list_templates or create_template.' };
const projectId = { ...id, description: 'Survey Project id from list_projects or create_project.' };
export const AGENT_FILE_LIMIT = 3 * 1024 * 1024;
const file = { type: 'string', minLength: 4, maxLength: Math.ceil(AGENT_FILE_LIMIT / 3) * 4, description: 'File bytes encoded as standard base64, up to 3 MiB decoded.' };
const tool = (name, description, inputSchema, annotations = {}) => ({
  name, description, inputSchema,
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, ...annotations },
});
const read = { readOnlyHint: true, idempotentHint: true };
const replace = { destructiveHint: true };

export const WORKSPACE_AGENT_TOOLS = [
  tool('list_templates', 'List active Survey templates you can access, including shared templates. Use next_offset to page.',
    object({ limit: { type: 'integer', minimum: 1, maximum: 100 }, offset: { type: 'integer', minimum: 0, maximum: 50000 } }), read),
  tool('get_template', 'Get a template configuration, including module, category, checklist and entity ids.',
    object({ template_id: templateId }, ['template_id']), read),
  tool('create_template', 'Create a Pro template in one call. Supply a name and modules (or spaces), with categories and checklist lines, plus optional entities.',
    object({ name: label, ...structure }, ['name'])),
  tool('update_template', 'Update a template you can edit. Supplied modules or entities replace that collection. Fetch the template first, keep its stable ids, and pass its updated_at for conflict detection.',
    object({ template_id: templateId, expected_updated_at: { type: 'string', format: 'date-time' }, name: label, ...structure }, ['template_id', 'expected_updated_at']), replace),
  tool('delete_template', 'Move a template you own to Survey Archive. Set confirm to true only after the user agrees.',
    object({ template_id: templateId, confirm: { type: 'boolean' } }, ['template_id', 'confirm']), { ...replace, idempotentHint: true }),
  tool('create_project', 'Create an empty Survey Project within your plan limits.',
    object({ name: label }, ['name'])),
  tool('upload_pdf', 'Attach a base64 PDF to a Survey Project. Identical content already in that Project is reused.',
    object({ project_id: projectId, filename: label, file_base64: file, template_id: templateId }, ['project_id', 'filename', 'file_base64']), { idempotentHint: true }),
  tool('import_excel', 'Create a Pro template from an .xlsx workbook. Each visible worksheet becomes a category and its column headers become checklist lines. On a Survey export, use the embedded module, category and checklist mapping.',
    object({ name: label, file_base64: file, header_row: { type: 'integer', minimum: 1, maximum: 100, default: 1 }, module_name: label }, ['name', 'file_base64'])),
  tool('prepare_kvjob_upload', 'Get a signed upload URL for a .kvjob up to 64 MiB. Upload the file, then pass storage_path to import_kvjob or export_kvjob_return.',
    object({ project_id: projectId }, ['project_id'])),
  tool('import_kvjob', 'Import a Walkthru or Plot .kvjob into a Survey Project using an existing template and module. Preview mapping first. Library links match automatically and exact-name matches need confirmation.',
    object({ project_id: projectId, template_id: templateId, module_id: nestedId, file_base64: file, storage_path: { type: 'string', maxLength: 128 }, preview: { type: 'boolean', default: true }, confirm_name_matches: { type: 'boolean' } }, ['project_id', 'template_id', 'module_id'])),
  tool('export_kvjob_return', 'Create a .kvjob return from the original job and the current Survey Project. Save file_base64 or fetch download_url, then reopen the file in Plot.',
    object({ project_id: projectId, file_base64: file, storage_path: { type: 'string', maxLength: 128 } }, ['project_id']), read),
];
