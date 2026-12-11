// Interface chrome: home menu, tool categories, settings, context menu,
// clipboard, tooltips and shortcuts.
import { oneWord } from './uicons.js';
import { h, btn, icon, toast, openSheet, closeSheet, field, select, pickFile } from './dom.js';
import { tr, setLang } from './i18n.js';
import { TOOLS } from '../tools/index.js';
import { mul, translate, scaleM, clone, uid } from '../core/model.js';
import { worldBounds, unionBounds } from '../core/geometry.js';
import { toSVG, svgToPNG } from '../core/export.js';
import { Store } from '../core/store.js';
import { listInbox, removeInbox, sendToApp, APPS } from '../core/inbox.js';
import { newProjectDialog, projectsDialog, saveProjectFile, openProjectFile, aboutDialog, exportDialog, importGraphic } from './menus.js';
import { convertSelection } from './panels.js';
import { openFontPicker, openFontStrip } from './fontpicker.js';
import { openLibrary, saveSelectionAsSticker } from './library.js';
import { isoCmds, isoPick } from './shell.js';

export { CATS, catItems, cmdsOf, needOf, allItems } from './catalog.js';
import { CATS, catItems, cmdsOf, needOf, setCatalogDeps } from './catalog.js';

/** Open the properties panel and bring a section (by its title) into view. */
export function showSection(app, title) {
  if (document.body.classList.contains('mobile')) window.midad.toggleDrawer('props', true);
  setTimeout(() => {
    const t = tr(title);
    const hd = [...document.querySelectorAll('#props h3')].find((x) => x.textContent.startsWith(t));
    hd?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    hd?.parentElement?.classList.add('flash');
    setTimeout(() => hd?.parentElement?.classList.remove('flash'), 1200);
  }, 380);
}

/* ------------------------------ clipboard ------------------------------ */
export const Clip = {
  data: null,
  copy(app) { if (!app.selection.length) return false; this.data = app.selected.map(clone); toast('نُسخ'); return true; },
  cut(app) { if (this.copy(app)) app.deleteSelection(); },
  paste(app) {
    if (!this.data?.length) return toast('لا شيء منسوخ بعد');
    const ids = [];
    for (const o of this.data) { const c = clone(o); c.id = uid(o.type[0]); c.m = mul(translate(24, 24), c.m); app.doc.objects.push(c); ids.push(c.id); }
    this.data = this.data.map((o) => ({ ...clone(o), m: mul(translate(24, 24), o.m) }));
    app.selection = ids;
    app.commit('لصق');
    app.render({ panels: true });
  },
};

export function flip(app, axis) {
  const objs = app.selected;
  if (!objs.length) return toast('حدّد عنصرًا أولًا');
  const b = unionBounds(objs.map(worldBounds));
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const F = axis === 'x' ? scaleM(-1, 1, cx, cy) : scaleM(1, -1, cx, cy);
  objs.forEach((o) => { o.m = mul(F, o.m); });
  app.commit(axis === 'x' ? 'قلب أفقي' : 'قلب رأسي');
  app.render({ panels: true });
}

/* ------------------------------ categories ------------------------------ */
setCatalogDeps({
  openFontPicker: (a, o) => openFontStrip(a, o),
  convertSelection: (a) => convertSelection(a),
  importGraphic: (a) => importGraphic(a),
  openLibrary: (a, t) => openLibrary(a, t),
  importFromApps: (a) => importFromApps(a),
  replaceImage: (a) => replaceImage(a),
  flip: (a, ax) => flip(a, ax),
  rerender: () => renderCatAgain(),
});

/** Swap the picture of the selected image, keeping its place and size. */
async function replaceImage(app) {
  const o = app.one;
  if (o?.type !== 'image') return toast('اختر صورة');
  const [f] = await pickFile('image/*');
  if (!f) return;
  const { fileToDataURL } = await import('./panels.js');
  o.src = await fileToDataURL(f);
  app.commit('استبدال الصورة');
  app.render({ panels: true });
}

/** Tool buttons of a tab: icons only, the one-word name on long press / hover. */
export function renderCat(app, host, cat, { horizontal = false } = {}) {
  host.innerHTML = '';
  for (const it of catItems(app, cat)) {
    if (it.tool && !TOOLS[it.tool]) continue;
    const b = btn(it.icon, it.label, () => toolTap(app, it, b), {
      tool: it.tool, active: it.tool ? app.tool === it.tool : it.on?.(app), title: tr(it.label),
    });
    b.dataset.item = it.id;
    host.append(b);
  }
  if (horizontal) host.scrollLeft = 0;
}

/** Tapping a tool: phone → the isolation page; tablet / laptop → the tool and its command panel. */
export function toolTap(app, it, anchor) {
  const why = needOf(app, it);
  if (it.direct) { if (why && it.need !== 'any') return toast(why); return it.direct(app); }
  if (why) return toast(why);
  if (it.menu) return cmdMenu(app, it, anchor);
  if (isoHook(app, it)) return;
  if (it.tool) app.setTool(app.tool === it.tool && it.tool !== 'select' ? 'select' : it.tool);
  if (cmdsOf(it).length) import('./cmdpanel.js').then((m) => m.floatCmdPanel(app, it, anchor));
  else if (it.sec) showSection(app, it.sec[0]);
  renderCatAgain();
}
/** A tool that is only a choice of actions (add an image): a small menu by the button. */
function cmdMenu(app, it, anchor) {
  closeContext();
  const menu = h('div', { class: 'ctxmenu', role: 'menu' }, cmdsOf(it).map((c) => h('button', { type: 'button', class: 'cmi', onClick: () => { closeContext(); c.run(app); } }, icon(c.icon, 18), h('span', {}, c.label))));
  document.body.append(menu);
  const r = anchor?.getBoundingClientRect?.() || { left: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0 };
  const m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - m.width / 2, innerWidth - m.width - 6))}px`;
  menu.style.top = `${r.top - m.height - 8 > 6 ? r.top - m.height - 8 : Math.min(r.bottom + 8, innerHeight - m.height - 6)}px`;
  setTimeout(() => document.addEventListener('pointerdown', onOutside, true), 0);
}
let renderCatAgain = () => {};
let isoHook = () => false;
/** The shell decides whether a tool opens the isolation page (phone). */
export function setIsoHook(fn) { isoHook = fn; }
export function setRerender(fn) { renderCatAgain = fn; }

/* ------------------------------ home menu ------------------------------ */
/** The home menu is the same on every device (التصحيحات الموحّدة §5). */
export function openHome(app) { import('./shell.js').then((m) => m.openStart(app)); }
export function closeHome() { document.querySelector('.homeback')?.remove(); }


export async function importFromApps(app) {
  const items = await listInbox();
  const body = items.length ? h('div', { class: 'projects' }, items.map((it) => h('div', { class: 'pcard' },
    h('button', { type: 'button', class: 'pthumb', onClick: async () => {
      const f = it.svg ? new File([it.svg], (it.name || 'design') + '.svg', { type: 'image/svg+xml' }) : new File([it.blob], (it.name || 'image') + '.png', { type: it.mime || 'image/png' });
      await importGraphic(app, [f]);
      await removeInbox(it.id).catch(() => {});
      closeSheet(); toast('استُورد');
    } }, it.blob ? h('img', { src: URL.createObjectURL(it.blob), alt: '' }) : h('span', {}, 'SVG')),
    h('div', { class: 'pmeta' }, h('strong', {}, it.name || 'بلا اسم'), h('small', {}, APPS[it.from] || it.from || ''))))) : h('p', { class: 'hint' }, 'لا يوجد شيء مرسل من برامجك الأخرى بعد. من أي برنامج اختر «إرسال إلى برنامج الخط».');
  openSheet('استيراد من برامجي', body, { wide: true });
}


/* ------------------------------ settings ------------------------------ */
export function applyLook(app) {
  const s = app.settings;
  const theme = s.theme === 'light' ? 'light' : 'dark'; // dark by default (spec v2)
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.setProperty('--ic', '20px'); // التصحيحات الموحّدة §2: 20 px icons
  document.body.classList.remove('labels');
  setLang(s.lang || 'ar');
}

export function openSettings(app) {
  const s = app.settings;
  const save = (rebuild) => { app.saveSettings?.(); applyLook(app); if (rebuild) app.emit('rebuildUI'); };
  const check = (key, label, def = true) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s[key] ?? def, onChange: (e) => { s[key] = e.target.checked; save(); } }), label);
  openSheet('الإعدادات', h('div', { class: 'settings' },
    field('اللغة', select([['ar', 'عربي'], ['en', 'إنجليزي']], s.lang || 'ar', (v) => { s.lang = v; save(true); closeSheet(); })),
    field('المظهر', select([['dark', 'داكن'], ['light', 'فاتح']], s.theme === 'light' ? 'light' : 'dark', (v) => { s.theme = v; save(); })),
    field('الواجهة', select([['auto', 'تلقائي'], ['mobile', 'جوال'], ['tablet', 'تابلت'], ['laptop', 'لابتوب']], s.mode || 'auto', (v) => { s.mode = v; save(); app.emit('applyMode'); })),
    check('gestures', 'الإيماءات'),
    check('keepLive', 'نسخة حيّة'),
    h('div', { class: 'brow' },
      btn('font', 'خطوط لينة', () => import('./fontpicker.js').then((m) => m.openSoftChooser(app)), { class: 'small' }),
      btn('keyboard', 'الاختصارات', () => import('./laptop.js').then((m) => m.editShortcuts(app)), { class: 'small' }),
      btn('book', 'الدليل', () => { closeSheet(); app.emit('guide'); }, { class: 'small' }),
      btn('info', 'عن كلمة', () => aboutDialog(app), { class: 'small' }))));
}

/* ------------------------------ shortcuts ------------------------------ */
export const SHORTCUTS = [
  ['Ctrl+Z', 'تراجع'], ['Ctrl+Y / Ctrl+Shift+Z', 'إعادة'], ['Ctrl+X', 'قص'], ['Ctrl+C', 'نسخ'], ['Ctrl+V', 'لصق'], ['Ctrl+D', 'تكرار'],
  ['Delete', 'حذف'], ['Ctrl+A', 'تحديد الكل'], ['Ctrl+G / Ctrl+Shift+G', 'تجميع / فك التجميع'], ['Ctrl+] / Ctrl+[', 'تقديم للأمام / إرجاع للخلف'],
  ['Ctrl+S', 'حفظ'], ['Ctrl+Shift+S', 'حفظ باسم'], ['Ctrl+O', 'فتح'], ['Ctrl+N', 'جديد'], ['Ctrl+E', 'تصدير'], ['Ctrl+Shift+O', 'تحويل إلى أشكال'],
  ['Ctrl+R', 'مساطر'], ["Ctrl+'", 'شبكة'], ['Ctrl+0', 'ملاءمة الشاشة'], ['Ctrl++ / Ctrl+-', 'تكبير وتصغير'],
  ['V', 'تحديد'], ['T', 'كتابة'], ['K', 'مداد'], ['L', 'الحروف'], ['A', 'العُقد'], ['P', 'المرسمة'], ['B', 'كتابة يدوية'], ['E', 'ممحاة'], ['C', 'سكين'], ['M', 'باني الأشكال'], ['W', 'غلاف وتشويه'], ['Q', 'كوفي مربع'], ['H', 'تحريك اللوحة'],
  ['الأسهم (+Shift)', 'نقل 1 (أو 10)'], ['المسافة + سحب', 'تحريك اللوحة'], ['Esc', 'إلغاء / رجوع للتحديد'], ['Enter', 'إنهاء خط المرسمة'],
];
export function shortcutsSheet() {
  openSheet('اختصارات لوحة المفاتيح', h('table', { class: 'keys' }, SHORTCUTS.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v)))));
}

/* ------------------------------ context menu ------------------------------ */
// التصحيحات الموحّدة §8: long press (or right click) near the finger; its content
// follows the current tool. Icon + one word; on the laptop the shortcut too.
export function openContextMenu(app, cv, e) {
  const laptop = document.body.classList.contains('laptop') && e.pointerType !== 'touch';
  const it = (ic, label, run, ok = true, key = '', keep = false) => (ok || keep ? h('button', { type: 'button', class: 'cmi', disabled: !ok, onClick: () => { closeContext(); run(); } }, icon(ic, 18), h('span', {}, label), laptop && key ? h('kbd', {}, key) : null) : null);
  const sep = () => h('hr');
  let kids;
  const isoItems = isoCmds();
  if (isoItems.length) {
    // inside the isolation page: this tool's own commands, in words
    kids = isoItems.map((c, i) => it(c.icon, c.label, () => isoPick(i)));
  } else {
    const ev = cv.ev(e);
    const hit = cv.hitObject(e, ev.x, ev.y);
    if (hit && !app.selection.includes(hit.id)) { app.select(hit.id); app.render({ panels: true }); }
    const one = app.one, has = app.selection.length > 0;
    const all = () => app.select(app.doc.objects.filter((o) => !o.locked && o.visible !== false).map((o) => o.id));
    kids = [
      it('squareDashed', 'الكل', all, true, 'Ctrl+A'),
      it('copy', 'نسخ', () => Clip.copy(app), has, 'Ctrl+C', true),
      it('paste', 'لصق', () => Clip.paste(app), !!Clip.data, 'Ctrl+V', true),
      it('trash', 'حذف', () => app.deleteSelection(), has, 'Del', true),
    ];
    if (has) {
      kids.push(sep(),
        it('cut', 'قص', () => Clip.cut(app), true, 'Ctrl+X'),
        it('copyPlus', 'تكرار', () => app.duplicateSelection(), true, 'Ctrl+D'),
        it('pick', 'المظهر', () => { Clip.style = clone(one.style); toast('نُسخ'); }, !!one?.style),
        it('paintbrush', 'تطبيقه', () => { app.selected.forEach((o) => { if (o.style) o.style = clone(Clip.style); }); app.commit('لصق المظهر'); app.render({ panels: true }); }, !!Clip.style),
        it('library', 'مكتبتي', () => saveSelectionAsSticker(app)));
      if (laptop) {
        kids.push(sep(),
          it('front', 'أعلى', () => app.arrange('top'), true, 'Ctrl+]'), it('back', 'أسفل', () => app.arrange('bottom'), true, 'Ctrl+['),
          it('group', 'تجميع', () => app.emit('group'), app.selection.length > 1, 'Ctrl+G'), it('ungroup', 'فك', () => app.emit('ungroup'), one?.type === 'group', 'Ctrl+Shift+G'),
          it('textCursor', 'تعديل', () => app.emit('editText'), one?.type === 'text'),
          it('vector', 'تحويل', () => convertSelection(app), one?.type !== 'path' && one?.type !== 'image', 'Ctrl+Shift+O'),
          it('nodes', 'عقد', () => app.setTool('nodes'), one?.type === 'path', 'A'));
      }
    }
  }
  closeContext();
  const menu = h('div', { class: 'ctxmenu', role: 'menu' }, kids);
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(e.clientX - r.width / 2, innerWidth - r.width - 6))}px`;
  menu.style.top = `${Math.max(6, Math.min(e.clientY - r.height - 12 > 40 ? e.clientY - r.height - 12 : e.clientY + 12, innerHeight - r.height - 6))}px`;
  setTimeout(() => document.addEventListener('pointerdown', onOutside, true), 0);
}
function onOutside(e) { if (!e.target.closest('.ctxmenu')) closeContext(); }
export function closeContext() { document.querySelector('.ctxmenu')?.remove(); document.removeEventListener('pointerdown', onOutside, true); }

/* ------------------------------ tooltips (touch long-press) ------------------------------ */
export function installTooltips() {
  let timer = null, tip = null;
  const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; };
  document.addEventListener('pointerdown', (e) => {
    hide();
    if (e.pointerType === 'mouse') return;
    const b = e.target.closest?.('.btn[title], .chip[title]');
    if (!b) return;
    timer = setTimeout(() => {
      tip = h('div', { class: 'tipbubble' }, oneWord(b, b.getAttribute('title')));
      document.body.append(tip);
      const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
      tip.style.top = `${r.top > t.height + 16 ? r.top - t.height - 8 : r.bottom + 8}px`;
      setTimeout(hide, 2600);
    }, 450);
  }, true);
  document.addEventListener('pointerup', () => clearTimeout(timer), true);
  document.addEventListener('pointercancel', hide, true);
}

export { pickFile };
