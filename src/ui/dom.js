// Tiny DOM helpers + icons + toasts + sheets.
import { ICONS, FALLBACK } from './icons.js';
import { tr } from './i18n.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if ((k === 'title' || k === 'aria-label' || k === 'placeholder') && typeof v === 'string') el.setAttribute(k, tr(v));
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(tr(String(c))));
  }
  return el;
}


export function icon(name, size = 26) {
  const src = ICONS[name] || FALLBACK;
  const span = document.createElement('span');
  span.className = 'ic'; span.setAttribute('data-k', name);
  span.innerHTML = src.replace(/width="24"/, `width="${size}"`).replace(/height="24"/, `height="${size}"`).replace(/stroke-width="2"/, 'stroke-width="1.5"');
  return span;
}

export function btn(iconName, label, onClick, opts = {}) {
  const b = h('button', {
    class: `btn ${opts.class || ''}`, type: 'button', title: opts.title || label, 'aria-label': opts.title || label,
    onClick, 'data-tool': opts.tool, disabled: opts.disabled,
  }, iconName ? icon(iconName, opts.size) : null, label && !opts.iconOnly ? h('span', { class: 'lbl' }, label) : null);
  if (opts.active) b.classList.add('active');
  return b;
}

let toastTimer;
export function toast(msg, kind = 'info', ms = 2600) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = tr(msg);
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, ms);
}

/** Modal sheet (bottom sheet on phones, centred dialog on laptops). */
export function openSheet(title, content, { wide = false, onClose } = {}) {
  closeSheet();
  const close = () => { closeSheet(); onClose?.(); };
  const sheet = h('div', { class: `sheet-backdrop`, id: 'sheet', onClick: (e) => { if (e.target.id === 'sheet') close(); } },
    h('div', { class: `sheet ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', {}, title), btn('close', 'إغلاق', close, { iconOnly: true, class: 'ghost' })),
      h('div', { class: 'sheet-body' }, content)));
  document.body.append(sheet);
  return sheet;
}
export function closeSheet() { document.getElementById('sheet')?.remove(); }

export function field(label, control, extra) {
  return h('label', { class: 'field' }, h('span', { class: 'flabel' }, label), control, extra || null);
}

/** Number input + range slider pair. */
export function slider(label, value, { min = 0, max = 100, step = 1, unit = '', onInput, onChange }) {
  const num = h('input', { type: 'number', value: round(value), min, max, step, class: 'num', inputmode: 'decimal' });
  const rng = h('input', { type: 'range', value, min, max, step });
  const fire = (v, final) => { v = Number(v); if (Number.isNaN(v)) return; onInput?.(v); if (final) onChange?.(v); };
  rng.addEventListener('input', () => { num.value = round(rng.value); fire(rng.value, false); });
  rng.addEventListener('change', () => fire(rng.value, true));
  num.addEventListener('change', () => { rng.value = num.value; fire(num.value, true); });
  return h('div', { class: 'field slider' }, h('span', { class: 'flabel' }, label, unit ? h('small', {}, ` (${unit})`) : null), h('div', { class: 'srow' }, stepBtn(rng, num, fire, -1), guardRange(rng, num, fire), stepBtn(rng, num, fire, 1), num));
}

/** − / + buttons at the ends of a slider for exact steps with a finger. */
function stepBtn(rng, num, fire, dir) {
  const b = h('button', { type: 'button', class: 'sstep', 'aria-label': dir > 0 ? 'زيادة' : 'إنقاص', title: dir > 0 ? 'زيادة' : 'إنقاص' }, dir > 0 ? '+' : '−');
  b.addEventListener('click', () => {
    const min = Number(rng.min), max = Number(rng.max), step = Number(rng.step) || 1;
    const v = Math.min(max, Math.max(min, Math.round((Number(rng.value) + dir * step) / step) * step));
    rng.value = v; num.value = round(v); fire(v, true);
  });
  return b;
}

/** On touch screens a range only moves after a clear sideways drag, so
 *  scrolling the panel with a finger never changes a value by accident.
 *  The drag is relative (no jump to where the finger lands). */
function guardRange(rng, num, fire) {
  const wrap = h('div', { class: 'rangewrap' }, rng);
  let st = null;
  wrap.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return; // mouse uses the native range
    st = { x: e.clientX, y: e.clientY, v: Number(rng.value), on: false, id: e.pointerId };
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      st.on = true; st.x = e.clientX; wrap.classList.add('dragging');
      try { wrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    const min = Number(rng.min), max = Number(rng.max), step = Number(rng.step) || 1;
    const w = rng.getBoundingClientRect().width || 200;
    const rtl = getComputedStyle(rng).direction === 'rtl';
    let v = st.v + ((rtl ? -1 : 1) * (e.clientX - st.x) / w) * (max - min);
    v = Math.min(max, Math.max(min, Math.round(v / step) * step));
    if (String(v) !== rng.value) { rng.value = v; num.value = round(v); fire(v, false); }
  });
  const end = () => { if (st?.on) { wrap.classList.remove('dragging'); fire(rng.value, true); } st = null; };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', () => { if (st?.on) fire(rng.value, true); wrap.classList.remove('dragging'); st = null; });
  return wrap;
}
const round = (v) => Math.round(Number(v) * 100) / 100;

/** «شريط الألوان» (الرسالة 4، البند 3، بدل البند 7 من التصحيحات): three thin
 *  horizontal sliders, one above the other: hue (red → violet), saturation
 *  (grey → pure) and lightness (light → dark). They recolour live with the
 *  chosen colour. A small square shows the colour: on the phone it does
 *  nothing, on the laptop it opens a HEX field. No circles, no saved colours.
 *  A finger moves a slider only when dragged sideways; a vertical swipe scrolls. */
const HUE_MAX = 300; // red … violet
export function hexToHsl(hex) {
  const [r, g, b] = hexRGB(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let hh = 0, ss = 0;
  if (d) {
    ss = d / (1 - Math.abs(2 * l - 1));
    hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh *= 60; if (hh < 0) hh += 360;
  }
  return [hh, ss * 100, l * 100];
}
export function hslToHex(hh, ss, l) {
  ss /= 100; l /= 100;
  const k = (n) => (n + hh / 30) % 12, a = ss * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
const hexRGB = (c) => [1, 3, 5].map((i) => parseInt(toHex(c).slice(i, i + 2), 16));
export function colorInput(value, onChange, { onInput } = {}) {
  let [H, S, L] = hexToHsl(toHex(value));
  if (H > HUE_MAX) H = HUE_MAX;
  let hex = toHex(value);
  const sq = h('button', { type: 'button', class: 'colorsq', 'aria-label': 'اللون', title: 'اللون' });
  const bars = {};
  const paint = () => {
    // comma syntax and hex stops: works on older Samsung browsers too
    const c = (hh, ss, ll) => hslToHex(hh, ss, ll);
    const sl = Math.min(80, Math.max(30, L)); // the saturation bar stays readable on very dark / light colours
    bars.h.track.style.background = `linear-gradient(to right, ${[0, 30, 60, 120, 180, 240, HUE_MAX].map((x) => c(x, 100, 50)).join(', ')})`;
    bars.s.track.style.background = `linear-gradient(to right, ${c(H, 0, sl)}, ${c(H, 100, sl)})`;
    // lightness: white → the colour → black
    bars.l.track.style.background = `linear-gradient(to right, #ffffff, ${c(H, S, 50)}, #000000)`;
    bars.h.knob.style.left = `${(H / HUE_MAX) * 100}%`;
    bars.s.knob.style.left = `${S}%`;
    bars.l.knob.style.left = `${100 - L}%`;
    sq.style.background = hex;
  };
  const setFrom = (k, t, final) => {
    t = Math.min(1, Math.max(0, t));
    if (k === 'h') H = t * HUE_MAX; else if (k === 's') S = t * 100; else L = (1 - t) * 100;
    // moving hue or saturation on a pure grey / black / white gives it some colour
    if (k === 'h' && S < 5) { S = 100; if (L < 15 || L > 90) L = 50; }
    if ((k === 'h' || k === 's') && (L < 3 || L > 97)) L = 50;
    hex = hslToHex(H, S, L);
    paint();
    onInput?.(hex);
    if (final) onChange(hex);
  };
  const bar = (k, label) => {
    const knob = h('span', { class: 'hslknob' });
    const track = h('div', { class: 'hsltrack', 'data-k': k, role: 'slider', 'aria-label': label, title: label }, knob);
    let st = null;
    const at = (e) => { const r = track.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
    track.addEventListener('pointerdown', (e) => {
      st = { x: e.clientX, y: e.clientY, on: e.pointerType === 'mouse', id: e.pointerId };
      if (st.on) { try { track.setPointerCapture(e.pointerId); } catch { /* ignore */ } setFrom(k, at(e), false); }
    });
    track.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return;
      if (!st.on) {
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }
        if (Math.abs(dx) < 6) return;
        st.on = true; try { track.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      setFrom(k, at(e), false);
    });
    track.addEventListener('pointerup', (e) => { if (!st) return; st = null; setFrom(k, at(e), true); });
    track.addEventListener('pointercancel', () => { st = null; });
    bars[k] = { track, knob };
    return track;
  };
  const col = h('div', { class: 'hslbars' }, bar('h', 'اللون'), bar('s', 'الإشباع'), bar('l', 'الدرجة'));
  // laptop: the square opens a HEX field; on touch it does nothing
  sq.addEventListener('click', () => {
    if (!document.body.classList.contains('laptop')) return;
    const old = wrap.querySelector('.hexin');
    if (old) { old.remove(); return; }
    const inp = h('input', { class: 'hexin', value: hex, maxlength: 7, dir: 'ltr', 'aria-label': 'HEX', spellcheck: false });
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') inp.remove();
      if (e.key !== 'Enter') return;
      let v = inp.value.trim(); if (!v.startsWith('#')) v = '#' + v;
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return;
      hex = toHex(v); [H, S, L] = hexToHsl(hex); if (H > HUE_MAX) H = HUE_MAX;
      paint(); onInput?.(hex); onChange(hex); inp.remove();
    });
    wrap.append(inp); inp.focus(); inp.select();
  });
  const wrap = h('div', { class: 'colorpick' }, sq, col);
  paint();
  return wrap;
}
export function toHex(c) {
  if (!c) return '#000000';
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map((x) => x + x).join('');
  return '#000000';
}

export function select(options, value, onChange) {
  const s = h('select', { onChange: () => onChange(s.value) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  return s;
}

export function pickFile(accept, { multiple = false } = {}) {
  return new Promise((res) => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { res([...inp.files]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}
