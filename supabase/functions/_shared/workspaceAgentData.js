import { computeContentSha256 } from './services/contentHash.js';
import { ownDocumentObjectPath } from './services/documentObjectPath.js';
import { createOrReuseDocumentRow } from './services/documentRowDedupe.js';
import { templatePatch, WorkspaceToolError } from './workspaceAgentInputs.js';

const TEMPLATE_FIELDS = 'id, name, user_id, config, updated_at';
const TEMPLATE_LIST_FIELDS = 'id, name, updated_at';
const active = (query) => query.is('user_archived_at', null);

export async function getWorkspaceTemplate(db, id) {
  const { data, error } = await active(db.from('templates').select(TEMPLATE_FIELDS).eq('id', id)).maybeSingle();
  if (error || !data) throw new WorkspaceToolError('Template not found or unavailable.');
  return data;
}

export function publicTemplate({ id, name, config, updated_at }) {
  const { linkedExcelPath: _path, parkedOwnerExcelPath: _parked, ...structure } = config ?? {};
  return { id, name, config: structure, updated_at };
}

export async function listWorkspaceTemplates(db, limit = 50, offset = 0) {
  const { data, error } = await active(db.from('templates').select(TEMPLATE_LIST_FIELDS))
    .order('updated_at', { ascending: false }).order('id').range(offset, offset + limit);
  if (error) throw new WorkspaceToolError('Could not list templates.');
  return { items: data.slice(0, limit), next_offset: data.length > limit ? offset + limit : null };
}

async function requireTemplatePlan(db, userId) {
  const { data, error } = await db.rpc('has_feature_access', { p_user_id: userId, p_feature: 'templates' }, { get: true });
  if (error || data !== true) throw new WorkspaceToolError('Saving templates needs the Pro plan.');
}

// A save's reply, with the settings templatePatch left out (warnings) so the
// agent sees what it sent that the app will not show.
const withWarnings = (result, warnings) => (warnings.length ? { ...result, warnings } : result);

export async function createWorkspaceTemplate(db, userId, { dry_run: dryRun = false, ...input }) {
  await requireTemplatePlan(db, userId);
  const warnings = [];
  const patch = templatePatch(input, undefined, warnings);
  const stamp = new Date().toISOString();
  const config = { modules: [], entities: [], ...patch, id: `tpl-${crypto.randomUUID()}`, createdAt: stamp, updatedAt: stamp };
  if (dryRun === true) return withWarnings({ dry_run: true, saved: false, ...publicTemplate({ id: null, name: patch.name, config, updated_at: null }) }, warnings);
  const { data, error } = await db.from('templates').insert({ user_id: userId, name: patch.name, config })
    .select(TEMPLATE_FIELDS).single();
  if (error || !data) throw new WorkspaceToolError('Could not save the template.');
  return withWarnings(publicTemplate(data), warnings);
}

export async function updateWorkspaceTemplate(db, userId, { template_id, expected_updated_at, dry_run: dryRun = false, ...input }) {
  const warnings = [];
  const patch = templatePatch(input, undefined, warnings);
  if (!Object.keys(patch).length) throw new WorkspaceToolError('Provide a name, modules, entities or answer_set to update.');
  const current = await getWorkspaceTemplate(db, template_id);
  if (current.user_id === userId) await requireTemplatePlan(db, userId);
  if (current.updated_at !== expected_updated_at) throw new WorkspaceToolError('The template changed. Fetch it again and retry with its current updated_at.');
  const stamp = new Date().toISOString();
  const config = { ...current.config, ...patch, updatedAt: stamp };
  // Spaces and ballInCourtEntities are historical keys. Preserve them where
  // present because several app paths still look for them.
  if (patch.modules && Object.hasOwn(config, 'spaces')) config.spaces = patch.modules;
  if (patch.entities && Object.hasOwn(config, 'ballInCourtEntities')) config.ballInCourtEntities = patch.entities;
  if (dryRun === true) {
    return withWarnings({ dry_run: true, saved: false, ...publicTemplate({ ...current, name: patch.name ?? current.name, config }) }, warnings);
  }
  const query = db.from('templates').update({ name: patch.name ?? current.name, config, updated_at: stamp })
    .eq('id', template_id).eq('updated_at', expected_updated_at);
  const { data, error } = await active(query).select(TEMPLATE_FIELDS).maybeSingle();
  if (error || !data) throw new WorkspaceToolError('The template changed or you do not have permission to edit it.');
  return withWarnings(publicTemplate(data), warnings);
}

export async function archiveWorkspaceTemplate(db, id, confirm) {
  if (confirm !== true) throw new WorkspaceToolError('Confirm before archiving the template.');
  const { data, error } = await db.rpc('archive_template', { p_template_id: id });
  if (error || !data?.ok) throw new WorkspaceToolError('Template not found or you do not have permission to archive it.');
  return { template_id: id, archived: true, expires_at: data.expires_at ?? null };
}

export async function createWorkspaceProject(db, userId, name) {
  const projectName = name.trim();
  const escaped = projectName.replace(/[\\%_]/g, '\\$&');
  const { data: existing, error: lookupError } = await active(db.from('projects').select('id')
    .eq('user_id', userId).eq('archived', false).ilike('name', escaped)).limit(1);
  if (lookupError) throw new WorkspaceToolError('Could not check existing Project names.');
  if (existing.length) throw new WorkspaceToolError('A Project with this name already exists.');
  const { data, error } = await db.from('projects').insert({ user_id: userId, name: projectName })
    .select('id, name, updated_at').single();
  if (error || !data) throw new WorkspaceToolError('Could not create the Project. Check your plan’s Project limit.');
  return data;
}

export async function requireWorkspaceProject(db, projectId, role) {
  const { data, error } = await db.rpc('user_can_access_project', { proj_id: projectId, required_role: role }, { get: true });
  if (error || data !== true) throw new WorkspaceToolError(`An active Project and ${role} access are required.`);
  const project = await active(db.from('projects').select('id').eq('id', projectId).eq('archived', false)).maybeSingle();
  if (project.error || !project.data) throw new WorkspaceToolError('Project not found or archived.');
}

export function pdfFilename(name) {
  const trimmed = name.trim();
  if (!/^[^/\\\u0000-\u001f\u007f]+\.pdf$/i.test(trimmed)) {
    throw new WorkspaceToolError('Provide a filename ending in .pdf without a folder path.');
  }
  return trimmed;
}

export async function storeWorkspacePdf(db, userId, projectId, filename, bytes, pageCount, pages) {
  const id = crypto.randomUUID();
  let stored;
  try {
    stored = await createOrReuseDocumentRow({
      supabase: db, userId,
      documentData: {
        id, name: pdfFilename(filename), project_id: projectId,
        file_path: ownDocumentObjectPath(userId, id),
        file_size: bytes.byteLength, page_count: pageCount,
        ...(pages ? { agent_page_sizes: pages } : {}),
        content_sha256: await computeContentSha256(bytes),
      },
    });
  } catch (error) {
    if (!error?.code && error instanceof WorkspaceToolError) throw error;
    throw new WorkspaceToolError('Could not attach the PDF. Check your Project access and document and storage limits.');
  }
  const { row, reused } = stored;
  // Insert only. Concurrent retries can heal an incomplete upload without
  // overwriting a plan someone already edited at this object key.
  if (!row.file_path?.startsWith(`${userId}/`)) throw new WorkspaceToolError('The matching PDF uses a read-only storage path.');
  const { error } = await db.storage.from('documents').upload(row.file_path, bytes, { upsert: false, contentType: 'application/pdf' });
  if (error && !['Duplicate', 'ResourceAlreadyExists'].includes(error.error) && String(error.statusCode) !== '409') {
    throw new WorkspaceToolError(`Could not store PDF bytes (document ${row.id}). Retry with the same file to finish the upload.`);
  }
  if (reused && pages) {
    const { error: sizeError } = await db.from('documents').update({ agent_page_sizes: pages })
      .eq('id', row.id).eq('user_id', userId).is('agent_page_sizes', null);
    if (sizeError) throw new WorkspaceToolError('Could not save the page sizes. Retry with the same PDF.');
  }
  return { id: row.id, name: row.name, project_id: projectId, page_count: row.page_count, reused };
}
