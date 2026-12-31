import { safeUnzip } from "./safe-unzip.ts";
import { decodeXmlText, type XmlNode } from "./svg-xml.ts";
import { readVisioTheme, type VisioTheme } from "./visio-theme.ts";

/** Where in its shape's words a node inside them stands. */
export const WORD_AT = "word at";
type Element = { name: string; attrs: Record<string, string>; children: Element[]; text: string };
const invalid = () => new Error("Malformed Visio XML.");
export const child = (node: XmlNode, name: string) => node.children.find((entry) => entry.name === name);
export const children = (node: XmlNode, name: string) => node.children.filter((entry) => entry.name === name);

export function readVisioXml(bytes: Uint8Array): XmlNode {
  if (bytes.length > 16 * 1024 * 1024) throw new Error("A Visio XML part exceeds 16 MiB.");
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const source = new TextDecoder(wide, { fatal: true }).decode(bytes);
  const root: Element = { name: "", attrs: {}, children: [], text: "" };
  const stack = [root];
  const tokens = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/[\w:.-]+\s*>|<[\w:.-]+(?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>|[^<]+/gy;
  let offset = 0;
  let label: Element | undefined;
  while (offset < source.length) {
    const token = tokens.exec(source)?.[0];
    if (!token) throw invalid();
    offset = tokens.lastIndex;
    const current = stack.at(-1)!;
    if (token.startsWith("<!--") || token.startsWith("<?")) continue;
    if (token.startsWith("</")) {
      if (stack.length === 1 || current.name !== token.slice(2, -1).trim()) throw invalid();
      if (current === label) label = undefined;
      stack.pop();
    } else if (token.startsWith("<") && !token.startsWith("<!")) {
      const name = token.match(/^<([\w:.-]+)/)![1]!;
      const attrs: Record<string, string> = Object.create(null);
      for (const match of token.matchAll(/\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const key = match[1]!;
        if (Object.hasOwn(attrs, key)) throw invalid();
        attrs[key] = decodeXmlText(match[2] ?? match[3] ?? "");
      }
      const node = { name, attrs, children: [], text: "" };
      // Where in a shape's words a new look (cp) or paragraph (pp) starts: the words themselves are kept as one piece.
      if (label) attrs[WORD_AT] = String(label.text.length);
      current.children.push(node);
      if (!token.endsWith("/>")) {
        stack.push(node);
        if (!label && name.split(":").at(-1) === "Text") label = node;
      }
      if (stack.length > 64) throw new Error("Visio XML exceeds 64 levels.");
    } else {
      (label ?? current).text += token.startsWith("<![CDATA[") ? token.slice(9, -3) : decodeXmlText(token);
    }
  }
  if (stack.length !== 1 || root.children.length !== 1 || root.text.trim()) throw invalid();
  const local = (node: Element): XmlNode => ({
    ...node, name: node.name.split(":").at(-1)!, children: node.children.map(local),
  });
  return local(root.children[0]!);
}

export type VisioPart = {
  id: string;
  name: string;
  contents: XmlNode;
  settings?: XmlNode;
  /** The drawing's style sheets by id: what a shape takes its line, fill and text from when it says nothing itself. */
  styles?: ReadonlyMap<string, XmlNode>;
  /** The drawing's own colours by number, over the 24 every drawing has. */
  colors?: ReadonlyMap<number, string>;
  /** The theme the page is set in, if it is in one. */
  theme?: VisioTheme;
  /** The background page this page is drawn over (a Visio title block). */
  back?: VisioPart;
  image: (id: string) => Uint8Array | undefined;
};

function targetPath(owner: string, target: string): string {
  if (!target || /[\\%:?#\x00-\x1f]/.test(target)) throw new Error("Invalid Visio package path.");
  const path = target.startsWith("/") ? [] : owner.split("/").slice(0, -1);
  for (const segment of target.replace(/^\//, "").split("/")) {
    if (segment === "..") {
      if (!path.length) throw new Error("Visio package path leaves the archive.");
      path.pop();
    } else if (segment && segment !== ".") path.push(segment);
  }
  return path.join("/");
}

const colorsOf = (root: XmlNode) => new Map(children(child(root, "Colors") ?? root, "ColorEntry").flatMap((entry) => (
  /^#[0-9a-f]{6}$/i.test(entry.attrs.RGB ?? "") ? [[Number(entry.attrs.IX), entry.attrs.RGB!.toLowerCase()] as const] : []
)));
const stylesOf = (root: XmlNode) => new Map(children(child(root, "StyleSheets") ?? root, "StyleSheet").map((sheet) => [sheet.attrs.ID ?? "", sheet]));

const noImage = () => undefined;
export function readVisio(bytes: Uint8Array, fileName: string) {
  const ext = fileName.toLowerCase().split(".").at(-1);
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (ext === "vsd" || ext === "vss" || ole.every((byte, i) => bytes[i] === byte)) {
    throw new Error("Open the legacy Visio file and save the drawing as .vsdx or the stencil as .vssx.");
  }
  if (ext === "vsx") {
    const root = readVisioXml(bytes);
    const masters = child(root, "Masters");
    if (root.name !== "VisioDocument" || !masters) throw invalid();
    return {
      masters: children(masters, "Master").map((entry): VisioPart => ({
        id: entry.attrs.ID ?? "", name: entry.attrs.Name ?? entry.attrs.NameU ?? "Master",
        contents: entry, styles: stylesOf(root), colors: colorsOf(root), image: noImage,
      })),
      pages: [] as VisioPart[],
    };
  }
  if (ext !== "vsdx" && ext !== "vssx") throw new Error("Choose a .vssx, .vsx, or .vsdx file.");
  const archive = safeUnzip(bytes);
  const files = new Map(Object.entries(archive));
  for (const name of files.keys()) {
    if (targetPath("", name) !== name.replace(/\/$/, "")) throw new Error("Invalid Visio package entry.");
  }
  const xml = (name: string, expected: string) => {
    const data = files.get(name);
    if (!data) throw new Error(`Missing Visio package part ${name}.`);
    const result = readVisioXml(data);
    if (result.name !== expected) throw invalid();
    return result;
  };
  xml("[Content_Types].xml", "Types");
  const relationships = (owner: string) => {
    const parts = owner.split("/");
    const file = parts.pop() ?? "";
    const path = [...parts, "_rels", `${file}.rels`].join("/");
    if (!files.has(path)) return [];
    return children(xml(path, "Relationships"), "Relationship")
      .filter((rel) => rel.attrs.TargetMode !== "External")
      .map((rel) => ({ id: rel.attrs.Id, type: rel.attrs.Type?.split("/").at(-1), path: targetPath(owner, rel.attrs.Target ?? "") }));
  };
  const main = relationships("").find((rel) => rel.type === "document");
  if (!main) throw new Error("Missing Visio document relationship.");
  const drawing = xml(main.path, "VisioDocument");
  const styles = stylesOf(drawing), colors = colorsOf(drawing);
  const indexes = relationships(main.path);
  // A theme only colours the drawing, so one that can't be read leaves it black and white.
  const themes = indexes.filter((rel) => rel.type === "theme").flatMap((rel) => {
    try {
      return [readVisioTheme(xml(rel.path, "theme"))];
    } catch {
      return [];
    }
  });
  /** A page names its theme by number. None, or 0, is a page with no theme. */
  const themeOf = (settings: XmlNode | undefined): VisioTheme | undefined => {
    const numberOf = (name: string) => Number(settings?.children.find((entry) => entry.name === "Cell" && entry.attrs.N === name)?.attrs.V ?? 0);
    const id = numberOf("ColorSchemeIndex") || numberOf("ThemeIndex");
    return id > 0 ? themes.find((theme) => theme.ids.has(id)) ?? themes[0] : undefined;
  };
  const readIndex = (kind: "Master" | "Page"): VisioPart[] => {
    const plural = `${kind}s`;
    const index = indexes.find((rel) => rel.type === plural.toLowerCase());
    if (!index) return [];
    const links = relationships(index.path);
    const entries = children(xml(index.path, plural), kind);
    const parts = entries.map((entry, i): VisioPart => {
      const id = child(entry, "Rel")?.attrs["r:id"];
      const link = links.find((rel) => id && rel.id === id && rel.type === kind.toLowerCase());
      if (!link) throw new Error(`Missing Visio ${kind.toLowerCase()} relationship.`);
      const images = relationships(link.path).filter((rel) => rel.type === "image");
      return {
        id: entry.attrs.ID ?? String(i + 1),
        name: entry.attrs.Name ?? entry.attrs.NameU ?? `${kind} ${i + 1}`,
        contents: xml(link.path, `${kind}Contents`),
        settings: child(entry, "PageSheet"),
        styles, colors, theme: themeOf(child(entry, "PageSheet")),
        image: (imageId) => files.get(images.find((rel) => rel.id === imageId)?.path ?? ""),
      };
    });
    entries.forEach((entry, i) => {
      const back = entry.attrs.BackPage;
      if (back) parts[i]!.back = parts.find((part) => part.id === back && part !== parts[i]);
    });
    // Background pages show under the pages that use them, not as pages of their own.
    const front = parts.filter((_, i) => entries[i]!.attrs.Background !== "1");
    return front.length ? front : parts;
  };
  return { masters: readIndex("Master"), pages: readIndex("Page") };
}
