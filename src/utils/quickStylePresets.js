/**
 * quickStylePresets.js — the one list of quick styles that opens the
 * tool-properties row, on the desktop top bar AND on the phone strip, plus the
 * one place that decides how a CHOSEN colour is marked.
 *
 * INTENDED UX (owner, pass 7, 2026-09-21, boards 1-12 and 17-19): a
 * single-colour tool (pen, highlighter, line, arrow) shows three quick colour
 * discs — red, blue, black — and one rainbow "custom" disc that opens the
 * shared picker. A multi-colour tool (rectangle, ellipse, polygon, polyline,
 * callout, text box, counter) shows NO preset discs: it shows one combined
 * swatch instead, and that swatch opens the picker on its Border tab.
 *
 * WHY GREEN LEFT (owner, 2026-09-21): the approved boards carry exactly three
 * presets plus the custom disc. Four presets plus a custom disc is five 22px
 * buttons, which no longer fits the 375px phone strip beside the width and
 * line-style pills, and the owner picked which three survive: red, blue, black.
 * Green is still one press away in the picker's own presets row.
 *
 * WHY THE CONSTANTS LIVE HERE AND NOT IN EITHER CHROME FILE: the desktop bar
 * and the phone strip are two different files with two different layouts, and
 * a quick colour that differs between them is a bug the user reads as "my red
 * moved". One module, imported by both, so the two can never drift apart.
 * tests/quickStyleRow.test.mjs pins that both platforms import from here.
 *
 * REFERENCE BEHAVIOUR MATCHED: HeroUI's ColorSwatchPicker for the chosen-state
 * mark (a ring in the swatch's OWN colour with a gap, and a check in the
 * middle), which is what the owner approved on boards 1-12 and 17-19.
 */

/**
 * The three quick colours. These are not new colours: they are cells of the
 * shared CompactColorPicker's own presets row (PRESET_COLORS in
 * src/components/CompactColorPicker.jsx), spelled with the same hex, so
 * pressing a disc and picking that cell out of the picker land on exactly the
 * same value and the picker opens showing the disc's colour as the chosen one.
 * Red is also the app's own default stroke and fill.
 */
export const QUICK_COLOURS = Object.freeze(['#FF0000', '#0000FF', '#000000']);

/** Plain names for the discs' accessible labels and tooltips. */
export const QUICK_COLOUR_NAMES = Object.freeze({
  '#FF0000': 'Red',
  '#0000FF': 'Blue',
  '#000000': 'Black',
});

/**
 * The three default line widths, kept for the width chips' own component.
 *
 * NOTE (owner, pass 7): width is a DROPDOWN only in the approved bars — the
 * chips are not rendered there any more. The list stays because it is also the
 * list a typed width is checked against.
 */
export const QUICK_WIDTHS = Object.freeze([1, 2, 4]);

/*
 * THE CHOSEN-STATE MARK. Owner ruling 2026-09-21, verbatim: "Chosen quick
 * colour = HeroUI ColorSwatchPicker look: a ring in the disc's OWN colour, a
 * gap, and a white check in the middle. NEVER a gold ring. NEVER a gold fill
 * or wash."
 *
 * So the ring is the colour itself, drawn outside a gap in the panel's own
 * background. The three numbers below are the only judgement in it, and each is
 * a readability floor rather than a style choice.
 */

/** The check's ink on a light swatch (boards 17/19). White is used on dark. */
export const CHECK_INK_ON_LIGHT = '#0b0d12';

/**
 * The panel a swatch sits on: --surface-1 (#171a21), which is the boards'
 * --ui-toolbar. A ring has to clear this, not clear the page behind it.
 */
const PANEL_LUMINANCE = 0.0107;

/** How far off the panel a ring must be before it counts as visible. */
const RING_MIN_CONTRAST = 1.6;

/** Above this relative luminance a swatch is "light" and takes a dark check. */
const LIGHT_SWATCH_LUMINANCE = 0.45;

const srgbToLinear = (channel) => (channel <= 0.04045
  ? channel / 12.92
  : ((channel + 0.055) / 1.055) ** 2.4);

/**
 * Colour comparison for "is this disc the current colour". Colours reach the
 * chrome as #rgb, #rrggbb, #rrggbbaa or a named colour depending on where they
 * were last written, so compare the six hex digits and nothing else — the
 * alpha belongs to the opacity control, not to the disc.
 */
export const normaliseQuickColour = (value) => {
  const raw = String(value ?? '').trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(raw);
  if (short) return `#${short[1].split('').map((c) => c + c).join('')}`;
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(raw);
  if (long) return `#${long[1]}`;
  return raw;
};

/** WCAG relative luminance of a #rgb / #rrggbb colour, or null if not hex. */
export const relativeLuminance = (value) => {
  const hex = normaliseQuickColour(value);
  const match = /^#([0-9a-f]{6})$/.exec(hex);
  if (!match) return null;
  const n = parseInt(match[1], 16);
  const r = srgbToLinear(((n >> 16) & 255) / 255);
  const g = srgbToLinear(((n >> 8) & 255) / 255);
  const b = srgbToLinear((n & 255) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastWithPanel = (luminance) => {
  const lighter = Math.max(luminance, PANEL_LUMINANCE);
  const darker = Math.min(luminance, PANEL_LUMINANCE);
  return (lighter + 0.05) / (darker + 0.05);
};

/**
 * The ring colour for a chosen swatch: its OWN colour, unless that ring would
 * be invisible against the panel, in which case the light fallback the boards
 * use (17 and 19: #d7dce5 round black, in src/styles/swatches.css). Never gold.
 */
export const swatchRingColour = (value) => {
  const luminance = relativeLuminance(value);
  if (luminance === null) return `var(--swatch-ring-for-dark, var(--border-strong))`;
  // The dark panel hides a dark ring, the light one a white one, so each theme
  // lifts only the colours it would lose (src/styles/swatches.css). KAL-1065.
  if (contrastWithPanel(luminance) < RING_MIN_CONTRAST) return `var(--swatch-ring-for-dark, ${value})`;
  return isNearWhite(value) ? `var(--swatch-ring-for-white, ${value})` : value;
};

/** White, or so close to it that a white panel swallows it. Yellow is not. */
const isNearWhite = (value) => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(normaliseQuickColour(value));
  return Boolean(match) && match.slice(1).every((part) => parseInt(part, 16) >= 0xe0);
};

/** The class that gives a near white swatch an edge in light mode, or ''. */
export const whiteSwatchEdge = (value) => (isNearWhite(value) ? ' has-light-edge' : '');

/** The check's ink on a swatch: dark on a light colour, white on a dark one. */
export const swatchCheckInk = (value) => {
  const luminance = relativeLuminance(value);
  if (luminance === null) return '#ffffff';
  return luminance > LIGHT_SWATCH_LUMINANCE ? CHECK_INK_ON_LIGHT : '#ffffff';
};

/**
 * True when a dark swatch needs the faint hairline the boards draw round pure
 * black, so the disc has an edge instead of dissolving into the panel.
 */
export const needsSwatchHairline = (value) => {
  const luminance = relativeLuminance(value);
  return luminance !== null && contrastWithPanel(luminance) < RING_MIN_CONTRAST;
};

/** The quick colour `value` is, or null when it is a colour the discs do not hold. */
export const matchedQuickColour = (value, colours = QUICK_COLOURS) => {
  const wanted = normaliseQuickColour(value);
  return colours.find((colour) => normaliseQuickColour(colour) === wanted) || null;
};

/**
 * True when the current colour is not one of the three presets — which is when
 * the custom disc, and only the custom disc, wears the chosen mark.
 */
export const isCustomQuickColour = (value, colours = QUICK_COLOURS) => matchedQuickColour(value, colours) === null;

/*
 * Per-tool quick colours (Nightly 'tool-quick-colours', Drawboard PDF Pro trial
 * audit 2026-11-10): the highlighter draws yellow, so its own discs are
 * highlighter colours (yellow first, its default), not red / blue / black.
 * Every other tool keeps the shared three.
 */
// Nightly 'properties-panel': Drawboard's Fill row leads with white, then
// the usual presets (a "none" swatch sits before them in the panel).
export const FILL_QUICK_COLOURS = Object.freeze(['#FFFFFF', ...QUICK_COLOURS]);
export const FILL_QUICK_COLOUR_NAMES = Object.freeze({ '#FFFFFF': 'White', ...QUICK_COLOUR_NAMES });

export const HIGHLIGHTER_QUICK_COLOURS = Object.freeze(['#FFFF00', '#22C55E', '#F472B6']);
export const HIGHLIGHTER_QUICK_COLOUR_NAMES = Object.freeze({
  '#FFFF00': 'Yellow',
  '#22C55E': 'Green',
  '#F472B6': 'Pink',
});

/*
 * Tape (its own beta 'tape-tool'): Drawboard's three tape discs, lilac (its
 * default), mint and grey, measured live 2026-11-10.
 */
export const TAPE_QUICK_COLOURS = Object.freeze(['#DDC3FF', '#9FEEB8', '#878E97']);
export const TAPE_QUICK_COLOUR_NAMES = Object.freeze({
  '#DDC3FF': 'Lilac',
  '#9FEEB8': 'Mint',
  '#878E97': 'Gray',
});

/** The discs for `tool` ({ colours, names }); `enabled` is the flag. */
export function quickColoursForTool(tool, enabled = false) {
  if (tool === 'tape') return { colours: TAPE_QUICK_COLOURS, names: TAPE_QUICK_COLOUR_NAMES };
  if (enabled && tool === 'highlighter') {
    return { colours: HIGHLIGHTER_QUICK_COLOURS, names: HIGHLIGHTER_QUICK_COLOUR_NAMES };
  }
  return { colours: QUICK_COLOURS, names: QUICK_COLOUR_NAMES };
}

/**
 * Width comparison. Widths keep one decimal (the Cloud style's 2.5 default),
 * so a committed "2.0" and the preset 2 are the same width.
 */
export const isQuickWidth = (value, width) => {
  const current = Number(value);
  return Number.isFinite(current) && Math.abs(current - width) < 0.001;
};

/** A colour in plain words ("dark green"), for a screen reader and for hints. */
const NAMED_COLOURS = {
  '#ff0000': 'red', '#0000ff': 'blue', '#000000': 'black', '#ffffff': 'white',
  '#ffff00': 'yellow', '#00ff00': 'green', '#008000': 'green', '#ef4444': 'red',
  '#c42747': 'crimson', '#1e293b': 'dark slate', '#ffa500': 'orange', '#800080': 'purple',
};
// The hue at which each name ends, in degrees round the wheel.
const HUES = [[14, 'red'], [42, 'orange'], [68, 'yellow'], [160, 'green'], [190, 'teal'], [252, 'blue'], [290, 'purple'], [344, 'pink'], [361, 'red']];

export function colourWords(hex) {
  const key = String(hex || '').trim().toLowerCase();
  if (NAMED_COLOURS[key]) return NAMED_COLOURS[key];
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/.exec(key.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3'));
  if (!match) return key;
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const spread = max - min;
  if (light < 0.06) return 'black';
  if (light > 0.97) return 'white';
  const tone = light < 0.36 ? 'dark ' : light > 0.68 ? 'light ' : '';
  if (spread < 0.08) return `${tone}gray`;
  const turn = max === r ? ((g - b) / spread) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const hue = (turn * 60 + 360) % 360;
  // A dark orange is what people call brown.
  if (hue >= 14 && hue < 42 && light < 0.36) return 'brown';
  return tone + HUES.find(([end]) => hue < end)[1];
}

/** The words with the code behind them, so two near colours never share a name: "Dark green, #1a6b2f". */
export function colourLabel(hex) {
  const words = colourWords(hex);
  return words.startsWith('#') || !String(hex || '').startsWith('#') ? String(hex || '') : `${words[0].toUpperCase()}${words.slice(1)}, ${hex}`;
}
