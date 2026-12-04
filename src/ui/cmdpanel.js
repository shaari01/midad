// The commands of one tool (التصحيحات الموحّدة §6, §8): a row of small icons,
// and under it the one control the chosen command needs (a thin slider, the
// colour spectrum, or the tool's settings). The same panel is the bottom of
// the phone's isolation page and a floating panel on the tablet / laptop.
import { h, btn, slider, colorInput } from './dom.js';
import { tr } from './i18n.js';
import { cmdsOf } from './catalog.js';

/** Run a command: actions run at once, controls show under the row. */
export function runCmd(app, c, { show, onSec }) {
  if (c.tool && app.tool !== c.tool) app.setTool(c.tool);
  if (c.run) c.run(app);
  if (c.panel) { show(c.panel(app)); onSec?.(null); return true; }
  if (c.slider || c.color) { show(control(app, c)); onSec?.(null); return true; }
  if (c.sec) { show(null); onSec?.(c.sec); return true; }
  return false;
}

function control(app, c) {
  if (c.color) {
    const label = tr(c.label);
    return colorInput(c.color.get(app), (v) => { c.color.set(app, v); app.commit(label); app.render(); }, { onInput: (v) => { c.color.set(app, v); app.render(); } });
  }
  const s = c.slider;
  return slider(tr(c.label), Number(s.get(app)) || 0, {
    min: s.min, max: s.max, step: s.step || 1,
    onInput: (v) => { s.set(app, v); app.render(); window.midad?.canvas?.draw?.(); },
    onChange: () => { app.commit(tr(c.label)); app.render(); s.done?.(app); },
  });
}

/** Icon row + control area for a tool item. */
export function cmdPanel(app, it, { onSec, compact = false, from = 0 } = {}) {
  const cmds = cmdsOf(it);
  const opts = h('div', { class: 'cmdopts', hidden: true });
  const row = h('div', { class: 'cmdrow', role: 'toolbar', 'aria-label': tr(it.label) });
  const show = (el) => { opts.innerHTML = ''; if (el) opts.append(el); opts.hidden = !el; };
  // a mode command (`on`) stays lit while its mode is chosen; a control
  // command stays lit while its control is open
  const mark = (i) => row.querySelectorAll('.btn').forEach((b, k) => {
    const c = cmds[k];
    b.classList.toggle('active', c?.on ? !!c.on(app) : k === i && !!(c.slider || c.color || c.panel || c.sec || c.tool));
  });
  const pick = (i) => {
    const c = cmds[i]; if (!c) return;
    const r = runCmd(app, c, { show, onSec });
    mark(i);
    Promise.resolve(r).then(() => setTimeout(() => mark(i), 30));
  };
  cmds.forEach((c, i) => row.append(btn(c.icon, c.label, () => pick(i), { iconOnly: true, title: tr(c.label), class: 'cmd' })));
  setTimeout(() => mark(-1), 0);
  const el = h('div', { class: 'cmdpanel' + (compact ? ' compact' : '') }, opts, row);
  // a tool with one control opens it straight away
  const firstCtl = cmds.findIndex((c, i) => i >= from && (c.slider || c.color || c.panel || (c.sec && !c.run)));
  if (firstCtl >= 0 && (cmds.length - from === 1 || !cmds.slice(from, firstCtl).some((c) => c.run))) setTimeout(() => pick(firstCtl), 0);
  return { el, pick, cmds };
}

/** Tablet / laptop: the command panel floats next to the tool button. */
export function floatCmdPanel(app, it, anchor) {
  document.querySelector('.cmdfloat')?.remove();
  if (!cmdsOf(it).length) return;
  const { el } = cmdPanel(app, it, { onSec: (titles) => { if (titles) import('./chrome.js').then((m) => m.showSection(app, titles[0])); } });
  const box = h('div', { class: 'cmdfloat' }, el);
  document.body.append(box);
  const r = anchor?.getBoundingClientRect?.() || { left: 80, top: 80, right: 80, bottom: 80 };
  const br = box.getBoundingClientRect();
  const left = r.right + 8 + br.width < innerWidth ? r.right + 8 : Math.max(8, r.left - br.width - 8);
  box.style.left = `${Math.max(8, Math.min(left, innerWidth - br.width - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(r.top, innerHeight - br.height - 8))}px`;
  setTimeout(() => document.addEventListener('pointerdown', function off(e) {
    if (box.contains(e.target) || anchor?.contains?.(e.target)) return;
    box.remove(); document.removeEventListener('pointerdown', off, true);
  }, true), 0);
}
