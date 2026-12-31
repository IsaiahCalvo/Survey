// Visio drawings made in odd ways, each checked beside another reader first (KAL-1016).
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import assert from "node:assert/strict";
import test from "node:test";
import { visioGeometry } from "../src/utils/visio/visio-geometry.ts";
import { visioPagePdf } from "../src/utils/visio/visio-page-import.ts";
import { WORD_AT, child, readVisioXml } from "../src/utils/visio/visio-read.ts";
import { readVisioTheme } from "../src/utils/visio/visio-theme.ts";

const near = (got, want, places = 2) => assert.ok(Math.abs(got - want) < 0.5 / 10 ** places, `${got} is not ${want}`);
const holds = (got, want) => assert.deepEqual(Object.fromEntries(Object.keys(want).map((key) => [key, got[key]])), want);

const xml = (text) => readVisioXml(new TextEncoder().encode(text));
const cells = (values) => Object.entries(values).map(([name, value]) => `<Cell N="${name}" V="${value}"/>`).join("");
const row = (kind, values) => `<Row T="${kind}">${cells(values)}</Row>`;
const BOX = `<Section N="Geometry" IX="0">${[[0, 0], [2, 0], [2, 1], [0, 1], [0, 0]].map(([X, Y], i) => row(i ? "LineTo" : "MoveTo", { X, Y })).join("")}</Section>`;
const LINE = `<Section N="Geometry" IX="0">${cells({ NoFill: 1 })}${row("MoveTo", { X: 0, Y: 0 })}${row("LineTo", { X: 2, Y: 0 })}</Section>`;
const shape = (values, body = BOX, attrs = "") => `<Shape ${attrs}>${cells({ Width: 2, Height: 1, PinX: 1, PinY: 0.5, ...values })}${body}</Shape>`;
const part = (shapes, more = {}) => ({
  id: "1", name: "Page 1", image: () => undefined, contents: xml(`<PageContents><Shapes>${shapes}</Shapes></PageContents>`),
  settings: xml(`<PageSheet>${cells({ PageWidth: 12, PageHeight: 8 })}</PageSheet>`), ...more,
});
const look = (shapes, more) => visioGeometry(part(shapes, more));
async function operators(page) {
  const pdf = await PDFDocument.load((await visioPagePdf(page)).bytes);
  return (pdf.getPage(0).node.Contents()).asArray().map((ref) => new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(ref)).decode())).join("\n");
}

const accents = ["5B9BD5", "ED7D31", "A5A5A5", "FFC000", "4472C4", "70AD47"];
const plain = `<solidFill><schemeClr val="phClr"/></solidFill>`;
const theme = readVisioTheme(xml(`<theme><themeElements><clrScheme>
  <dk1><sysClr val="windowText" lastClr="000000"/></dk1><lt1><srgbClr val="FFFFFF"/></lt1>${accents.map((value, i) => `<accent${i + 1}><srgbClr val="${value}"/></accent${i + 1}>`).join("")}
  <extLst><ext><schemeID schemeEnum="60"/></ext><ext><variationClrSchemeLst>
  <variationClrScheme><varColor1><srgbClr val="5B9BD5"/></varColor1></variationClrScheme><variationClrScheme><varColor1><srgbClr val="70AD47"/></varColor1></variationClrScheme>
  </variationClrSchemeLst></ext></extLst></clrScheme>
  <fmtScheme><fillStyleLst>${plain}<solidFill><schemeClr val="phClr"><tint val="40000"/></schemeClr></solidFill></fillStyleLst>
  <lnStyleLst><ln w="6350"><solidFill><schemeClr val="phClr"><shade val="50000"/></schemeClr></solidFill></ln><ln w="25400">${plain}</ln></lnStyleLst></fmtScheme></themeElements>
  <extLst><ext><variationStyleSchemeLst><variationStyleScheme><varStyle fillIdx="1" lineIdx="1" fontIdx="1"/><varStyle fillIdx="2" lineIdx="2" fontIdx="1"/></variationStyleScheme></variationStyleSchemeLst></ext>
  <ext><fontStylesGroup><fontStyles><fontProps><color><schemeClr val="lt1"/></color></fontProps></fontStyles></fontStylesGroup></ext></extLst></theme>`));
const THEMED = { FillForegnd: "Themed", LineColor: "Themed", LineWeight: "Themed" };
const words = `<Section N="Character"><Row IX="0">${cells({ Color: "Themed" })}</Row></Section><Text>Door</Text>`;

test("colors a shape from the drawing's theme, its variant and its style", () => {
  const of = (values) => {
    const { ink, labels } = look(shape({ ...THEMED, ...values }, BOX + words), { theme });
    return [ink[0] .fill, ink[0] .stroke, labels[0] .color];
  };
  assert.deepEqual(of({}), ["#5b9bd5", "#41719c", "#ffffff"]);
  assert.equal(of({ QuickStyleFillColor: 3 })[0], "#ed7d31");
  assert.equal(of({ VariationColorIndex: 1 })[0], "#70ad47");
  // The second style is a pale fill with a line in the full color.
  const second = of({ QuickStyleFillMatrix: 101, QuickStyleLineMatrix: 101 });
  assert.equal(second[1], "#5b9bd5");
  assert.ok(parseInt(second[0] .slice(1, 3), 16) > 0xb0);
  // White words on a white box would not show.
  assert.deepEqual(of({ QuickStyleFillColor: 1 }), ["#ffffff", "#41719c", "#000000"]);
  near(look(shape(THEMED), { theme }).ink[0] .weight, 6350 / 914_400);
  assert.deepEqual([...theme.ids], [60]);
});

test("leaves a page with no theme black and white, and a color of the shape's own alone", () => {
  holds(look(shape(THEMED)).ink[0], { fill: "#ffffff", stroke: "#000000" });
  assert.equal(look(shape({ ...THEMED, FillForegnd: "#123456" }), { theme }).ink[0] .fill, "#123456");
});

test("reads colors by number, the drawing's own too", () => {
  const fill = (value, colors) => look(shape({ FillForegnd: value }), { colors }).ink[0] .fill;
  assert.deepEqual([2, 4, 14, 23].map((value) => fill(value)), ["#ff0000", "#0000ff", "#c0c0c0", "#1a1a1a"]);
  assert.equal(fill(24, new Map([[24, "#808081"]])), "#808081");
  assert.equal(fill(99), "#ffffff");
});

test("draws freehand curves, and curves kept as a formula", () => {
  const spline = look(shape({}, `<Section N="Geometry" IX="0">${cells({ NoFill: 1 })}${row("MoveTo", { X: 0, Y: 0 })}${row("SplineStart", { X: 1, Y: 3, A: 0, B: 0, C: 1, D: 3 })}${row("SplineKnot", { X: 2, Y: 3, A: 0 })}${row("SplineKnot", { X: 3, Y: 0, A: 0 })}</Section>`)).ink[0] .points;
  assert.deepEqual(spline.at(-1), { x: 3, y: 0 });
  // Four points that pull: at its middle the curve is three quarters of the way up.
  near(Math.max(...spline.map((point) => point.y)), 2.25, 1);
  const kept = (kind, cell) => look(shape({}, `<Section N="Geometry" IX="0">${cells({ NoFill: 1 })}${row("MoveTo", { X: 0, Y: 0 })}<Row T="${kind}">${cells({ X: 2, Y: 0, B: 1, C: 0, D: 1 })}${cell}</Row></Section>`)).ink[0] .points;
  assert.ok(kept("NURBSTo", `<Cell N="A" V="0"/><Cell N="E" V="0" F="NURBS(1, 3, 0, 0, 0.25,1,0,1, 0.75,1,0,1)"/>`).length > 10);
  assert.deepEqual(kept("PolylineTo", `<Cell N="A" V="0" F="POLYLINE(0, 0, 0.5,1)"/>`), [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }]);
});

test("keeps words the right way up on a flipped shape, alone or in a group", () => {
  const said = "<Text>Door</Text>", angle = (shapes) => look(shapes).labels[0] .angle;
  near(Math.cos(angle(shape({ FlipX: 1 }, BOX + said))), 1);
  const group = (own, inner) => shape({ ...own }, `<Shapes>${shape({ ...inner }, BOX + said)}</Shapes>`, 'Type="Group"');
  near(Math.cos(angle(group({ FlipX: 1 }, {}))), 1);
  near(Math.cos(angle(group({ FlipX: 1 }, { FlipX: 1 }))), 1);
});

test("gives words the look most of them have, with capitals, bullets and a line under", () => {
  const looks = `<Section N="Character"><Row IX="0">${cells({ Size: 0.1, Color: "#ff0000" })}</Row><Row IX="1">${cells({ Size: 0.25, Color: "#0000ff", Style: 5, Case: 1 })}</Row></Section>`;
  assert.equal(child(xml(`<Text>ab<cp IX="1"/>cd</Text>`), "cp") .attrs[WORD_AT], "2");
  holds(look(shape({}, `${BOX}${looks}<Text><cp IX="0"/>a <cp IX="1"/>door here</Text>`)).labels[0], {
    text: "A DOOR HERE", size: 0.25, color: "#0000ff", bold: true, italic: false, underline: true,
  });
  const points = `<Section N="Paragraph"><Row IX="0">${cells({ Bullet: 1 })}</Row><Row IX="1">${cells({ Bullet: 0 })}</Row></Section>`;
  assert.equal(look(shape({}, `${BOX}${points}<Text><pp IX="0"/>one\ntwo\n<pp IX="1"/>three</Text>`)).labels[0] .text, "\u2022 one\n\u2022 two\nthree");
});

test("cuts a connector's line behind its words", async () => {
  const cut = part(shape({ TextBkgnd: 2 }, `${LINE}<Text>Cat 6</Text>`));
  assert.equal(visioGeometry(cut).labels[0] .behind, "#ffffff");
  assert.match(await operators(cut), /1 1 1 rg[\s\S]*\sh\s+f\s/);
  assert.equal(visioGeometry(part(shape({ TextBkgnd: 0 }, `${LINE}<Text>Cat 6</Text>`))).labels[0] .behind, undefined);
});

test("keeps a cropped picture cropped", () => {
  const picture = (values) => look(shape({ ...values }, `<ForeignData ForeignType="Bitmap"><Rel r:id="a"/></ForeignData>`), { image: () => new Uint8Array([1]) }).pictures[0] ;
  assert.deepEqual(picture({ ImgWidth: 4, ImgHeight: 1, ImgOffsetX: -1, ImgOffsetY: 0 }).inside, { x: -1, y: 0, width: 4, height: 1 });
  assert.equal(picture({ ImgWidth: 2, ImgHeight: 1 }).inside, undefined);
});

test("paints a many-color fill halfway, and hides a group's own words when it is set to", () => {
  const stops = `<Section N="FillGradient">${["#ff0000", "#0000ff"].map((value, IX) => `<Row IX="${IX}">${cells({ GradientStopColor: value })}</Row>`).join("")}</Section>`;
  assert.equal(look(shape({ FillGradientEnabled: 1 }, BOX + stops)).ink[0] .fill, "#800080");
  const group = (mode) => look(shape({ DisplayMode: mode }, `${BOX}<Text>Group</Text><Shapes>${shape({})}</Shapes>`, 'Type="Group"'));
  assert.deepEqual([group(0), group(1)].map(({ ink, labels }) => [ink.length, labels.length]), [[1, 0], [2, 1]]);
});

test("opens a part written in two-byte letters", () => {
  const text = `<Text>Door \u6771</Text>`;
  const wide = new Uint8Array([0xff, 0xfe, ...[...text].flatMap((letter) => [letter.charCodeAt(0) & 255, letter.charCodeAt(0) >> 8])]);
  assert.equal(readVisioXml(wide).text, "Door \u6771");
});
