// Kal Voe suite app icons: the one place their drawings and colours live.
//
// Change a colour or a shape here, run `npm run brand:icons`, and every copy is
// written again: Survey's own favicons and install icons, the Kal Voe site, the
// desktop, iOS, Android, Expo and Teams icons, and the hosted set at
// kalvoe.com/kal-voe/brand/icons/<app>/ that Walkthru, Plot and the emails use.
// See brand/icons/README.md.
//
// One 1024 grid, one stroke S, one fine weight F = S/2 (dropped at 32 px and
// under). Three cuts per mark: small (24 px and under), mid (32 px), full (64 px
// and up). Drawn 2026-12-07 from each app's own mark (KAL-915).

export const S = 56;
export const F = 28;
export const TILE_RX = 230;

export const APPS = ['survey', 'walkthru', 'plot'];

export const THEMES = {
  dark: {
    tile: '#131315', edge: null, ink: '#e8e7e2',
    walkthru: '#e07a5e', survey: '#d8a84e', plot: '#5b9cff',
  },
  light: {
    tile: '#ffffff', edge: '#d4d4d4', ink: '#131313',
    walkthru: '#ba4f2c',
    // Owner, 2026-12-07: brighter, more gold than the old #8b6500. This is the
    // icon only; Survey's light accent for words and buttons stays deeper so
    // its text still reads (docs/suite/SUITE-RULES.md).
    survey: '#c99a00',
    plot: '#0062e6',
  },
};

// Each app's accent per theme, for anything that only needs the colour.
export function accent(app, theme) {
  return THEMES[theme][app];
}

export function tierFor(px) {
  return px <= 24 ? 'small' : px <= 32 ? 'mid' : 'full';
}

const r1 = (n) => Number(n.toFixed(1));

function tileRect(t, tier, { bleed = false } = {}) {
  if (bleed) return `<rect width="1024" height="1024" fill="${t.tile}"/>`;
  if (t.edge) {
    const w = { small: 40, mid: 24 }[tier] ?? 6;
    const i = w / 2;
    return `<rect x="${i}" y="${i}" width="${1024 - 2 * i}" height="${1024 - 2 * i}" rx="${TILE_RX - i}" fill="${t.tile}" stroke="${t.edge}" stroke-width="${w}"/>`;
  }
  return `<rect width="1024" height="1024" rx="${TILE_RX}" fill="${t.tile}"/>`;
}

// ---------------- Walkthru ----------------
function walkthru(t, tier, ink = t.ink, c = t.walkthru) {
  let d, rn, rc;
  const parts = [];
  if (tier === 'small') {          // 8 nodes and the coral centre, nothing else
    [d, rn, rc] = [300, 84, 132];
  } else if (tier === 'mid') {     // ring back, still no spokes
    [d, rn, rc] = [280, 64, 84];
    parts.push(`<circle cx="512" cy="512" r="${rc + 70}" fill="none" stroke="${c}" stroke-width="${S}" opacity="0.75"/>`);
  } else {                         // full constellation
    [d, rn, rc] = [252, 42, 64];
    const ring = 128;
    const spokes = [];
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const L = Math.hypot(dx, dy);
      const ux = dx / L, uy = dy / L;
      const a = ring + F;
      const b = Math.hypot(dx * d, dy * d) - rn - F;
      spokes.push(`<line x1="${r1(512 + ux * a)}" y1="${r1(512 + uy * a)}" x2="${r1(512 + ux * b)}" y2="${r1(512 + uy * b)}"/>`);
    }
    parts.push(`<g stroke="${ink}" stroke-width="${F}" stroke-linecap="round" opacity="0.3">${spokes.join('')}</g>`);
    parts.push(`<circle cx="512" cy="512" r="${ring}" fill="none" stroke="${c}" stroke-width="${F}" opacity="0.75"/>`);
  }
  const nodes = [];
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
    if (dx || dy) nodes.push(`<circle cx="${512 + dx * d}" cy="${512 + dy * d}" r="${rn}"/>`);
  }
  parts.push(`<g fill="${ink}">${nodes.join('')}</g>`);
  parts.push(`<circle cx="512" cy="512" r="${rc}" fill="${c}"/>`);
  return parts.join('');
}

// ---------------- Survey ----------------
// Survey's own 512 drawing (docs/brand/survey-mark.svg), ring 12% thinner.
function survey(t, tier, _ink, c = t.survey) {
  let sw, r, ticks, bars, k;
  if (tier === 'small') {          // Survey's small cut, 52 on 512
    sw = 52; r = 230; ticks = [30, 90]; bars = [[192, 200, 320], [192, 312, 269]];
    k = 392 / 260;
  } else {
    sw = tier === 'full' ? 42 : 50;
    r = 216; ticks = [44, 100]; bars = [[196, 204, 316], [196, 308, 268]];
    k = (tier === 'full' ? 320 : 360) / (r + sw / 2);
  }
  const o = 512 - 256 * k;
  const [a, b] = ticks;
  const lines = [[256, a, 256, b], [256, 512 - a, 256, 512 - b], [a, 256, b, 256], [512 - a, 256, 512 - b, 256],
    ...bars.map(([x1, y, x2]) => [x1, y, x2, y])];
  const L = lines.map(([x1, y1, x2, y2]) =>
    `<line x1="${r1(o + x1 * k)}" y1="${r1(o + y1 * k)}" x2="${r1(o + x2 * k)}" y2="${r1(o + y2 * k)}"/>`).join('');
  return `<g fill="none" stroke="${c}" stroke-width="${r1(sw * k)}" stroke-linecap="round"><circle cx="512" cy="512" r="${r1(r * k)}"/>${L}</g>`;
}

// ---------------- Plot ----------------
// Three cube faces pulled off the Y by gap/2, corners rounded by a same-colour stroke.
function plot(t, tier, _ink, c = t.plot) {
  const [R, gap, j] = { full: [322, S, 36], mid: [360, 84, 40], small: [392, 118, 40] }[tier];
  const rad = (deg) => deg * Math.PI / 180;
  const Re = R - (j / 2) / Math.cos(rad(30));
  const h = (gap + j) / 2;
  const V = [-90, -30, 30, 90, 150, 210].map((a) => [512 + Re * Math.cos(rad(a)), 512 + Re * Math.sin(rad(a))]);
  const C = [512, 512];
  const unit = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1]; const L = Math.hypot(dx, dy); return [dx / L, dy / L]; };
  const s = h / Math.sin(rad(120));
  const faces = [[5, 0, 1], [1, 2, 3], [3, 4, 5]].map(([a, b, cc]) => {
    const Va = V[a], Vb = V[b], Vc = V[cc];
    const u = unit(C, Va), v = unit(C, Vc);
    const C2 = [C[0] + s * (u[0] + v[0]), C[1] + s * (u[1] + v[1])];
    const Va2 = [Va[0] + s * v[0], Va[1] + s * v[1]];
    const Vc2 = [Vc[0] + s * u[0], Vc[1] + s * u[1]];
    return `<polygon points="${[C2, Va2, Vb, Vc2].map(([x, y]) => `${r1(x)},${r1(y)}`).join(' ')}"/>`;
  });
  return `<g fill="${c}" stroke="${c}" stroke-width="${j}" stroke-linejoin="round">${faces.join('')}</g>`;
}

const MARKS = { survey, walkthru, plot };

/** The mark alone, on the 1024 grid. `mono` draws every part in one colour. */
export function markBody(app, theme, tier, { mono = null } = {}) {
  const t = THEMES[theme];
  return mono ? MARKS[app](t, tier, mono, mono) : MARKS[app](t, tier);
}

/**
 * One icon as an SVG string.
 *  tile:  'rounded' (the tile with its corners), 'bleed' (square, for stores
 *         and launchers that cut their own corners), or 'none' (mark only).
 *  scale: shrinks the drawing about the centre (Android's safe zone, splash).
 */
export function iconSvg(app, theme, tier, { tile = 'rounded', scale = 1, mono = null, size = 1024 } = {}) {
  const t = THEMES[theme];
  const ground = tile === 'none' ? '' : tileRect(t, tier, { bleed: tile === 'bleed' });
  let body = markBody(app, theme, tier, { mono });
  if (scale !== 1) body = `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${body}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">${ground}${body}</svg>`;
}

/**
 * The browser tab icon: one SVG that shows the light tile in a light browser
 * and the dark tile in a dark one. Uses the small cut, since tabs are 16 px.
 */
export function faviconSvg(app) {
  const light = `${tileRect(THEMES.light, 'small')}${markBody(app, 'light', 'small')}`;
  const dark = `${tileRect(THEMES.dark, 'small')}${markBody(app, 'dark', 'small')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">`
    + `<style>.d{display:none}@media (prefers-color-scheme:dark){.l{display:none}.d{display:inline}}</style>`
    + `<g class="l">${light}</g><g class="d">${dark}</g></svg>`;
}
