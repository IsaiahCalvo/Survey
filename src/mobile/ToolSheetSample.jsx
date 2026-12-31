/*
 * What a tool will draw, at the top of its settings drawer (KAL-1064).
 *
 * Owner 2026-12-30: "the solid white with the annotation on top look ugly", and
 * no floor plan behind it either. So the mark sits on the drawer itself. Ink
 * too close to the drawer's own colour gets a thin line round it, as its
 * colour circle has. Every length says the same length, every area the same
 * area, and any sample with words just says "Text".
 *
 * The heads and the hatch come from the same code that draws them on the page.
 * Each change turns into the next drawing (MorphingSvg); the data-* names say
 * what turns into what (sampleMorph.js).
 */
import { useId, useMemo } from 'react';
import MorphingSvg from '../components/MorphingSvg.jsx';
import {
  LINE_ENDING_SET_DRAWBOARD,
  arrowheadShapePathD,
  buildArrowheadRenderSpec,
  lineEndingBodyInset,
} from '../utils/lineRenderHelpers.js';
import { HATCH_ANGLES, hatchLines } from '../utils/hatchLines.js';
import { getCounterRenderGeometry } from '../utils/counterGeometry.js';
import { flattenPath } from '../utils/iconMorph.js';
import { ERASER_RAIL, eraserRub } from './eraserSample.js';
import { dashCap, dashForLineStyle, growDash } from '../utils/lineStyleOptions.js';

const W = 345;
const H = 96;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const at = (value) => Math.round(value * 100) / 100;

/** The part of the drawing each sample shows, so a flat one takes less room. */
const VIEW = {
  line: '0 22 345 52',
  polyline: '0 18 345 60',
  callout: '0 14 345 68',
  shape: '0 12 345 72',
};
const VIEW_REST = '0 5 345 86';

/** Every sample of one kind measures the same (owner 2026-12-30). */
export const SAMPLE_MEASURES = Object.freeze({ length: '10 ft', area: '100 sq ft', volume: '1,000 cu ft', angle: '29.6°' });

/** A wide line in a small drawing: true up to 5pt, then slower. */
const tame = (width) => (width <= 5 ? width : 5 + (width - 5) * 0.1);

/** The dashes the page draws on a line this wide (KAL-995). */
const dashFor = (style, width) => growDash(dashForLineStyle(style), width);

const line = (color, width, style = 'solid', cap = 'round') => ({
  fill: 'none',
  stroke: color,
  strokeWidth: at(width),
  strokeLinejoin: 'round',
  strokeLinecap: dashForLineStyle(style) ? dashCap(dashFor(style, width)) : cap,
  strokeDasharray: dashFor(style, width)?.map(at).join(' '),
});

/**
 * A cloud (scalloped) outline through a closed ring of points: each side is cut
 * into bumps about `bump` long, a whole number of them, so they meet at the
 * corners. Points go clockwise on screen.
 */
export function cloudPreviewPath(points, bump = 10) {
  if (!Array.isArray(points) || points.length < 3) return '';
  const ring = [...points, points[0]];
  let d = `M${ring[0][0].toFixed(2)} ${ring[0][1].toFixed(2)}`;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.01) continue;
    const n = Math.max(1, Math.round(len / bump));
    const r = (len / n) / 2 * 1.08;
    for (let k = 1; k <= n; k += 1) {
      const x = x1 + ((x2 - x1) * k) / n;
      const y = y1 + ((y2 - y1) * k) / n;
      d += ` A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
    }
  }
  return `${d} Z`;
}

const ovalRing = (cx, cy, rx, ry, count) => Array.from({ length: count }, (_, i) => {
  const a = (i / count) * Math.PI * 2;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});

const RINGS = {
  rect: [[72, 18], [273, 18], [273, 78], [72, 78]],
  polygon: [[76, 74], [104, 20], [222, 16], [276, 50], [232, 80]],
  ellipse: ovalRing(172.5, 48, 105.5, 32, 120),
};
// The bumps stand outside the line, so a cloud starts from a smaller shape.
const CLOUD_RINGS = {
  rect: [[74, 22], [271, 22], [271, 74], [74, 74]],
  polygon: [[86, 69], [110, 27], [218, 24], [262, 50], [226, 73]],
};
/** An oval's bumps are all one size, so they are counted round it, not per side. */
const cloudRing = (shape, bump) => {
  if (shape !== 'ellipse') return CLOUD_RINGS[shape] || CLOUD_RINGS.rect;
  const fine = ovalRing(172.5, 48, 98.5, 25, 720);
  const step = fine.map((p, i) => Math.hypot(fine[(i + 1) % 720][0] - p[0], fine[(i + 1) % 720][1] - p[1]));
  const total = step.reduce((sum, len) => sum + len, 0);
  const count = Math.max(6, Math.round(total / bump));
  const ring = [];
  let run = 0;
  fine.forEach((p, i) => {
    if (ring.length < count && run >= (total * ring.length) / count - 1e-6) ring.push(p);
    run += step[i];
  });
  return ring;
};
const cloudBump = (intensity) => (3 + clamp(Number(intensity) || 2, 1, 20) * 1.05) * 1.7;
const closed = (ring) => `M${ring.map((p) => p.map(at).join(' ')).join('L')}Z`;

/** The pen's double wave (`turns` 4); `pressed` swells it in the middle, as a pen does. */
function wavePath({ width, amp, x0, x1, pressed, turns = 4 }) {
  const points = [];
  const steps = 90;
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    points.push([x0 + (x1 - x0) * u, H / 2 - Math.sin(u * Math.PI * turns) * amp * (1 - 0.25 * u), u]);
  }
  if (!pressed) return { d: `M${points.map((p) => `${at(p[0])} ${at(p[1])}`).join('L')}`, points };
  const one = [];
  const two = [];
  points.forEach((p, i) => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(steps, i + 1)];
    const turn = Math.atan2(after[1] - before[1], after[0] - before[0]);
    const share = pressed === 'even' ? 1
      : (0.5 + 0.5 * Math.sin(p[2] * Math.PI) ** 2) * Math.min(1, p[2] * 3.2 + 0.1, (1 - p[2]) * 3.2 + 0.1);
    const half = Math.max(0.35, (width * share) / 2);
    one.push(`${at(p[0] - Math.sin(turn) * half)} ${at(p[1] + Math.cos(turn) * half)}`);
    two.unshift(`${at(p[0] + Math.sin(turn) * half)} ${at(p[1] - Math.cos(turn) * half)}`);
  });
  const r = at(width / 2);
  return {
    points,
    d: pressed === 'even'
      ? `M${one.join('L')}A${r} ${r} 0 0 0 ${two[0]}L${two.join('L')}A${r} ${r} 0 0 0 ${one[0]}Z`
      : `M${one.concat(two).join('L')}Z`,
  };
}

function Head({ name, style, x, y, angle, color, width }) {
  const spec = buildArrowheadRenderSpec(style, x, y, angle, color, width, { geometry: LINE_ENDING_SET_DRAWBOARD });
  return (spec.shapes || []).map((shape, i) => {
    const paint = {
      'data-m': name,
      'data-at': `${at(x)} ${at(y)}`,
      fill: shape.fill === 'none' ? 'none' : color,
      stroke: shape.stroke === 'none' ? 'none' : color,
      strokeWidth: shape.strokeWidth,
    };
    // eslint-disable-next-line react/no-array-index-key
    return shape.type === 'circle' ? <circle key={i} cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />
      // eslint-disable-next-line react/no-array-index-key
      : <path key={i} d={arrowheadShapePathD(shape)} {...paint} strokeLinejoin="miter" strokeMiterlimit={4} />;
  });
}

/** A line through `points` with its heads, stopping where each head starts. */
function Run({ points, ends, color, width, style, curved = false }) {
  const last = points.length - 1;
  const angle = (tip, from) => (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / Math.PI;
  const pull = (tip, from, head) => {
    const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
    const t = Math.min(0.9, lineEndingBodyInset(head, width, LINE_ENDING_SET_DRAWBOARD) / len);
    return [tip[0] + (from[0] - tip[0]) * t, tip[1] + (from[1] - tip[1]) * t];
  };
  const p = points.map((point) => point);
  p[0] = pull(points[0], points[1], ends.start);
  p[last] = pull(points[last], points[last - 1], ends.end);
  let d = `M${p[0].map(at).join(' ')}`;
  for (let i = 0; i < last; i += 1) {
    const b = p[i];
    const e = p[i + 1];
    const a = p[i - 1] || b;
    const f = p[i + 2] || e;
    d += curved
      ? `C${at(b[0] + (e[0] - a[0]) / 6)} ${at(b[1] + (e[1] - a[1]) / 6)} ${at(e[0] - (f[0] - b[0]) / 6)} ${at(e[1] - (f[1] - b[1]) / 6)} ${at(e[0])} ${at(e[1])}`
      : `L${e.map(at).join(' ')}`;
  }
  const headed = ends.start !== 'none' || ends.end !== 'none';
  return (
    <>
      <path data-m="line" d={d} {...line(color, width, style, headed ? 'butt' : 'round')} />
      <Head name="h0" style={ends.start} x={points[0][0]} y={points[0][1]} angle={angle(points[0], points[1])} color={color} width={width} />
      <Head name="h1" style={ends.end} x={points[last][0]} y={points[last][1]} angle={angle(points[last], points[last - 1])} color={color} width={width} />
    </>
  );
}

const NO_ENDS = { start: 'none', end: 'none' };
const PLAIN_RUN = {
  line: [[36, 48], [309, 48]],
  polyline: [[36, 66], [112, 30], [206, 66], [309, 32]],
  length: [[40, 60], [305, 60]],
  polylength: [[36, 76], [112, 34], [206, 76], [309, 34]],
};

/** A measurement's words, in the mark's colour with the drawer's own halo. */
const Tag = ({ x, y, color, children }) => (
  <text className="mobile-tool-sheet__sample-tag" x={x} y={y} textAnchor="middle" fill={color}>{children}</text>
);

/** The hatch inside an outline: its lines, and for the morph each set's angle
    with how far each line stands from the middle of the outline. */
function hatchIn(path, pattern, border, cloud) {
  if (!HATCH_ANGLES[pattern]) return null;
  const outline = flattenPath(path)[0].pts.slice(0, -1).map(([x, y]) => ({ x, y }));
  const mid = ['x', 'y'].map((k) => (Math.min(...outline.map((p) => p[k])) + Math.max(...outline.map((p) => p[k]))) / 2);
  const sets = [];
  let d = '';
  for (const angle of HATCH_ANGLES[pattern]) {
    const turn = (angle * Math.PI) / 180;
    const lines = hatchLines(outline, [angle], { spacing: 9, border, line: 1, solid: cloud });
    d += lines.map((s) => `M${at(s.x1)} ${at(s.y1)}L${at(s.x2)} ${at(s.y2)}`).join('');
    sets.push([angle, [...new Set(lines.map((s) => Math.round(((s.y1 - mid[1]) * Math.cos(turn) - (s.x1 - mid[0]) * Math.sin(turn)) * 10) / 10))]]);
  }
  return { d, 'data-hx': JSON.stringify(sets) };
}

/** A filled outline: its fill, its hatch, then its border. */
function Outline({ ring, d, cloud = false, stroke, strokeOpacity, fill, fillOpacity, width, style, hatch }) {
  const path = d || closed(ring);
  const lines = hatchIn(path, hatch, cloud ? 0 : width, cloud);
  return (
    <>
      <path data-m="edge" d={path} fill={fill} opacity={fillOpacity} />
      {lines && <path data-m="hatch" {...lines} fill="none" stroke={stroke} strokeWidth="1" opacity={strokeOpacity} />}
      <path data-m="line" d={path} {...line(stroke, width, cloud ? 'solid' : style)} opacity={strokeOpacity} data-preview-cloud={cloud ? 'true' : undefined} />
    </>
  );
}

/** The words in their box, for the text box and the callout. */
function WordBox({ id, x, y, w, h, stroke, strokeOpacity, fill, fillOpacity, width, style, bump, text }) {
  const cloud = style === 'cloud';
  const inset = cloud ? 6 : 0;
  const box = { x: x + inset, y: y + inset, width: w - 2 * inset, height: h - 2 * inset };
  const ring = [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]];
  const size = Math.min(Number(text.size) || 16, 40);
  const pad = 8 + width / 2;
  const tx = { left: box.x + pad, center: box.x + box.width / 2, right: box.x + box.width - pad }[text.align] ?? box.x + pad;
  const ty = { top: box.y + pad + size * 0.76, middle: box.y + box.height / 2 + size * 0.35, bottom: box.y + box.height - pad - size * 0.12 }[text.vertical] ?? box.y + pad + size * 0.76;
  return (
    <>
      <clipPath id={id}><rect {...box} /></clipPath>
      <rect data-m="edge" {...box} rx="1" fill={fill} opacity={fillOpacity} />
      {cloud
        ? <path data-m="line" d={cloudPreviewPath(ring, cloudBump(bump))} {...line(stroke, width)} opacity={strokeOpacity} data-preview-cloud="true" />
        : <rect data-m="line" {...box} rx="1" {...line(stroke, width, style)} opacity={strokeOpacity} />}
      <g clipPath={`url(#${id})`}>
        <text
          x={at(tx)} y={at(ty)} fill={text.color} fillOpacity={text.opacity}
          textAnchor={{ left: 'start', center: 'middle', right: 'end' }[text.align] || 'start'}
          fontFamily={text.family} fontSize={size} fontWeight={text.bold ? 700 : 400} fontStyle={text.italic ? 'italic' : 'normal'}
          textDecoration={[text.underline && 'underline', text.strike && 'line-through'].filter(Boolean).join(' ') || 'none'}
        >
          Text
        </text>
      </g>
    </>
  );
}

/**
 * One line and one eraser, the same rub for both ways: the dashed part is what
 * goes. A plain grey line, as Drawboard's (owner 2026-12-30: never red).
 */
function EraserSample({ width, mode }) {
  const r = clamp((Number(width) || 20) / 2, 2, 40);
  const whole = mode === 'entire';
  const { ring, rest, cut, sides, ends, dash, span } = useMemo(() => eraserRub(r, whole), [r, whole]);
  const rail = { 'data-rail': ERASER_RAIL };
  return (
    <>
      {rest && <path className="mobile-tool-sheet__sample-line" data-m="rest" d={rest} />}
      <path className="mobile-tool-sheet__sample-lost" data-m="cut" {...rail} data-span={span} d={cut} />
      <path className="mobile-tool-sheet__sample-dash" data-m="sides" {...rail} data-span={`${span} 1`} d={sides} strokeWidth={dash} />
      {ends && <path className="mobile-tool-sheet__sample-dash" data-m="ends" d={ends} strokeWidth={dash} />}
      <circle className="mobile-tool-sheet__sample-eraser" data-m="ring" cx={at(ring[0])} cy={at(ring[1])} r={r} strokeWidth={at(Math.min(2, r * 0.55))} />
    </>
  );
}

/** The real pin, at its real size, pointing up and left as a new one does. */
function CounterSample({ size, fill, fillOpacity, number, numberOpacity }) {
  const r = clamp((Number(size) || 28) / 2, 2, 38);
  const pin = getCounterRenderGeometry(W / 2, H / 2 + r * 0.2, r, 225, 1);
  return (
    <>
      <path data-m="pin" d={pin.pathD} fill={fill} opacity={fillOpacity} />
      <text x={W / 2} y={H / 2 + r * 0.2} dy=".36em" textAnchor="middle" fontWeight="700" fontSize={at(r * 1.05)} fill={number} opacity={numberOpacity}>1</text>
    </>
  );
}

const MEASURE_RING = [[80, 80], [80, 16], [222, 16], [222, 44], [272, 44], [272, 80]];

function MeasureSample({ measure, ...paint }) {
  const { stroke, strokeOpacity, width, style } = paint;
  const extra = (d) => <path data-m="extra" d={d} {...line(stroke, width, style)} opacity={strokeOpacity} />;
  switch (measure) {
    case 'area':
    case 'perimeter':
      return <><Outline ring={MEASURE_RING} {...paint} /><Tag x={162} y={53} color={stroke}>{SAMPLE_MEASURES[measure === 'area' ? 'area' : 'length']}</Tag></>;
    case 'wall':
      return <><Outline ring={[[56, 78], [56, 34], [172, 18], [289, 34], [289, 78], [172, 66]]} {...paint} />{extra('M172 18V66')}<Tag x={172} y={50} color={stroke}>{SAMPLE_MEASURES.area}</Tag></>;
    case 'volume':
      return <><Outline ring={[[84, 82], [84, 34], [232, 34], [232, 82]]} {...paint} />{extra('M84 34L112 14H260L232 34M260 14V62L232 82')}<Tag x={158} y={63} color={stroke}>{SAMPLE_MEASURES.volume}</Tag></>;
    case 'angle':
      return <>{extra('M286 80H96L212 14')}<path d="M156 80A60 60 0 0 0 148.2 50.3" {...line(stroke, Math.min(width, 3))} opacity={strokeOpacity} /><Tag x={184} y={66} color={stroke}>{SAMPLE_MEASURES.angle}</Tag></>;
    default:
      return null;
  }
}

/** A highlight as it lands on white paper: see-through yellow over a dark
    drawer would turn brown. */
const onPaper = (hex, opacity) => {
  const raw = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))?.[1];
  if (!raw) return hex;
  return `#${[0, 2, 4].map((i) => Math.round(255 + (parseInt(raw.slice(i, i + 2), 16) - 255) * opacity).toString(16).padStart(2, '0')).join('')}`;
};

/** Fades slowly at first and is gone at 0, so a see-through highlight still
    shows on the drawer and an invisible one does not. */
const seen = (opacity) => at(1 - (1 - opacity) ** 3);

/** The dark drawer is near black and the light one white: which of the two an
    ink would vanish on. The styles draw the thin line in that mode only. */
export function sampleRim(hex) {
  const raw = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))?.[1];
  if (!raw) return undefined;
  const rgb = [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
  const near = (panel) => Math.hypot(...rgb.map((v, i) => v - panel[i])) < 70;
  if (near([28, 28, 30])) return 'dark';
  return near([255, 255, 255]) ? 'light' : undefined;
}

/**
 * `kind`: stroke, highlight, eraser, line, polyline, shape, counter, text,
 * callout or measure. Colours are plain hex, their opacities 0 to 1 beside
 * them. They are the user's own, so they are passed in and never themed.
 * `children` is drawn over the sample: the arrow a depth or a height reads.
 */
export function SheetPreview({
  kind, stroke = '#ff0000', strokeOpacity = 1, fill = '#ffffff', fillOpacity = 0, width = 2, lineStyle = 'solid',
  ends = null, curved = false, shape = 'rect', bump = 2, hatch = 'none', text = null, penType = 'basic', mode = 'partial', measure = null, children = null,
}) {
  const id = useId().replace(/[^\w-]/g, '');
  const w = tame(Math.max(0.5, Number(width) || 1));
  const paint = { stroke, strokeOpacity, fill, fillOpacity, width: w, style: lineStyle, hatch };
  const pressed = penType === 'pro';
  let body = null;
  let ink = stroke;
  if (kind === 'stroke' || kind === 'highlight') {
    const wide = clamp(Number(width) || 1, 0.5, 50);
    const light = kind === 'highlight';
    ink = light ? onPaper(stroke, Math.max(0.5, strokeOpacity)) : stroke;
    const wave = (how) => wavePath({ width: wide, amp: light ? Math.max(8, Math.min(20, 28 - wide * 0.36)) : 24, x0: light ? 38 : 34, x1: light ? 307 : 311, pressed: how }).d;
    body = <path data-m="ink" d={wave(pressed)} {...(pressed ? { fill: ink } : { 'data-d': wave('even'), ...line(ink, wide) })} opacity={light ? seen(strokeOpacity) : strokeOpacity} />;
  } else if (kind === 'eraser') {
    ink = null;
    body = <EraserSample width={width} mode={mode} />;
  } else if (kind === 'line' || kind === 'polyline') {
    const points = PLAIN_RUN[measure] || PLAIN_RUN[kind];
    const bars = measure === 'length' ? { start: 'horizontalLine', end: 'horizontalLine' } : null;
    body = (
      <>
        <g opacity={strokeOpacity}><Run points={points} ends={bars || ends || NO_ENDS} color={stroke} width={w} style={lineStyle} curved={curved} /></g>
        {measure && <Tag x={measure === 'length' ? 172 : 206} y={42} color={stroke}>{SAMPLE_MEASURES.length}</Tag>}
      </>
    );
  } else if (kind === 'measure') {
    body = <MeasureSample measure={measure} {...paint} />;
  } else if (kind === 'shape') {
    if (lineStyle === 'cloud') {
      const size = cloudBump(bump);
      const ring = cloudRing(shape, size);
      body = <Outline cloud ring={ring} d={cloudPreviewPath(ring, shape === 'ellipse' ? 1e6 : size)} {...paint} />;
    } else body = <Outline ring={RINGS[shape] || RINGS.rect} {...paint} />;
  } else if (kind === 'counter') {
    ink = fill;
    body = <CounterSample size={width} fill={fill} fillOpacity={fillOpacity} number={stroke} numberOpacity={strokeOpacity} />;
  } else if (kind === 'text' && text) {
    ink = text.color;
    body = <WordBox id={id} x={72} y={14} w={201} h={68} {...paint} bump={bump} text={text} />;
  } else if (kind === 'callout' && text) {
    body = (
      <>
        <g opacity={strokeOpacity}><Run points={[[132, 48], [92, 48], [34, 72]]} ends={{ start: 'none', end: ends?.end || 'none' }} color={stroke} width={w} style={lineStyle === 'cloud' ? 'solid' : lineStyle} /></g>
        <WordBox id={id} x={132} y={20} w={186} h={56} {...paint} bump={bump} text={text} />
      </>
    );
  }
  const words = text ? [text.family, text.bold, text.italic, text.underline, text.strike, text.align, text.vertical] : [];
  const look = [measure, shape, lineStyle, hatch, curved, mode, penType, ends?.start, ends?.end, ...words].join('|');
  return (
    <div className="mobile-tool-sheet__preview" aria-hidden="true" data-preview={measure || kind}>
      <MorphingSvg
        key={kind}
        look={look}
        viewBox={(!measure && VIEW[kind]) || VIEW_REST}
        preserveAspectRatio="xMidYMid meet"
        data-rim={ink ? sampleRim(ink) : undefined}
      >
        {body}
        {children}
      </MorphingSvg>
    </div>
  );
}
