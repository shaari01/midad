// «كلمة» tool catalogue (التصحيحات الموحّدة §11): four tabs by kind of work.
// Each tool shows as an icon only; its sub-commands (`cmds`) live in its
// context menu and in the isolation page row, never on the main screen.
//
// A command is one of:
//   { icon, label, run(app) }                       an action
//   { icon, label, slider: { min, max, step, get(app), set(app, v) } }
//   { icon, label, color: { get(app), set(app, c) } } the one spectrum slider
//   { icon, label, sec: ['section title', …] }      settings that need more than one slider
//   { icon, label, tool: 'id' }                      switch to a sub tool
//   { icon, label, panel(app) → element }            a small custom control (an effect: strength + colour)
// Labels are one word; the longer name and the explanation (`hint`) are only
// used by the guide (دليل-كلمة PDF / DOCX).
import { toast, h, slider, colorInput } from './dom.js';
import { keepAnchor } from '../tools/text.js';
import { clone } from '../core/model.js';
import { ADJUST } from '../core/adjust.js';
import { WARP_MODES } from '../core/warp.js';
import { simplifyStroke } from '../core/handwriting.js';
import { XF_KINDS, setXfKind } from '../tools/xform.js';
import { warpBake } from '../tools/phase5-tools.js';
import { colourPage, gradientPage, patternPage, strokePage } from './fillpanel.js';

export const CATS = [
  { id: 'text', icon: 'tabText', label: 'نص' },
  { id: 'media', icon: 'tabMedia', label: 'شكل' },
  { id: 'look', icon: 'tabLook', label: 'مظهر' },
  { id: 'page', icon: 'tabPage', label: 'صفحة' },
];

let D = {}; // helpers injected by chrome.js (avoids an import cycle)
export function setCatalogDeps(deps) { D = deps; }

const T = (app) => (app.one && app.one.type === 'text' ? app.one : null);
const S = (app) => app.selected.filter((o) => o.style);
const first = (app) => S(app)[0]?.style;
const fillOf = (st) => st?.fills?.[0];
const solid = (st) => { const f = fillOf(st); return f?.type === 'solid' ? f.color : f?.stops?.[0]?.color || f?.color || '#111111'; };

/** live text property, kept anchored while it changes */
const tprop = (icon, label, key, min, max, step = 1) => ({
  icon, label, slider: {
    min, max, step,
    get: (app) => T(app)?.[key] ?? 0,
    set: (app, v) => { const o = T(app); if (!o) return; keepAnchor(o, () => { o[key] = v; }); app.lastTextProps = { ...(app.lastTextProps || {}), [key]: v }; },
  },
});
const setFillColor = (app, c) => S(app).forEach((o) => {
  const st = o.style; st.fills = st.fills?.length ? st.fills : [{ type: 'solid', color: c, opacity: 1 }];
  if (st.fills[0].type !== 'solid') st.fills[0] = { type: 'solid', color: c, opacity: st.fills[0].opacity ?? 1 };
  st.fills[0].color = c;
});
const stroke0 = (st) => { st.strokes = st.strokes || []; if (!st.strokes.length) st.strokes.push({ color: '#111111', width: 4, align: 'outside', cap: 'round', join: 'round' }); return st.strokes[0]; };
const toggle = (app, key) => { app.settings[key] = !app.settings[key]; app.saveSettings?.(); app.render({ panels: true }); window.midad?.canvas?.draw(); };
const setting = (app, key, v) => { app.settings[key] = v; app.saveSettings?.(); app.render({ panels: true }); window.midad?.canvas?.draw(); };
const needPath = (app) => { if (app.one?.type === 'path') return true; toast('حوّل إلى شكل'); return false; };
const nodes = (fn) => (app) => { if (!needPath(app)) return; if (app.tool !== 'nodes') app.setTool('nodes'); fn(app); };
const nodeOp = (name) => nodes(async (app) => { const m = await import('../phase6.js'); m.NodeOps[name](app); });
const nodeSet = (type) => nodes(async (app) => { const m = await import('../tools/nodes.js'); m.NodesTool.setType(app, type); });
/** touch: choose the command, then tap the first node, then the second */
const nodePick = (name) => nodes((app) => { app.toolState.pick = { keys: [], run: async (a) => { const m = await import('../phase6.js'); m.NodeOps[name](a); } }; toast('المس نقطتين'); });
const pathOp = (kind, label) => async (app) => { if (app.selection.length < 2) return toast('حدّد شكلين'); const m = await import('../phase3.js'); m.shapeOp(app, kind, label); };
const align = (how) => async (app) => { const m = await import('../phase7.js'); m.alignSel(app, how); };
const guide = (axis) => (app) => { app.doc.guides.push({ axis, pos: axis === 'x' ? app.doc.width / 2 : app.doc.height / 2 }); app.commit('دليل'); app.render(); };
const textAlign = (v) => (app) => { const o = T(app); if (!o) return; keepAnchor(o, () => { o.align = v; }); app.commit('محاذاة'); app.render({ panels: true }); };
const MARKS = /[ً-ْٰ]/g;

/** One effect on the effects page: its strength (0 removes it) and its colour, together. */
function fxCmd(key, icon, label, prop, min, max, def) {
  const ST = (a) => S(a).map((o) => o.style);
  const ensure = (st) => (st[key] = st[key] || JSON.parse(JSON.stringify(def)));
  return {
    icon, label,
    panel: (a) => {
      const cur = ST(a).find((st) => st[key])?.[key];
      const val = cur ? cur[prop] ?? def[prop] : 0;
      const set = (v) => ST(a).forEach((st) => { if (!v) st[key] = null; else ensure(st)[prop] = v; });
      const color = (c) => ST(a).forEach((st) => { ensure(st).color = c; });
      return h('div', { class: 'fxpanel' },
        slider(label, val, { min, max, step: 1, onInput: (v) => { set(v); a.render(); }, onChange: () => { a.commit(label); a.render(); } }),
        colorInput(cur?.color || def.color, (c) => { color(c); a.commit(label); a.render(); }, { onInput: (c) => { color(c); a.render(); } }));
    },
  };
}


const WARP_LABEL = { arc: 'قوس', wave: 'موجة', bulge: 'انتفاخ', rise: 'ميل', circle: 'دائرة', ring: 'حلقة', square: 'مربع', mesh: 'شبكة' };
/** the envelope preview lives in the warp tool; ✓ bakes it (app.preview) */
function warpPending(a) {
  if (a.pending?.kind === 'warp') { a.render(); return; }
  a.preview('تشويه', { kind: 'warp', onApply: () => warpBake(a) });
  a.render();
}
function setWarp(a, k) {
  a.settings.warpMode = k; a.saveSettings?.();
  if (a.toolState.warp) { a.toolState.warp.mode = k; if (k === 'ring' && Math.abs(a.toolState.warp.amount) < 0.1) a.toolState.warp.amount = 0.5; }
  warpPending(a);
  window.midad?.canvas?.draw();
}
const opOf = (o) => (o ? (o.type === 'image' || o.type === 'group' ? o.opacity ?? 1 : o.style?.opacity ?? o.opacity ?? 1) : 1);
const setOp = (o, v) => { if (o.type === 'image' || o.type === 'group' || !o.style) o.opacity = v; else o.style.opacity = v; };
const adjCmd = ([k, label, ic, min, max]) => ({ icon: ic, label, slider: { min, max, get: (a) => (a.one || a.selected[0])?.adjust?.[k] ?? 0, set: (a, v) => a.selected.forEach((o) => { o.adjust = { ...(o.adjust || {}), [k]: v }; }) } });
/** strokes drawn in this page (or chosen) that «تنعيم» works on */
const penTargets = (a) => a.doc.objects.filter((o) => o.penRaw && (a.selection.includes(o.id) || (a.iso?.ids && !a.iso.ids.has(o.id))));
function smoothStrokes(a, k) {
  a.settings.penSimplify = k; a.saveSettings?.();
  penTargets(a).forEach((o) => { try { o.d = simplifyStroke(o.penRaw, o.penW || 14, k); } catch { /* keep */ } });
}

export function catItems(app, cat) {
  switch (cat) {
    case 'text': return [
      { id: 'write', tool: 'text', icon: 'write', label: 'كتابة', name: 'كتابة', hint: 'نص جديد، أو تعديل النص المحدد', key: 'T',
        cmds: [
          { icon: 'plus', label: 'جديد', run: (a) => a.emit('newTextLayer') },
          { icon: 'textCursor', label: 'تعديل', need: 'text', run: (a) => { if (T(a)) a.emit('editText'); } },
        ] },
      { id: 'font', icon: 'font', label: 'خط', name: 'الخط', hint: 'معاينة النص بكل خط في شريط أفقي، والمس الخط لتطبيقه', need: 'text', direct: (a) => D.openFontPicker(a, a.one) },
      { id: 'spacing', icon: 'spacing', label: 'تباعد', name: 'تباعد', hint: 'بين الحروف والكلمات والأسطر', need: 'text',
        cmds: [tprop('letters', 'حروف', 'letterSpacing', -200, 1000, 5), tprop('words', 'كلمات', 'wordSpacing', -300, 2000, 10), tprop('lines', 'أسطر', 'lineHeight', 0.6, 4, 0.05)] },
      { id: 'kashida', tool: 'kashida', icon: 'kashida', label: 'مداد', name: 'مداد (تطويل)', hint: 'تطويل بين حرفين بالسحب، أو تقصير', need: 'text', key: 'K',
        cmds: [
          { icon: 'stretchH', label: 'تطويل', tool: 'kashida' },
          { icon: 'restore__kashida', label: 'تقصير', run: (a) => { const o = T(a); if (!o) return; keepAnchor(o, () => { o.kashida = {}; }); a.commit('تقصير'); a.render({ panels: true }); } },
          { icon: 'curve', label: 'انحناء', slider: { min: 0, max: 1.5, step: 0.05, get: (a) => T(a)?.kashidaCurve ?? 0.5, set: (a, v) => { const o = T(a); if (o) o.kashidaCurve = v; } } },
        ] },
      { id: 'letters', tool: 'letters', icon: 'explode', label: 'حروف', name: 'الحروف', hint: 'فك الكلمة، إعادة تجميعها، تحريك كل حرف وتمديده، تبديل شكله', key: 'L', need: 'text|letters',
        cmds: [
          { icon: 'explode__Ungroup', label: 'فك', tool: 'letters' },
          { icon: 'restore__Group', label: 'تجميع', sec: ['الحروف الحيّة'] },
          { icon: 'alt', label: 'تبديل', sec: ['أشكال بديلة', 'الحروف الحيّة'] },
        ] },
      { id: 'glyphs', icon: 'letterText', label: 'رموز', name: 'رموز (Glyphs)', hint: 'كل حروف الخط وحركاته، تُدرج كأشكال قابلة للتعديل', direct: () => import('../phase6.js').then((m) => m.openGlyphs(app)) },
      { id: 'textpath', tool: 'textpath', icon: 'route', label: 'مسار', name: 'نص على مسار', hint: 'دائرة، قوس، أو مسار ترسمه', need: 'text',
        cmds: [{ icon: 'route', label: 'مسار', sec: ['الكتابة على'] }] },
      { id: 'inside', icon: 'insideShape', label: 'احتواء', name: 'نص داخل شكل', hint: 'حدّد نصًّا وشكلًا فيُكتب النص داخله', need: 'two', sec: ['الكتابة داخل شكل'] },
      { id: 'envelope', tool: 'warp', icon: 'warp', label: 'تشويه', name: 'تشويه (Envelope)', hint: 'قوس، موجة، انتفاخ، ميل، دائرة، حلقة، مربع، شبكة حرة، والمقدار', key: 'W', need: 'any',
        cmds: [
          ...WARP_MODES.map(([k]) => ({ icon: 'w_' + k, label: WARP_LABEL[k], tool: 'warp', on: (a) => (a.settings.warpMode || 'arc') === k, run: (a) => setWarp(a, k) })),
          { icon: 'strokeWidth', label: 'مقدار', slider: { min: -100, max: 100, get: (a) => Math.round((a.toolState.warp?.amount ?? a.settings.warpAmount ?? 0.5) * 100), set: (a, v) => { a.settings.warpAmount = v / 100; if (a.toolState.warp) a.toolState.warp.amount = v / 100; warpPending(a); } } },
        ] },
      { id: 'fit', icon: 'fitShape', label: 'تطويع', name: 'تطويع النص في شكل', hint: 'اختر النص ثم المس الشكل: يأخذ النص هيئة الشكل (مثل دلّة القهوة)', need: 'any',
        direct: (a) => import('../phase7.js').then((m) => m.fitCommand(a)) },
    ];
    case 'media': return [
      { id: 'convert', icon: 'replace', label: 'تحويل', name: 'تحويل', hint: 'نقاط: الطبقة تصير صورة نقطية (الدقة، السطوع، التباين، الحدة، التشبع، الحرارة). مسار: النص يصير مسارًا، والصورة تُحذف خلفيتها تلقائيًا وتصير مسارات', need: 'any',
        cmds: [
          { icon: 'pixels', label: 'نقاط', run: (a) => import('../convert.js').then((m) => m.toPixels(a)) },
          { icon: 'vector', label: 'مسار', run: (a) => import('../convert.js').then((m) => m.toPaths(a, D.convertSelection)) },
          { icon: 'scaling', label: 'دقة', slider: { min: 1, max: 8, get: (a) => a.one?.rasterRes ?? 2, set: (a, v) => { const o = a.one; if (o) o.rasterRes = v; }, done: (a) => { if (a.one?.rasterOf) import('../convert.js').then((m) => m.toPixels(a, a.one.rasterRes)); } } },
          ...ADJUST.filter(([k]) => ['brightness', 'contrast', 'sharpness', 'saturation', 'warmth'].includes(k)).map(adjCmd),
        ] },
      { id: 'bezier', tool: 'bezier', icon: 'penTool', label: 'قلم', name: 'القلم (منحنيات بيزيه)', hint: 'نقاط حادة ومنحنية، وإغلاق الشكل', key: 'P' },
      { id: 'pen', tool: 'pen', icon: 'brush', label: 'يدوي', name: 'كتابة يدوية', hint: 'قلم قصب، قلم مستدير، العرض، الزاوية، التنعيم، اللون', key: 'B',
        cmds: [
          { icon: 'nib', label: 'قصب', on: (a) => (a.settings.penType || 'qalam') === 'qalam', run: (a) => setting(a, 'penType', 'qalam') },
          { icon: 'round', label: 'مستدير', on: (a) => a.settings.penType === 'round', run: (a) => setting(a, 'penType', 'round') },
          { icon: 'strokeWidth', label: 'عرض', slider: { min: 1, max: 120, get: (a) => a.settings.penWidth ?? 14, set: (a, v) => { a.settings.penWidth = v; a.saveSettings?.(); } } },
          { icon: 'rotate', label: 'زاوية', slider: { min: 0, max: 180, get: (a) => a.settings.penAngle ?? 35, set: (a, v) => { a.settings.penAngle = v; a.saveSettings?.(); } } },
          { icon: 'simplify', label: 'تنعيم', slider: { min: 0, max: 100, get: (a) => Math.round((a.settings.penSimplify ?? 0.2) * 100), set: (a, v) => smoothStrokes(a, v / 100) } },
          { icon: 'pick', label: 'لون', color: { get: (a) => a.settings.penColor || '#1b1b1b', set: (a, c) => { a.settings.penColor = c; a.saveSettings?.(); penTargets(a).forEach((o) => { if (o.style?.fills?.[0]) o.style.fills[0].color = c; }); } } },
        ] },
      { id: 'nodes', tool: 'nodes', icon: 'nodes', label: 'عقد', name: 'العقد', hint: 'إضافة، حذف، وصل، فصل، جمع، مستقيم، انسيابي، حادة، لينة، تنعيم، تخشين', key: 'A', need: 'path',
        cmds: [
          { icon: 'addNode', label: 'إضافة', run: () => toast('المس المسار') },
          { icon: 'delNode', label: 'حذف', run: nodes(async (a) => { const m = await import('../tools/nodes.js'); m.NodesTool.deleteNodes(a); }) },
          { icon: 'combine', label: 'وصل', run: nodePick('joinNodes') },
          { icon: 'unlink', label: 'فصل', run: nodeOp('breakNode') },
          { icon: 'merge', label: 'جمع', run: nodePick('mergeNodes') },
          { icon: 'slash', label: 'مستقيم', run: nodeOp('straighten') },
          { icon: 'lineSquiggle', label: 'انسيابي', run: nodeOp('curve') },
          { icon: 'corner', label: 'حادة', run: nodeSet('corner') },
          { icon: 'smoothNode', label: 'لينة', run: nodeSet('smooth') },
          { icon: 'simplify', label: 'تنعيم', sec: ['تعديل الشكل'] },
          { icon: 'roughen', label: 'تخشين', sec: ['تخشين'] },
        ] },
      { id: 'madd', tool: 'madd', icon: 'madd', label: 'مداد', name: 'مداد الشكل', hint: 'مدّ الشكل أفقيًا أو رأسيًا مع بقاء السماكة', need: 'any', sec: ['مداد'] },
      { id: 'builder', tool: 'builder', icon: 'builder', label: 'باني', name: 'باني الأشكال', hint: 'دمج المناطق أو حذفها بالسحب فوقها', key: 'M', sec: ['باني الأشكال'] },
      { id: 'pathfinder', icon: 'unite', label: 'دمج', name: 'دمج (Pathfinder)', hint: 'توحيد، قص من، تقاطع، استبعاد، تقسيم', need: 'two',
        cmds: [
          { icon: 'unite', label: 'توحيد', run: pathOp('unite', 'توحيد') },
          { icon: 'subtract', label: 'قص', run: pathOp('minus', 'قص') },
          { icon: 'intersect', label: 'تقاطع', run: pathOp('intersect', 'تقاطع') },
          { icon: 'exclude', label: 'استبعاد', run: pathOp('exclude', 'استبعاد') },
          { icon: 'divide', label: 'تقسيم', run: pathOp('divide', 'تقسيم') },
        ] },
      { id: 'blend', icon: 'blend', label: 'مزج', name: 'مزج (Blend)', hint: 'حدّد شكلين: عدد الخطوات، تحرير المسار', need: 'two', sec: ['Blend'] },
      { id: 'distort', tool: 'distort', icon: 'distort', label: 'تشويه', name: 'فرشاة التشويه', hint: 'تفريج، تخصير، دوامة، تمويج، تعريج، تكسير، مع الحجم والقوة', need: 'any', sec: ['تشويه بالفرشاة'] },
      { id: 'eraser', tool: 'eraser', icon: 'eraser', label: 'ممحاة', name: 'ممحاة', hint: 'الحجم', key: 'E', need: 'any',
        slider: { min: 4, max: 200, get: (a) => a.settings.eraserSize ?? 30, set: (a, v) => { a.settings.eraserSize = v; a.saveSettings?.(); } } },
      { id: 'knife', tool: 'knife', icon: 'knife', label: 'سكين', name: 'سكين', hint: 'ارسم خطًّا يعبر الشكل فيُقطع', key: 'C', need: 'any', sec: ['السكين'] },
      { id: 'kufi', tool: 'kufi', icon: 'kufi', label: 'كوفي', name: 'كوفي مربع', hint: 'الرسم على شبكة مربعة: كثافة الشبكة، تناظر', key: 'Q', sec: ['الكوفي المربع'] },
    ];
    case 'look': return [
      { id: 'fill', icon: 'fillTool', label: 'تعبئة', name: 'تعبئة', hint: 'لون، تدرج (شريط بلون في كل طرف، المس الشريط لإضافة لون حتى خمسة)، نقش، حدود', need: 'any',
        cmds: [
          { icon: 'pick', label: 'لون', panel: colourPage },
          { icon: 'gradient', label: 'تدرج', panel: gradientPage },
          { icon: 'pattern', label: 'نقش', panel: patternPage },
          { icon: 'square', label: 'حدود', panel: strokePage },
        ] },
      { id: 'adjust', icon: 'adjust', label: 'ضبط', name: 'ضبط', hint: 'شفافية، سطوع، تباين، وضوح، حدة، إضاءات، ظلال، تشبع، حرارة، أبيض وأسود — لكل أنواع الطبقات', need: 'any',
        cmds: [
          { icon: 'opacity', label: 'شفافية', slider: { min: 0, max: 100, get: (a) => Math.round(opOf(a.one || a.selected[0]) * 100), set: (a, v) => a.selected.forEach((o) => setOp(o, v / 100)) } },
          ...ADJUST.map(adjCmd),
          { icon: 'bw', label: 'أبيض', run: (a) => { a.selected.forEach((o) => { o.adjust = { ...(o.adjust || {}), bw: !o.adjust?.bw }; }); a.commit('أبيض وأسود'); a.render(); } },
          { icon: 'restore', label: 'أصل', run: (a) => { a.selected.forEach((o) => { o.adjust = null; }); a.commit('إعادة الضبط'); a.render(); } },
        ] },
      { id: 'effects', icon: 'sparkles', label: 'مؤثرات', name: 'مؤثرات', hint: 'ظل، توهج، بروز، تكرار الحدود؛ لكل مؤثر قوته ولونه', need: 'any',
        cmds: [
          fxCmd('shadow', 'fxShadow', 'ظل', 'blur', 0, 40, { dx: 6, dy: 8, blur: 6, color: '#000000', opacity: 0.4 }),
          fxCmd('glow', 'fxGlow', 'توهج', 'blur', 0, 50, { blur: 10, color: '#ffc400', opacity: 0.9, strength: 1 }),
          fxCmd('extrude', 'fxExtrude', 'بروز', 'depth', 0, 80, { depth: 12, angle: 45, color: '#4a3b22' }),
          fxCmd('contour', 'fxContour', 'تكرار', 'count', 0, 12, { count: 3, distance: 8, width: 2, color: '#7a1f1f', direction: 'out' }),
          { icon: 'ban', label: 'بلا', run: (a) => { S(a).map((o) => o.style).forEach((st) => { st.shadow = null; st.glow = null; st.extrude = null; st.contour = null; }); a.commit('بلا مؤثرات'); a.render({ panels: true }); } },
        ] },
      { id: 'transform', tool: 'xform', icon: 'transform', label: 'تحويل', name: 'تحويل (Transform)', hint: 'حجم، تدوير، إمالة، تشويه، منظور، التواء، 180°، 90° يمينًا ويسارًا، قلب أفقي ورأسي، تحريك الدمية، الشبكة، تواء المنظور — بنقاط تسحبها', need: 'any',
        cmds: XF_KINDS.map(([k, label, ic]) => ({ icon: ic, label, tool: 'xform', on: (a) => (a.settings.xfKind || 'scale') === k, run: (a) => setXfKind(a, k) })) },
      { id: 'align', icon: 'alignCH', label: 'محاذاة', name: 'محاذاة (Align)', hint: 'يمين، يسار، فوق، تحت، وسط، توزيع متساوٍ، مع اللوحة أو مع العناصر', need: 'any',
        cmds: [
          { icon: 'alignR', label: 'يمين', run: align('right') }, { icon: 'alignL', label: 'يسار', run: align('left') },
          { icon: 'alignT', label: 'فوق', run: align('top') }, { icon: 'alignB', label: 'تحت', run: align('bottom') },
          { icon: 'alignCV', label: 'أفقي', run: align('centerH') }, { icon: 'alCenterH', label: 'رأسي', run: align('middle') },
          { icon: 'distH', label: 'توزيع', run: align('distH') },
          { icon: 'artboard', label: 'اللوحة', run: (a) => setting(a, 'alignToBoard', !(a.settings.alignToBoard ?? a.selection.length === 1)) },
        ] },
      { id: 'arrange', icon: 'arrange', label: 'ترتيب', name: 'ترتيب (Arrange)', hint: 'للأمام خطوة، للخلف خطوة، أعلى الكل، أسفل الكل', need: 'any',
        cmds: [
          { icon: 'up', label: 'أمام', run: (a) => a.arrange('up') }, { icon: 'down', label: 'خلف', run: (a) => a.arrange('down') },
          { icon: 'front', label: 'أعلى', run: (a) => a.arrange('top') }, { icon: 'back', label: 'أسفل', run: (a) => a.arrange('bottom') },
        ] },
      { id: 'group', icon: 'group', label: 'تجميع', name: 'تجميع', hint: 'تجميع، فك التجميع', need: 'any',
        cmds: [{ icon: 'group', label: 'تجميع', run: (a) => a.emit('group') }, { icon: 'ungroup', label: 'فك', run: (a) => a.emit('ungroup') }] },
    ];
    case 'page': return [
      { id: 'psize', icon: 'proportions', label: 'حجم', name: 'حجم اللوحة', hint: 'مقاسات جاهزة أو مخصص', sec: ['المقاس'], board: true },
      { id: 'bg', icon: 'droplet', label: 'خلفية', name: 'خلفية', hint: 'لون أو شفافة', board: true,
        cmds: [
          { icon: 'pick', label: 'لون', color: { get: (a) => a.doc.background || '#ffffff', set: (a, c) => { a.doc.background = c; } } },
          { icon: 'transparent', label: 'شفافة', run: (a) => { a.doc.background = null; a.commit('خلفية'); a.render({ panels: true }); } },
        ] },
      { id: 'rulers', icon: 'ruler', label: 'مساطر', name: 'مساطر', hint: 'إظهار أو إخفاء', direct: (a) => toggle(a, 'rulers'), on: (a) => !!a.settings.rulers },
      { id: 'guides', icon: 'guide', label: 'أدلة', name: 'أدلة', hint: 'دليل رأسي، دليل أفقي، حذف الأدلة', board: true,
        cmds: [
          { icon: 'guide', label: 'رأسي', run: guide('x') },
          { icon: 'guideH', label: 'أفقي', run: guide('y') },
          { icon: 'trash', label: 'حذف', run: (a) => { a.doc.guides = []; a.commit('أدلة'); a.render(); } },
        ] },
      { id: 'grid', icon: 'layoutGrid', label: 'شبكة', name: 'شبكة', hint: 'إظهار، الكثافة، الالتقاط', board: true,
        cmds: [
          { icon: 'eye', label: 'إظهار', run: (a) => toggle(a, 'grid') },
          { icon: 'hash', label: 'كثافة', slider: { min: 5, max: 200, get: (a) => a.settings.gridSize ?? 20, set: (a, v) => { a.settings.gridSize = v; a.saveSettings?.(); window.midad?.canvas?.draw(); } } },
          { icon: 'magnet', label: 'التقاط', run: (a) => toggle(a, 'snap') },
        ] },
      { id: 'persp', icon: 'box', label: 'منظور', name: 'شبكة المنظور', hint: 'نقطة، نقطتان، ثلاث نقاط؛ اسحب نقاط التلاشي بيدك (لا تُصدَّر)', board: true,
        tool: 'perspvp',
        cmds: [1, 2, 3].map((n) => ({ icon: `persp${n}`, label: ['نقطة', 'نقطتان', 'ثلاث'][n - 1], tool: 'perspvp', on: (a) => a.settings.persp && (a.settings.perspMode || 1) === n, run: (a) => { a.settings.persp = true; setting(a, 'perspMode', n); } }))
          .concat([{ icon: 'restore', label: 'أصل', run: (a) => { const s = a.settings; if (s.perspVP) delete s.perspVP[s.perspMode || 1]; setting(a, 'persp', true); } }, { icon: 'eyeOff', label: 'إخفاء', run: (a) => setting(a, 'persp', false) }]) },
      { id: 'ref', icon: 'image', label: 'مرجع', name: 'صورة مرجعية', hint: 'إضافة، الشفافية، حذف (لا تُصدَّر)', sec: ['صورة مرجعية'], board: true },
    ];
    default: return [];
  }
}

function setFillType(app, type) {
  S(app).forEach((o) => {
    const st = o.style; const c = solid(st);
    const f = { linear: { type: 'linear', angle: 90, stops: [{ offset: 0, color: c }, { offset: 1, color: '#d4af37' }] },
      radial: { type: 'radial', stops: [{ offset: 0, color: c }, { offset: 1, color: '#d4af37' }] },
      pattern: { type: 'pattern', pattern: 'dots', color: c, bg: '#ffffff', scale: 14 },
      image: { type: 'image', src: '' } }[type];
    if (fillOf(st)?.type === type) return;
    st.fills = [f, ...(st.fills || []).slice(1)];
  });
  app.render({ panels: true });
}

/** Commands of an item (an item with one control is its own single command). */
export function cmdsOf(it) {
  if (it.cmds) return it.cmds;
  if (it.slider || it.color || it.sec) return [{ icon: it.icon, label: it.label, slider: it.slider, color: it.color, sec: it.sec, tool: it.tool }];
  return [];
}

/** Is the selection right for this item? (returns a one-word reason if not) */
export function needOf(app, it) {
  const n = it.need;
  if (!n) return '';
  const one = app.one;
  if (n === 'any') return app.selection.length ? '' : 'اختر طبقة';
  if (n === 'two') return app.selection.length >= 2 ? '' : 'حدّد عنصرين';
  if (n === 'path') return one?.type === 'path' ? '' : 'اختر شكلًا';
  if (n === 'image') return one?.type === 'image' ? '' : 'اختر صورة';
  return n.split('|').includes(one?.type) ? '' : 'اختر نصًّا';
}

/** every item of every tab (for the guide, the menus and the shortcuts) */
export function allItems(app) { return CATS.flatMap((c) => catItems(app, c.id).map((it) => ({ ...it, cat: c.id }))); }

export { clone };
