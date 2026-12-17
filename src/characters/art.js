// Pixel-art helpers shared by every character. All coordinates are art pixels
// in a 48x48 box, facing right, feet anchored at (24, 46). The canvas has a MARGIN
// around that box, so a swinging bat can reach past it.

export const ART = 64;
export const MARGIN = 8;
export const ANCHOR_X = 24;
export const ANCHOR_Y = 46;

export function px(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Integer points along a line (Bresenham), both ends included. */
export function linePoints(x0, y0, x1, y1) {
  x0 = Math.round(x0); y0 = Math.round(y0);
  x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  const points = [];
  let err = dx + dy;
  for (;;) {
    points.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return points;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Bresenham line with a square brush. */
export function thickLine(g, x0, y0, x1, y1, thickness, color) {
  const off = Math.floor(thickness / 2);
  g.fillStyle = color;
  for (const [x, y] of linePoints(x0, y0, x1, y1)) {
    g.fillRect(x - off, y - off, thickness, thickness);
  }
}

/** Draw rows of characters, one art pixel each, using a letter -> colour map. */
export function pixelMap(g, rows, x, y, colors) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = colors[row[i]];
      if (color) {
        g.fillStyle = color;
        g.fillRect(Math.round(x) + i, Math.round(y) + j, 1, 1);
      }
    }
  });
}

const DIGITS = {
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
};

/**
 * Two 3x5 digits with a 1px outline. `flip` pre-mirrors them, so the number
 * still reads correctly once the whole sprite is mirrored to face left.
 */
export function shirtNumber(g, text, x, y, color, outline, flip) {
  const lit = [];
  [...text].forEach((ch, n) => {
    DIGITS[ch].forEach((row, j) => {
      [...row].forEach((bit, i) => {
        if (bit === '1') lit.push([n * 4 + i, j]);
      });
    });
  });
  const width = text.length * 4 - 1;
  const at = (i) => x + (flip ? width - 1 - i : i);
  for (const [i, j] of lit) px(g, at(i) - 1, y + j - 1, 3, 3, outline);
  for (const [i, j] of lit) px(g, at(i), y + j, 1, 1, color);
}

const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Keyframes: [{ t, ease, ...values }]. Numbers and number arrays are interpolated,
 * anything else switches when its keyframe is reached. Angles are plain numbers, so
 * write them unwrapped (238 -> 65) to choose which way round they turn.
 * `ease` shapes the approach to a frame: above 1 accelerates, below 1 slows down.
 */
export function sampleKeyframes(frames, t) {
  const next = frames.findIndex((f) => t < f.t);
  if (next === 0) return { ...frames[0] };
  if (next < 0) return { ...frames[frames.length - 1] };
  const a = frames[next - 1], b = frames[next];
  const k = ((t - a.t) / (b.t - a.t)) ** (b.ease || 1);
  const out = {};
  for (const key of Object.keys(a)) {
    if (typeof a[key] === 'number') out[key] = lerp(a[key], b[key], k);
    else if (Array.isArray(a[key])) out[key] = a[key].map((v, i) => lerp(v, b[key][i], k));
    else out[key] = a[key];
  }
  return out;
}
