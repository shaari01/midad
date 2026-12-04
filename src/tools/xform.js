// «تحويل» on the look tab (Ali, 4 Dec): one icon per kind of transform, in one
// row; choosing one shows points to drag on the canvas. No number boxes.
//   scale, rotate, skew            keep the layer live (a matrix change)
//   rot180, rot90, rot-90, flips   act at once
//   distort, perspective, warp, mesh, puppet, perspective warp
//                                  bend the outline (text → path); an image is
//                                  re-drawn through a fine triangle mesh.
import { mul, translate, scaleM, rotateM, invert, apply, pathObject, imageObject, clone } from '../core/model.js';
import { worldD, worldBounds } from '../core/geometry.js';
import { mapD, mapper, defaultMesh } from '../core/warp.js';
import { transformD } from '../core/svgpath.js';
import { handleMarkup, boxOverlay, startTransform } from './select.js';
import { toast } from '../ui/dom.js';

export const XF_KINDS = [
  ['scale', 'حجم', 'scaling'],
  ['rotate', 'تدوير', 'rotate'],
  ['skew', 'إمالة', 'skew'],
  ['distort', 'تشويه', 'xfDistort'],
  ['persp', 'منظور', 'xfPersp'],
  ['warp', 'التواء', 'xfWarp'],
  ['rot180', '180', 'xfRot180'],
  ['rot90', 'يمين', 'xfRot90'],
  ['rot-90', 'يسار', 'xfRotM90'],
  ['flipH', 'أفقي', 'flipH'],
  ['flipV', 'رأسي', 'flipV'],
  ['puppet', 'دمية', 'xfPuppet'],
  ['mesh', 'شبكة', 'xfMesh'],
  ['pwarp', 'منظور٢', 'xfPWarp'],
];
const BEND = new Set(['distort', 'persp', 'warp', 'puppet', 'mesh', 'pwarp']);
const V = (cv) => [cv.z, 0, 0, cv.z, cv.tx, cv.ty];

let XF = null; // { id, kind, box, pts, src, pins }

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function bilinear(q, u, v) { // q: tl, tr, br, bl
  const top = lerp(q[0], q[1], u), bot = lerp(q[3], q[2], u);
  return lerp(top, bot, v);
}
/** unit square → quad (tl, tr, br, bl) projective map (Heckbert). */
export function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g = 0, h = 0;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0;
  } else {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0; d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
  }
  return (u, v) => { const w = g * u + h * v + 1 || 1e-9; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; };
}

function startPts(kind, b) {
  const tl = [b.x, b.y], tr = [b.x + b.w, b.y], br = [b.x + b.w, b.y + b.h], bl = [b.x, b.y + b.h];
  if (kind === 'distort' || kind === 'persp') return [tl, tr, br, bl];
  if (kind === 'warp') return defaultMesh(b);
  if (kind === 'mesh') { const o = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) o.push([b.x + (b.w * i) / 3, b.y + (b.h * j) / 3]); return o; }
  if (kind === 'pwarp') return [tl, [b.x + b.w / 2, b.y], tr, bl, [b.x + b.w / 2, b.y + b.h], br];
  return [];
}

/** The point map of the current state (world → world). */
export function xfMap(st) {
  const { box: b, pts, kind } = st;
  const U = (x) => (b.w ? (x - b.x) / b.w : 0.5), Vv = (y) => (b.h ? (y - b.y) / b.h : 0.5);
  const cl = (t) => Math.max(0, Math.min(1, t));
  if (kind === 'distort') return ([x, y]) => bilinear(pts, U(x), Vv(y));
  if (kind === 'persp') { const H = homography(pts); return ([x, y]) => H(U(x), Vv(y)); }
  if (kind === 'warp') return mapper('mesh', 0, b, pts);
  if (kind === 'mesh') {
    return ([x, y]) => {
      const u = cl(U(x)) * 3, v = cl(Vv(y)) * 3;
      const i = Math.min(2, Math.floor(u)), j = Math.min(2, Math.floor(v));
      const P = (ii, jj) => pts[jj * 4 + ii];
      return bilinear([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], u - i, v - j);
    };
  }
  if (kind === 'pwarp') {
    const L = homography([pts[0], pts[1], pts[4], pts[3]]), R = homography([pts[1], pts[2], pts[5], pts[4]]);
    return ([x, y]) => { const u = U(x), v = Vv(y); return u < 0.5 ? L(u * 2, v) : R(u * 2 - 1, v); };
  }
  if (kind === 'puppet') {
    const pins = st.pins || [];
    const eps = (0.04 * Math.hypot(b.w, b.h)) ** 2;
    return ([x, y]) => {
      if (!pins.length) return [x, y];
      let sw = 0, dx = 0, dy = 0;
      for (const p of pins) { const w = 1 / ((x - p.src[0]) ** 2 + (y - p.src[1]) ** 2 + eps) ** 1.5; sw += w; dx += w * (p.dst[0] - p.src[0]); dy += w * (p.dst[1] - p.src[1]); }
      return [x + dx / sw, y + dy / sw];
    };
  }
  return (p) => p;
}

function state(app) {
  const o = app.one;
  if (!o) return null;
  const kind = app.settings.xfKind || 'scale';
  if (!XF || XF.id !== o.id || XF.kind !== kind) {
    const box = worldBounds(o);
    XF = { id: o.id, kind, box, pts: startPts(kind, box), pins: [], d: o.type !== 'image' ? worldD(o) : null, cache: null };
  }
  return XF;
}

const changed = (st) => (st.kind === 'puppet' ? st.pins.some((p) => p.src[0] !== p.dst[0] || p.src[1] !== p.dst[1]) : JSON.stringify(st.pts) !== JSON.stringify(startPts(st.kind, st.box)));

/** Draw an image through the map: a 24×24 grid of triangles on a canvas. */
async function warpImage(o, f) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = o.src; });
  const N = 24;
  const src = [], dst = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const s = i / N, t = j / N;
    src.push([s * img.width, t * img.height]);
    dst.push(f(apply(o.m, s * o.w, t * o.h)));
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of dst) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const W = x1 - x0 || 1, H = y1 - y0 || 1;
  const k = Math.min(4000 / Math.max(W, H), Math.max(img.width / o.w, img.height / o.h, 1));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  const g = c.getContext('2d');
  const tri = (a, b, cc) => {
    const [s0, s1, s2] = [src[a], src[b], src[cc]];
    const [d0, d1, d2] = [dst[a], dst[b], dst[cc]].map(([x, y]) => [(x - x0) * k, (y - y0) * k]);
    // expand the clip a hair so neighbouring triangles leave no seams
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
    const grow = (p) => { const dx = p[0] - cx, dy = p[1] - cy, l = Math.hypot(dx, dy) || 1; return [p[0] + (dx / l) * 0.6, p[1] + (dy / l) * 0.6]; };
    g.save();
    g.beginPath(); const e0 = grow(d0), e1 = grow(d1), e2 = grow(d2); g.moveTo(...e0); g.lineTo(...e1); g.lineTo(...e2); g.closePath(); g.clip();
    // affine that maps the source triangle onto the destination one
    const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]) || 1e-9;
    const a11 = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
    const a12 = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
    const a21 = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
    const a22 = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
    g.setTransform(a11, a21, a12, a22, d0[0] - a11 * s0[0] - a12 * s0[1], d0[1] - a21 * s0[0] - a22 * s0[1]);
    g.drawImage(img, 0, 0);
    g.restore();
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, cc = a + N + 1, d = cc + 1;
    tri(a, b, d); tri(a, d, cc);
  }
  return imageObject(c.toDataURL('image/png'), W, H, { name: o.name, m: translate(x0, y0), adjust: o.adjust || null, opacity: o.opacity });
}

/** Bake the bend into the document (called by ✓). */
async function bake(app) {
  const st = XF; XF = null;
  const o = st && app.findDeep(st.id);
  if (!o || !changed(st)) return;
  const f = xfMap(st);
  let out;
  if (o.type === 'image') out = await warpImage(o, f);
  else {
    const step = Math.max(st.box.w, st.box.h) / 220 || 1;
    const d = mapD(st.d, f, step, true);
    out = pathObject(d, { name: (o.name || 'شكل'), style: clone(o.style || {}), live: app.settings.keepLive !== false ? clone(o.live || o) : null, adjust: o.adjust || null, opacity: o.opacity });
  }
  app.replace(o.id, out);
  app.selection = [out.id];
}

function begin(app) {
  if (app.pending?.kind !== 'xform') app.preview('تحويل', { kind: 'xform' });
}

/** Apply a pending bend (before switching kind or leaving). */
export async function flushXform(app) {
  if (!XF || !changed(XF)) { XF = null; return; }
  if (app.pending?.kind === 'xform') { app.pending = null; app.emit('preview', null); }
  await bake(app);
  app.commit('تحويل');
  app.render({ panels: true });
}

export async function setXfKind(app, k) {
  await flushXform(app);
  const o = app.one;
  if (!o) return toast('اختر طبقة');
  const b = worldBounds(o);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const now = { rot180: rotateM(180, cx, cy), rot90: rotateM(90, cx, cy), 'rot-90': rotateM(-90, cx, cy), flipH: scaleM(-1, 1, cx, cy), flipV: scaleM(1, -1, cx, cy) }[k];
  if (now) {
    for (const s of app.selected) if (!s.locked) s.m = mul(now, s.m);
    app.commit(k.startsWith('flip') ? 'قلب' : 'تدوير');
    app.render({ panels: true });
    return;
  }
  if (BEND.has(k) && o.type === 'group') return toast('فك التجميع');
  app.settings.xfKind = k; app.saveSettings?.();
  if (app.tool !== 'xform') app.setTool('xform');
  XF = null;
  app.render({ panels: true });
  window.midad?.canvas?.draw();
}

export const XformTool = {
  id: 'xform',
  hiddenIds(app) { return XF && BEND.has(XF.kind) && XF.d && changed(XF) ? new Set([XF.id]) : null; },
  overlay(cv) {
    const app = cv.app;
    const o = app.one;
    if (!o) return '';
    const st = state(app);
    const kind = st.kind;
    const S = (p) => cv.toScreen(p[0], p[1]);
    if (kind === 'scale') return boxOverlay(cv, worldBounds(o), { rotate: false });
    if (kind === 'rotate') return boxOverlay(cv, worldBounds(o), { handles: true }).replace(/<circle class="hit" data-handle="(nw|ne|sw|se|n|s|e|w)"[^>]*\/><circle[^>]*\/>/g, '');
    if (kind === 'skew') {
      const b = worldBounds(o);
      let s = boxOverlay(cv, b, { handles: false });
      const mid = { n: [b.x + b.w / 2, b.y], s: [b.x + b.w / 2, b.y + b.h], w: [b.x, b.y + b.h / 2], e: [b.x + b.w, b.y + b.h / 2] };
      for (const [k, p] of Object.entries(mid)) { const [x, y] = S(p); s += handleMarkup('k' + k, x, y, 'h side'); }
      return s;
    }
    let s = '';
    if (st.d && changed(st)) {
      if (!st.cache || st.cache.key !== JSON.stringify([st.pts, st.pins])) {
        const step = Math.max(st.box.w, st.box.h) / 120 || 1;
        st.cache = { key: JSON.stringify([st.pts, st.pins]), d: mapD(st.d, xfMap(st), step, false) };
      }
      s += `<path class="warpprev" style="fill:${o.style?.fills?.[0]?.color || '#1b1b1b'};fill-opacity:1;stroke:none" d="${transformD(st.cache.d, V(cv))}"/>`;
    } else if (!st.d) {
      // images: the bent frame as a grid
      const f = xfMap(st), b = st.box, N = 6;
      let d = '';
      for (let j = 0; j <= N; j++) { d += 'M' + Array.from({ length: N * 2 + 1 }, (_, i) => S(f([b.x + (b.w * i) / (N * 2), b.y + (b.h * j) / N])).join(',')).join(' L') + ' '; }
      for (let i = 0; i <= N; i++) { d += 'M' + Array.from({ length: N * 2 + 1 }, (_, j) => S(f([b.x + (b.w * i) / N, b.y + (b.h * j) / (N * 2)])).join(',')).join(' L') + ' '; }
      s += `<path class="selline" d="${d}" fill="none"/>`;
    }
    const P = st.pts.map(S);
    const lines = { distort: [[0, 1], [1, 2], [2, 3], [3, 0]], persp: [[0, 1], [1, 2], [2, 3], [3, 0]], pwarp: [[0, 1], [1, 2], [3, 4], [4, 5], [0, 3], [1, 4], [2, 5]],
      warp: [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8]] }[kind];
    const meshLines = () => { const l = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { if (i < 3) l.push([j * 4 + i, j * 4 + i + 1]); if (j < 3) l.push([j * 4 + i, (j + 1) * 4 + i]); } return l; };
    for (const [a, b] of lines || (kind === 'mesh' ? meshLines() : [])) s += `<line class="selline" x1="${P[a][0]}" y1="${P[a][1]}" x2="${P[b][0]}" y2="${P[b][1]}"/>`;
    // many points (mesh, warp): small hollow dots so the layer stays visible
    const small = P.length > 6;
    s += P.map(([x, y], i) => (small ? `<circle class="hit" data-handle="p${i}" cx="${x}" cy="${y}" r="14"/><circle class="h sm" cx="${x}" cy="${y}" r="5" pointer-events="none"/>` : handleMarkup('p' + i, x, y, 'h'))).join('');
    if (kind === 'puppet') {
      const [bx0, by0] = S([st.box.x, st.box.y]), [bx1, by1] = S([st.box.x + st.box.w, st.box.y + st.box.h]);
      s += `<rect class="selbox" x="${bx0}" y="${by0}" width="${bx1 - bx0}" height="${by1 - by0}"/>`;
      s += st.pins.map((p, i) => { const [x, y] = S(p.dst); return handleMarkup('q' + i, x, y, 'h pin'); }).join('');
    }
    return s;
  },
  down(ev, cv) {
    const app = cv.app;
    const o = app.one;
    const hd = ev.target?.closest?.('[data-handle]')?.getAttribute('data-handle');
    if (!o) { const hit = cv.hitObject(ev.e, ev.x, ev.y); if (hit) app.select(hit.id); return; }
    const st = state(app);
    const items = app.selected.filter((x) => !x.locked);
    const b = worldBounds(o);
    if (st.kind === 'scale' || st.kind === 'rotate') {
      if (st.kind === 'rotate') { this.op = startTransform('rot', ev, b, items); return; }
      if (hd) { this.op = startTransform(hd, ev, b, items); return; }
      const hit = cv.hitObject(ev.e, ev.x, ev.y);
      if (hit && hit.id !== o.id) { app.select(hit.id); return; }
      this.op = startTransform('move', ev, b, items);
      return;
    }
    if (st.kind === 'skew') {
      if (!hd?.startsWith('k')) return;
      this.skew = { side: hd.slice(1), x: ev.x, y: ev.y, b, orig: items.map((x) => x.m.slice()), items };
      return;
    }
    if (hd?.startsWith('p')) { this.drag = { i: +hd.slice(1) }; return; }
    if (hd?.startsWith('q')) { this.drag = { pin: +hd.slice(1), x: ev.x, y: ev.y, moved: false }; return; }
    if (st.kind === 'puppet' && ev.x >= b.x && ev.x <= b.x + b.w && ev.y >= b.y && ev.y <= b.y + b.h) {
      // a new pin where the old shape was: un-bend the tap point first
      st.pins.push({ src: [ev.x, ev.y], dst: [ev.x, ev.y] });
      this.drag = { pin: st.pins.length - 1, x: ev.x, y: ev.y, moved: true, fresh: true };
      cv.drawOverlay();
      return;
    }
    const hit = cv.hitObject(ev.e, ev.x, ev.y);
    if (hit && hit.id !== o.id) { flushXform(app).then(() => app.select(hit.id)); }
  },
  move(ev, cv) {
    const app = cv.app;
    if (this.op) { this.op.apply(ev, { keepRatio: app.settings.keepRatio }); app.render(); return; }
    if (this.skew) {
      const { side, b, orig, items } = this.skew;
      const dx = ev.x - this.skew.x, dy = ev.y - this.skew.y;
      let D;
      if (side === 'n') D = [1, 0, -dx / b.h, 1, (dx * (b.y + b.h)) / b.h, 0];
      else if (side === 's') D = [1, 0, dx / b.h, 1, (-dx * b.y) / b.h, 0];
      else if (side === 'w') D = [1, -dy / b.w, 0, 1, 0, (dy * (b.x + b.w)) / b.w];
      else D = [1, dy / b.w, 0, 1, 0, (-dy * b.x) / b.w];
      items.forEach((x, i) => { x.m = mul(D, orig[i]); });
      app.render();
      return;
    }
    if (!this.drag || !XF) return;
    const st = XF;
    begin(app);
    if (this.drag.pin != null) {
      const p = st.pins[this.drag.pin];
      if (p) { p.dst = [ev.x, ev.y]; this.drag.moved = this.drag.moved || Math.hypot(ev.x - this.drag.x, ev.y - this.drag.y) > 2 / cv.z; }
    } else {
      const i = this.drag.i;
      const old = st.pts[i];
      st.pts[i] = [ev.x, ev.y];
      if (st.kind === 'persp') {
        // perspective: the partner corner on the same edge moves the mirror way
        const mate = { 0: 1, 1: 0, 2: 3, 3: 2 }[i];
        const dx = ev.x - old[0];
        st.pts[mate] = [st.pts[mate][0] - dx, st.pts[mate][1] + (ev.y - old[1])];
      }
    }
    cv.draw();
  },
  up(ev, cv) {
    const app = cv.app;
    if (this.op) { const k = this.op.kind; this.op = null; app.commit(k === 'rot' ? 'تدوير' : k === 'move' ? 'نقل' : 'تحجيم'); app.render({ panels: true }); return; }
    if (this.skew) { this.skew = null; app.commit('إمالة'); app.render({ panels: true }); return; }
    const d = this.drag; this.drag = null;
    // a tap on a pin (no drag) removes it
    if (d?.pin != null && !d.moved && !d.fresh && XF) { XF.pins.splice(d.pin, 1); cv.draw(); }
  },
  cancel() { this.op = null; this.skew = null; this.drag = null; },
};

/** Wire ✓ / ✕ of the preview to the bake. */
export function installXform(app) {
  const apply0 = app.applyPreview.bind(app);
  app.applyPreview = async function () {
    if (this.pending?.kind === 'xform') { this.pending = null; this.emit('preview', null); await bake(this); this.commit('تحويل'); this.render({ panels: true }); return; }
    return apply0();
  };
  const cancel0 = app.cancelPreview.bind(app);
  app.cancelPreview = function () { if (this.pending?.kind === 'xform') XF = null; return cancel0(); };
  app.on('selection', () => { if (XF && app.one?.id !== XF.id) XF = null; });
  app.on('toolExit', (t) => { if (t === 'xform') { if (app.pending?.kind === 'xform') app.applyPreview(); else XF = null; } });
}

export { invert, apply };
