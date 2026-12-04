// The drawing stage: SVG renderer, pan/zoom (mouse, wheel, pinch), rulers,
// guides, grid, reference image, and pointer dispatch to the active tool.
import { renderObject } from '../core/render.js';
import { worldBounds, unionBounds } from '../core/geometry.js';
import { mul } from '../core/model.js';

const NS = 'http://www.w3.org/2000/svg';
const RULER = 22;

/** The 1–3 vanishing points of the perspective grid (doc units). */
export function perspPoints(s, W, H) {
  const n = s.perspMode || 1;
  const def = { 1: [[W / 2, H * 0.4]], 2: [[-W * 0.08, H * 0.4], [W * 1.08, H * 0.4]], 3: [[-W * 0.08, H * 0.35], [W * 1.08, H * 0.35], [W / 2, H * 1.3]] }[n];
  const saved = s.perspVP?.[n];
  return def.map((p, i) => (saved?.[i] ? saved[i].slice() : p));
}

export class Canvas {
  constructor(app, host, tools) {
    this.app = app;
    this.tools = tools;
    this.host = host;
    this.z = 0.5; this.tx = 0; this.ty = 0;
    this.pointers = new Map();
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.id = 'canvas';
    this.svg.setAttribute('tabindex', '0');
    this.svg.innerHTML = `
      <defs>
        <pattern id="checker" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#fff"/><rect width="8" height="8" fill="#e9e6e1"/><rect x="8" y="8" width="8" height="8" fill="#e9e6e1"/></pattern>
        <filter id="boardShadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="2" stdDeviation="6" flood-opacity=".25"/></filter>
      </defs>
      <g id="viewport">
        <rect id="board" filter="url(#boardShadow)"/>
        <rect id="boardbg"/>
        <g id="refimg"></g>
        <g id="gridlayer"></g>
        <g id="content"></g>
        <g id="guides"></g>
      </g>
      <g id="overlay"></g>
      <g id="rulers"></g>`;
    host.append(this.svg);
    this.vp = this.svg.querySelector('#viewport');
    this.content = this.svg.querySelector('#content');
    this.overlay = this.svg.querySelector('#overlay');
    this.rulersG = this.svg.querySelector('#rulers');
    this.guidesG = this.svg.querySelector('#guides');
    this.gridG = this.svg.querySelector('#gridlayer');
    this.refG = this.svg.querySelector('#refimg');
    this.bind();
    this.raf = 0;
    app.on('render', () => this.schedule());
    app.on('project', () => requestAnimationFrame(() => this.fit()));
    new ResizeObserver(() => { this.schedule(); }).observe(host);
  }

  get tool() { return this.tools[this.app.tool] || this.tools.select; }

  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  toDoc(sx, sy) { return [(sx - this.tx) / this.z, (sy - this.ty) / this.z]; }
  toScreen(x, y) { return [x * this.z + this.tx, y * this.z + this.ty]; }

  fit() {
    const r = this.host.getBoundingClientRect();
    const { width: W, height: H } = this.app.doc;
    const pad = 40;
    this.z = Math.min((r.width - pad * 2) / W, (r.height - pad * 2) / H) || 0.5;
    this.tx = (r.width - W * this.z) / 2;
    this.ty = (r.height - H * this.z) / 2;
    this.draw();
  }

  zoomAt(factor, sx, sy) {
    const nz = Math.min(64, Math.max(0.02, this.z * factor));
    const k = nz / this.z;
    this.tx = sx - (sx - this.tx) * k;
    this.ty = sy - (sy - this.ty) * k;
    this.z = nz;
    this.draw();
    this.app.emit('zoom', this.z);
  }

  draw() {
    const { doc } = this.app;
    this.vp.setAttribute('transform', `matrix(${this.z} 0 0 ${this.z} ${this.tx} ${this.ty})`);
    for (const id of ['board', 'boardbg']) {
      const r = this.svg.querySelector('#' + id);
      r.setAttribute('width', doc.width); r.setAttribute('height', doc.height);
    }
    this.svg.querySelector('#board').setAttribute('fill', 'url(#checker)');
    this.svg.querySelector('#boardbg').setAttribute('fill', doc.background || 'none');
    // reference image (never exported)
    const ref = doc.reference;
    this.refG.innerHTML = ref && ref.visible !== false
      ? `<image href="${ref.src}" x="${ref.x || 0}" y="${ref.y || 0}" width="${ref.w}" height="${ref.h}" opacity="${ref.opacity ?? 0.35}" preserveAspectRatio="none" style="pointer-events:none"/>` : '';
    // content
    const hidden = this.tool.hiddenIds?.(this.app) || null;
    this.content.innerHTML = doc.objects.map((o) => (hidden?.has(o.id) ? '' : renderObject(o))).join('');
    // isolation page: the rest of the design is shown as a faint ghost
    const iso = this.app.iso;
    if (iso) {
      const keep = new Set([...(iso.sel || []), ...this.app.selection]);
      const ghost = this.app.settings.isoGhost ?? 0.3;
      for (const el of this.content.children) if (el.dataset?.id && !keep.has(el.dataset.id) && (!iso.ids || iso.ids.has(el.dataset.id))) { el.style.opacity = String(ghost); el.style.pointerEvents = 'none'; }
    }
    this.drawGrid();
    this.drawGuides();
    this.drawOverlay();
    this.drawRulers();
    this.app.emit('view');
  }

  drawGrid() {
    const s = this.app.settings;
    const { width: W, height: H } = this.app.doc;
    const sw = 1 / this.z;
    let persp = '';
    if (s.persp) {
      // vanishing points set by hand (4 Dec): dragged with the perspective tool
      const n = s.perspMode || 1;
      const vps = perspPoints(s, W, H);
      let d = '';
      const L = Math.max(W, H) * 6;
      const fan = ([vx, vy], count) => {
        const ang = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => Math.atan2(y - vy, x - vx));
        const inside = vx > 0 && vx < W && vy > 0 && vy < H;
        let a0, a1;
        if (inside) { a0 = -Math.PI; a1 = Math.PI; } else {
          // the smallest arc that holds every corner
          const sorted = ang.slice().sort((p, q) => p - q);
          let best = null;
          for (let i = 0; i < 4; i++) { const lo = sorted[i], hi = sorted[(i + 3) % 4] + (i ? 2 * Math.PI : 0); if (!best || hi - lo < best[1] - best[0]) best = [lo, hi]; }
          [a0, a1] = best;
        }
        for (let i = 0; i <= count; i++) { const a = a0 + ((a1 - a0) * i) / count; d += `M${vx},${vy} L${vx + Math.cos(a) * L},${vy + Math.sin(a) * L} `; }
      };
      if (n >= 2) { const [p, q] = vps; const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; d += `M${p[0] - (dx / l) * L},${p[1] - (dy / l) * L} L${q[0] + (dx / l) * L},${q[1] + (dy / l) * L} `; }
      else d += `M${-L},${vps[0][1]} L${L},${vps[0][1]} `;
      vps.forEach((p) => fan(p, n === 1 ? 24 : 16));
      if (n === 1) for (let k = 1; k <= 10; k++) { const t = Math.pow(k / 10, 2); const y = vps[0][1] + (H - vps[0][1]) * t; d += `M0,${y} L${W},${y} `; }
      if (n === 2) for (let i = 0; i <= 10; i++) { const x = (i * W) / 10; d += `M${x},0 L${x},${H} `; }
      persp = `<path d="${d}" fill="none" stroke="#e08a1e" stroke-opacity=".55" stroke-width="${sw}" style="pointer-events:none"/>`;
    }
    if (!s.grid) { this.gridG.innerHTML = persp ? `<svg overflow="hidden" width="${W}" height="${H}">${persp}</svg>` : ''; return; }
    const g = s.gridSize;
    this.gridG.innerHTML = `<svg overflow="hidden" width="${W}" height="${H}">${persp}</svg><defs><pattern id="gridp" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><path d="M${g},0 V${g} H0" fill="none" stroke="#3b82f6" stroke-opacity=".28" stroke-width="${sw}"/></pattern></defs><rect width="${W}" height="${H}" fill="url(#gridp)" style="pointer-events:none"/>`;
  }

  drawGuides() {
    const sw = 1 / this.z;
    const big = 1e5;
    this.guidesG.innerHTML = (this.app.doc.guides || []).map((g, i) => (g.axis === 'x'
      ? `<line x1="${g.pos}" y1="${-big}" x2="${g.pos}" y2="${big}" stroke="#e0368a" stroke-width="${sw}"/><line data-guide="${i}" x1="${g.pos}" y1="${-big}" x2="${g.pos}" y2="${big}" stroke="transparent" stroke-width="${sw * 16}"/>`
      : `<line x1="${-big}" y1="${g.pos}" x2="${big}" y2="${g.pos}" stroke="#e0368a" stroke-width="${sw}"/><line data-guide="${i}" x1="${-big}" y1="${g.pos}" x2="${big}" y2="${g.pos}" stroke="transparent" stroke-width="${sw * 16}"/>`)).join('');
  }

  drawOverlay() {
    const t = this.tool;
    let ov = '';
    try { ov = t.overlay ? t.overlay(this) || '' : ''; } catch (err) { console.error(err); }
    this.overlay.innerHTML = ov;
  }

  drawRulers() {
    if (!this.app.settings.rulers) { this.rulersG.innerHTML = ''; return; }
    const r = this.host.getBoundingClientRect();
    const W = r.width, H = r.height;
    // tick step in doc units so that ticks are ≥ 60px apart
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    const step = steps.find((s) => s * this.z >= 60) || 10000;
    let out = `<rect x="0" y="0" width="${W}" height="${RULER}" class="ruler" data-ruler="y"/><rect x="${W - RULER}" y="0" width="${RULER}" height="${H}" class="ruler" data-ruler="x"/>`;
    const [x0] = this.toDoc(0, 0); const [x1] = this.toDoc(W, 0);
    for (let v = Math.floor(x0 / step) * step; v <= x1; v += step) {
      const [sx] = this.toScreen(v, 0);
      out += `<line x1="${sx}" y1="${RULER - 8}" x2="${sx}" y2="${RULER}" class="tick"/><text x="${sx + 3}" y="12" class="rtext">${v}</text>`;
      for (let k = 1; k < 5; k++) { const mx = sx + (step * this.z * k) / 5; out += `<line x1="${mx}" y1="${RULER - 4}" x2="${mx}" y2="${RULER}" class="tick"/>`; }
    }
    const [, y0] = this.toDoc(0, 0); const [, y1] = this.toDoc(0, H);
    for (let v = Math.floor(y0 / step) * step; v <= y1; v += step) {
      const [, sy] = this.toScreen(0, v);
      out += `<line x1="${W - RULER}" y1="${sy}" x2="${W - RULER + 8}" y2="${sy}" class="tick"/><text x="${W - 4}" y="${sy + 3}" class="rtext" text-anchor="end" transform="rotate(-90 ${W - 11} ${sy})">${v}</text>`;
    }
    out += `<rect x="${W - RULER}" y="0" width="${RULER}" height="${RULER}" class="ruler corner"/>`;
    this.rulersG.innerHTML = out;
  }

  /** Top-most object under a doc point (paint hit first, then bbox). */
  hitObject(e, x, y) {
    const el = e?.target?.closest?.('#content [data-id]');
    if (el) {
      // climb to top-level object
      let top = el;
      while (top.parentElement && top.parentElement.id !== 'content') top = top.parentElement.closest('[data-id]') || top.parentElement;
      const id = top.getAttribute('data-id');
      const o = this.app.doc.objects.find((q) => q.id === id);
      if (o && !o.locked) return o;
    }
    const tol = 6 / this.z;
    const objs = this.app.doc.objects;
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (o.visible === false || o.locked) continue;
      const b = worldBounds(o);
      if (x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol) return o;
    }
    return null;
  }

  selectionBounds() {
    return unionBounds(this.app.selected.map(worldBounds));
  }

  /** Snap a moving bbox to guides, artboard and grid. Returns [dx,dy] correction + lines. */
  snapBox(b) {
    const s = this.app.settings;
    if (!s.snap) return { dx: 0, dy: 0, lines: [] };
    const { width: W, height: H } = this.app.doc;
    const th = 8 / this.z;
    const xs = [0, W / 2, W, ...(this.app.doc.guides || []).filter((g) => g.axis === 'x').map((g) => g.pos)];
    const ys = [0, H / 2, H, ...(this.app.doc.guides || []).filter((g) => g.axis === 'y').map((g) => g.pos)];
    const bx = [b.x, b.x + b.w / 2, b.x + b.w];
    const by = [b.y, b.y + b.h / 2, b.y + b.h];
    let best = { dx: 0, dy: 0, lx: null, ly: null };
    let mx = th, my = th;
    for (const c of xs) for (const v of bx) if (Math.abs(c - v) < mx) { mx = Math.abs(c - v); best.dx = c - v; best.lx = c; }
    for (const c of ys) for (const v of by) if (Math.abs(c - v) < my) { my = Math.abs(c - v); best.dy = c - v; best.ly = c; }
    if (s.grid) {
      const g = s.gridSize;
      if (best.lx == null) best.dx = Math.round(b.x / g) * g - b.x;
      if (best.ly == null) best.dy = Math.round(b.y / g) * g - b.y;
    }
    const lines = [];
    if (best.lx != null) lines.push({ axis: 'x', pos: best.lx });
    if (best.ly != null) lines.push({ axis: 'y', pos: best.ly });
    return { dx: best.dx, dy: best.dy, lines };
  }

  /** Run a tool handler; a failing tool never freezes the canvas. */
  safe(name, ev) {
    try { this.tool[name]?.(ev, this); } catch (err) {
      console.error(err);
      try { this.tool.cancel?.(this); } catch { /* ignore */ }
      this.drag = null;
      window.dispatchEvent(new ErrorEvent('error', { error: err, message: String(err) }));
    }
  }

  ev(e) {
    const r = this.svg.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [x, y] = this.toDoc(sx, sy);
    return { x, y, sx, sy, e, target: e.target, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, pressure: e.pressure, pointerType: e.pointerType, button: e.button };
  }

  bind() {
    const svg = this.svg;
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener('pointerdown', (e) => {
      svg.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.tapTrack(e);
      if (this.pointers.size === 2) {
        this.tool.cancel?.(this);
        if (this.drag?.kind === 'tool') this.app.revert();
        this.drag = null;
        this.gesture = this.startPinch(e);
        return;
      }
      if (this.pointers.size > 2) { this.gesture = { move() {}, end() {} }; return; }
      const ev = this.ev(e);
      // rulers → new guide
      const ruler = e.target.closest?.('[data-ruler]');
      if (ruler && !ruler.classList.contains('corner')) {
        const axis = ruler.getAttribute('data-ruler');
        this.app.doc.guides.push({ axis, pos: axis === 'x' ? ev.x : ev.y });
        this.drag = { kind: 'guide', index: this.app.doc.guides.length - 1 };
        return;
      }
      const guide = e.target.closest?.('[data-guide]');
      if (guide && (this.app.tool === 'select' || this.app.tool === 'pan')) {
        this.drag = { kind: 'guide', index: +guide.getAttribute('data-guide') };
        return;
      }
      // right button: leave it to the context menu (it selects what is under the pointer)
      if (e.button === 2) return;
      // middle mouse / space / pan tool → pan
      // S Pen option: the pen draws, a finger only pans (two fingers still zoom)
      const fingerPans = this.app.settings.penOnly && e.pointerType === 'touch' && this.app.tool !== 'select';
      if (e.button === 1 || this.spaceDown || this.app.tool === 'pan' || fingerPans) {
        this.drag = { kind: 'pan', sx: ev.sx, sy: ev.sy, tx: this.tx, ty: this.ty };
        return;
      }
      this.drag = { kind: 'tool' };
      this.safe('down', ev);
    });
    svg.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.tapMove(e);
      if (this.gesture) { this.gesture.move(); return; }
      const ev = this.ev(e);
      if (!this.drag) { this.safe('hover', ev); return; }
      if (this.drag.kind === 'pan') {
        this.tx = this.drag.tx + ev.sx - this.drag.sx;
        this.ty = this.drag.ty + ev.sy - this.drag.sy;
        this.draw();
      } else if (this.drag.kind === 'guide') {
        const g = this.app.doc.guides[this.drag.index];
        if (g) { g.pos = g.axis === 'x' ? ev.x : ev.y; this.drawGuides(); }
        this.drag.lastScreen = ev;
      } else if (this.drag.kind === 'tool') {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        if (evs.length > 1 && this.tool.wantsCoalesced) for (const ce of evs) this.safe('move', this.ev(ce));
        else this.safe('move', ev);
      }
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      const tap = this.tapEnd(e);
      if (this.gesture) { if (this.pointers.size === 0) { this.gesture.end?.(); this.gesture = null; } return; }
      if (tap === 'long') { this.drag = null; return; }
      const d = this.drag;
      this.drag = null;
      if (!d) return;
      const ev = this.ev(e);
      if (d.kind === 'guide') {
        const g = this.app.doc.guides[d.index];
        const r = this.host.getBoundingClientRect();
        // dropped back on the ruler → delete
        if (g && ((g.axis === 'y' && ev.sy < RULER) || (g.axis === 'x' && ev.sx > r.width - RULER))) this.app.doc.guides.splice(d.index, 1);
        this.app.commit('دليل');
        this.draw();
      } else if (d.kind === 'tool') this.safe('up', ev);
    };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', (e) => { this.pointers.delete(e.pointerId); this.tool.cancel?.(this); this.drag = null; this.tap = null; clearTimeout(this.longT); if (!this.pointers.size) this.gesture = null; });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      // Touchpad pinch arrives as ctrl+wheel; a classic mouse wheel sends
      // large integer steps with no horizontal part → zoom. Touchpad
      // two-finger scroll (small/fractional deltas) → pan.
      const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      if (e.ctrlKey || e.metaKey || (mouseWheel && !e.shiftKey)) {
        this.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey && !mouseWheel ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
      } else {
        this.tx -= e.shiftKey ? e.deltaY : e.deltaX; this.ty -= e.shiftKey ? 0 : e.deltaY; this.draw();
      }
    }, { passive: false });
    svg.addEventListener('dblclick', (e) => { const ev = this.ev(e); this.safe('dbl', ev); });
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !isTyping(e)) { this.spaceDown = true; } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') this.spaceDown = false; });
  }

  /* ---------------- gestures (التصحيحات الموحّدة §4) ----------------
   * a quick tap with two fingers = undo, with three = redo; a quick pinch fits
   * the artboard; a slow pinch zooms; two fingers on the selected element scale
   * and rotate it; a long press with one finger opens the context menu. */
  gesturesOn() { return this.app.settings.gestures !== false; }
  tapTrack(e) {
    if (e.pointerType !== 'touch') return;
    if (this.pointers.size === 1) {
      this.tap = { t: performance.now(), n: 1, start: new Map([[e.pointerId, [e.clientX, e.clientY]]]), moved: false };
      clearTimeout(this.longT);
      this.longT = setTimeout(() => {
        const t = this.tap;
        if (!t || t.moved || t.n !== 1 || this.pointers.size !== 1 || !this.gesturesOn()) return;
        t.long = true;
        if (this.drag?.kind === 'tool') { this.tool.cancel?.(this); this.app.revert(); }
        this.drag = null;
        navigator.vibrate?.(15);
        this.app.emit('longpress', { clientX: e.clientX, clientY: e.clientY, pointerType: 'touch', target: e.target });
      }, 550);
    } else if (this.tap) { this.tap.n = Math.max(this.tap.n, this.pointers.size); this.tap.start.set(e.pointerId, [e.clientX, e.clientY]); clearTimeout(this.longT); }
  }
  tapMove(e) {
    const t = this.tap; if (!t) return;
    const p = t.start.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) > 12) { t.moved = true; clearTimeout(this.longT); }
  }
  tapEnd() {
    const t = this.tap;
    if (!t) return null;
    if (this.pointers.size) return t.long ? 'long' : null;
    this.tap = null; clearTimeout(this.longT);
    if (t.long) return 'long';
    if (!this.gesturesOn() || t.moved || performance.now() - t.t > 300) return null;
    if (t.n === 2 && !t.pinched) { this.app.undo(); flash('↶'); return 'undo'; }
    if (t.n === 3) { this.app.redo(); flash('↷'); return 'redo'; }
    return null;
  }

  startPinch(e) {
    const pts = () => [...this.pointers.values()];
    const r = this.svg.getBoundingClientRect();
    const [a, b] = pts();
    const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const ang0 = Math.atan2(b.y - a.y, b.x - a.x);
    const c0 = [(a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top];
    const z0 = this.z, tx0 = this.tx, ty0 = this.ty;
    const t0 = performance.now();
    this.drag = null;
    // two fingers on the selected element (touch): scale and rotate it
    const sel = this.app.selected.filter((o) => !o.locked);
    const [dx0, dy0] = this.toDoc(c0[0], c0[1]);
    const onSel = e?.pointerType === 'touch' && sel.length && this.app.tool === 'select' && sel.some((o) => { const bb = worldBounds(o); const pad = 24 / this.z; return dx0 >= bb.x - pad && dx0 <= bb.x + bb.w + pad && dy0 >= bb.y - pad && dy0 <= bb.y + bb.h + pad; });
    if (onSel) {
      const base = sel.map((o) => o.m.slice());
      let moved = false;
      return {
        move: () => {
          const [p, q] = pts(); if (!q) return;
          const k = (Math.hypot(p.x - q.x, p.y - q.y) || 1) / d0;
          const rot = Math.atan2(q.y - p.y, q.x - p.x) - ang0;
          const c = this.toDoc((p.x + q.x) / 2 - r.left, (p.y + q.y) / 2 - r.top);
          if (Math.abs(k - 1) > 0.02 || Math.abs(rot) > 0.02) moved = true;
          if (this.tap) this.tap.pinched = moved;
          const cos = Math.cos(rot) * k, sin = Math.sin(rot) * k;
          // about the first centre, then follow the fingers
          const M = [cos, sin, -sin, cos, c[0] - (cos * dx0 - sin * dy0), c[1] - (sin * dx0 + cos * dy0)];
          sel.forEach((o, i) => { o.m = mul(M, base[i]); });
          this.app.render();
        },
        end: () => { if (moved) { this.app.commit('تحجيم وتدوير'); this.app.render({ panels: true }); } },
      };
    }
    return {
      move: () => {
        const [p, q] = pts();
        if (!q) return;
        const d = Math.hypot(p.x - q.x, p.y - q.y) || 1;
        const c = [(p.x + q.x) / 2 - r.left, (p.y + q.y) / 2 - r.top];
        const nz = Math.min(64, Math.max(0.02, (z0 * d) / d0));
        if (this.tap && (Math.abs(d / d0 - 1) > 0.08 || Math.hypot(c[0] - c0[0], c[1] - c0[1]) > 12)) this.tap.pinched = true;
        // keep the doc point under the initial centre under the current centre
        const docX = (c0[0] - tx0) / z0, docY = (c0[1] - ty0) / z0;
        this.z = nz; this.tx = c[0] - docX * nz; this.ty = c[1] - docY * nz;
        this.lastPinch = d / d0;
        this.draw();
        this.app.emit('zoom', this.z);
      },
      end: () => {
        // a quick pinch (in or out, released within 300 ms) fits the artboard
        const k = this.lastPinch || 1; this.lastPinch = 1;
        if (this.gesturesOn() && performance.now() - t0 < 300 && (k > 1.25 || k < 0.8)) { this.fit(); flash('⤢'); }
      },
    };
  }
}

/** A tiny sign that a gesture did something (↶ ↷ ⤢). */
function flash(ch) {
  const el = document.createElement('div');
  el.className = 'gflash'; el.textContent = ch;
  document.body.append(el);
  setTimeout(() => el.remove(), 600);
}

export const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
