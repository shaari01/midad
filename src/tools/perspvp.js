// Perspective grid: drag the vanishing points by hand (Ali, 4 Dec).
import { perspPoints } from '../ui/canvas.js';
import { handleMarkup } from './select.js';

export const PerspTool = {
  id: 'perspvp',
  overlay(cv) {
    const s = cv.app.settings;
    if (!s.persp) return '';
    const { width: W, height: H } = cv.app.doc;
    return perspPoints(s, W, H).map((p, i) => { const [x, y] = cv.toScreen(p[0], p[1]); return handleMarkup('v' + i, x, y, 'h vp'); }).join('');
  },
  down(ev, cv) {
    const hd = ev.target?.closest?.('[data-handle]')?.getAttribute('data-handle');
    this.i = hd?.startsWith('v') ? +hd.slice(1) : null;
  },
  move(ev, cv) {
    if (this.i == null) return;
    const s = cv.app.settings;
    const n = s.perspMode || 1;
    const pts = perspPoints(s, cv.app.doc.width, cv.app.doc.height);
    pts[this.i] = [Math.round(ev.x), Math.round(ev.y)];
    // two points: they share the horizon unless the third point is in use
    if (n === 2) pts[1 - this.i][1] = pts[this.i][1];
    s.perspVP = { ...(s.perspVP || {}), [n]: pts };
    cv.draw();
  },
  up(ev, cv) { if (this.i != null) cv.app.saveSettings?.(); this.i = null; },
  cancel() { this.i = null; },
};
