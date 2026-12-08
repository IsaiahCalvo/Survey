// #2301: a drawing kept the template version from before Home's library pass
// linked a Category (libraryEntryId). The viewer's copy then looked out of
// date, so the agent's "add this line?" was refused ("Could not add it"),
// and a save from that copy would have dropped the link. A library link is
// not a new version: it is carried over as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindUsedTemplate, needsTemplateVersionChoice, templateFingerprint, withLibraryLinksFrom } from '../src/utils/surveyTemplateBinding.js';

const before = {
  id: 't', name: 'Doors',
  modules: [{ id: 'm', name: 'Installation', categories: [
    { id: 'door', name: 'Door', checklist: [{ id: 'a', text: 'Cables Pulled' }], types: [{ id: 'ty', name: 'Glass' }] },
    { id: 'cam', name: 'Camera', checklist: [] },
  ] }],
};
const linked = JSON.parse(JSON.stringify(before));
linked.modules[0].categories[0].libraryEntryId = 'lib-door';
linked.modules[0].categories[0].types[0].libraryEntryId = 'lib-glass';

test('the links come over; nothing else changes', () => {
  const out = withLibraryLinksFrom(before, linked);
  assert.equal(templateFingerprint(out), templateFingerprint(linked));
  assert.equal(out.modules[0].categories[1], before.modules[0].categories[1], 'untouched Categories keep their object');
  assert.equal(before.modules[0].categories[0].libraryEntryId, undefined, 'the input is not changed');
});

test('nothing to carry: the same object back', () => {
  assert.equal(withLibraryLinksFrom(linked, linked), linked);
  assert.equal(withLibraryLinksFrom(before, before), before);
  assert.equal(withLibraryLinksFrom(before, null), before);
});

test('a link already there is never replaced', () => {
  const other = JSON.parse(JSON.stringify(linked));
  other.modules[0].categories[0].libraryEntryId = 'lib-other';
  assert.equal(withLibraryLinksFrom(linked, other).modules[0].categories[0].libraryEntryId, 'lib-door');
});

test('a link alone asks no "template updated" choice; a real change still does', () => {
  const binding = bindUsedTemplate(before);
  assert.equal(needsTemplateVersionChoice(binding, linked), false);
  const changed = JSON.parse(JSON.stringify(linked));
  changed.modules[0].categories[0].checklist.push({ id: 'b', text: 'Frame' });
  assert.equal(needsTemplateVersionChoice(binding, changed), true);
});

test('the viewer takes the links into the open template', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const linked = withLibraryLinksFrom\(selectedTemplate, appTemplates\.find\(\(template\) => template\.id === selectedTemplate\.id\)\);\n\s*if \(linked !== selectedTemplate\) setSelectedTemplate\(linked\);/);
});
