import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(file, 'utf8');
const dashboard = read('src/Dashboard.jsx');
const modal = read('src/home/CreateProjectModal.jsx');
const preview = read('src/home/HubPreview.jsx');
const hub = read('src/home/SurveyHub.jsx');
const documents = read('src/home/DocumentsLedger.jsx');
const projects = read('src/home/ProjectsFolderTree.jsx');
const harness = read('agent-cli/mobile-workflows/project-document-e2e.mjs');

test('production create-project action renders an accessible dialog with optional PDFs', () => {
  assert.match(dashboard, /<CreateProjectModal[\s\S]*open=\{isProjectModalOpen\}/);
  assert.match(dashboard, /onConfirm=\{handleConfirmCreateProject\}/);
  assert.doesNotMatch(dashboard, /if \(projectFiles\.length === 0\)[\s\S]{0,160}Add at least one PDF/);
  assert.match(dashboard, /if \(files\.length > 0 && successCount === 0\)/);
  // On the one dialog shell since 2026-10-27 (DialogCard draws role="dialog").
  assert.match(modal, /<DialogCard/);
  assert.match(modal, /ariaLabel="Create project"/);
  assert.match(modal, /aria-label="Project name"/);
  assert.match(modal, /PDF files \(optional\)/);
  // Touch screens get 44px targets from hub.css: the field (dialog-prompt-input),
  // the footer buttons (dialog-touch-pad), Remove (dialog-close-touch-pad).
  assert.match(modal, /className="dialog-prompt-input"/);
  assert.equal((modal.match(/className="hub-btn[^"]*dialog-touch-pad"/g) || []).length, 3, 'Choose PDFs, Cancel and Create project');
  assert.match(modal, /dialog-close-touch-pad" aria-label=\{`Remove /);
});

test('project and document renames are wired from hub UI to durable host handlers', () => {
  assert.match(hub, /onRenameProject/);
  assert.match(hub, /onRenameDocument/);
  assert.match(dashboard, /updateSupabaseProject\(\n\s*project\.id,\n\s*\{ name,/);
  assert.match(dashboard, /updateSupabaseDocument\(doc\.id, \{ name/);
  assert.match(documents, /title="Rename document"/);
  assert.match(projects, /onRenameProject\(seen, name\)/);
});

test('all project-detail duplicate, move, copy, paste, pin, and reorder controls have durable seams', () => {
  for (const callback of [
    'onDuplicateProjects',
    'onDuplicateDocuments',
    'onMoveCopyDocuments',
    'onProjectPreferencesChange',
  ]) {
    assert.match(hub, new RegExp(callback));
    assert.match(projects, new RegExp(callback));
  }
  assert.match(dashboard, /hubDuplicateProjects/);
  assert.match(dashboard, /cloneDocumentToProject/);
  assert.match(dashboard, /onDuplicateProjects=\{hubDuplicateProjects\}/);
  assert.match(dashboard, /onDuplicateDocuments=\{hubDuplicateDocuments\}/);
  assert.match(dashboard, /onMoveCopyDocuments=\{hubMoveCopyDocuments\}/);
  assert.doesNotMatch(projects, /id: nextLocalId\(\), name: `\$\{f\.name\} \(copy\)`/);
});

test('mock-only workflow exposes exact persisted models and stable row ids', () => {
  for (const key of ['mobileWorkflowDocuments', 'mobileWorkflowProjects', 'mobileWorkflowTemplates']) {
    assert.match(preview, new RegExp(key));
  }
  assert.match(preview, /window\.__mobileWorkflowState/);
  assert.match(preview, /workflowE2E/);
  assert.match(documents, /data-document-id=\{d\.id\}/);
  assert.match(projects, /data-project-id=\{p\.id\}/);
  assert.match(projects, /data-document-id=\{f\.id\}/);
});

test('mobile project list rows omit the decorative folder icon', () => {
  const rowStart = projects.indexOf('data-project-id={p.id}');
  const rowEnd = projects.indexOf('</SortableRearrangeRow>', rowStart);
  assert.ok(rowStart >= 0 && rowEnd > rowStart);
  assert.doesNotMatch(projects.slice(rowStart, rowEnd), /projects-mobile-folder-glyph/);
});

test('desktop and mobile project rows share the faces and file count without age copy', () => {
  assert.match(projects, /const ProjectTeamSummary = \(\{ memberIds, lookupMember, fileCount \}\) =>/);
  assert.equal((projects.match(/<ProjectTeamSummary memberIds=\{projMembers\} lookupMember=\{lookupMember\} fileCount=\{projectFileCount\(p\.id\)\} \/>/g) || []).length, 2);
  /* The class list is built in a template literal now (the row appends
     is-selected when a project is picked), so this anchors on the class names
     themselves rather than on a whole quoted attribute. */
  const mobileRowStart = projects.indexOf('projects-mobile-folder-row drill reorderable');
  const mobileRowEnd = projects.indexOf('</SortableRearrangeRow>', mobileRowStart);
  const mobileRow = projects.slice(mobileRowStart, mobileRowEnd);
  assert.match(mobileRow, /<ProjectTeamSummary memberIds=\{projMembers\} lookupMember=\{lookupMember\} fileCount=\{projectFileCount\(p\.id\)\} \/>/);
  assert.doesNotMatch(mobileRow, /projectLastEditedLabel| files| ago/);
});

test('project/document harness defaults to parallel mobile and desktop model contracts', () => {
  assert.match(harness, /device: 'all'/);
  assert.match(harness, /Promise\.allSettled\(devices\.map/);
  assert.match(harness, /createTouchDriver/);
  assert.match(harness, /touch\.inputKind/);
  assert.match(harness, /desktop-mouse-keyboard/);
  assert.match(harness, /project delete cascades documents/);
  assert.match(harness, /restoreWorkflowModel/);
  assert.match(harness, /hubPreview=1/);
});
