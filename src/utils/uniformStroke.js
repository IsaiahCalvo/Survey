// One-pixel strokes for a canvas (utils/pdfLineWeight.js has the why). Kept
// apart, with no React, so the page drawing worker can use it too.
const PATCHED = Symbol.for('survey.uniformLineWeight');

/** The line width that draws one canvas pixel under transform `m`. */
export const uniformLineWidthFor = (m) => {
  const det = m ? Math.abs((m.a * m.d) - (m.b * m.c)) : 1;
  const k = Math.sqrt(det);
  return k > 0 && Number.isFinite(k) ? 1 / k : 1;
};

/**
 * Wrap this context's stroke() and strokeRect() once. `isOn` is asked at every
 * stroke, so a reused canvas follows the switch.
 */
export const wrapUniformStroke = (ctx, isOn = () => true) => {
  if (!ctx || ctx[PATCHED]) return ctx;
  const wrap = (name) => {
    const original = ctx[name];
    if (typeof original !== 'function') return;
    ctx[name] = function uniformStroke(...args) {
      if (!isOn()) return original.apply(this, args);
      const before = this.lineWidth;
      try {
        this.lineWidth = uniformLineWidthFor(this.getTransform?.());
        return original.apply(this, args);
      } finally {
        this.lineWidth = before;
      }
    };
  };
  wrap('stroke');
  wrap('strokeRect');
  try { Object.defineProperty(ctx, PATCHED, { value: true }); } catch { /* frozen */ }
  return ctx;
};
