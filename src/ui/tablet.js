// Spec v2, tablet interface (reference: Procreate): tabs on top, the tab's
// tools in a column, layers / properties on the other side (fold with one
// tap), small floating panels that can be dragged and closed, two side
// sliders for brush size and opacity, S Pen options, optional isolation.
import { h, btn, icon } from './dom.js';
import { tr } from './i18n.js';

/* ------------------------------ floating panels ------------------------------ */
const floatPos = {};
export function floatPanel(id, title, content, anchor) {
  document.querySelector(`.floatpanel[data-id="${id}"]`)?.remove();
  const head = h('div', { class: 'fphead' }, h('b', {}, tr(title)),
    btn('close', 'إغلاق', () => el.remove(), { iconOnly: true, class: 'ghost small' }));
  const el = h('div', { class: 'floatpanel', 'data-id': id, role: 'dialog', 'aria-label': tr(title) }, head, content);
  document.body.append(el);
  const r = el.getBoundingClientRect();
  let pos = floatPos[id];
  if (!pos) {
    const a = anchor?.getBoundingClientRect();
    pos = a ? { x: a.left + a.width / 2 - r.width / 2, y: a.bottom + 8 } : { x: (innerWidth - r.width) / 2, y: 90 };
  }
  const place = (p) => {
    p.x = Math.max(4, Math.min(innerWidth - r.width - 4, p.x));
    p.y = Math.max(4, Math.min(innerHeight - 60, p.y));
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
    floatPos[id] = p;
  };
  place(pos);
  // drag by the title bar (finger, pen or mouse)
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const st = { x: e.clientX, y: e.clientY, p: { ...floatPos[id] } };
    head.setPointerCapture(e.pointerId);
    const mv = (ev) => place({ x: st.p.x + ev.clientX - st.x, y: st.p.y + ev.clientY - st.y });
    const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); };
    head.addEventListener('pointermove', mv);
    head.addEventListener('pointerup', up);
  });
  return el;
}

/** Floating colour panel: colour of the selection's fill (or of the pen). */
export function colorFloat(app, anchor) {
  const target = () => {
    const o = app.one;
    if (o?.style?.fills?.[0]?.type === 'solid') return { get: () => o.style.fills[0].color, set: (c) => { o.style.fills[0].color = c; } };
    return { get: () => app.settings.penColor || '#1b1b1b', set: (c) => { app.settings.penColor = c; app.saveSettings?.(); } };
  };
  const swatches = ['#1b1b1b', '#ffffff', '#E6B422', '#b8860b', '#8b0000', '#c0392b', '#0b6e4f', '#1f4e79', '#5b2c6f', '#7f8c8d'];
  const recent = [...new Set([...(app.palette || []), ...swatches])].slice(0, 20);
  const inp = h('input', { type: 'color', value: target().get(), 'aria-label': 'اللون' });
  const apply = (c, final) => {
    const t = target(); t.set(c); inp.value = c;
    if (app.one) { app.render(); if (final) app.commit('لون'); }
  };
  inp.addEventListener('input', () => apply(inp.value, false));
  inp.addEventListener('change', () => apply(inp.value, true));
  const grid = h('div', { class: 'fpswatches' }, recent.map((c) => h('button', {
    type: 'button', class: 'fpsw', style: `background:${c}`, title: c, 'aria-label': c, onClick: () => apply(c, true),
  })));
  return floatPanel('color', 'اللون', h('div', { class: 'fpbody' }, inp, grid), anchor);
}

/* ------------------------------ Procreate side sliders ------------------------------ */
const DRAW = {
  pen: { size: ['penWidth', 14, 1, 120], op: ['penOpacity', 1] },
  eraser: { size: ['eraserSize', 30, 4, 200] },
  knife: null,
};
/** Two vertical sliders at the edge of the canvas (size, opacity) for drawing tools. */
export function sideSliders(app, stage) {
  const wrap = h('div', { class: 'sidesliders', hidden: true });
  stage.append(wrap);
  const make = (label, get, set, min, max) => {
    const fill = h('div', { class: 'vsfill' });
    const knob = h('div', { class: 'vsknob' });
    const val = h('small', {});
    const track = h('div', { class: 'vstrack', role: 'slider', 'aria-label': tr(label), title: tr(label) }, fill, knob);
    const show = () => {
      const v = get(); const k = (v - min) / (max - min);
      fill.style.height = `${k * 100}%`; knob.style.bottom = `calc(${k * 100}% - 9px)`;
      val.textContent = max <= 1 ? `${Math.round(v * 100)}%` : String(Math.round(v));
      track.setAttribute('aria-valuenow', String(v));
    };
    track.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      track.setPointerCapture(e.pointerId);
      // relative drag: the value moves from where it is, never jumps
      const st = { y: e.clientY, v: get(), hgt: track.getBoundingClientRect().height };
      const mv = (ev) => {
        let v = st.v + (st.y - ev.clientY) / st.hgt * (max - min);
        v = Math.max(min, Math.min(max, v));
        set(max <= 1 ? Math.round(v * 100) / 100 : Math.round(v)); show();
      };
      const up = () => { track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); app.saveSettings?.(); };
      track.addEventListener('pointermove', mv);
      track.addEventListener('pointerup', up);
    });
    show();
    return { el: h('div', { class: 'vslider' }, track, val), show };
  };
  const update = () => {
    const cfg = DRAW[app.tool];
    const on = !!cfg && (document.body.classList.contains('tablet') || app.settings.sideSliders);
    wrap.hidden = !on;
    if (!on) return;
    wrap.innerHTML = '';
    const s = app.settings;
    const [k, d, mn, mx] = cfg.size;
    wrap.append(make('الحجم', () => s[k] ?? d, (v) => { s[k] = v; }, mn, mx).el);
    if (cfg.op) { const [ko, dop] = cfg.op; wrap.append(make('الشفافية', () => s[ko] ?? dop, (v) => { s[ko] = v; }, 0.05, 1).el); }
  };
  app.on('tool', update);
  app.on('applyMode', () => setTimeout(update, 0));
  update();
  return { update };
}

/* ------------------------------ top bar extras ------------------------------ */
export function tabletButtons(app, { enterIsolation }) {
  let colB;
  const fold = btn('sidePanel', 'طي اللوحة الجانبية', () => {
    document.body.classList.toggle('sidefold');
    app.settings.sideFold = document.body.classList.contains('sidefold'); app.saveSettings?.();
    setTimeout(() => window.midad.canvas?.draw(), 220);
  }, { iconOnly: true, class: 'wide-only', title: 'إظهار أو طي الطبقات والخصائص' });
  colB = btn('palette', 'اللون', () => colorFloat(app, colB), { iconOnly: true, class: 'tablet-only', title: 'لوحة لون عائمة' });
  const isoB = btn('focus', 'عزل الطبقة', () => {
    if (!app.selection.length) return import('./dom.js').then((m) => m.toast('حدّد طبقة أولًا'));
    enterIsolation(app, { label: 'عزل الطبقة', iso: null, needSel: true, run: () => {} });
  }, { iconOnly: true, class: 'tablet-only', title: 'عزل الطبقة: اعمل عليها وحدها ثم ✓ أو ✕' });
  const penB = btn('penOnly', 'القلم للرسم فقط', () => {
    app.settings.penOnly = !app.settings.penOnly; app.saveSettings?.();
    penB.classList.toggle('active', !!app.settings.penOnly);
    import('./dom.js').then((m) => m.toast(app.settings.penOnly ? 'القلم يرسم، والإصبع يحرّك ويكبّر فقط' : 'الإصبع والقلم يرسمان'));
  }, { iconOnly: true, class: 'tablet-only', active: !!app.settings.penOnly, title: 'S Pen: القلم للرسم فقط، والإصبع للتحريك والتكبير' });
  if (app.settings.sideFold) document.body.classList.add('sidefold');
  return [colB, isoB, penB, fold];
}

export { icon };
