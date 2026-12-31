import type { XmlNode } from "./svg-xml.ts";

/** The colours, fills and lines a Visio theme gives a shape that says "Themed" instead of a colour of its own. */
export type VisioTheme = {
  /** The numbers a page can pick this theme by. */
  ids: ReadonlySet<number>;
  fill(style: number, matrix: number, look: ThemeLook): { front: string; back: string } | null;
  line(style: number, matrix: number, look: ThemeLook): { color: string | null; weight?: number; pattern?: number };
  text(style: number, matrix: number, look: ThemeLook): string;
};
/** Which of a theme's four variants a shape takes its colours and its styles from; a connector has its own lines and words. */
export type ThemeLook = { colors: number; styles: number; connector: boolean };

const kids = (node: XmlNode | undefined, name: string) => (node?.children ?? []).filter((entry) => entry.name === name);
const kid = (node: XmlNode | undefined, name: string) => node?.children.find((entry) => entry.name === name);
function deep(node: XmlNode | undefined, name: string): XmlNode | undefined {
  if (!node || node.name === name) return node;
  for (const entry of node.children) {
    const found = deep(entry, name);
    if (found) return found;
  }
  return undefined;
}
/** Every number the theme goes by; 0 means no theme, so it is never one. */
const numbersOf = (node: XmlNode): number[] => [Number(node.attrs.schemeEnum ?? 0), ...node.children.flatMap(numbersOf)].filter((id) => id > 0);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
type Rgb = [number, number, number];
const parse = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as Rgb;
const write = (rgb: Rgb) => `#${rgb.map((value) => Math.round(clamp(value) * 255).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, share: number) => { const to = parse(b); return write(parse(a).map((value, i) => value * share + to[i]! * (1 - share)) as Rgb); };
/** Halfway between two colours: what a fill that runs from one to the other is painted in. */
export const between = (a: string, b: string) => mix(a, b, 0.5);
/** A see-through colour as it looks on white paper. */
export const onWhite = (color: string, share = 1) => (share >= 1 ? color : mix(color, "#ffffff", share));

const brightness = (hex: string) => { const [r, g, b] = parse(hex).map(light); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
/** A theme's colour for words, or black or white where it would not show on what is behind them. */
export function readable(words: string, behind: string): string {
  const [low, high] = [brightness(words), brightness(behind)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05) >= 1.6 ? words : brightness(behind) > 0.18 ? "#000000" : "#ffffff";
}

function toHsl([r, g, b]: Rgb): Rgb {
  const high = Math.max(r, g, b), low = Math.min(r, g, b), l = (high + low) / 2, d = high - low;
  if (!d) return [0, 0, l];
  const h = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl([h, s, l]: Rgb): Rgb {
  const at = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [at(0), at(8), at(4)];
}
const light = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const dark = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** The changes Office makes to a theme's colour (lighter, darker, more grey), in the order they are written. */
function changed(hex: string, changes: readonly XmlNode[]): string {
  let rgb = parse(hex);
  for (const { name, attrs } of changes) {
    const share = Number(attrs.val) / 100_000;
    if (!Number.isFinite(share)) continue;
    if (name === "tint") rgb = rgb.map((value) => dark(light(value) * share + 1 - share)) as Rgb;
    else if (name === "shade") rgb = rgb.map((value) => dark(light(value) * share)) as Rgb;
    else {
      const [h, s, l] = toHsl(rgb);
      if (name === "lumMod") rgb = fromHsl([h, s, clamp(l * share)]);
      else if (name === "lumOff") rgb = fromHsl([h, s, clamp(l + share)]);
      else if (name === "satMod") rgb = fromHsl([h, clamp(s * share), l]);
      else if (name === "satOff") rgb = fromHsl([h, clamp(s + share), l]);
    }
    rgb = rgb.map(clamp) as Rgb;
  }
  return write(rgb);
}

const SCHEME = ["dk1", "lt1", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];
const ALIAS: Readonly<Record<string, string>> = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };

export function readVisioTheme(root: XmlNode): VisioTheme {
  const scheme = deep(root, "clrScheme"), format = deep(root, "fmtScheme");
  /** A colour node's colour. `own` is what a style's "phClr" stands for: the colour the shape itself picked. */
  const colorOf = (holder: XmlNode | undefined, own = "#000000"): string | undefined => {
    for (const node of holder?.children ?? []) {
      if (node.name === "srgbClr" && /^[0-9a-f]{6}$/i.test(node.attrs.val ?? "")) return changed(`#${node.attrs.val!.toLowerCase()}`, node.children);
      if (node.name === "sysClr") return changed(/^[0-9a-f]{6}$/i.test(node.attrs.lastClr ?? "") ? `#${node.attrs.lastClr!.toLowerCase()}` : node.attrs.val === "window" ? "#ffffff" : "#000000", node.children);
      if (node.name === "schemeClr") {
        const name = node.attrs.val ?? "";
        const found = name === "phClr" ? own : colors.get(ALIAS[name] ?? name);
        return found && changed(found, node.children);
      }
    }
    return undefined;
  };
  const colors = new Map<string, string>();
  for (const entry of scheme?.children ?? []) {
    const found = entry.name === "extLst" ? undefined : colorOf(entry);
    if (found) colors.set(entry.name, found);
  }
  const page = colorOf(deep(scheme, "bkgnd")) ?? colors.get("lt1") ?? "#ffffff";
  const variants = kids(deep(root, "variationClrSchemeLst"), "variationClrScheme");
  const styles = kids(deep(root, "variationStyleSchemeLst"), "variationStyleScheme").map((entry) => kids(entry, "varStyle"));
  const variantOf = <T>(list: readonly T[], at: number) => list[at] ?? list[0];
  /** Visio's numbers for a theme's colours: 0 to 7 the scheme's own, 8 the page's, 100 to 106 the variant's. */
  const picked = (style: number, look: ThemeLook): string => {
    const varied = style >= 100 && style <= 106 && colorOf(kid(variantOf(variants, look.colors), `varColor${style - 99}`));
    return varied || (style === 8 || style === 200 ? page : colors.get(SCHEME[style] ?? "accent1") ?? "#000000");
  };
  /** A style's place in the theme's lists: 1 to 6 as they stand, 100 to 103 through the variant's own list. */
  const place = (matrix: number, look: ThemeLook, name: "fillIdx" | "lineIdx" | "fontIdx"): number =>
    matrix < 100 ? matrix : Number(variantOf(styles, look.styles)?.[matrix % 100]?.attrs[name] ?? 1);
  const fills = kid(format, "fillStyleLst")?.children ?? [];
  const connectors = deep(root, "fmtConnectorScheme"), extra = deep(root, "lineStyles");
  const linesOf = (look: ThemeLook) => {
    const own = look.connector ? kids(kid(connectors, "lnStyleLst"), "ln") : [];
    return own.length ? own : kids(kid(format, "lnStyleLst"), "ln");
  };
  return {
    ids: new Set(numbersOf(root)),
    fill(style, matrix, look) {
      const plain = picked(style, look), node = fills[place(matrix, look, "fillIdx") - 1];
      if (node?.name === "noFill") return null;
      const stops = kids(kid(node, "gsLst"), "gs");
      if (node?.name === "gradFill" && stops.length) {
        const middle = between(colorOf(stops[0], plain) ?? plain, colorOf(stops.at(-1), plain) ?? plain);
        return { front: middle, back: middle };
      }
      const pattern = node?.name === "pattFill";
      const front = colorOf(pattern ? kid(node, "fgClr") : node, plain) ?? plain;
      return pattern ? { front: between(front, colorOf(kid(node, "bgClr"), plain) ?? front), back: front } : { front, back: front };
    },
    line(style, matrix, look) {
      const at = place(matrix, look, "lineIdx") - 1, node = linesOf(look)[at];
      const plain = picked(style, look), width = Number(node?.attrs.w);
      const pattern = Number(deep(kids(kid(extra, look.connector ? "fmtConnectorSchemeLineStyles" : "fmtSchemeLineStyles"), "lineStyle")[at], "lineEx")?.attrs.pattern);
      return {
        color: kid(node, "noFill") ? null : colorOf(kid(node, "solidFill"), plain) ?? plain,
        ...(width > 0 && width < 1e7 ? { weight: width / 914_400 } : {}), ...(pattern > 0 ? { pattern } : {}),
      };
    },
    text(style, matrix, look) {
      const plain = picked(style, look);
      const props = kids(deep(root, look.connector ? "connectorFontStyles" : "fontStyles"), "fontProps");
      return colorOf(deep(props[place(matrix, look, "fontIdx") - 1], "color"), plain) ?? (props.length ? plain : colors.get("dk1") ?? "#000000");
    },
  };
}
