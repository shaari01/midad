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

export const CATS = [
  { id: 'text', icon: 'tabText', label: 'نص' },
  { id: 'media', icon: 'tabMedia', label: 'صورة وشكل' },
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

export function catItems(app, cat) {
  switch (cat) {
    case 'text': return [
      { id: 'write', tool: 'text', icon: 'write', label: 'كتابة', name: 'كتابة', hint: 'نص جديد، أو تعديل النص المحدد', key: 'T',
        cmds: [
          { icon: 'plus', label: 'جديد', run: (a) => a.emit('newTextLayer') },
          { icon: 'textCursor', label: 'تعديل', sec: ['النص'], need: 'text' },
        ] },
      { id: 'tashkeel', icon: 'superscript', label: 'تشكيل', name: 'تشكيل', hint: 'إضافة الحركات أو حذفها', need: 'text',
        cmds: [
          { icon: 'plus', label: 'إضافة', sec: ['النص'], run: () => setTimeout(() => document.querySelector('#props .psec:not([hidden]) .btn')?.click(), 50) },
          { icon: 'minus', label: 'حذف', run: (a) => { const o = T(a); if (!o) return; keepAnchor(o, () => { o.text = o.text.replace(MARKS, ''); }); a.commit('حذف الحركات'); a.render({ panels: true }); } },
        ] },
      { id: 'font', icon: 'font', label: 'خط', name: 'الخط', hint: 'الخطوط المعتمدة وخطوطك', need: 'text', direct: (a) => D.openFontPicker(a, a.one) },
      { id: 'tsize', icon: 'textSize', label: 'حجم', name: 'حجم الخط', hint: 'حجم النص', need: 'text', ...tprop('textSize', 'حجم', 'size', 8, 1200) },
      { id: 'tcolor', icon: 'textColor', label: 'لون', name: 'لون النص', hint: 'لون النص بمنزلق الألوان', need: 'text',
        color: { get: (a) => solid(first(a)), set: setFillColor } },
      { id: 'tstroke', icon: 'textStroke', label: 'حدود', name: 'حدود النص', hint: 'لون حد النص وسماكته', need: 'text',
        cmds: [
          { icon: 'pick', label: 'لون', color: { get: (a) => first(a)?.strokes?.[0]?.color || '#111111', set: (a, c) => S(a).forEach((o) => { stroke0(o.style).color = c; }) } },
          { icon: 'strokeWidth', label: 'سماكة', slider: { min: 0, max: 80, step: 0.5, get: (a) => first(a)?.strokes?.[0]?.width ?? 0, set: (a, v) => S(a).forEach((o) => { stroke0(o.style).width = v; }) } },
        ] },
      { id: 'spacing', icon: 'spacing', label: 'تباعد', name: 'تباعد', hint: 'بين الحروف والكلمات والأسطر', need: 'text',
        cmds: [tprop('letters', 'حروف', 'letterSpacing', -200, 1000, 5), tprop('words', 'كلمات', 'wordSpacing', -300, 2000, 10), tprop('lines', 'أسطر', 'lineHeight', 0.6, 4, 0.05)] },
      { id: 'talign', icon: 'textAlign', label: 'محاذاة', name: 'محاذاة النص', hint: 'يمين، وسط، يسار، ومع عبارة أخرى', need: 'text',
        cmds: [
          { icon: 'txtRight', label: 'يمين', run: textAlign('right') },
          { icon: 'txtCenter', label: 'وسط', run: textAlign('center') },
          { icon: 'txtLeft', label: 'يسار', run: textAlign('left') },
          { icon: 'alignWith', label: 'مع', sec: ['محاذاة'] },
        ] },
      { id: 'kashida', tool: 'kashida', icon: 'kashida', label: 'مداد', name: 'مداد (تطويل)', hint: 'تطويل بين حرفين بالسحب، أو تقصير', need: 'text', key: 'K',
        cmds: [
          { icon: 'stretchH', label: 'تطويل', tool: 'kashida' },
          { icon: 'restore', label: 'تقصير', run: (a) => { const o = T(a); if (!o) return; keepAnchor(o, () => { o.kashida = {}; }); a.commit('تقصير'); a.render({ panels: true }); } },
          { icon: 'curve', label: 'انحناء', slider: { min: 0, max: 1.5, step: 0.05, get: (a) => T(a)?.kashidaCurve ?? 0.5, set: (a, v) => { const o = T(a); if (o) o.kashidaCurve = v; } } },
        ] },
      { id: 'letters', tool: 'letters', icon: 'explode', label: 'حروف', name: 'الحروف', hint: 'فك الكلمة، إعادة تجميعها، تحريك كل حرف وتمديده، تبديل شكله', key: 'L', need: 'text|letters',
        cmds: [
          { icon: 'explode', label: 'فك', tool: 'letters' },
          { icon: 'restore', label: 'تجميع', sec: ['الحروف الحيّة'] },
          { icon: 'alt', label: 'تبديل', sec: ['أشكال بديلة', 'الحروف الحيّة'] },
        ] },
      { id: 'glyphs', icon: 'letterText', label: 'رموز', name: 'رموز (Glyphs)', hint: 'كل حروف الخط وحركاته، تُدرج كأشكال قابلة للتعديل', direct: () => import('../phase6.js').then((m) => m.openGlyphs(app)) },
      { id: 'textpath', tool: 'textpath', icon: 'route', label: 'مسار', name: 'نص على مسار', hint: 'دائرة، قوس، أو مسار ترسمه', need: 'text',
        cmds: [{ icon: 'route', label: 'مسار', sec: ['الكتابة على'] }] },
      { id: 'inside', icon: 'insideShape', label: 'احتواء', name: 'نص داخل شكل', hint: 'حدّد نصًّا وشكلًا فيُكتب النص داخله', need: 'two', sec: ['الكتابة داخل شكل'] },
      { id: 'outline', icon: 'vector', label: 'تحويل', name: 'تحويل إلى شكل', hint: 'النص يصير شكلًا (فيكتور) وتنتقل أدواته إلى «صورة وشكل»', need: 'any',
        direct: (a) => { if (!a.selection.length) return toast('اختر طبقة'); D.convertSelection(a); a.settings.cat = 'media'; a.saveSettings?.(); D.rerender?.(); } },
    ];
    case 'media': return [
      { id: 'image', icon: 'imagePlus', label: 'صورة', name: 'إضافة صورة', hint: 'من الجهاز (صورة أو SVG)، أو من مكتبتي، أو من برامجي، أو استبدال', menu: true,
        cmds: [
          { icon: 'device', label: 'جهاز', run: (a) => D.importGraphic(a) },
          { icon: 'library', label: 'مكتبتي', run: (a) => D.openLibrary(a) },
          { icon: 'fileInput', label: 'برامجي', run: (a) => D.importFromApps(a) },
          { icon: 'replace', label: 'استبدال', run: (a) => D.replaceImage(a) },
        ] },
      { id: 'sticker', icon: 'sticker', label: 'ملصق', name: 'ملصق', hint: 'ملصقاتك في «مكتبتي»: إضافة وحفظ وحذف', direct: (a) => D.openLibrary(a, 'stickers') },
      { id: 'trace', icon: 'scan', label: 'فيكتور', name: 'تحويل إلى فيكتور', hint: 'تعقّب الصورة: حذف الخلفية، عدد الألوان، النعومة، تجاهل البقع', need: 'image', sec: ['تحويل الصورة إلى شكل'] },
      { id: 'adjust', icon: 'adjust', label: 'ضبط', name: 'ضبط الصورة', hint: 'سطوع، تباين، وضوح، حدة، إضاءات، ظلال، تشبع، حرارة، أبيض وأسود', need: 'image',
        cmds: [
          ...ADJUST.map(([k, label, ic, min, max]) => ({ icon: ic, label, slider: { min, max, get: (a) => a.one?.adjust?.[k] ?? 0, set: (a, v) => { const o = a.one; if (o?.type !== 'image') return; o.adjust = { ...(o.adjust || {}), [k]: v }; } } })),
          { icon: 'bw', label: 'أبيض', run: (a) => { const o = a.one; if (o?.type !== 'image') return; o.adjust = { ...(o.adjust || {}), bw: !o.adjust?.bw }; a.commit('أبيض وأسود'); a.render(); } },
          { icon: 'restore', label: 'أصل', run: (a) => { const o = a.one; if (o?.type !== 'image') return; o.adjust = null; a.commit('إعادة الضبط'); a.render(); } },
        ] },
      { id: 'bezier', tool: 'bezier', icon: 'penTool', label: 'مرسمة', name: 'المرسمة (قلم المنحنيات)', hint: 'نقاط حادة ومنحنية، وإغلاق الشكل', key: 'P', sec: ['المرسمة'] },
      { id: 'pen', tool: 'pen', icon: 'brush', label: 'يدوي', name: 'كتابة يدوية', hint: 'قلم قصب، قلم مستدير، تنعيم الخط', key: 'B',
        cmds: [
          { icon: 'nib', label: 'قصب', run: (a) => setting(a, 'penType', 'qalam') },
          { icon: 'round', label: 'مستدير', run: (a) => setting(a, 'penType', 'round') },
          { icon: 'strokeWidth', label: 'عرض', slider: { min: 1, max: 120, get: (a) => a.settings.penWidth ?? 14, set: (a, v) => { a.settings.penWidth = v; a.saveSettings?.(); } } },
          { icon: 'simplify', label: 'تنعيم', sec: ['الكتابة اليدوية'] },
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
      { id: 'envelope', tool: 'warp', icon: 'warp', label: 'تطويع', name: 'تطويع (Envelope)', hint: 'داخل شكل ترسمه، قوس، موجة، انتفاخ، دائرة، غلاف حر', key: 'W', need: 'any',
        cmds: [
          { icon: 'insideShape', label: 'شكل', sec: ['تطويع النص في شكل'] },
          { icon: 'warp', label: 'أنماط', tool: 'warp', sec: ['غلاف وتشويه'] },
        ] },
      { id: 'blend', icon: 'blend', label: 'مزج', name: 'مزج (Blend)', hint: 'حدّد شكلين: عدد الخطوات، تحرير المسار', need: 'two', sec: ['Blend'] },
      { id: 'distort', tool: 'distort', icon: 'distort', label: 'تشويه', name: 'فرشاة التشويه', hint: 'تفريج، تخصير، دوامة، تمويج، تعريج، تكسير، مع الحجم والقوة', need: 'any', sec: ['تشويه بالفرشاة'] },
      { id: 'eraser', tool: 'eraser', icon: 'eraser', label: 'ممحاة', name: 'ممحاة', hint: 'الحجم', key: 'E', need: 'any',
        slider: { min: 4, max: 200, get: (a) => a.settings.eraserSize ?? 30, set: (a, v) => { a.settings.eraserSize = v; a.saveSettings?.(); } } },
      { id: 'knife', tool: 'knife', icon: 'knife', label: 'سكين', name: 'سكين', hint: 'ارسم خطًّا يعبر الشكل فيُقطع', key: 'C', need: 'any', sec: ['السكين'] },
      { id: 'kufi', tool: 'kufi', icon: 'kufi', label: 'كوفي', name: 'كوفي مربع', hint: 'الرسم على شبكة مربعة: كثافة الشبكة، تناظر', key: 'Q', sec: ['الكوفي المربع'] },
    ];
    case 'look': return [
      { id: 'color', icon: 'fill', label: 'لون', name: 'لون', hint: 'منزلق الألوان والشفافية', need: 'any',
        cmds: [
          { icon: 'pick', label: 'لون', color: { get: (a) => solid(first(a)), set: setFillColor } },
          { icon: 'opacity', label: 'شفافية', slider: { min: 0, max: 100, get: (a) => Math.round((first(a)?.opacity ?? 1) * 100), set: (a, v) => S(a).forEach((o) => { o.style.opacity = v / 100; }) } },
        ] },
      { id: 'gradient', icon: 'gradient', label: 'تدرج', name: 'تدرج', hint: 'خطي، مركزي، عدد الألوان', need: 'any',
        cmds: [
          { icon: 'gradLinear', label: 'خطي', sec: ['التعبئة'], run: (a) => setFillType(a, 'linear') },
          { icon: 'gradRadial', label: 'مركزي', sec: ['التعبئة'], run: (a) => setFillType(a, 'radial') },
        ] },
      { id: 'pattern', icon: 'pattern', label: 'نقش', name: 'نقش', hint: 'نقش أو صورة داخل الحرف، والحجم', need: 'any',
        cmds: [
          { icon: 'pattern', label: 'نقش', sec: ['التعبئة'], run: (a) => setFillType(a, 'pattern') },
          { icon: 'image', label: 'صورة', sec: ['التعبئة'], run: (a) => setFillType(a, 'image') },
        ] },
      { id: 'stroke', icon: 'square', label: 'حدود', name: 'حدود', hint: 'لون، سماكة، داخل/وسط/خارج، حدّ ثانٍ', need: 'any', sec: ['الحدود'] },
      { id: 'effects', icon: 'sparkles', label: 'مؤثرات', name: 'مؤثرات', hint: 'ظل، توهج، بروز، تكرار الحدود؛ لكل مؤثر قوته ولونه', need: 'any',
        cmds: [
          fxCmd('shadow', 'fxShadow', 'ظل', 'blur', 0, 40, { dx: 6, dy: 8, blur: 6, color: '#000000', opacity: 0.4 }),
          fxCmd('glow', 'fxGlow', 'توهج', 'blur', 0, 50, { blur: 10, color: '#ffc400', opacity: 0.9, strength: 1 }),
          fxCmd('extrude', 'fxExtrude', 'بروز', 'depth', 0, 80, { depth: 12, angle: 45, color: '#4a3b22' }),
          fxCmd('contour', 'fxContour', 'تكرار', 'count', 0, 12, { count: 3, distance: 8, width: 2, color: '#7a1f1f', direction: 'out' }),
          { icon: 'ban', label: 'بلا', run: (a) => { S(a).map((o) => o.style).forEach((st) => { st.shadow = null; st.glow = null; st.extrude = null; st.contour = null; }); a.commit('بلا مؤثرات'); a.render({ panels: true }); } },
          { icon: 'settings2', label: 'تفاصيل', sec: ['تأثيرات'] },
        ] },
      { id: 'transform', icon: 'transform', label: 'تحويل', name: 'تحويل (Transform)', hint: 'تكبير وتصغير، تدوير، إمالة، منظور، تشويه حر، قلب', need: 'any',
        cmds: [
          { icon: 'scaling', label: 'حجم', sec: ['الموضع والحجم'] },
          { icon: 'rotate', label: 'تدوير', sec: ['الموضع والحجم'] },
          { icon: 'skew', label: 'إمالة', sec: ['الموضع والحجم'] },
          { icon: 'box', label: 'منظور', tool: 'warp', sec: ['غلاف وتشويه'] },
          { icon: 'flipH', label: 'أفقي', run: (a) => D.flip(a, 'x') },
          { icon: 'flipV', label: 'رأسي', run: (a) => D.flip(a, 'y') },
        ] },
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
      { id: 'persp', icon: 'box', label: 'منظور', name: 'شبكة المنظور', hint: 'نقطة، نقطتان، ثلاث نقاط (لا تُصدَّر)', board: true,
        cmds: [1, 2, 3].map((n) => ({ icon: `persp${n}`, label: ['نقطة', 'نقطتان', 'ثلاث'][n - 1], run: (a) => { a.settings.persp = true; setting(a, 'perspMode', n); } }))
          .concat([{ icon: 'eyeOff', label: 'إخفاء', run: (a) => setting(a, 'persp', false) }]) },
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
