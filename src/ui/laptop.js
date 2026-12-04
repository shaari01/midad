// Spec v2, laptop interface (reference: Photoshop / Illustrator): a full text
// menu bar, an options bar for the current tool, open projects in tabs,
// docked panels (properties, layers, history, navigator) that fold and
// resize, a status bar, right-click on layers and editable shortcuts.
import { h, btn, icon, toast, openSheet } from './dom.js';
import { tr } from './i18n.js';
import { CATS, catItems, shortcutsSheet, toolTap, openSettings, Clip, flip } from './chrome.js';
import { TOOLBAR } from '../tools/index.js';
import { Store } from '../core/store.js';
import { toSVG } from '../core/export.js';
import { mul, translate, scaleM, rotateM } from '../core/model.js';
import { aboutDialog, newProjectDialog, projectsDialog, saveAsDialog } from './menus.js';

const isLaptop = () => document.body.classList.contains('laptop');

/* ------------------------------ shortcuts (editable) ------------------------------ */
/** Effective one-key tool shortcuts: the user's choice, else the default. */
export function toolKeys(app) {
  const user = app.settings.keys || {};
  const out = {};
  const all = [...TOOLBAR.filter((t) => t.key), ...CATS.flatMap((c) => catItems(app, c.id)).filter((i) => i.tool && i.key).map((i) => ({ id: i.tool, key: i.key.toLowerCase(), label: i.label }))];
  for (const t of all) if (!(t.id in out)) out[t.id] = { key: (user[t.id] ?? t.key).toLowerCase(), label: t.label };
  return out;
}
export function toolForKey(app, k) {
  const m = toolKeys(app);
  return Object.keys(m).find((id) => m[id].key === k);
}

export function editShortcuts(app) {
  const keys = toolKeys(app);
  const rows = Object.entries(keys).map(([id, { key, label }]) => {
    const inp = h('input', { class: 'keyin', value: key.toUpperCase(), maxlength: 1, 'aria-label': tr(label), readonly: true });
    inp.addEventListener('keydown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const k = e.key.toLowerCase();
      if (k === 'escape' || k === 'tab') { inp.blur(); return; }
      if (!/^[a-z0-9]$/.test(k)) return toast('اختر حرفًا لاتينيًا أو رقمًا');
      const clash = Object.entries(toolKeys(app)).find(([oid, v]) => oid !== id && v.key === k);
      if (clash) return toast(`الحرف ${k.toUpperCase()} مستعمل لـ«${tr(clash[1].label)}»`, 'error');
      app.settings.keys = { ...(app.settings.keys || {}), [id]: k };
      app.saveSettings?.();
      inp.value = k.toUpperCase();
      inp.blur();
    });
    return h('tr', {}, h('td', {}, tr(label)), h('td', {}, inp));
  });
  openSheet('تعديل اختصارات الأدوات', h('div', {},
    h('p', { class: 'hint' }, 'اضغط على الخانة ثم الحرف الجديد. اختصارات Ctrl ثابتة وتجدها في «اختصارات لوحة المفاتيح».'),
    h('table', { class: 'keys' }, rows),
    h('div', { class: 'brow' }, btn('restore', 'استعادة الافتراضي', () => { app.settings.keys = {}; app.saveSettings?.(); editShortcuts(app); }, { class: 'small' }))));
}

/* ------------------------------ menu bar ------------------------------ */
export function menuBar(app, extra) {
  const bar = h('nav', { class: 'menubar', 'aria-label': 'القائمة', role: 'menubar' });
  const keyOf = (it) => {
    if (it.tool) { const k = toolKeys(app)[it.tool]?.key; return k ? k.toUpperCase() : ''; }
    const m = /\((Ctrl[^)]*|Delete)\)/.exec(tr(it.hint || '')); return m ? m[1] : '';
  };
  const fromCat = (id) => () => catItems(app, id).filter((it) => it && !it.sep && it.label).map((it) => ({
    label: it.name || it.label, icon: it.icon, key: keyOf(it), active: it.tool ? app.tool === it.tool : it.on?.(app),
    run: () => toolTap(app, it, null),
  }));
  const MENUS = [
    ['ملف', () => [
      { label: 'جديد', icon: 'new', key: 'Ctrl+N', run: () => newProjectDialog(app) },
      { label: 'فتح', icon: 'open', key: 'Ctrl+O', run: () => projectsDialog(app) },
      { label: 'حفظ', icon: 'save', key: 'Ctrl+S', run: () => app.saveNow().then(() => toast('حُفظ')) },
      { label: 'حفظ باسم', icon: 'export', key: 'Ctrl+Shift+S', run: () => saveAsDialog(app) },
      { sep: true },
      // inserting (4 Dec): the same three sources as the «+» of the layers
      { label: 'إدراج ملف', icon: 'folder', run: () => import('./dom.js').then(async (d) => { const f = await d.pickFile('.svg,.png,.jpg,.jpeg,.webp,.gif', { multiple: true }); if (f.length) (await import('./menus.js')).importGraphic(app, f); }) },
      { label: 'مكتبتي', icon: 'library', run: () => import('./library.js').then((m) => m.openLibrary(app)) },
      { sep: true },
      { label: 'إعدادات', icon: 'settings', run: () => openSettings(app) },
    ]],
    ['تحرير', () => [
      { label: 'تراجع', icon: 'undo', key: 'Ctrl+Z', run: () => app.undo() },
      { label: 'إعادة', icon: 'redo', key: 'Ctrl+Y', run: () => app.redo() },
      { sep: true },
      { label: 'نسخ', icon: 'copy', key: 'Ctrl+C', run: () => Clip.copy(app) },
      { label: 'لصق', icon: 'paste', key: 'Ctrl+V', run: () => Clip.paste(app) },
      { label: 'قص', icon: 'cut', key: 'Ctrl+X', run: () => Clip.cut(app) },
      { label: 'تكرار', icon: 'copyPlus', key: 'Ctrl+D', run: () => app.duplicateSelection() },
      { label: 'حذف', icon: 'trash', key: 'Delete', run: () => app.deleteSelection() },
      { label: 'تحديد الكل', icon: 'squareDashed', key: 'Ctrl+A', run: () => { app.select(app.doc.objects.filter((o) => !o.locked && o.visible !== false).map((o) => o.id)); app.render({ panels: true }); } },
      { sep: true },
      { label: 'تجميع', icon: 'group', key: 'Ctrl+G', run: () => app.emit('group') },
      { label: 'فك التجميع', icon: 'ungroup', key: 'Ctrl+Shift+G', run: () => app.emit('ungroup') },
      { label: 'قلب أفقي', icon: 'flipH', run: () => flip(app, 'h') },
      { label: 'قلب رأسي', icon: 'flipV', run: () => flip(app, 'v') },
    ]],
    ['نص', fromCat('text')],
    ['صورة وشكل', fromCat('media')],
    ['مظهر', fromCat('look')],
    ['عرض', () => [
      ...fromCat('page')(),
      { sep: true },
      { label: 'تكبير', icon: 'zoomIn', key: 'Ctrl++', run: () => extra.zoomBy(1.25) },
      { label: 'تصغير', icon: 'zoomOut', key: 'Ctrl+-', run: () => extra.zoomBy(0.8) },
      { label: 'ملاءمة الشاشة', icon: 'fit', key: 'Ctrl+0', run: () => extra.canvas.fit() },
      { label: 'الحجم الفعلي 100%', icon: 'scaling', key: 'Ctrl+1', run: () => extra.zoomTo(1) },
      { sep: true },
      ...PANELS.map(([id, label]) => ({ label, icon: 'sidePanel', active: !app.settings.panels?.[id]?.closed, run: () => togglePanel(app, id) })),
    ]],
    ['مساعدة', () => [
      { label: 'اختصارات لوحة المفاتيح', icon: 'keyboard', key: '?', run: () => shortcutsSheet() },
      { label: 'تعديل اختصارات الأدوات', icon: 'keyboard', run: () => editShortcuts(app) },
      { label: 'دليل الأدوات', icon: 'help', run: () => app.emit('guide') },
      { label: 'عن البرنامج', icon: 'info', run: () => aboutDialog() },
    ]],
  ];
  let open = null;
  const close = () => { bar.querySelector('.mdrop')?.remove(); bar.querySelectorAll('.mtop').forEach((b) => b.classList.remove('on')); open = null; };
  const show = (i, b) => {
    close();
    open = i; b.classList.add('on');
    const items = MENUS[i][1]();
    const drop = h('div', { class: 'mdrop', role: 'menu' }, items.map((it) => it.sep ? h('hr') : h('button', {
      type: 'button', class: 'mitem' + (it.active ? ' on' : ''), role: 'menuitem', disabled: it.disabled,
      onClick: () => { close(); it.run(); },
    }, icon(it.icon || 'mark', 16), h('span', {}, tr(it.label)), h('kbd', {}, it.key || ''))));
    bar.append(drop);
    const r = b.getBoundingClientRect(), br = bar.getBoundingClientRect();
    drop.style.insetInlineStart = `${br.right - r.right}px`;
  };
  MENUS.forEach(([label], i) => {
    const b = h('button', { type: 'button', class: 'mtop', role: 'menuitem', onClick: () => (open === i ? close() : show(i, b)) }, tr(label));
    b.addEventListener('pointerenter', () => { if (open !== null && open !== i) show(i, b); });
    bar.append(b);
  });
  document.addEventListener('pointerdown', (e) => { if (open !== null && !bar.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open !== null) close(); });
  return bar;
}

/* ------------------------------ options bar ------------------------------ */
export function optionsBar(app, canvas) {
  const bar = h('div', { class: 'optbar', 'aria-label': 'خيارات الأداة' });
  const num = (label, value, onSet, { step = 1, unit = '', w = 64 } = {}) => {
    const inp = h('input', { type: 'number', value: Math.round(value * 100) / 100, step, style: `width:${w}px`, 'aria-label': tr(label) });
    inp.addEventListener('change', () => { const v = Number(inp.value); if (!Number.isNaN(v)) onSet(v); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); });
    return h('label', { class: 'optf' }, h('span', {}, tr(label)), inp, unit ? h('small', {}, unit) : null);
  };
  const transformSel = (T, label) => { app.selected.forEach((o) => { o.m = mul(T, o.m); }); app.commit(label); app.render({ panels: true }); };
  const draw = () => {
    if (!isLaptop()) return;
    bar.innerHTML = '';
    const tool = TOOLBAR.find((t) => t.id === app.tool) || CATS.flatMap((c) => catItems(app, c.id)).find((i) => i.tool === app.tool);
    bar.append(h('span', { class: 'opttool' }, icon(tool?.icon || 'select', 18), h('b', {}, tr(tool?.label || 'تحديد'))));
    const s = app.settings;
    if (app.tool === 'pen') {
      bar.append(num('العرض', s.penWidth || 14, (v) => { s.penWidth = Math.max(1, v); app.saveSettings?.(); }),
        num('الشفافية', Math.round((s.penOpacity ?? 1) * 100), (v) => { s.penOpacity = Math.max(5, Math.min(100, v)) / 100; app.saveSettings?.(); }, { unit: '%' }),
        num('الزاوية', s.penAngle ?? 35, (v) => { s.penAngle = v; app.saveSettings?.(); }, { unit: '°' }));
      const c = h('input', { type: 'color', value: s.penColor || '#1b1b1b', 'aria-label': 'اللون' });
      c.addEventListener('change', () => { s.penColor = c.value; app.saveSettings?.(); });
      bar.append(h('label', { class: 'optf' }, h('span', {}, tr('اللون')), c));
    } else if (app.tool === 'eraser') {
      bar.append(num('الحجم', s.eraserSize || 30, (v) => { s.eraserSize = Math.max(2, v); app.saveSettings?.(); }));
    }
    if (app.selection.length && (app.tool === 'select' || app.tool === 'text' || !['pen', 'eraser'].includes(app.tool))) {
      const b = canvas.selectionBounds();
      if (!b || !Number.isFinite(b.w)) return;
      const one = app.one;
      const rot = one ? Math.round(Math.atan2(one.m[1], one.m[0]) * 180 / Math.PI * 10) / 10 : 0;
      const lock = s.optLock !== false;
      bar.append(h('span', { class: 'optsep' }),
        num('س', b.x, (v) => transformSel(translate(v - b.x, 0), 'نقل')),
        num('ص', b.y, (v) => transformSel(translate(0, v - b.y), 'نقل')),
        num('ع', b.w, (v) => { const k = Math.max(1, v) / b.w; transformSel(scaleM(k, lock ? k : 1, b.x, b.y), 'تغيير الحجم'); }),
        num('ط', b.h, (v) => { const k = Math.max(1, v) / b.h; transformSel(scaleM(lock ? k : 1, k, b.x, b.y), 'تغيير الحجم'); }),
        btn(lock ? 'lock' : 'unlock', 'حفظ النسبة', () => { s.optLock = !lock; app.saveSettings?.(); draw(); }, { iconOnly: true, class: 'ghost small', active: lock }),
        num('الزاوية', rot, (v) => transformSel(rotateM(v - rot, b.x + b.w / 2, b.y + b.h / 2), 'تدوير'), { unit: '°' }));
    }
  };
  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(draw, 40); };
  ['tool', 'selection', 'history', 'applyMode'].forEach((ev) => app.on(ev, later));
  app.on('panels', later);
  draw();
  return bar;
}

/* ------------------------------ project tabs ------------------------------ */
export function projectTabs(app) {
  const bar = h('div', { class: 'ptabs', role: 'tablist', 'aria-label': 'المشاريع المفتوحة' });
  const tabs = () => (app.settings.openTabs ||= []);
  const draw = async () => {
    if (!isLaptop()) return;
    const list = tabs();
    if (app.projectId && !list.includes(app.projectId)) { list.push(app.projectId); app.saveSettings?.(); }
    const all = await Store.listProjects();
    const names = new Map(all.map((p) => [p.id, p.name]));
    const live = list;
    bar.innerHTML = '';
    for (const id of live) {
      const on = id === app.projectId;
      const name = on ? app.projectName : (names.get(id) || tr('مشروع'));
      bar.append(h('div', { class: 'ptab' + (on ? ' on' : ''), 'data-id': id, role: 'tab', 'aria-selected': String(on), title: name },
        h('button', { type: 'button', class: 'ptname', onClick: () => switchTo(id) }, name),
        h('button', { type: 'button', class: 'ptx', title: 'إغلاق التبويب', 'aria-label': 'إغلاق التبويب', onClick: () => closeTab(id) }, icon('close', 14))));
    }
    bar.append(h('button', { type: 'button', class: 'ptadd', title: 'مشروع جديد', 'aria-label': 'مشروع جديد', onClick: () => app.emit('newProjectDialog') }, icon('plus', 16)));
  };
  const switchTo = async (id) => {
    if (id === app.projectId) return;
    await app.saveNow();
    const rec = await Store.loadProject(id);
    if (rec) await app.openProject(rec);
    else { app.settings.openTabs = tabs().filter((x) => x !== id); app.saveSettings?.(); toast('هذا المشروع لم يعد موجودًا'); draw(); }
  };
  const closeTab = async (id) => {
    const list = tabs();
    if (list.length <= 1) return toast('هذا المشروع الوحيد المفتوح');
    const i = list.indexOf(id);
    list.splice(i, 1); app.saveSettings?.();
    if (id === app.projectId) await switchTo(list[Math.max(0, i - 1)]); else draw();
  };
  ['project', 'project-name', 'applyMode'].forEach((ev) => app.on(ev, draw));
  draw();
  return bar;
}

/* ------------------------------ status bar ------------------------------ */
export function statusBar(app, canvas, stage, zoomTo) {
  const zin = h('input', { type: 'text', class: 'stzoom', value: '100%', 'aria-label': 'نسبة التكبير', inputmode: 'numeric' });
  zin.addEventListener('change', () => { const v = parseFloat(zin.value); if (v > 0) zoomTo(v / 100); zin.value = `${Math.round(canvas.z * 100)}%`; });
  zin.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') zin.blur(); });
  const size = h('span', {}), sel = h('span', {}), pos = h('span', { class: 'stpos' }), tool = h('span', {});
  const bar = h('footer', { class: 'statusbar' }, zin, size, sel, pos, h('span', { class: 'spacer' }), tool);
  const draw = () => {
    zin.value = `${Math.round(canvas.z * 100)}%`;
    size.textContent = `${app.doc.width} × ${app.doc.height} px`;
    const n = app.selection.length;
    const b = n ? canvas.selectionBounds() : null;
    if (b) { sel.textContent = `${tr('المحدد')}: ${n} — ${Math.round(b.w)} × ${Math.round(b.h)}`; } else sel.textContent = tr('لا تحديد');
    tool.textContent = `${tr('الطبقات')}: ${app.doc.objects.length}`;
  };
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    const [x, y] = canvas.toDoc(e.clientX - r.left, e.clientY - r.top);
    pos.textContent = `${Math.round(x)}، ${Math.round(y)}`;
  });
  ['zoom', 'selection', 'history', 'project', 'panels'].forEach((ev) => app.on(ev, draw));
  app.on('view', () => { if (document.activeElement !== zin) zin.value = `${Math.round(canvas.z * 100)}%`; });
  draw();
  return bar;
}

/* ------------------------------ docked panels ------------------------------ */
const PANELS = [['props', 'الخصائص'], ['layers', 'الطبقات'], ['history', 'السجل'], ['nav', 'خريطة التنقل'], ['glyphs', 'الرموز (Glyphs)']];
function togglePanel(app, id, force) {
  const p = (app.settings.panels ||= {});
  const st = (p[id] ||= {});
  st.closed = force ?? !st.closed;
  app.saveSettings?.();
  document.querySelectorAll(`[data-panel="${id}"]`).forEach((el) => el.classList.toggle('closed', !!st.closed));
}

/** Wrap the side panes as folding docks and add history and navigator. */
export function dockPanels(app, canvas, stage, side) {
  const props = side.querySelector('.pane-props');
  const layers = side.querySelector('.pane-layers');
  const hist = h('div', { class: 'histlist' });
  const navImg = h('img', { alt: '', draggable: false });
  const navBox = h('div', { class: 'navbox' });
  const nav = h('div', { class: 'navview' }, navImg, navBox);
  const wrap = (id, label, body) => {
    const st = app.settings.panels?.[id] || {};
    const d = h('section', { class: 'dock' + (st.closed ? ' closed' : ''), 'data-panel': id },
      h('button', { type: 'button', class: 'dockhead', 'aria-expanded': String(!st.closed), onClick: () => { togglePanel(app, id); d.querySelector('.dockhead').setAttribute('aria-expanded', String(!d.classList.contains('closed'))); } },
        icon('right', 14), h('b', {}, tr(label))),
      body);
    return d;
  };
  const dHist = wrap('history', 'السجل', hist);
  const dNav = wrap('nav', 'خريطة التنقل', nav);
  const glyphBox = h('div', { class: 'glyphdock' });
  if (!app.settings.panels?.glyphs) ((app.settings.panels ||= {}).glyphs = { closed: true });
  const dGly = wrap('glyphs', 'الرموز (Glyphs)', glyphBox);
  // laptop: properties and layers in one column, history / navigator / glyphs in a second
  const colA = h('div', { class: 'sidecol sidecolA' }, ...[...side.children]);
  const colB = h('div', { class: 'sidecol sidecolB' }, dHist, dNav, dGly);
  side.append(colA, colB);
  let gFont = null;
  const drawGlyphs = () => {
    if (!isLaptop() || dGly.classList.contains('closed')) return;
    const f = app.one?.fontId || app.lastTextProps?.fontId || 'amiri';
    if (f === gFont && glyphBox.children.length) return;
    gFont = f;
    import('../phase6.js').then((m) => m.openGlyphs(app, glyphBox));
  };
  dGly.querySelector('.dockhead').addEventListener('click', () => setTimeout(drawGlyphs, 0));
  app.on('selection', drawGlyphs);
  // properties and layers get the same folding heads (laptop only)
  for (const [id, label, pane] of [['props', 'الخصائص', props], ['layers', 'الطبقات', layers]]) {
    const closed = !!app.settings.panels?.[id]?.closed;
    pane.dataset.panel = id; pane.classList.toggle('closed', closed);
    const head = h('button', { type: 'button', class: 'dockhead lap' + (closed ? ' closed' : ''), 'data-panel': id, onClick: () => togglePanel(app, id) }, icon('right', 14), h('b', {}, tr(label)));
    pane.before(head);
  }

  // history: click a step to go back (or forward) to it
  const drawHist = () => {
    if (!isLaptop() || dHist.classList.contains('closed')) return;
    hist.innerHTML = '';
    const U = app.undoStack, R = app.redoStack;
    const row = (label, i, cur, future) => h('button', { type: 'button', class: 'hrowh' + (cur ? ' on' : '') + (future ? ' fut' : ''), onClick: () => {
      let n = i - U.length;
      if (n < 0) while (n++ < 0) app.undo(); else while (n-- > 0) app.redo();
    } }, tr(label || 'خطوة'));
    hist.append(row('البداية', 0, U.length === 0, false));
    U.forEach((s, i) => hist.append(row(s.label, i + 1, i === U.length - 1, false)));
    [...R].reverse().forEach((s, j) => hist.append(row(s.label, U.length + j + 1, false, true)));
    hist.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  // navigator: the whole artboard with the visible area as a rectangle
  let navT = 0;
  const drawNav = (full) => {
    if (!isLaptop() || dNav.classList.contains('closed')) return;
    const W = app.doc.width, H = app.doc.height;
    if (full) {
      clearTimeout(navT);
      navT = setTimeout(() => { try { navImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(toSVG({ ...app.doc, background: app.doc.background || '#ffffff' }, { crop: 'artboard' })); } catch { /* ignore */ } }, 300);
    }
    const r = stage.getBoundingClientRect();
    const box = nav.getBoundingClientRect();
    const k = Math.min(box.width / W, box.height / H) || 0;
    const ox = (box.width - W * k) / 2, oy = (box.height - H * k) / 2;
    const [x0, y0] = canvas.toDoc(0, 0), [x1, y1] = canvas.toDoc(r.width, r.height);
    Object.assign(navBox.style, { left: `${ox + x0 * k}px`, top: `${oy + y0 * k}px`, width: `${(x1 - x0) * k}px`, height: `${(y1 - y0) * k}px` });
    nav.dataset.k = k; nav.dataset.ox = ox; nav.dataset.oy = oy;
  };
  nav.addEventListener('pointerdown', (e) => {
    nav.setPointerCapture(e.pointerId);
    const go = (ev) => {
      const b = nav.getBoundingClientRect(), k = +nav.dataset.k;
      if (!k) return;
      const dx = (ev.clientX - b.left - +nav.dataset.ox) / k, dy = (ev.clientY - b.top - +nav.dataset.oy) / k;
      const r = stage.getBoundingClientRect();
      canvas.tx = r.width / 2 - dx * canvas.z; canvas.ty = r.height / 2 - dy * canvas.z;
      canvas.draw(); drawNav(false);
    };
    go(e);
    const up = () => { nav.removeEventListener('pointermove', go); nav.removeEventListener('pointerup', up); };
    nav.addEventListener('pointermove', go); nav.addEventListener('pointerup', up);
  });
  app.on('history', () => { drawHist(); drawNav(true); });
  app.on('project', () => { drawHist(); drawNav(true); });
  app.on('zoom', () => drawNav(false));
  app.on('view', () => drawNav(false));
  app.on('applyMode', () => setTimeout(() => { drawHist(); drawNav(true); }, 60));
  dHist.querySelector('.dockhead').addEventListener('click', () => setTimeout(drawHist, 0));
  dNav.querySelector('.dockhead').addEventListener('click', () => setTimeout(() => drawNav(true), 0));
  setTimeout(() => { drawHist(); drawNav(true); }, 300);

  // resizable width (drag the inner edge); saved
  const grip = h('div', { class: 'sidegrip', title: 'اسحب لتغيير العرض', 'aria-hidden': 'true' });
  side.append(grip);
  const setW = (w) => { document.documentElement.style.setProperty('--side-l', `${Math.max(240, Math.min(560, w))}px`); };
  if (app.settings.sideW) setW(app.settings.sideW);
  grip.addEventListener('pointerdown', (e) => {
    grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = side.getBoundingClientRect().width;
    const rtl = getComputedStyle(document.body).direction === 'rtl';
    const mv = (ev) => { setW(w0 + (rtl ? ev.clientX - x0 : x0 - ev.clientX)); };
    const up = () => {
      grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up);
      app.settings.sideW = side.getBoundingClientRect().width; app.saveSettings?.(); canvas.draw(); drawNav(false);
    };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
  });
  return { drawHist, drawNav };
}

/* ------------------------------ layer right-click ------------------------------ */
export function layerContextMenu(app, host) {
  host.addEventListener('contextmenu', (e) => {
    const li = e.target.closest('.layer'); if (!li) return;
    e.preventDefault();
    const o = app.doc.objects.find((x) => x.id === li.dataset.id); if (!o) return;
    if (!app.selection.includes(o.id)) app.select(o.id);
    document.querySelector('.ctxmenu')?.remove();
    const it = (ic, label, run, dis) => h('button', { type: 'button', class: 'cmi', disabled: !!dis, onClick: () => { m.remove(); run(); } }, icon(ic, 18), h('span', {}, tr(label)));
    const m = h('div', { class: 'ctxmenu', role: 'menu' },
      it('textCursor', 'إعادة التسمية', () => li.querySelector('.lname')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))),
      it('copyPlus', 'تكرار', () => app.duplicateSelection()),
      it('trash', 'حذف', () => app.deleteSelection()),
      it(o.visible === false ? 'eye' : 'eyeOff', o.visible === false ? 'إظهار' : 'إخفاء', () => { o.visible = o.visible === false; app.commit('إظهار/إخفاء'); app.render({ panels: true }); }),
      it(o.locked ? 'unlock' : 'lock', o.locked ? 'فك القفل' : 'قفل', () => { o.locked = !o.locked; app.commit('قفل'); app.render({ panels: true }); }),
      it('front', 'تقديم للأمام', () => app.arrange('top')),
      it('back', 'إرجاع للخلف', () => app.arrange('bottom')),
      it('group', 'تجميع', () => app.emit('group'), app.selection.length < 2),
      it('sticker', 'حفظ في مكتبتي', () => import('./library.js').then((x) => x.saveSelectionAsSticker(app))));
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(e.clientX, innerWidth - r.width - 6)}px`;
    m.style.top = `${Math.min(e.clientY, innerHeight - r.height - 6)}px`;
    setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
  });
}
