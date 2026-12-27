import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { deletePages, mergePdfs, organizePages } from '../src/tools/ops.js';
import { readOutline } from '../src/tools/bookmarks.js';
import { writeBookmarkOutline } from '../src/utils/pdfOutline.js';

const N = PDFName.of;
async function sample(title) {
  const doc = await PDFDocument.create();
  const pages = [1, 2, 3].map((n) => { const page = doc.addPage([200, 200]); page.drawText(`${title} ${n}`); return page; });
  const { context } = doc;
  const art = Uint8Array.from({ length: 400 }, (_, i) => (i * 7) % 256);
  for (const page of pages) page.node.newXObject('Art', context.register(context.stream(art, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] })));
  const form = doc.getForm();
  for (const [name, at] of [['name', 0], ['site', 2]]) { const field = form.createTextField(name); field.setText(title); field.addToPage(pages[at], { x: 10, y: 10, width: 90, height: 20 }); }
  const layer = context.register(context.obj({ Type: 'OCG', Name: 'Off' }));
  doc.catalog.set(N('OCProperties'), context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
  const link = (page, to) => page.node.addAnnot(context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [to.ref, 'Fit'] })));
  link(pages[0], pages[2]);
  writeBookmarkOutline(doc, [{ id: 'a', name: 'Start', pageIds: [1] }, { id: 'b', name: 'End', pageIds: [3], parentId: 'a' }]);
  return doc.save();
}
const read = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages().map((page) => page.ref);
  const links = doc.getPages().flatMap((page, i) => (page.node.Annots()?.asArray() || []).map((ref) => doc.context.lookup(ref))
    .filter((annot) => annot.get(N('Subtype')) === N('Link')).map((annot) => [i, pages.indexOf(doc.context.lookup(annot.get(N('Dest'))).get(0))]));
  const art = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.has(N('BBox')) && o.getContents().length === 400);
  const layers = doc.context.lookup(doc.catalog.get(N('OCProperties')), PDFDict).lookup(N('D')).lookup(N('OFF')).size();
  return { pages: pages.length, links, art: art.length, layers, outline: readOutline(doc), fields: doc.getForm().getFields().map((f) => `${f.getName()}=${f.getText()}`) };
};

test('Merge keeps form fields, bookmarks, layers and links, and one copy of shared art', async () => {
  const joined = await read(await mergePdfs([await sample('A'), await sample('B')], ['One', 'Two']));
  assert.equal(joined.pages, 6);
  assert.deepEqual(joined.links, [[0, 2], [3, 5]]);
  assert.deepEqual(joined.fields, ['name=A', 'site=A', 'name 2=B', 'site 2=B']);
  assert.deepEqual(joined.outline.map(({ title }) => title), ['One', 'Two']);
  assert.deepEqual(joined.outline[1].children, [{ title: 'Start', page: 3, children: [{ title: 'End', page: 5, children: [] }] }]);
  assert.equal(joined.layers, 2);
  assert.equal(joined.art, 1);
});

test('A page left out takes its fields, bookmarks and the links to it along', async () => {
  const bytes = await deletePages(await sample('A'), [2]);
  const left = await read(bytes);
  assert.deepEqual([left.pages, left.links, left.fields], [2, [], ['name=A']]);
  assert.deepEqual(left.outline, [{ title: 'Start', page: 0, children: [] }]);
});

test('A page that is in twice shows its fields on both', async () => {
  const bytes = await organizePages(await sample('A'), [{ index: 0 }, { index: 0, turns: 1 }]);
  const twice = await read(bytes);
  assert.equal(twice.pages, 2);
  assert.deepEqual(twice.fields, ['name=A']);
  const [field] = (await PDFDocument.load(bytes)).getForm().getFields();
  assert.equal(field.acroField.getWidgets().length, 2);
});
