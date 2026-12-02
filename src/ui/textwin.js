// «نافذة النص» (الرسالة 4، البند 2): on a phone or tablet the keyboard covers
// a third of the screen, so writing happens in a small window glued to the top
// of the keyboard. It shows the chosen font at a comfortable size, grows to
// four lines and then scrolls; ✕ cancels, ✓ applies. On the laptop, text is
// still edited in the properties panel.
import { h, btn } from './dom.js';
import { keepAnchor } from '../tools/text.js';
import { cssFont } from '../core/fonts.js';

const PLACEHOLDER = 'اكتب هنا';
let cur = null;

/** Height of the on-screen keyboard (0 when hidden). */
function keyboardHeight() {
  const vk = navigator.virtualKeyboard?.boundingRect?.height || 0;
  const vv = window.visualViewport;
  const byVV = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
  return Math.max(vk, byVV);
}

export function isTextWinOpen() { return !!cur; }

export function openTextWin(app, o, { selectAll = false } = {}) {
  closeTextWin(false);
  if (!o || o.type !== 'text') return;
  const orig = { text: o.text, kashida: JSON.parse(JSON.stringify(o.kashida || {})), m: o.m.slice() };
  const ta = h('textarea', { class: 'textedit twta', dir: 'rtl', rows: 1, spellcheck: false, 'aria-label': 'النص', enterkeyhint: 'enter' });
  ta.value = o.text;
  const prune = () => { if (o.kashida) for (const k of Object.keys(o.kashida)) if (+k >= o.text.length - 1) delete o.kashida[k]; };
  const grow = () => {
    ta.style.height = 'auto';
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 34;
    const pad = parseFloat(getComputedStyle(ta).paddingTop) * 2 || 0;
    ta.style.height = `${Math.min(ta.scrollHeight, lh * 4 + pad)}px`;
  };
  ta.addEventListener('input', () => { keepAnchor(o, () => { o.text = ta.value; prune(); }); app.render(); grow(); });
  const ok = () => {
    const changed = o.text !== orig.text;
    closeTextWin(true);
    if (!o.text.trim()) { app.select(o.id); app.deleteSelection(); return; }
    if (changed) app.commit('تعديل النص');
    app.render({ panels: true });
  };
  const no = () => {
    closeTextWin(true);
    if (orig.text === PLACEHOLDER) { app.select(o.id); app.deleteSelection(); return; }
    o.text = orig.text; o.kashida = orig.kashida; o.m = orig.m;
    app.render({ panels: true });
  };
  const bar = h('div', { class: 'twbar' },
    btn('close', 'إلغاء', no, { iconOnly: true, class: 'twno', title: 'إلغاء' }),
    h('div', { class: 'spacer' }),
    btn('check', 'تم', ok, { iconOnly: true, class: 'twok', title: 'تم' }));
  const el = h('div', { class: 'textwin', role: 'dialog', 'aria-label': 'النص' }, ta, bar);
  // keep it glued to the top of the keyboard
  const place = () => { el.style.bottom = `${keyboardHeight()}px`; };
  const vv = window.visualViewport;
  vv?.addEventListener('resize', place); vv?.addEventListener('scroll', place);
  navigator.virtualKeyboard?.addEventListener?.('geometrychange', place);
  document.body.append(el);
  document.body.classList.add('textwin-open');
  cur = { el, ok, no, off: () => { vv?.removeEventListener('resize', place); vv?.removeEventListener('scroll', place); navigator.virtualKeyboard?.removeEventListener?.('geometrychange', place); } };
  place(); grow();
  // the chosen font, at a reading size
  cssFont(o.fontId).then((fam) => { if (fam && cur?.el === el) { ta.style.fontFamily = `'${fam}', 'MidadUI', serif`; grow(); } });
  ta.focus();
  if (selectAll && ta.value === PLACEHOLDER) ta.select();
  else ta.setSelectionRange(ta.value.length, ta.value.length);
}

export function closeTextWin(blur = true) {
  if (!cur) return;
  const c = cur; cur = null;
  c.off();
  if (blur) c.el.querySelector('textarea')?.blur();
  c.el.remove();
  document.body.classList.remove('textwin-open');
}
