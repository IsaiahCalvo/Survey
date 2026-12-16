import { ANSWER_MEANS_MAX, ANSWER_TONES, ITEM_KINDS, ITEM_UNIT_MAX, SCORE_SCALES } from './kitShape.js';

const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const label = { type: 'string', minLength: 1, maxLength: 240 };
const id = { type: 'string', format: 'uuid' };
const nestedId = { ...label, description: 'Optional stable id. Keep existing ids when editing a template.' };
const entries = (items, maxItems = 250) => ({ type: 'array', items, maxItems });
// One answer a person can pick: the template's answer set, or a Pick many
// line's options. Checked again by validateAnswerSet (kitShape.js).
const answer = object({
  value: { type: 'string', minLength: 1, maxLength: 20, description: 'What the person picks, 1-20 characters, no commas or quotes.' },
  tone: { type: 'string', enum: [...ANSWER_TONES], description: 'good, bad or neutral. A bad answer counts as an issue.' },
  means: { type: 'string', maxLength: ANSWER_MEANS_MAX, description: 'Optional hint shown with the answer.' },
}, ['value', 'tone']);
const answers = (description) => ({ type: 'array', items: answer, maxItems: 50, description });
const kind = (description) => ({ type: 'string', enum: [...ITEM_KINDS], description });
// A checklist line: plain text (a pick-one line that takes the template's
// answer set), or an object with the same answer settings the template editor
// saves (kitShape.js itemAnswerFields).
const line = {
  anyOf: [
    label,
    {
      ...object({
        id: nestedId,
        text: label,
        name: label,
        kind: kind('How the line is answered. choice (the default): one of the template\'s answer_set. text: what was said. number: a number (unit, min, max). count: a whole number of 0 or more (min, max). score: 1 to scale (issueAt). date: a day (issueIfPast). many: any of its options. photo, signature: filled in the Survey app only.'),
        answer_kind: kind('Same as kind, under the name get_survey_context uses. Give one of kind or answer_kind.'),
        unit: { type: 'string', maxLength: ITEM_UNIT_MAX, description: 'number lines: the unit shown after the value, e.g. ft.' },
        min: { type: 'number', description: 'number and count lines: lowest allowed value.' },
        max: { type: 'number', description: 'number and count lines: highest allowed value, at least min.' },
        scale: { type: 'integer', enum: [...SCORE_SCALES], description: 'score lines: top score, 5 (default) or 10.' },
        issueAt: { type: 'integer', minimum: 1, maximum: 9, description: 'score lines: a score at or below this is an issue. Must be below scale.' },
        issueIfPast: { type: 'boolean', description: 'date lines: a day already past is an issue.' },
        options: answers('many lines: the options a person can tick. Without it the line uses None, Damaged, Missing.'),
      }),
      additionalProperties: true,
    },
  ],
};
// Older key names (spaces, cats, items) still load. They take the same
// format; templatePatch checks every line whichever key carries it, so their
// schema stays short instead of repeating the line format.
const legacy = (current) => ({
  type: 'array', maxItems: 250, description: `Older name for ${current}, same format. Give one or the other.`,
  items: { anyOf: [label, { type: 'object', properties: {}, additionalProperties: true }] },
});
const category = {
  ...object({ id: nestedId, name: label, checklist: entries(line), items: legacy('checklist') }, ['name']),
  additionalProperties: true,
};
const module = {
  ...object({ id: nestedId, name: label, categories: entries(category), cats: legacy('categories') }, ['name']),
  additionalProperties: true,
};
const structure = {
  answer_set: answers('The answers a pick-one (choice) line takes, e.g. Pass (good), Fail (bad), N/A (neutral). Replaces the template\'s answer set.'),
  modules: entries(module, 100),
  spaces: { ...legacy('modules'), maxItems: 100 },
  entities: entries({
    ...object({ id: nestedId, name: label, color: label, borderColor: label, matchFill: { type: 'boolean' } }, ['name']),
    additionalProperties: true,
  }),
};
const templateId = { ...id, description: 'Cloud row id from list_templates or create_template.' };
const dryRun = { type: 'boolean', description: 'true: check the input and return the template as it would be saved, with any warnings, and save nothing.' };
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
  tool('create_template', 'Create a Pro template in one call. Supply a name and modules (or spaces), with categories and checklist lines, plus optional entities and answer_set. A line is plain text (answered from answer_set) or an object with kind and its settings. The reply lists warnings for any setting that did not fit its line and was left out. Pass dry_run: true first to check without saving.',
    object({ name: label, ...structure, dry_run: dryRun }, ['name'])),
  tool('update_template', 'Update a template you can edit. Supplied modules, entities or answer_set replace that collection. Fetch the template first, keep its stable ids, and pass its updated_at for conflict detection. Lines take the same format as create_template. Pass dry_run: true to check without saving.',
    object({ template_id: templateId, expected_updated_at: { type: 'string', format: 'date-time' }, name: label, ...structure, dry_run: dryRun }, ['template_id', 'expected_updated_at']), replace),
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
