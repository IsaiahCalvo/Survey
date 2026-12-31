/*
 * The drawing at the top of a drawer that asks for something (KAL-1064): a
 * link, a note, a redaction, a depth. Each change turns into the next drawing,
 * as in the tool drawers (ToolSheetSample.jsx).
 */
import MorphingSvg from '../components/MorphingSvg.jsx';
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
  const lines = [32, 32, words > 24 ? 22 : 12].slice(0, words ? 3 : 0);
  return (
    <Sample kind="note" look={String(lines.length ? lines[2] : 0)}>
      <path data-m="note" d="M146.500 20H198.500V58L184.500 72H146.500Z" fill={color} />
      <path data-m="fold" d="M198.500 58H184.500V72Z" fill="black" fillOpacity="0.2" />
      {lines.map((long, i) => <path key={i} data-m={`line${i}`} d={`M156.500 ${34 + i * 9}h${long}`} fill="none" stroke="black" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />)}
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
