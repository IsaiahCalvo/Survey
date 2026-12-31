/*
 * The drawing at the top of a drawer that asks for something (KAL-1064): a
 * link, a note, a redaction, a depth. Each change turns into the next drawing,
 * as in the tool drawers (ToolSheetSample.jsx).
 */
import MorphingSvg from '../components/MorphingSvg.jsx';
import { swatchCheckInk } from '../utils/quickStylePresets.js';
import { sampleRim } from './ToolSheetSample.jsx';

function Sample({ kind, look = '', rim, children }) {
  return (
    <div className="mobile-tool-sheet__preview" aria-hidden="true" data-preview={kind}>
      <MorphingSvg look={look} viewBox="0 5 345 86" preserveAspectRatio="xMidYMid meet" data-rim={rim ? sampleRim(rim) : undefined}>
        {children}
      </MorphingSvg>
    </div>
  );
}

function Word({ fill }) {
  return <text x="172.500" y="62" textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif" fontSize="40" fill={fill}>Text</text>;
}

const LINK_BOX = 'M122.500 24H222.500V74H122.500Z';

export function LinkSample({ style, color }) {
  const ink = { fill: 'none', stroke: color, strokeWidth: 2, strokeLinejoin: 'round' };
  return (
    <Sample kind="link" look={style} rim={style === 'none' ? null : color}>
      <Word fill={style === 'none' ? 'var(--text-2)' : color} />
      {(style === 'box' || style === 'dashed') && <path data-m="edge" d={LINK_BOX} {...ink} strokeDasharray={style === 'dashed' ? '8 6' : undefined} />}
      {style === 'underline' && <path data-m="edge" d="M132 72H213" {...ink} />}
    </Sample>
  );
}

export function NoteSample({ color, words }) {
  const ink = swatchCheckInk(color);
  const lines = [32, 32, words > 24 ? 22 : 12].slice(0, words ? 3 : 0);
  return (
    <Sample kind="note" look={String(lines.length ? lines[2] : 0)}>
      <path data-m="note" d="M146.500 20H198.500V58L184.500 72H146.500Z" fill={color} />
      <path data-m="fold" d="M198.500 58H184.500V72Z" fill={ink} fillOpacity="0.2" />
      {lines.map((long, i) => <path key={i} data-m={`line${i}`} d={`M156.500 ${34 + i * 9}h${long}`} fill="none" stroke={ink} strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />)}
    </Sample>
  );
}

export function RedactSample() {
  return (
    <Sample kind="redact">
      <Word fill="var(--text-2)" />
      <path d={LINK_BOX} fill="#ef4444" fillOpacity="0.16" stroke="#ef4444" strokeWidth="1.5" strokeDasharray="4 3.500" />
    </Sample>
  );
}

/** A measurement's caption as it will read, in its own ink. On a dimension line
    it sits in the line or over it; any other one is told on its own. */
export function CaptionSample({ lines, stroke, place = null, pt = 12, look = null }) {
  const size = Math.max(11, Math.min(20, 9 + pt * 0.6));
  const words = lines || [];
  const color = look?.color || stroke;
  const rim = look?.bg ? null : color;
  if (!place) {
    const step = Math.min(size * 1.3, 78 / Math.max(1, words.length));
    return (
      <Sample kind="caption" look={words.join('|')} rim={rim}>
        {words.map((word, i) => (
          <text key={i} x="172.500" y={48 + (i - (words.length - 1) / 2) * step} dominantBaseline="central" textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif" fontSize={Math.min(size, step * 0.85)} fill={color}>{word}</text>
        ))}
        {!words.length && <NoCaption />}
      </Sample>
    );
  }
  const word = words.join(' · ');
  const short = word.length > 40 ? `${word.slice(0, 39)}…` : word;
  const above = place === 'above';
  // A long one is told smaller, and on the line it leaves some of the line.
  const room = above ? 268 : 212;
  const type = Math.min(size, room / Math.max(1, short.length * 0.5));
  const half = short ? Math.min(room / 2 + 6, (short.length * type * 0.52) / 2 + 6) : 0;
  const y = above ? 58 : 48;
  const gap = above ? 0 : half;
  const wordY = above ? y - type * 0.95 : y;
  const ink = { fill: 'none', stroke, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (
    <Sample kind="caption" look={`${place}|${short}|${type}`} rim={stroke}>
      <path data-m="line" d={`M30 ${y}H${172.5 - gap}M${172.5 + gap} ${y}H315`} {...ink} />
      <path data-m="heads" d={`M40 ${y - 6}L30 ${y}L40 ${y + 6}M305 ${y - 6}L315 ${y}L305 ${y + 6}`} {...ink} />
      {look?.bg && short && <rect x={172.5 - half + 2} y={wordY - type * 0.7} width={2 * half - 4} height={type * 1.4} rx="2" fill={look.bg} fillOpacity={look.bgOpacity} />}
      {short
        ? <text x="172.500" y={wordY} dominantBaseline="central" textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif" fontSize={type} fill={color}>{short}</text>
        : null}
    </Sample>
  );
}

function NoCaption() {
  return <text x="172.500" y="48" dominantBaseline="central" textAnchor="middle" fontFamily="var(--font-ui)" fontSize="14" fill="var(--text-3)">No caption</text>;
}
