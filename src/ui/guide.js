// «دليل الأدوات» (spec v2 principles §guide): every tab, its tools with the
// icon, a one-line description and the laptop shortcut. The same data feeds
// the in-app page and scripts/guide.mjs (PDF + DOCX in the repo).
import { h, icon, openSheet } from './dom.js';
import { ICONS, FALLBACK } from './icons.js';
import { CATS, catItems, cmdsOf, SHORTCUTS } from './chrome.js';
import { TOOLBAR } from '../tools/index.js';
import { toolKeys } from './laptop.js';

const TOOL_HINTS = {
  select: 'تحديد العناصر وتحريكها وتكبيرها وتدويرها',
  text: 'المس اللوحة واكتب نصًّا حيًّا بالخط المختار',
  kashida: 'اسحب بين الحروف لمدّ الكلمة بالكشيدة',
  pan: 'اسحب لتحريك اللوحة دون تحريك العناصر',
  letters: 'فكّ الكلمة وحرّك كل حرف أو كبّره أو دوّره وحده',
  nodes: 'عدّل نقاط الشكل ومقابضها بدقة',
  bezier: 'ارسم شكلًا بنقاط حادة أو منحنية',
  builder: 'ادمج أجزاء الأشكال المتداخلة أو احذفها بالسحب فوقها',
  knife: 'اقطع الشكل بخط ترسمه',
  eraser: 'امسح أجزاء من الشكل مع بقائه متجهيًا',
  kufi: 'ارسم الكوفي المربع على شبكة مربعات',
  pen: 'اكتب بيدك أو بالقلم، ويتحول ما تكتبه إلى شكل متجهي',
  warp: 'شوّه النص أو الشكل بغلاف أو قوس أو موجة',
  textpath: 'ارسم بإصبعك مسارًا يسير عليه النص المحدد',
};

/** Plain data: [{ id, label, icon, items: [{ icon, label, hint, key }] }]. */
export function guideData(app) {
  const keys = toolKeys(app);
  const keyOf = (it) => (it.tool && keys[it.tool] ? keys[it.tool].key.toUpperCase() : (it.key && it.key.length > 1 ? it.key : ''));
  const seen = new Set();
  const out = [{
    id: 'bar', label: 'شريط الأدوات', icon: 'select',
    items: TOOLBAR.map((t) => ({ icon: t.icon, label: t.label, hint: TOOL_HINTS[t.id] || t.hint || '', key: keyOf({ tool: t.id }) })),
  }];
  for (const c of CATS) {
    const items = [];
    for (const it of catItems(app, c.id)) {
      if (!it || it.sep || !it.label) continue;
      const k = c.id + '|' + it.label;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push({ icon: it.icon, label: it.name || it.label, hint: it.hint || '', key: keyOf(it) });
      // the tool's own commands (its isolation row / context menu)
      for (const c of cmdsOf(it)) items.push({ icon: c.icon, label: '› ' + c.label, hint: '', key: '', sub: true });
    }
    out.push({ id: c.id, label: c.label, icon: c.icon, items });
  }
  out.push({ id: 'keys', label: 'اختصارات عامة (اللابتوب)', icon: 'keyboard', items: SHORTCUTS.map(([k, v]) => ({ icon: 'keyboard', label: v, hint: '', key: k })) });
  return out;
}

/** SVG source for an icon name (for the PDF/DOCX generator). */
export const iconSVG = (name) => ICONS[name] || FALLBACK;

export function openGuide(app) {
  const data = guideData(app);
  const q = h('input', { type: 'search', class: 'gsearch', placeholder: 'ابحث عن أداة…', 'aria-label': 'بحث' });
  const list = h('div', { class: 'guide' });
  const fill = () => {
    const s = q.value.trim();
    list.innerHTML = '';
    for (const sec of data) {
      const items = sec.items.filter((it) => !s || it.label.includes(s) || it.hint.includes(s));
      if (!items.length) continue;
      list.append(h('section', { class: 'gsec' },
        h('h3', {}, icon(sec.icon, 18), h('span', {}, sec.label)),
        items.map((it) => h('div', { class: 'grow' + (it.sub ? ' gsub' : '') },
          h('span', { class: 'gic' }, icon(it.icon, 18)),
          h('div', { class: 'gtx' }, h('strong', {}, it.label), it.hint ? h('small', {}, it.hint) : null),
          it.key ? h('kbd', { class: 'laptop-strict' }, it.key) : null))));
    }
  };
  q.addEventListener('input', fill);
  fill();
  openSheet('دليل الأدوات', h('div', {},
        h('div', { class: 'brow' },
      h('a', { class: 'btn small', href: './دليل-كلمة.pdf', download: 'دليل-كلمة.pdf' }, icon('export', 16), h('span', {}, 'PDF')),
      h('a', { class: 'btn small', href: './دليل-كلمة.docx', download: 'دليل-كلمة.docx' }, icon('export', 16), h('span', {}, 'DOCX'))),
    q, list), { wide: true });
}
