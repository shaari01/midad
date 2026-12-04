// «تعبئة» (Ali, 4 Dec): one tool with four pages — colour, gradient, pattern,
// stroke. Each page shows only its own controls; no names, no number boxes.
import { h, icon, slider, colorInput } from './dom.js';
import { PATTERNS } from '../core/render.js';

const S = (app) => app.selected.filter((o) => o.style);
const first = (app) => S(app)[0]?.style;
const solidOf = (f) => (f?.type === 'solid' ? f.color : f?.stops?.[0]?.color || f?.color || '#111111');

function setFill(app, make) {
  S(app).forEach((o) => {
    const st = o.style;
    st.fills = st.fills?.length ? st.fills : [{ type: 'solid', color: '#111111', opacity: 1 }];
    st.fills[0] = make(st.fills[0]);
  });
}

/* ------------------------------ colour ------------------------------ */
export function colourPage(app) {
  const st = first(app);
  const cur = solidOf(st?.fills?.[0]);
  const set = (c) => setFill(app, (f) => ({ type: 'solid', color: c, opacity: f.opacity ?? 1 }));
  return h('div', { class: 'fillpage' },
    colorInput(cur, (c) => { set(c); app.commit('لون'); app.render(); }, { onInput: (c) => { set(c); app.render(); } }));
}

/* ------------------------------ gradient ------------------------------ */
const hex2 = (c) => { const m = /^#?([\da-f]{6})$/i.exec(c || ''); return m ? parseInt(m[1], 16) : 0; };
function mix(a, b, t) {
  const x = hex2(a), y = hex2(b);
  const ch = (s) => Math.round(((x >> s) & 255) + ((((y >> s) & 255) - ((x >> s) & 255)) * t));
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
}
function colourAt(stops, t) {
  const s = stops.slice().sort((a, b) => a.offset - b.offset);
  if (t <= s[0].offset) return s[0].color;
  for (let i = 1; i < s.length; i++) if (t <= s[i].offset) return mix(s[i - 1].color, s[i].color, (t - s[i - 1].offset) / ((s[i].offset - s[i - 1].offset) || 1));
  return s[s.length - 1].color;
}

export function gradientPage(app) {
  const st = first(app);
  const f0 = st?.fills?.[0];
  let g = f0 && (f0.type === 'linear' || f0.type === 'radial') ? JSON.parse(JSON.stringify(f0)) : null;
  if (!g) {
    const c = solidOf(f0);
    g = { type: 'linear', angle: 0, stops: [{ offset: 0, color: c }, { offset: 1, color: c === '#ffffff' ? '#000000' : '#ffffff' }] };
  }
  let cur = 0;
  const push = (commit) => { setFill(app, (f) => ({ ...JSON.parse(JSON.stringify(g)), opacity: f.opacity ?? 1 })); app.render(); if (commit) app.commit('تدرج'); };
  const bar = h('div', { class: 'gbar' });
  const knobs = h('div', { class: 'gknobs' });
  const pickHost = h('div', { class: 'gpick' });
  const typeBtn = (t, ic) => h('button', { type: 'button', class: 'btn ghost' + (g.type === t ? ' active' : ''), title: t === 'linear' ? 'خطي' : 'مركزي', 'aria-label': t, onClick: (e) => { g.type = t; e.currentTarget.parentElement.querySelectorAll('.btn').forEach((b) => b.classList.toggle('active', b === e.currentTarget)); push(true); } }, icon(ic, 18));
  const turn = h('button', { type: 'button', class: 'btn ghost', title: 'زاوية', 'aria-label': 'زاوية', onClick: () => { g.angle = ((g.angle ?? 0) + 45) % 360; push(true); } }, icon('rotate', 18));
  const paint = () => {
    const s = g.stops.slice().sort((a, b) => a.offset - b.offset);
    bar.style.background = `linear-gradient(to right, ${s.map((x) => `${x.color} ${Math.round(x.offset * 100)}%`).join(', ')})`;
    knobs.innerHTML = '';
    g.stops.forEach((x, i) => {
      const k = h('button', { type: 'button', class: 'gstop' + (i === cur ? ' on' : ''), 'aria-label': 'لون', style: `left:${x.offset * 100}%;background:${x.color}` });
      dragStop(k, i);
      knobs.append(k);
    });
  };
  const showPick = () => {
    pickHost.innerHTML = '';
    const x = g.stops[cur]; if (!x) return;
    pickHost.append(colorInput(x.color, (c) => { x.color = c; paint(); push(true); }, { onInput: (c) => { x.color = c; paint(); push(false); } }));
  };
  function dragStop(k, i) {
    k.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      cur = i; paint(); showPick();
      const r = bar.getBoundingClientRect();
      const y0 = e.clientY;
      const mv = (ev) => {
        const x = g.stops[i]; if (!x) return;
        // pulled well off the bar: the stop is removed (two always stay)
        if (Math.abs(ev.clientY - y0) > 48 && g.stops.length > 2) { g.stops.splice(i, 1); cur = 0; off(); paint(); showPick(); push(true); return; }
        x.offset = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        knobs.children[i].style.left = `${x.offset * 100}%`;
        paint(); push(false);
      };
      const off = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
      const up = () => { off(); push(true); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  // a tap on the bar adds a colour there (up to five)
  const addAt = (e) => {
    if (g.stops.length >= 5) return;
    const r = bar.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    g.stops.push({ offset: t, color: colourAt(g.stops, t) });
    cur = g.stops.length - 1; paint(); showPick(); push(true);
  };
  bar.addEventListener('click', addAt);
  const wrap = h('div', { class: 'gwrap' }, bar, knobs);
  paint(); showPick();
  if (f0?.type !== 'linear' && f0?.type !== 'radial') push(true);
  return h('div', { class: 'fillpage' }, h('div', { class: 'grow' }, typeBtn('linear', 'gradLinear'), typeBtn('radial', 'gradRadial'), turn, wrap), pickHost);
}

/* ------------------------------ pattern ------------------------------ */
export function patternPage(app) {
  const st = first(app);
  const f0 = st?.fills?.[0];
  const p = f0?.type === 'pattern' ? { ...f0 } : { type: 'pattern', pattern: 'dots', color: solidOf(f0), bg: '#ffffff', scale: 24 };
  const push = (commit) => { setFill(app, (f) => ({ ...p, opacity: f.opacity ?? 1 })); app.render(); if (commit) app.commit('نقش'); };
  const sw = (k) => h('button', { type: 'button', class: 'btn ghost pat' + (p.pattern === k ? ' active' : ''), title: 'نقش', 'aria-label': k, 'data-pat': k,
    html: `<svg viewBox="0 0 24 24" width="20" height="20"><defs><pattern id="pp-${k}" patternUnits="userSpaceOnUse" width="8" height="8">${PATTERNS[k]('currentColor', 8)}</pattern></defs><rect width="24" height="24" rx="4" fill="url(#pp-${k})"/></svg>`,
    onClick: (e) => { p.pattern = k; e.currentTarget.parentElement.querySelectorAll('.pat').forEach((b) => b.classList.toggle('active', b === e.currentTarget)); push(true); } });
  if (f0?.type !== 'pattern') push(true);
  return h('div', { class: 'fillpage' },
    h('div', { class: 'grow' }, Object.keys(PATTERNS).map(sw),
      slider('حجم', p.scale, { min: 4, max: 120, onInput: (v) => { p.scale = v; push(false); }, onChange: () => push(true) })),
    colorInput(p.color, (c) => { p.color = c; push(true); }, { onInput: (c) => { p.color = c; push(false); } }));
}

/* ------------------------------ stroke ------------------------------ */
export function strokePage(app) {
  const st = first(app);
  const s0 = st?.strokes?.[0] || { color: '#111111', width: 0, align: 'outside', cap: 'round', join: 'round' };
  const each = (fn) => S(app).forEach((o) => { const x = o.style; x.strokes = x.strokes || []; if (!x.strokes.length) x.strokes.push({ ...s0 }); fn(x.strokes[0]); });
  const al = (k, ic, t) => h('button', { type: 'button', class: 'btn ghost' + ((s0.align || 'center') === k ? ' active' : ''), title: t, 'aria-label': t,
    onClick: (e) => { s0.align = k; each((s) => { s.align = k; }); e.currentTarget.parentElement.querySelectorAll('.btn').forEach((b) => b.classList.toggle('active', b === e.currentTarget)); app.commit('حدود'); app.render(); } }, icon(ic, 18));
  return h('div', { class: 'fillpage' },
    h('div', { class: 'grow' }, al('inside', 'strokeIn', 'داخل'), al('center', 'strokeMid', 'وسط'), al('outside', 'strokeOut', 'خارج'),
      slider('سماكة', s0.width ?? 0, { min: 0, max: 80, step: 0.5, onInput: (v) => { each((s) => { s.width = v; }); app.render(); }, onChange: () => { app.commit('حدود'); app.render(); } })),
    colorInput(s0.color || '#111111', (c) => { each((s) => { s.color = c; }); app.commit('حدود'); app.render(); }, { onInput: (c) => { each((s) => { s.color = c; }); app.render(); } }));
}
