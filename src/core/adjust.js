// «ضبط الصورة» (التصحيحات الموحّدة §11): non-destructive adjustments on an
// image object, drawn as one SVG filter so they show live and in every export.
export const ADJUST = [
  // key, label, icon, min, max (0 = unchanged)
  ['brightness', 'سطوع', 'brightness', -100, 100],
  ['contrast', 'تباين', 'contrast', -100, 100],
  ['clarity', 'وضوح', 'clarity', 0, 100],
  ['sharpness', 'حدة', 'sharpness', 0, 100],
  ['highlights', 'إضاءات', 'highlights', -100, 100],
  ['shadows', 'ظلال', 'shadows', -100, 100],
  ['saturation', 'تشبع', 'saturation', -100, 100],
  ['warmth', 'حرارة', 'warmth', -100, 100],
];

const r = (v) => Math.round(v * 10000) / 10000;

export function hasAdjust(a) {
  return !!a && (a.bw || ADJUST.some(([k]) => (a[k] || 0) !== 0));
}

/** SVG <filter> for the adjustments, or '' when nothing is changed. */
export function adjustFilter(id, a, pad = false) {
  if (!hasAdjust(a)) return '';
  const parts = [];
  let inp = 'SourceGraphic';
  const step = (s) => { const out = `a${parts.length}`; parts.push(s.replace('%IN%', inp).replace('%OUT%', out)); inp = out; };
  const b = (a.brightness || 0) / 100, c = (a.contrast || 0) / 100;
  if (b || c) {
    // contrast around mid grey, then brightness offset
    const slope = c >= 0 ? 1 + c * 2 : 1 + c;
    const icpt = 0.5 - 0.5 * slope + b * 0.5;
    const f = `<feFuncR type="linear" slope="${r(slope)}" intercept="${r(icpt)}"/><feFuncG type="linear" slope="${r(slope)}" intercept="${r(icpt)}"/><feFuncB type="linear" slope="${r(slope)}" intercept="${r(icpt)}"/>`;
    step(`<feComponentTransfer in="%IN%" result="%OUT%">${f}</feComponentTransfer>`);
  }
  const hi = (a.highlights || 0) / 100, sh = (a.shadows || 0) / 100;
  if (hi || sh) {
    // a 5-point tone curve: shadows lift/lower the dark end, highlights the bright end
    const pts = [0, 0.25 + sh * 0.2, 0.5, 0.75 + hi * 0.2, 1 + Math.min(0, hi) * 0.1].map((v) => r(Math.min(1, Math.max(0, v))));
    const t = pts.join(' ');
    step(`<feComponentTransfer in="%IN%" result="%OUT%"><feFuncR type="table" tableValues="${t}"/><feFuncG type="table" tableValues="${t}"/><feFuncB type="table" tableValues="${t}"/></feComponentTransfer>`);
  }
  const sat = a.bw ? 0 : 1 + (a.saturation || 0) / 100;
  if (sat !== 1) step(`<feColorMatrix in="%IN%" result="%OUT%" type="saturate" values="${r(Math.max(0, sat))}"/>`);
  const w = (a.warmth || 0) / 100;
  if (w) step(`<feColorMatrix in="%IN%" result="%OUT%" type="matrix" values="${r(1 + w * 0.15)} 0 0 0 0  0 1 0 0 0  0 0 ${r(1 - w * 0.15)} 0 0  0 0 0 1 0"/>`);
  const sp = (a.sharpness || 0) / 100;
  if (sp) { const k = r(sp * 1.5); step(`<feConvolveMatrix in="%IN%" result="%OUT%" order="3" preserveAlpha="true" kernelMatrix="0 ${-k} 0 ${-k} ${r(1 + 4 * k)} ${-k} 0 ${-k} 0"/>`); }
  const cl = (a.clarity || 0) / 100;
  if (cl) {
    // local contrast: add back the difference from a wide blur
    const src = inp;
    parts.push(`<feGaussianBlur in="${src}" stdDeviation="${r(6 + cl * 10)}" result="cb"/>`);
    parts.push(`<feComposite in="${src}" in2="cb" operator="arithmetic" k1="0" k2="${r(1 + cl)}" k3="${r(-cl)}" k4="0" result="cl"/>`);
    inp = 'cl';
  }
  const box = pad ? 'x="-30%" y="-30%" width="160%" height="160%"' : 'x="0" y="0" width="1" height="1"';
  return `<filter id="${id}" ${box} color-interpolation-filters="sRGB">${parts.join('')}</filter>`;
}
