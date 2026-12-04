// Geometry for the spec v2 tools: roughen, shape chords (text inside a
// shape, envelope) and the distort brush. No DOM: unit-tested.
import { toItem } from './geometry.js';
import { sampleContours, mapD } from './warp.js';
import { dp } from './trace.js';

const r2 = (n) => Math.round(n * 100) / 100;
export const polyD = (cont) => cont.map(({ pts, closed }) => 'M' + pts.map(([x, y]) => `${r2(x)},${r2(y)}`).join(' L') + (closed ? ' Z' : '')).join(' ');

/** Curves become straight broken lines; smooth nodes become corners. pct 0..100 */
export function roughenD(d, pct) {
  if (!d || pct <= 0) return d;
  const b = toItem(d).bounds;
  const diag = Math.hypot(b.width, b.height) || 1;
  const cont = sampleContours(d, diag / 500);
  const tol = (pct / 100) * diag * 0.05 + diag * 0.002;
  const out = cont.map(({ pts, closed }) => {
    if (pts.length < 4) return { pts, closed };
    // split a closed loop at its farthest point so DP keeps both halves
    let far = 0, fd = -1;
    if (closed) pts.forEach(([x, y], i) => { const dd = (x - pts[0][0]) ** 2 + (y - pts[0][1]) ** 2; if (dd > fd) { fd = dd; far = i; } });
    const runs = closed ? [pts.slice(0, far + 1), [...pts.slice(far), pts[0]]] : [pts];
    const kept = runs.map((r) => dp(r, tol));
    const merged = closed ? [...kept[0], ...kept[1].slice(1, -1)] : kept[0];
    return { pts: merged.length >= 3 || !closed ? merged : pts, closed };
  });
  return polyD(out);
}

/** Horizontal extent [x0, x1] of a shape (world polygon) at height y. */
export function chordFn(shapeD) {
  const b = toItem(shapeD).bounds;
  const cont = sampleContours(shapeD, Math.max(b.width, b.height) / 400 || 1).filter((c) => c.closed);
  const edges = [];
  for (const { pts } of cont) for (let i = 0; i < pts.length; i++) edges.push([pts[i], pts[(i + 1) % pts.length]]);
  const at = (y) => {
    let x0 = Infinity, x1 = -Infinity;
    for (const [p, q] of edges) {
      if ((p[1] - y) * (q[1] - y) > 0 || p[1] === q[1]) continue;
      const x = p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
    }
    return x0 <= x1 ? [x0, x1] : null;
  };
  const chord = (y) => {
    const yy = Math.max(b.y + b.height * 0.001, Math.min(b.y + b.height * 0.999, y));
    return at(yy) || [b.x + b.width / 2, b.x + b.width / 2];
  };
  return { chord, box: { x: b.x, y: b.y, w: b.width, h: b.height }, closed: cont.length > 0 };
}

/** Vertical extent [y0, y1] of a shape at x (the top and bottom outline). */
export function columnFn(shapeD) {
  const b = toItem(shapeD).bounds;
  const cont = sampleContours(shapeD, Math.max(b.width, b.height) / 500 || 1);
  const edges = [];
  for (const { pts, closed } of cont) for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) edges.push([pts[i], pts[(i + 1) % pts.length]]);
  const at = (x) => {
    let y0 = Infinity, y1 = -Infinity;
    for (const [p, q] of edges) {
      if ((p[0] - x) * (q[0] - x) > 0 || p[0] === q[0]) continue;
      const y = p[1] + (x - p[0]) * (q[1] - p[1]) / (q[0] - p[0]);
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return y0 <= y1 ? [y0, y1] : null;
  };
  // sample the columns once, fill gaps from the neighbours
  const N = 400, cols = [];
  for (let i = 0; i <= N; i++) cols.push(at(b.x + (b.width * Math.min(0.999, Math.max(0.001, i / N)))));
  for (let i = 0; i <= N; i++) if (!cols[i]) { let k = 1; while (k <= N && !cols[i - k] && !cols[i + k]) k++; cols[i] = cols[i - k] || cols[i + k] || [b.y, b.y + b.height]; }
  const col = (x) => {
    const t = Math.max(0, Math.min(N, ((x - b.x) / (b.width || 1)) * N));
    const i = Math.min(N - 1, Math.floor(t)), f = t - i;
    const a = cols[i], c = cols[i + 1];
    return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f];
  };
  return { col, box: { x: b.x, y: b.y, w: b.width, h: b.height } };
}

/** «تطويع» (4 Dec): the text takes the silhouette of the shape: each column
 *  of the text is stretched between the shape's top and bottom at that x. */
export function fitShapeD(d, shapeD) {
  const { col, box: sb } = columnFn(shapeD);
  const tb = toItem(d).bounds;
  const step = Math.max(tb.width, tb.height) / 400 || 1;
  return mapD(d, ([x, y]) => {
    const u = (x - tb.x) / (tb.width || 1), v = (y - tb.y) / (tb.height || 1);
    const xx = sb.x + u * sb.w;
    const [y0, y1] = col(xx);
    return [xx, y0 + v * (y1 - y0)];
  }, step, true);
}

/** Bend a path (world coords) so its box fills the shape. */
export function envelopeD(d, shapeD) {
  const { chord, box: sb } = chordFn(shapeD);
  const tb = toItem(d).bounds;
  const step = Math.max(tb.width, tb.height) / 300 || 1;
  return mapD(d, ([x, y]) => {
    const u = (x - tb.x) / (tb.width || 1), v = (y - tb.y) / (tb.height || 1);
    const yy = sb.y + v * sb.h;
    const [x0, x1] = chord(yy);
    return [x0 + u * (x1 - x0), yy];
  }, step, true);
}

export const DISTORT_MODES = [['bloat', 'تفريج'], ['pinch', 'تخصير'], ['twirl', 'دوامة'], ['wave', 'تمويج'], ['zigzag', 'تعريج'], ['crystal', 'تكسير']];
const rnd = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

/** Move the points of the contours under a round brush. Exported for tests. */
export function distortPoints(cont, c, r, mode, strength) {
  for (const { pts } of cont) {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const dx = p[0] - c[0], dy = p[1] - c[1];
      const d = Math.hypot(dx, dy);
      if (d >= r) continue;
      const f = (1 - d / r) ** 2 * strength;
      const ux = d ? dx / d : 0, uy = d ? dy / d : 0;
      if (mode === 'bloat') { p[0] += ux * f * r * 0.06; p[1] += uy * f * r * 0.06; }
      else if (mode === 'pinch') { const m = Math.min(f * r * 0.06, d * 0.5); p[0] -= ux * m; p[1] -= uy * m; }
      else if (mode === 'twirl') { const a = f * 0.12, cs = Math.cos(a), sn = Math.sin(a); p[0] = c[0] + dx * cs - dy * sn; p[1] = c[1] + dx * sn + dy * cs; }
      else if (mode === 'wave') { p[1] += Math.sin((p[0] - c[0]) / (r * 0.18)) * f * r * 0.025; }
      else {
        // normal from the neighbours
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
        let nx = -(b[1] - a[1]), ny = b[0] - a[0];
        const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        const amt = mode === 'zigzag' ? (i % 2 ? 1 : -1) * f * r * 0.03 : (rnd(i) - 0.3) * f * r * 0.08;
        p[0] += nx * amt; p[1] += ny * amt;
      }
    }
  }
}

