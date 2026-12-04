// Spec v2, phase 4: new tools.
//  - align (to the artboard or to the selection) and equal spacing
//  - roughen (the opposite of smoothing: curves → straight broken lines)
//  - text inside a shape (lines fill the shape, inside its edges)
//  - envelope: the text itself is bent to fill a shape
//  - distort brush: bloat, pinch, twirl, wave, zigzag, crystallize
//  - perspective grid with one, two or three vanishing points (in canvas.js)
// Everything that changes a shape is previewed first (✓ / ✕).
import { registerTool } from './tools/index.js';
import { XformTool, installXform } from './tools/xform.js';
import { PerspTool } from './tools/perspvp.js';
import { registerSection, section } from './ui/panels.js';
import { h, btn, slider, toast } from './ui/dom.js';
import { P, toItem, itemD, worldD, worldBounds, unionBounds } from './core/geometry.js';
import { sampleContours } from './core/warp.js';
import { roughenD, chordFn, envelopeD, fitShapeD, distortPoints, DISTORT_MODES, polyD } from './core/shapetools.js';
import { transformD } from './core/svgpath.js';
import { pathObject, groupObject, clone, translate, mul, uid, I } from './core/model.js';

const V = (cv) => [cv.z, 0, 0, cv.z, cv.tx, cv.ty];

export function install(app) {
  installAlign(app);
  installRoughen(app);
  installInsideShape(app);
  installEnvelope(app);
  installDistort(app);
  installPerspective(app);
}

/* ============================ align ============================ */
export function alignSel(app, how, toBoard = app.settings.alignToBoard ?? (app.selection.length === 1)) {
  const objs = app.selected.filter((o) => !o.locked);
  if (!objs.length) return toast('حدّد عنصرًا أولًا');
  const B = toBoard ? { x: 0, y: 0, w: app.doc.width, h: app.doc.height } : unionBounds(objs.map(worldBounds));
  if (how === 'distH' || how === 'distV') {
    if (objs.length < 3) return toast('التوزيع المتساوي يحتاج ثلاثة عناصر أو أكثر');
    const H = how === 'distH';
    const items = objs.map((o) => ({ o, b: worldBounds(o) })).sort((a, b) => (H ? a.b.x - b.b.x : a.b.y - b.b.y));
    const total = items.reduce((s, it) => s + (H ? it.b.w : it.b.h), 0);
    const first = items[0].b, last = items[items.length - 1].b;
    const span = H ? last.x + last.w - first.x : last.y + last.h - first.y;
    const gap = (span - total) / (items.length - 1);
    let pos = H ? first.x : first.y;
    for (const it of items) {
      const d = pos - (H ? it.b.x : it.b.y);
      it.o.m = mul(H ? translate(d, 0) : translate(0, d), it.o.m);
      pos += (H ? it.b.w : it.b.h) + gap;
    }
  } else {
    for (const o of objs) {
      const b = worldBounds(o);
      const dx = { right: B.x + B.w - (b.x + b.w), centerH: B.x + B.w / 2 - (b.x + b.w / 2), left: B.x - b.x }[how] ?? 0;
      const dy = { top: B.y - b.y, middle: B.y + B.h / 2 - (b.y + b.h / 2), bottom: B.y + B.h - (b.y + b.h) }[how] ?? 0;
      o.m = mul(translate(dx, dy), o.m);
    }
  }
  app.commit('محاذاة');
  app.render({ panels: true });
}

function installAlign(app) {
  registerSection((app, objs) => {
    if (!objs.length) return null;
    const s = app.settings;
    const toBoard = s.alignToBoard ?? (objs.length === 1);
    const b = (ic, label, how) => btn(ic, label, () => alignSel(app, how, toBoard), { iconOnly: true, title: label });
    return section('محاذاة',
      h('div', { class: 'chips' },
        h('button', { type: 'button', class: 'chip' + (toBoard ? ' on' : ''), onClick: () => { s.alignToBoard = true; app.saveSettings?.(); app.render({ panels: true }); } }, 'مع اللوحة'),
        h('button', { type: 'button', class: 'chip' + (!toBoard ? ' on' : ''), disabled: objs.length < 2, onClick: () => { s.alignToBoard = false; app.saveSettings?.(); app.render({ panels: true }); } }, 'مع بعضها')),
      h('div', { class: 'iconrow' },
        b('alignR', 'يمين', 'right'), b('alignCH', 'وسط', 'centerH'), b('alignL', 'يسار', 'left'),
        b('alignT', 'أعلى', 'top'), b('alignCV', 'منتصف', 'middle'), b('alignB', 'أسفل', 'bottom'),
        objs.length > 2 ? b('distH', 'توزيع أفقي متساوٍ', 'distH') : null,
        objs.length > 2 ? b('distV', 'توزيع رأسي متساوٍ', 'distV') : null));
  });
}

/* ============================ roughen ============================ */
function installRoughen(app) {
  registerSection((app, objs) => {
    if (objs.length !== 1 || objs[0].type !== 'path') return null;
    const o = objs[0];
    let base = null, val = 0;
    return section('تخشين',
      h('p', { class: 'hint' }, 'عكس التنعيم: المنحنيات تصير خطوطًا مستقيمة متكسرة، والنقاط الناعمة زوايا. شاهد النتيجة ثم ✓ أو ✕.'),
      slider('التخشين', 0, {
        min: 0, max: 100, unit: '%',
        onInput: (v) => {
          const cur = app.doc.objects.find((x) => x.id === o.id); if (!cur) return;
          if (!app.pending || app.pending.kind !== 'roughen') base = cur.d;
          val = v;
          cur.d = roughenD(base, v);
          app.preview('تخشين', { kind: 'roughen' });
          app.render();
        },
        onChange: () => {},
      }));
  });
}

/* ============================ shape helpers ============================ */
/** The text layer and the shape layer from a two-item selection. */
function textAndShape(app) {
  const s = app.selected;
  if (s.length !== 2) return null;
  const t = s.find((o) => o.type === 'text');
  const sh = s.find((o) => o !== t && o.type !== 'image');
  return t && sh ? { t, sh } : null;
}

/* ============================ text inside a shape ============================ */
export function textInsideShape(t, shapeD, { lines = 0, pad = 6 } = {}) {
  const { chord, box } = chordFn(shapeD);
  const words = (t.text || '').replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  let n = lines || Math.max(1, Math.min(words.length, Math.round(Math.sqrt(words.length * box.h / Math.max(1, box.w)) * 1.6) || 1));
  n = Math.min(n, words.length);
  const padY = box.h * pad / 100;
  const bandH = (box.h - 2 * padY) / n;
  const bands = Array.from({ length: n }, (_, i) => {
    const y = box.y + padY + bandH * (i + 0.5);
    // the narrowest width across the band keeps the text inside the edges
    const cs = [y - bandH * 0.35, y, y + bandH * 0.35].map(chord);
    const x0 = Math.max(...cs.map((c) => c[0])), x1 = Math.min(...cs.map((c) => c[1]));
    const padX = (x1 - x0) * pad / 100;
    return { y, x0: x0 + padX, x1: x1 - padX, w: Math.max(1, x1 - x0 - 2 * padX) };
  });
  // share the words out in proportion to each line's width
  const chars = words.reduce((s, w) => s + w.length + 1, 0);
  const sumW = bands.reduce((s, b) => s + b.w, 0);
  const out = []; let wi = 0;
  bands.forEach((b, i) => {
    const left = n - i - 1;
    const target = chars * b.w / sumW;
    const line = [];
    let c = 0;
    while (wi < words.length - left && (line.length === 0 || c + words[wi].length / 2 < target)) { c += words[wi].length + 1; line.push(words[wi++]); }
    out.push(line.join(' '));
  });
  if (wi < words.length) out[out.length - 1] += ' ' + words.slice(wi).join(' ');
  const kids = out.map((line, i) => {
    const b = bands[i];
    const c = { ...clone(t), id: uid('t'), text: line, m: I.slice(), onPath: null, name: line };
    const wb = worldBounds(c);
    if (!wb || !wb.w) return null;
    const k = Math.min(b.w / wb.w, (bandH * 0.92) / wb.h);
    c.m = [k, 0, 0, k, (b.x0 + b.x1) / 2 - k * (wb.x + wb.w / 2), b.y - k * (wb.y + wb.h / 2)];
    return c;
  }).filter(Boolean);
  return groupObject(kids, { name: 'نص داخل شكل' });
}

function installInsideShape(app) {
  registerSection((app, objs) => {
    const ts = textAndShape(app);
    if (!ts) return null;
    const s = app.settings;
    const run = () => {
      if (app.pending?.kind === 'inside') app.cancelPreview();
      const pair = textAndShape(app); if (!pair) return toast('حدّد نصًّا وشكلًا معًا');
      let g;
      try { g = textInsideShape(pair.t, worldD(pair.sh), { lines: s.insideLines || 0, pad: s.insidePad ?? 6 }); } catch (e) { console.error(e); }
      if (!g) return toast('تعذّر توزيع النص داخل الشكل', 'error');
      const i = app.doc.objects.findIndex((o) => o.id === pair.t.id);
      app.doc.objects.splice(i, 1, g);
      pair.sh.visible = false; // the shape is the frame: hidden, still in the layers
      app.selection = [g.id];
      app.preview('الكتابة داخل شكل', { kind: 'inside' });
      app.render();
    };
    return section('الكتابة داخل شكل',
      h('p', { class: 'hint' }, 'حدّد نصًّا وشكلًا مغلقًا معًا، فيُكتب النص داخل الشكل وضمن حدوده، سطرًا تحت سطر. الشكل يصير إطارًا مخفيًا ويبقى في الطبقات.'),
      slider('عدد الأسطر (0 تلقائي)', s.insideLines || 0, { min: 0, max: 12, onInput: (v) => { s.insideLines = v; }, onChange: () => app.saveSettings?.() }),
      slider('الهامش', s.insidePad ?? 6, { min: 0, max: 25, unit: '%', onInput: (v) => { s.insidePad = v; }, onChange: () => app.saveSettings?.() }),
      h('div', { class: 'brow' }, btn('check', 'اكتب داخل الشكل', run, { class: 'primary small' })));
  });
}

/* ============================ «تطويع» ============================ */
/** Fit a text (or any layer) into a shape's silhouette, shown as a preview. */
export function fitIntoShape(app, t, sh) {
  if (!t || !sh || t.id === sh.id) return toast('الشكل');
  let d;
  try { d = fitShapeD(worldD(t), worldD(sh)); } catch (e) { console.error(e); }
  if (!d) return toast('تعذّر', 'error');
  const p = pathObject(d, { name: (t.name || 'نص') + ' (مطوّع)', style: clone(t.style || {}), live: app.settings.keepLive !== false ? clone(t) : null });
  const i = app.doc.objects.findIndex((o) => o.id === t.id);
  if (i < 0) return;
  app.doc.objects.splice(i, 1, p);
  sh.visible = false; // the shape is used up: hidden, still in the layers
  app.selection = [p.id];
  app.preview('تطويع', { kind: 'fit' });
  app.render({ panels: true });
}

/** «تطويع» button: two layers chosen → fit now; one → the next tap picks the shape. */
export function fitCommand(app) {
  const sel = app.selected;
  if (sel.length === 2) {
    const t = sel.find((o) => o.type === 'text') || sel[1];
    return fitIntoShape(app, t, sel.find((o) => o !== t));
  }
  const t = app.one;
  if (!t) return toast('اختر نصًّا');
  app.toolState.pickObj = (hit) => fitIntoShape(app, app.findDeep(t.id), hit);
  toast('الشكل');
}

/* ============================ envelope ============================ */
function installEnvelope(app) {
  registerSection((app, objs) => {
    const ts = textAndShape(app) || (objs.length === 2 && objs.every((o) => o.type !== 'image') ? { t: objs[1], sh: objs[0] } : null);
    if (!ts) return null;
    const run = () => {
      const pair = textAndShape(app) || { t: app.selected[1], sh: app.selected[0] };
      let d;
      try { d = envelopeD(worldD(pair.t), worldD(pair.sh)); } catch (e) { console.error(e); }
      if (!d) return toast('تعذّر تطويع النص في الشكل', 'error');
      const p = pathObject(d, { name: (pair.t.name || 'نص') + ' (مطوّع)', style: clone(pair.t.style || {}), live: app.settings.keepLive !== false ? clone(pair.t) : null });
      const i = app.doc.objects.findIndex((o) => o.id === pair.t.id);
      app.doc.objects.splice(i, 1, p);
      pair.sh.visible = false; // the envelope shape is used up (still in the layers, hidden)
      app.selection = [p.id];
      app.preview('تطويع النص في شكل', { kind: 'envelope' });
      app.render();
    };
    return section('تطويع النص في شكل',
      h('p', { class: 'hint' }, 'حدّد نصًّا وشكلًا معًا: يتشوّه النص نفسه ليملأ الشكل (Envelope). الشكل يُخفى بعدها ويبقى في الطبقات.'),
      h('div', { class: 'brow' }, btn('warp', 'طوّع النص في الشكل', run, { class: 'primary small' })));
  });
}

/* ============================ distort brush ============================ */
export const DistortTool = {
  id: 'distort',
  wantsCoalesced: true,
  down(ev, cv) {
    const app = cv.app, o = app.one;
    if (!o || o.type === 'image' || o.locked) { toast('حدّد شكلًا أو نصًّا ثم مرّر الفرشاة عليه'); return; }
    const d = worldD(o);
    if (!d) return;
    const b = worldBounds(o);
    this.st = { id: o.id, cont: sampleContours(d, Math.max(0.5, Math.max(b.w, b.h) / 600)) };
    this.hide = new Set([o.id]);
    this.at = [ev.x, ev.y];
    // holding the brush still keeps working, as in Illustrator
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (this.st) this.dab(cv); else clearInterval(this.timer); }, 50);
    this.dab(cv);
  },
  dab(cv) {
    const s = cv.app.settings;
    const r = (s.distortSize || 60) / cv.z;
    distortPoints(this.st.cont, this.at, r, s.distortMode || 'bloat', (s.distortStrength ?? 50) / 100);
    cv.draw();
  },
  move(ev, cv) {
    const prev = this.at;
    this.at = [ev.x, ev.y];
    if (!this.st) { cv.drawOverlay(); return; }
    const r = (cv.app.settings.distortSize || 60) / cv.z;
    if (prev && Math.hypot(ev.x - prev[0], ev.y - prev[1]) < r * 0.05) return;
    this.dab(cv);
  },
  hover(ev, cv) { this.at = [ev.x, ev.y]; cv.drawOverlay(); },
  hiddenIds() { return this.st ? this.hide : null; },
  up(ev, cv) {
    clearInterval(this.timer);
    const st = this.st; this.st = null;
    if (!st) return;
    const app = cv.app;
    const o = app.doc.objects.find((x) => x.id === st.id);
    if (!o) return;
    let d = polyD(st.cont);
    const mode = app.settings.distortMode || 'bloat';
    if (mode !== 'zigzag' && mode !== 'crystal') {
      const it = toItem(d);
      const kids = it.className === 'CompoundPath' ? it.children : [it];
      for (const c of kids) if (c.segments.length > 6) c.simplify(0.15);
      d = itemD(it);
    }
    const p = pathObject(d, { name: (o.name || 'شكل').replace(/ \(مُشوّه\)$/, '') + ' (مُشوّه)', style: clone(o.style || {}), live: o.type === 'path' ? o.live || null : (app.settings.keepLive !== false ? clone(o.live || o) : null) });
    p.id = o.type === 'path' ? o.id : p.id;
    app.replace(o.id, p);
    app.selection = [p.id];
    app.commit('تشويه بالفرشاة');
    app.render({ panels: true });
  },
  cancel(cv) { clearInterval(this.timer); this.st = null; cv.draw(); },
  overlay(cv) {
    let s = '';
    if (this.st) s += `<path d="${transformD(polyD(this.st.cont), V(cv))}" fill="${cv.app.one?.style?.fills?.[0]?.color || '#1b1b1b'}" fill-opacity=".85" stroke="#2f9bff" stroke-width="1"/>`;
    if (this.at) {
      const [x, y] = [this.at[0] * cv.z + cv.tx, this.at[1] * cv.z + cv.ty];
      s += `<circle cx="${x}" cy="${y}" r="${(cv.app.settings.distortSize || 60)}" fill="none" stroke="#E6B422" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    }
    return s;
  },
};

function installDistort(app) {
  registerTool(DistortTool, null);
  registerTool(XformTool, null);
  registerTool(PerspTool, null);
  installXform(app);
  registerSection((app, objs) => {
    if (app.tool !== 'distort') return null;
    const s = app.settings;
    const mode = s.distortMode || 'bloat';
    return section('تشويه بالفرشاة',
      h('div', { class: 'chips' }, DISTORT_MODES.map(([k, l]) => h('button', { type: 'button', class: 'chip' + (k === mode ? ' on' : ''), onClick: () => { s.distortMode = k; app.saveSettings?.(); app.render({ panels: true }); } }, l))),
      slider('حجم الفرشاة', s.distortSize || 60, { min: 10, max: 300, onInput: (v) => { s.distortSize = v; }, onChange: () => app.saveSettings?.() }),
      slider('القوة', s.distortStrength ?? 50, { min: 1, max: 100, unit: '%', onInput: (v) => { s.distortStrength = v; }, onChange: () => app.saveSettings?.() }),
      h('p', { class: 'hint' }, objs.length === 1 ? 'مرّر الفرشاة على المنطقة المراد تشويهها. كل مرة خطوة تراجع واحدة.' : 'حدّد شكلًا أو نصًّا أولًا.'));
  });
}

/* ============================ perspective grid ============================ */
function installPerspective(app) {
  registerSection((app, objs) => {
    if (objs.length || !app.settings.persp) return null;
    const s = app.settings;
    const n = s.perspMode || 1;
    return section('شبكة المنظور',
      h('div', { class: 'chips' }, [[1, 'نقطة واحدة'], [2, 'نقطتان'], [3, 'ثلاث نقاط']].map(([k, l]) => h('button', { type: 'button', class: 'chip' + (k === n ? ' on' : ''), onClick: () => { s.perspMode = k; app.saveSettings?.(); window.midad.canvas?.draw(); app.render({ panels: true }); } }, l))),
      slider('خط الأفق', Math.round((s.perspHorizon ?? 0.4) * 100), { min: 5, max: 95, unit: '%', onInput: (v) => { s.perspHorizon = v / 100; window.midad.canvas?.draw(); }, onChange: () => app.saveSettings?.() }),
      h('p', { class: 'hint' }, 'مساعدة بصرية للرسم، لا تُصدَّر.'));
  });
}

export { P };
