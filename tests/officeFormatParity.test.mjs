import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { zipSync, strToU8 } from 'fflate';
import { PDFArray, PDFDocument, decodePDFRawStream } from 'pdf-lib';
import { SaxesParser } from 'saxes';
import { buildPowerPoint, PPTX_MIME } from '../src/utils/pptxExport.js';
import { browseOfficeDrive, officeImportPdf, openOfficeDriveFile, resolveOfficeDriveLink } from '../src/services/officeDriveImport.js';
import { checkOfficeDestination, safeHttpsUrl, saveOfficeExport } from '../src/services/officeDriveExport.js';
import { visioToPdf } from '../src/utils/visioImport.js';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1aUAAAAASUVORK5CYII=';

test('PowerPoint package has one valid slide per PDF page and frees each bounded canvas', async () => {
  const bounds = [];
  const canvases = [];
  const cleaned = [];
  const pdf = {
    numPages: 2,
    async getPage(index) {
      const [width, height] = index === 1 ? [4000, 2000] : [400, 800];
      return {
        getViewport: ({ scale }) => ({ width: width * scale, height: height * scale }),
        render: ({ canvas }) => {
          assert.ok(canvases.slice(0, -1).every((prior) => !prior.width && !prior.height));
          bounds.push([canvas.width, canvas.height]);
          return { promise: Promise.resolve() };
        },
        cleanup: () => cleaned.push(index),
      };
    },
  };
  const title = 'A & B <"Plans">';
  const bytes = await buildPowerPoint(pdf, {
    title,
    createCanvas: () => {
      const canvas = { getContext: () => ({}), toDataURL: () => png };
      canvases.push(canvas);
      return canvas;
    },
  });
  assert.deepEqual(bounds, [[2560, 1280], [1200, 2400]]);
  assert.deepEqual(cleaned, [1, 2]);
  assert.ok(canvases.every((canvas) => !canvas.width && !canvas.height));

  const zip = await JSZip.loadAsync(bytes);
  const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
  assert.equal(slides.length, 2);
  for (const part of zip.file(/\.(xml|rels)$/)) {
    const parser = new SaxesParser({ xmlns: true });
    parser.write(await part.async('string')).close();
  }
  assert.match(await zip.file('docProps/core.xml').async('string'), /A &amp; B &lt;&quot;Plans&quot;&gt;/);
  for (const [i, slide] of slides.entries()) {
    const xml = await slide.async('string');
    assert.match(xml, /<p:grpSpPr><a:xfrm><a:off [^>]+\/><a:ext [^>]+\/><a:chOff [^>]+\/><a:chExt [^>]+\/><\/a:xfrm><\/p:grpSpPr>/);
    assert.match(xml, new RegExp(`Survey PDF page ${i + 1}`));
    const [, w, h] = xml.match(/<p:spPr>\s*<a:xfrm>\s*<a:off [^>]+\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/);
    assert.ok(Math.abs(Number(w) / Number(h) - (i === 0 ? 2 : 0.5)) < 0.0001);
  }
});

function visioFixture() {
  const parts = {
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': '<Relationships><Relationship Type="urn:visio/document" Target="visio/document.xml"/></Relationships>',
    'visio/document.xml': '<VisioDocument/>',
    'visio/_rels/document.xml.rels': '<Relationships><Relationship Type="urn:visio/pages" Target="pages/pages.xml"/></Relationships>',
    'visio/pages/pages.xml': `<Pages xmlns:r="urn:relationships">
      <Page Name="Plan 1"><PageSheet><Cell N="PageWidth" V="12"/><Cell N="PageHeight" V="8"/></PageSheet><Rel r:id="p1"/></Page>
      <Page Name="Plan 2"><PageSheet><Cell N="PageWidth" V="5"/><Cell N="PageHeight" V="7"/></PageSheet><Rel r:id="p2"/></Page>
    </Pages>`,
    'visio/pages/_rels/pages.xml.rels': `<Relationships>
      <Relationship Id="p1" Type="urn:visio/page" Target="page1.xml"/>
      <Relationship Id="p2" Type="urn:visio/page" Target="page2.xml"/>
    </Relationships>`,
    'visio/pages/page1.xml': `<PageContents><Shapes>
      <Shape ID="1"><Cell N="Width" V="3"/><Cell N="Height" V="2"/>
        <Section N="Geometry"><Cell N="NoFill" V="1"/>
          <Row T="MoveTo"><Cell N="X" V="0"/><Cell N="Y" V="0"/></Row>
          <Row T="LineTo"><Cell N="X" V="3"/><Cell N="Y" V="2"/></Row>
        </Section><Text>A &amp; B<cp IX="1"/> 101</Text>
      </Shape>
      <Shape ID="2"><Cell N="BeginX" V="1"/><Cell N="BeginY" V="1"/><Cell N="EndX" V="4"/><Cell N="EndY" V="2"/></Shape>
    </Shapes></PageContents>`,
    'visio/pages/page2.xml': '<PageContents/>',
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])));
}

function pageOperators(pdf, index) {
  const refs = pdf.getPage(index).node.Contents();
  assert.ok(refs instanceof PDFArray);
  return refs.asArray().map((ref) => new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(ref)).decode())).join('\n');
}

test('Visio imports ordered pages, vector shapes, connectors, and text', async () => {
  const bytes = visioFixture();
  const file = await officeImportPdf(new File([bytes], 'Plans.VSDX'));
  assert.equal(file.name, 'Plans.pdf');
  assert.equal(file.type, 'application/pdf');
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  assert.deepEqual(pdf.getPages().map((page) => page.getSize()), [{ width: 864, height: 576 }, { width: 360, height: 504 }]);
  const ink = pageOperators(pdf, 0);
  assert.match(ink, /216 144 l/);
  assert.match(ink, /72 72 m\s+288 144 l/);
  assert.match(ink, /<412026204220313031> Tj/);
  await assert.rejects(visioToPdf(new Uint8Array([1, 2]), 'bad.vsdx'));
});

test('Excel imports a PDF with vector cell text from each visible worksheet', async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Checklist').getCell('A1').value = 'Door 1';
  workbook.addWorksheet('Results').getCell('A1').value = 'Pass';
  workbook.addWorksheet('Hidden').state = 'hidden';
  const file = await officeImportPdf(new File([await workbook.xlsx.writeBuffer()], 'audit.xlsx'));
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  assert.equal(file.name, 'audit.pdf');
  assert.equal(pdf.getPageCount(), 2);
  assert.match(pageOperators(pdf, 0), /<446F6F722031> Tj/);
  assert.match(pageOperators(pdf, 1), /<50617373> Tj/);
});

function graphStub(get, post = () => ({})) {
  const writes = [];
  return {
    writes,
    api(path) {
      const headers = {};
      return {
        header(key, value) { headers[key] = value; return this; },
        select() { return this; },
        top() { return this; },
        get: () => get(path),
        post: (body) => post(path, body),
        put: async (blob) => {
          writes.push({ path, headers, type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())] });
          return { name: 'File', webUrl: 'https://tenant.sharepoint.com/file' };
        },
      };
    },
  };
}

test('PDF and PowerPoint saves send the correct MIME and handle create, overwrite, and copy', async () => {
  const graph = graphStub(() => ({ id: 'original', eTag: '"one"', file: {} }));
  for (const [extension, contentType] of [['pdf', 'application/pdf'], ['pptx', PPTX_MIME]]) {
    const fileName = `Drawings & Notes.${extension}`;
    for (const folder of [{ driveId: null, folderPath: '/Plans' }, { driveId: 'library', folderId: 'plans' }]) {
      const selection = { folder, fileName };
      const existing = await checkOfficeDestination(graph, selection);
      const payload = { bytes: new Uint8Array([1, 2, 3]), contentType };
      await saveOfficeExport(graph, selection, payload);
      await saveOfficeExport(graph, selection, payload, { existing });
      await saveOfficeExport(graph, selection, payload, { copy: true });
      const [create, replace, copy] = graph.writes.slice(-3);
      assert.match(create.path, /Drawings%20%26%20Notes/);
      assert.match(create.path, /conflictBehavior=fail$/);
      assert.match(replace.path, /\/items\/original\/content$/);
      assert.equal(replace.headers['If-Match'], '"one"');
      assert.match(copy.path, /conflictBehavior=rename$/);
      for (const write of [create, replace, copy]) {
        assert.equal(write.type, contentType);
        assert.equal(write.headers['Content-Type'], contentType);
        assert.deepEqual(write.bytes, [1, 2, 3]);
      }
      await assert.rejects(saveOfficeExport(graph, selection, payload, { existing: { ...existing, eTag: null } }), /safely overwrite/);
    }
  }
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpsUrl('https://user:pass@tenant.example/file'), null);
  assert.equal(safeHttpsUrl('https://tenant.sharepoint.com/file'), 'https://tenant.sharepoint.com/file');
});

test('Home browses personal, shared, and SharePoint library items and imports a picked file', async () => {
  const graph = graphStub((path) => {
    switch (path) {
      case '/me/drive/root/children': return { value: [
        { id: 'notes', name: 'Notes.pdf', file: {} },
        { id: 'ignore', name: 'Notes.docx', file: {} },
      ] };
      case '/me': return { mail: 'test@example.com', userPrincipalName: 'test@example.com' };
      case '/sites?search=*': return { value: [{ id: 'hq', name: 'HQ' }] };
      case '/sites/hq/drives': return { value: [{ id: 'docs', name: 'Documents' }] };
      case '/drives/docs/items/root/children': return { value: [{ id: 'sheet', name: 'Schedule.xlsx', file: {} }] };
      case '/drives/shared/items/drawing': return { name: 'Drawing.vsdx', file: {}, '@microsoft.graph.downloadUrl': 'https://drive.example/drawing' };
      default:
        assert.match(path, /^\/shares\/u!.+\/driveItem$/);
        return { id: 'drawing', name: 'Drawing.vsdx', file: {}, parentReference: { driveId: 'shared' } };
    }
  }, (path, body) => {
    assert.equal(path, '/search/query');
    assert.equal(body.requests[0].query.queryString, 'SharedWithUsersOWSUser:"test@example.com"');
    return { value: [{ hitsContainers: [{ hits: [
      { resource: { id: 'wrapper', name: 'Drawing.vsdx', file: {}, remoteItem: { id: 'drawing', parentReference: { driveId: 'shared' } } } },
    ] }] }] };
  });
  assert.deepEqual((await browseOfficeDrive(graph, { kind: 'my' })).map(({ name }) => name), ['Notes.pdf']);
  const [site] = await browseOfficeDrive(graph, { kind: 'sites' });
  const [library] = await browseOfficeDrive(graph, site);
  assert.equal((await browseOfficeDrive(graph, library))[0].name, 'Schedule.xlsx');
  const [shared] = await browseOfficeDrive(graph, { kind: 'shared' });
  assert.deepEqual(await resolveOfficeDriveLink(graph, 'https://1drv.ms/d/example'), shared);
  const file = await openOfficeDriveFile(graph, shared, async (url, options) => {
    assert.equal(url, 'https://drive.example/drawing');
    assert.equal(options.credentials, 'omit');
    return new Response(visioFixture());
  });
  assert.equal(file.name, 'Drawing.pdf');
  assert.equal((await PDFDocument.load(await file.arrayBuffer())).getPageCount(), 2);

  const dashboard = await readFile(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /onImportOffice=\{canImportOffice \? chooseOfficeImport/);
  assert.match(dashboard, /openOfficeDriveFile\(graphClient, item\)[\s\S]+uploadBrowserPdf\(file, \{[\s\S]+projectId:/);
  const dialog = await readFile(new URL('../src/components/ExportPdfDialog.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /<SaveToDriveWindow/);
  const saveWindow = await readFile(new URL('../src/components/SaveToDriveWindow.jsx', import.meta.url), 'utf8');
  assert.match(saveWindow, /label: 'PowerPoint', ending: '\.pptx'/);
});
