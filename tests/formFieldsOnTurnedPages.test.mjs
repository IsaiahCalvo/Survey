// KAL-994: a page the file itself turns (/Rotate) must turn its form fields too.
// pdf.js places every field as a percentage of the UNTURNED page and leaves the
// turning to rules in its own stylesheet, which the form layer never imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../src/components/PdfjsFormLayer.jsx');
const pdfjsCss = read('../node_modules/pdfjs-dist/web/pdf_viewer.css');

for (const turn of ['90', '180', '270']) {
  test(`a page or field turned ${turn} takes pdf.js's own transform`, () => {
    const own = pdfjsCss.match(new RegExp(`^\\[data-main-rotation="${turn}"\\] \\{\\s*transform: ([^;]+);`, 'm'))?.[1];
    assert.ok(own, 'pdf.js no longer turns its layers with this rule: check the form layer again');
    assert.ok(
      source.includes(`.pdfjsFormLayer[data-main-rotation="${turn}"], .pdfjsFormLayer section[data-main-rotation="${turn}"] { transform: ${own}; }`),
      `the form layer must turn ${turn} the way pdf.js does (${own})`,
    );
  });
}

test('the turn starts from the top left corner', () => {
  assert.match(source, /\.pdfjsFormLayer, \.pdfjsFormLayer section \{ transform-origin: 0 0; \}/);
});

test('field boxes come from the unturned page, the zoom from the page as shown', () => {
  assert.match(source, /pageWidth: pageWidthPoints, pageHeight: pageHeightPoints \} = baseViewport\.rawDims/);
  assert.match(source, /installWidgetChrome\(div, pageWidthPoints, pageHeightPoints, widgetMetaById\)/);
  assert.match(source, /const shownWidthPoints = baseViewport\.width;/);
  assert.match(source, /const measuredScale = w \/ shownWidthPoints;/);
});
