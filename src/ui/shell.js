// Spec v2 shell: interface detection (phone / tablet / laptop), the start
// screen, the phone's layers strip, the isolation page, the zoom lens and
// full screen.
import { h, btn, icon, toast, openSheet, closeSheet, slider, pickFile } from './dom.js';
import { tr } from './i18n.js';
import { Store } from '../core/store.js';
import { toSVG } from '../core/export.js';
import { clone } from '../core/model.js';
import { newProjectDialog, openProjectFile, importGraphic } from './menus.js';
import { openSettings } from './chrome.js';
import { openLibrary } from './library.js';
import { cmdsOf } from './catalog.js';

/* ------------------------------ interface ------------------------------ */
/** phone < 600 px; laptop ≥ 1200 px with a mouse; tablet in between (or a big touch screen). */
export function detectMode(setting) {
  if (setting && setting !== 'auto') return setting;
  const w = Math.min(window.innerWidth, screen.width || window.innerWidth);
  const fine = matchMedia('(pointer: fine)').matches;
  if (window.innerWidth < 600 || w < 600) return 'mobile';
  if (window.innerWidth >= 1200 && fine) return 'laptop';
  return 'tablet';
}

export function goFullscreen() {
  if (document.fullscreenElement || !document.body.classList.contains('mobile') && !document.body.classList.contains('tablet')) return;
  if (!matchMedia('(pointer: coarse)').matches) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

/* ------------------------------ confirm ------------------------------ */
export function confirmSheet(msg, yes = 'نعم', no = 'لا') {
  return new Promise((res) => {
    const done = (v) => { closeSheet(); res(v); };
    openSheet('تأكيد', h('div', { class: 'confirm' }, h('p', {}, msg),
      h('div', { class: 'brow' }, btn('check', yes, () => done(true), { class: 'primary' }), btn('close', no, () => done(false)))),
    { onClose: () => res(false) });
  });
}

/* ------------------------------ start screen ------------------------------ */
let startTok = 0;
/** «البيت» (التصحيحات الموحّدة §5): the first screen and the home icon are the
 *  same list: new, open, save, save as, settings, exit, and the previous projects. */
export async function openStart(app) {
  closeStart();
  const tok = startTok;
  const list = await Store.listProjects();
  if (tok !== startTok) return; // closed while loading
  const go = async (fn) => { closeStart(); goFullscreen(); await fn(); };
  const row = (ic, label, run) => h('button', { type: 'button', class: 'strow', title: label, onClick: run }, icon(ic, 20), h('span', {}, label));
  // previous projects: pinned first; each card has pin, open and delete (icons only)
  const pins = app.settings.pinned || [];
  const sorted = [...list].sort((x, y) => (pins.includes(y.id) ? 1 : 0) - (pins.includes(x.id) ? 1 : 0));
  const openP = (p) => go(async () => { if (p.id !== app.projectId) { await app.saveNow(); await app.openProject(await Store.loadProject(p.id)); } });
  const cards = h('div', { class: 'stcards' }, sorted.slice(0, 60).map((p) => {
    const pinned = pins.includes(p.id);
    return h('div', { class: 'stcard' + (p.id === app.projectId ? ' on' : '') + (pinned ? ' pinned' : ''), 'data-id': p.id },
      h('button', { type: 'button', class: 'stthumb', title: p.name, 'aria-label': p.name, onClick: () => openP(p) },
        p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('span', { class: 'stph' }, 'ك')),
      h('b', {}, p.name),
      h('div', { class: 'stacts' },
        btn('pin', 'تثبيت', () => { app.settings.pinned = pinned ? pins.filter((x) => x !== p.id) : [p.id, ...pins]; app.saveSettings?.(); openStart(app); }, { iconOnly: true, class: 'ghost' + (pinned ? ' active' : ''), title: 'تثبيت' }),
        btn('open', 'فتح', () => openP(p), { iconOnly: true, class: 'ghost', title: 'فتح' }),
        btn('trash', 'حذف', async () => {
          if (p.id === app.projectId) return toast('مفتوح');
          if (!(await confirmSheet(`حذف «${p.name}»؟`, 'حذف', 'إلغاء'))) return;
          await Store.deleteProject(p.id); app.settings.pinned = pins.filter((x) => x !== p.id); app.saveSettings?.(); openStart(app);
        }, { iconOnly: true, class: 'ghost', title: 'حذف' })));
  }));
  const { saveAsDialog } = await import('./menus.js');
  const el = h('div', { class: 'startscreen', role: 'dialog', 'aria-label': 'كلمة' },
    h('div', { class: 'sthead' },
      h('div', { class: 'stbrand' }, h('span', { class: 'stlogo' }, 'ك'), h('h1', {}, 'كلمة')),
      app.projectId ? btn('close', 'رجوع', () => { closeStart(); goFullscreen(); }, { iconOnly: true, class: 'ghost stclose', title: 'رجوع' }) : null),
    h('nav', { class: 'strows' },
      row('new', 'جديد', () => go(() => newProjectDialog(app))),
      row('open', 'فتح', () => go(async () => { const m = await import('./menus.js'); m.projectsDialog(app); })),
      row('save', 'حفظ', () => go(async () => { await app.saveNow(); toast('حُفظ'); })),
      row('saveAll', 'حفظ باسم', () => go(() => saveAsDialog(app))),
      row('settings', 'إعدادات', () => openSettings(app)),
      row('logOut', 'إنهاء', async () => { await app.saveNow(); toast('حُفظ'); setTimeout(() => window.close(), 300); })),
    cards);
  document.body.append(el);
}
export function closeStart() { startTok++; document.querySelector('.startscreen')?.remove(); }

/* ------------------------------ layers strip (phone) ------------------------------ */
const thumbCache = new Map();
export const Strip = { busy: false };
function thumbOf(app, o) {
  const key = JSON.stringify(o);
  const c = thumbCache.get(o.id);
  if (c && c.key === key) return c.url;
  let url = '';
  try { url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(toSVG(app.doc, { objects: [{ ...o, visible: true }], crop: 'content', background: false })); } catch { /* ignore */ }
  thumbCache.set(o.id, { key, url });
  return url;
}

export function renderLayerStrip(app, host) {
  host.innerHTML = '';
  const objs = [...app.doc.objects].reverse(); // top layer first
  host.append(h('button', { type: 'button', class: 'lsadd', title: 'إضافة', 'aria-label': 'إضافة طبقة', onClick: (e) => addMenu(app, e.currentTarget) }, icon('plus', 20)));
  for (const o of objs) {
    const sel = app.selection.includes(o.id);
    // the frame tells the kind (4 Dec): text = square with an «A», pixels = round corners, vector = sharp corners
    const kind = o.type === 'text' ? 'text' : o.type === 'image' ? 'raster' : 'vector';
    const card = h('div', { class: `lscard k-${kind} ${sel ? 'on' : ''} ${o.visible === false ? 'off' : ''}`, 'data-id': o.id, 'data-kind': kind, title: o.name || '' },
      h('div', { class: 'lsthumb' }, h('img', { src: thumbOf(app, o), alt: '', draggable: false }), kind === 'text' ? h('span', { class: 'lskind' }, 'A') : null),
      o.locked ? h('span', { class: 'lslock' }, icon('lock', 12)) : null);
    dragToReorder(app, host, card, o);
    host.append(card);
  }
}

function popMenu(anchor, items) {
  document.querySelector('.popmenu')?.remove();
  const m = h('div', { class: 'popmenu', role: 'menu' }, items.filter(Boolean).map(([ic, label, run]) =>
    h('button', { type: 'button', class: 'cmi', onClick: () => { m.remove(); run(); } }, icon(ic, 18), h('span', {}, label))));
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), mr = m.getBoundingClientRect();
  m.style.left = `${Math.max(6, Math.min(r.left, innerWidth - mr.width - 6))}px`;
  m.style.top = `${Math.max(6, r.top - mr.height - 6)}px`;
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}

/** «+» (4 Dec): icons only — text, file, studio (the phone's gallery: the latest photos), my library. */
export function addMenu(app, anchor) {
  document.querySelector('.popmenu')?.remove();
  const go = (fn) => () => { m.remove(); fn(); };
  const pick = (accept) => async () => { const f = await pickFile(accept, { multiple: true }); if (f.length) importGraphic(app, f); };
  const item = (ic, label, run) => h('button', { type: 'button', class: 'btn', title: label, 'aria-label': label, 'data-add': ic, onClick: go(run) }, icon(ic, 20));
  const m = h('div', { class: 'popmenu addmenu', role: 'menu' },
    item('tabText', 'نص', () => app.emit('newTextLayer')),
    item('folder', 'ملف', pick('.svg,.png,.jpg,.jpeg,.webp,.gif')),
    item('studio', 'استوديو', pick('image/*')),
    item('library', 'مكتبتي', () => openLibrary(app)));
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), mr = m.getBoundingClientRect();
  m.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - mr.width / 2, innerWidth - mr.width - 6))}px`;
  m.style.top = `${Math.max(6, r.top - mr.height - 6)}px`;
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}

function layerMenu(app, o, anchor) {
  const sel = () => app.select(o.id);
  popMenu(anchor, [
    ['trash', 'حذف', () => { sel(); app.deleteSelection(); }],
    ['copyPlus', 'تكرار', () => { sel(); app.duplicateSelection(); }],
    [o.visible === false ? 'eye' : 'eyeOff', o.visible === false ? 'إظهار' : 'إخفاء', () => { o.visible = o.visible === false; app.commit('إظهار/إخفاء'); app.render({ panels: true }); }],
    [o.locked ? 'unlock' : 'lock', o.locked ? 'فتح' : 'قفل', () => { o.locked = !o.locked; if (o.locked) app.selection = app.selection.filter((i) => i !== o.id); app.commit('قفل'); app.render({ panels: true }); }],
    ['textCursor', 'تسمية', () => { const n = prompt('الاسم', o.name || ''); if (n != null) { o.name = n.trim() || o.name; app.commit('تسمية'); app.render({ panels: true }); } }],
  ]);
}

/** Tap selects; a horizontal swipe scrolls the strip; a long press then drag reorders. */
function dragToReorder(app, host, card, o) {
  let st = null, timer = 0;
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.lsmore')) return;
    st = { x: e.clientX, y: e.clientY, sl: host.scrollLeft, moved: false, drag: false, id: e.pointerId };
    try { card.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    Strip.busy = true;
    timer = setTimeout(() => { if (st && !st.moved) { st.drag = true; card.classList.add('dragging'); navigator.vibrate?.(20); } }, 380);
  });
  card.addEventListener('pointermove', (e) => {
    if (!st) return;
    const dx = e.clientX - st.x;
    if (!st.drag && (Math.abs(dx) > 8 || Math.abs(e.clientY - st.y) > 8)) st.moved = true;
    if (st.drag) { st.moved = st.moved || Math.abs(dx) > 8; card.style.transform = `translateX(${dx}px)`; return; }
    if (st.moved) { clearTimeout(timer); host.scrollLeft = st.sl - dx * (getComputedStyle(host).direction === 'rtl' ? 1 : 1); }
  });
  const end = (e) => {
    clearTimeout(timer);
    Strip.busy = false;
    if (!st) return;
    const s = st; st = null;
    card.classList.remove('dragging'); card.style.transform = '';
    if (s.drag && !s.moved) { card.classList.remove('dragging'); multiSelect(app, o); return; }
    if (s.drag) {
      const target = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest?.('.lscard')).find((c) => c && c.dataset.id !== o.id);
      if (target) {
        const objs = app.doc.objects;
        const from = objs.findIndex((x) => x.id === o.id);
        const to = objs.findIndex((x) => x.id === target.dataset.id);
        if (from >= 0 && to >= 0) { const [m] = objs.splice(from, 1); objs.splice(to, 0, m); app.commit('ترتيب الطبقات'); app.render({ panels: true }); }
      }
      return;
    }
    if (!s.moved) {
      if (o.locked) return layerMenu(app, o, card);
      if (Strip.multi) { const ids = new Set(app.selection); if (ids.has(o.id)) ids.delete(o.id); else ids.add(o.id); app.select([...ids]); }
      // a tap on the chosen layer opens its menu (delete, duplicate, hide, lock, name)
      else if (app.selection.length === 1 && app.selection[0] === o.id) layerMenu(app, o, card);
      else app.select(o.id);
    }
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', () => { clearTimeout(timer); Strip.busy = false; st = null; card.classList.remove('dragging'); card.style.transform = ''; });
}

/* ------------------------------ multi-select (phone) ------------------------------ */
// التصحيحات الموحّدة §9: a long press on a layer thumbnail starts «تحديد متعدد»;
// tapping other thumbnails adds them; the row then offers merge, group and align.
export function multiSelect(app, o) {
  Strip.multi = true;
  navigator.vibrate?.(15);
  app.select([...new Set([...app.selection, o.id])]);
  document.body.classList.add('multisel');
  app.emit('multisel', true);
}
export function endMulti(app) {
  if (!Strip.multi) return;
  Strip.multi = false;
  document.body.classList.remove('multisel');
  app.emit('multisel', false);
  app.render({ panels: true });
}
/** Merge: words become shapes, then the shapes unite into one (with an image they are grouped). */
export async function mergeSelection(app) {
  if (app.selection.length < 2) return toast('حدّد عنصرين');
  const { convertSelection } = await import('./panels.js');
  const hasImg = app.selected.some((o) => o.type === 'image');
  if (hasImg) { app.emit('group'); return; }
  convertSelection(app);
  const { shapeOp } = await import('../phase3.js');
  shapeOp(app, 'unite', 'دمج');
}
export function multiBar(app) {
  const align = async (how) => { const m = await import('../phase7.js'); m.alignSel(app, how, false); };
  return h('div', { class: 'multibar' },
    btn('check', 'تم', () => endMulti(app), { iconOnly: true, title: 'تم', class: 'cmd' }),
    btn('merge', 'دمج', () => mergeSelection(app), { iconOnly: true, title: 'دمج', class: 'cmd' }),
    btn('group', 'تجميع', () => app.emit('group'), { iconOnly: true, title: 'تجميع', class: 'cmd' }),
    btn('alignR', 'يمين', () => align('right'), { iconOnly: true, title: 'يمين', class: 'cmd' }),
    btn('alignCV', 'وسط', () => align('centerH'), { iconOnly: true, title: 'وسط', class: 'cmd' }),
    btn('alignL', 'يسار', () => align('left'), { iconOnly: true, title: 'يسار', class: 'cmd' }),
    btn('alignT', 'فوق', () => align('top'), { iconOnly: true, title: 'فوق', class: 'cmd' }),
    btn('alCenterH', 'منتصف', () => align('middle'), { iconOnly: true, title: 'منتصف', class: 'cmd' }),
    btn('alignB', 'تحت', () => align('bottom'), { iconOnly: true, title: 'تحت', class: 'cmd' }),
    btn('trash', 'حذف', () => { app.deleteSelection(); endMulti(app); }, { iconOnly: true, title: 'حذف', class: 'cmd' }));
}

/* ------------------------------ preview ▶ ------------------------------ */
/** The design alone, full screen, as it will be saved; a tap closes it. */
export function openPreview(app) {
  document.querySelector('.previewscreen')?.remove();
  const svg = toSVG(app.doc, { crop: 'artboard', background: true });
  const el = h('div', { class: 'previewscreen', role: 'dialog', 'aria-label': 'معاينة', onClick: () => el.remove() },
    h('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), alt: '' }));
  document.body.append(el);
}

/* ------------------------------ zoom lens ------------------------------ */
export function lensPopover(anchor, canvas, stage) {
  document.querySelector('.lenspop')?.remove();
  const toZ = (v) => Math.pow(2, v / 50); // −150..+150 → 12.5 % .. 800 %
  const fromZ = (z) => Math.round(Math.log2(z) * 50);
  const lbl = h('b', {}, `${Math.round(canvas.z * 100)}%`);
  const rng = h('input', { type: 'range', min: -150, max: 150, value: fromZ(canvas.z), 'aria-label': 'التكبير' });
  const setZ = (z) => { const r = stage.getBoundingClientRect(); canvas.zoomAt(z / canvas.z, r.width / 2, r.height / 2); lbl.textContent = `${Math.round(canvas.z * 100)}%`; };
  rng.addEventListener('input', () => setZ(toZ(Number(rng.value))));
  const pop = h('div', { class: 'lenspop' },
    btn('zoomOut', 'تصغير', () => { setZ(canvas.z / 1.25); rng.value = fromZ(canvas.z); }, { iconOnly: true, class: 'ghost small' }),
    rng,
    btn('zoomIn', 'تكبير', () => { setZ(canvas.z * 1.25); rng.value = fromZ(canvas.z); }, { iconOnly: true, class: 'ghost small' }),
    lbl,
    btn('fit', 'ملاءمة الشاشة', () => { canvas.fit(); lbl.textContent = `${Math.round(canvas.z * 100)}%`; rng.value = fromZ(canvas.z); }, { iconOnly: true, class: 'ghost small' }),
    btn(null, '100%', () => { setZ(1); rng.value = 0; }, { class: 'ghost small' }));
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.top = `${r.bottom + 6}px`;
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { pop.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}

/* ------------------------------ isolation page ------------------------------ */
// One tool on one layer, with ✕ (discard, after confirmation) and ✓ (apply).
export const Iso = { active: null };

export function enterIsolation(app, it) {
  if (Iso.active) return true;
  if (it.needSel && !app.selection.length) { toast('اختر طبقة'); return true; }
  if (app.pending) app.applyPreview();
  app.commit();
  Iso.active = {
    label: it.label, item: it, sections: it.iso === null ? null : [], snap: app.lastSnap, sel: app.selection.slice(),
    undoLen: app.undoStack.length, prevTool: app.tool,
    ids: new Set(app.doc.objects.map((o) => o.id)), // layers made inside the page are not ghosted
  };
  app.iso = Iso.active;
  document.body.classList.add('isolate');
  if (Iso.skipPop) Iso.pushAfter = true; else history.pushState({ iso: 1 }, '');
  window.midad.toggleDrawer?.(it.iso === null ? 'props' : null);
  if (it.tool) app.setTool(it.tool); else it.run?.();
  app.emit('isolate', true);
  setTimeout(() => window.midad.canvas?.fit?.(), 60);
  app.render({ panels: true });
  return true;
}

export async function applyIsolation(app) {
  const a = Iso.active; if (!a) return;
  if (app.pending) await app.applyPreview();
  // squash every step taken inside the page into one history step
  const steps = app.undoStack.length - a.undoLen;
  if (steps > 1) app.undoStack.splice(a.undoLen + 1, steps - 1);
  if (steps >= 1) app.undoStack[a.undoLen].label = a.label;
  app.commit(a.label);
  leave(app);
}

export async function cancelIsolation(app, ask = true) {
  const a = Iso.active; if (!a) return;
  const changed = JSON.stringify(app.doc) !== a.snap || app.pending;
  if (ask && changed && !(await confirmSheet('تجاهل كل التغييرات والعودة؟', 'تجاهل', 'متابعة العمل'))) return false;
  app.pending = null; app.emit('preview', null);
  app.undoStack.length = a.undoLen;
  app.redoStack = [];
  app.restore(a.snap, a.sel);
  leave(app);
  return true;
}

function leave(app) {
  Iso.active = null; app.iso = null;
  document.body.classList.remove('isolate');
  window.midad.toggleDrawer?.(null);
  if (history.state?.iso) { Iso.skipPop = true; history.back(); }
  app.setTool('select');
  app.emit('isolate', false);
  app.render({ panels: true });
}

window.addEventListener('popstate', async () => {
  const app = window.midad?.app;
  // our own history.back() after ✓ / ✕: not a back-button press
  if (Iso.skipPop) { Iso.skipPop = false; if (Iso.pushAfter) { Iso.pushAfter = false; history.pushState({ iso: 1 }, ''); } return; }
  if (!Iso.active || !app) return;
  // Android back button = ✕ (with confirmation)
  const ok = await cancelIsolation(app, true);
  if (ok === false) history.pushState({ iso: 1 }, '');
});

/** The isolation page keeps the main top bar's look and order (Ali, 4 Dec,
 *  from «لقطة»): home with ✕ and ✓ beside it on the left; select, hand,
 *  lens, undo, redo and preview on the right. One 40px row, 20px icons. */
export function isoTopBar(app, canvas, stage) {
  let lens;
  const B = (ic, label, fn, o = {}) => btn(ic, label, fn, { iconOnly: true, title: label, size: 20, ...o });
  const pan = () => { const a = Iso.active; if (!a) return; if (app.tool === 'pan') app.setTool(a.isoTool || 'select'); else { a.isoTool = app.tool; app.setTool('pan'); } };
  const sel = () => { const a = Iso.active; if (a?.item?.tool && app.tool !== a.item.tool) app.setTool(a.item.tool); else app.setTool('select'); };
  const bar = h('header', { class: 'isotop' },
    B('home', 'البيت', () => openStart(app), { class: 'homebtn' }),
    B('close', 'تجاهل', () => cancelIsolation(app), { class: 'isono' }),
    B('check', 'اعتماد', () => applyIsolation(app), { class: 'isook' }),
    h('span', { class: 'spacer' }),
    B('select', 'تحديد', sel, { tool: 'select' }),
    B('pan', 'تحريك', pan, { tool: 'pan' }),
    lens = B('lens', 'عدسة', () => lensPopover(lens, canvas, stage)),
    B('undo', 'تراجع', () => app.undo(), { class: 'isoundo' }),
    B('redo', 'تقدّم', () => app.redo(), { class: 'isoredo' }),
    B('preview', 'معاينة', () => openPreview(app)));
  const sync = () => {
    bar.querySelector('[data-tool="pan"]')?.classList.toggle('active', app.tool === 'pan');
    bar.querySelector('[data-tool="select"]')?.classList.toggle('active', app.tool === 'select');
    bar.querySelector('.isoundo').disabled = !app.undoStack.length;
    bar.querySelector('.isoredo').disabled = !app.redoStack.length;
  };
  app.on('isolate', (on) => { if (on) Iso.active.isoTool = app.tool; sync(); });
  app.on('tool', (t) => { sync(); if (Iso.active && t !== 'pan' && t !== 'select') Iso.active.isoTool = t; });
  app.on('history', sync);
  return bar;
}

/** Bottom of the isolation page: this tool's commands (and the one control a
 *  command needs). The first icon is the opacity of the other visible layers. */
export function isoDock(app) {
  const dock = h('div', { class: 'isodock' });
  let cur = null;
  const onSec = (titles) => {
    const a = Iso.active; if (!a) return;
    a.sections = titles || [];
    window.midad.toggleDrawer?.(titles ? 'props' : null);
    app.render({ panels: true });
  };
  app.on('isolate', async (on) => {
    dock.innerHTML = ''; cur = null;
    if (!on || !Iso.active?.item || Iso.active.sections === null) return;
    const { cmdPanel } = await import('./cmdpanel.js');
    const it = Iso.active.item;
    const ghost = { icon: 'layers', label: 'البقية', slider: { min: 0, max: 100, get: (a) => Math.round((a.settings.isoGhost ?? 0.3) * 100), set: (a, v) => { a.settings.isoGhost = v / 100; a.saveSettings?.(); window.midad.canvas.draw(); } } };
    cur = cmdPanel(app, { ...it, cmds: [ghost, ...cmdsOf(it)] }, { onSec, from: 1 });
    cur.el.querySelector('.cmdrow .btn')?.classList.add('ghostcmd');
    dock.append(cur.el);
  });
  return dock;
}
/** The commands of the open isolation page (for its long-press menu). */
export function isoCmds() { return Iso.active?.item ? cmdsOf(Iso.active.item) : []; }
export function isoPick(i) { document.querySelectorAll('.isodock .cmdrow .btn')[i + 1]?.click(); }

/** Ghost slider and section filter for the settings sheet in isolation. */
export function isoSheetHeader(app) {
  const s = app.settings;
  return h('div', { class: 'isoghost' }, slider('شفافية بقية التصميم', Math.round((s.isoGhost ?? 0.3) * 100), {
    min: 0, max: 100, unit: '%',
    onInput: (v) => { s.isoGhost = v / 100; window.midad.canvas.draw(); },
    onChange: () => app.saveSettings?.(),
  }));
}

/** Hide panel sections that are not about the isolated tool. */
export function filterIsoSections(app, host) {
  const a = Iso.active;
  const secs = [...host.querySelectorAll('.psec')];
  secs.forEach((x) => { x.hidden = false; });
  if (!a) return;
  if (a.sections === null) return; // whole-layer isolation (tablet): every setting stays
  const keep = (a.sections || []).map((t) => tr(t));
  const match = (x) => { const t = x.querySelector('h3')?.textContent || ''; return keep.some((k) => t.startsWith(k)); };
  if (!keep.length) { secs.forEach((x) => { x.hidden = true; }); return; }
  if (secs.some(match)) secs.forEach((x) => { x.hidden = !match(x); });
}

export { clone };
