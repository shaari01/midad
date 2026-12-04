// «تحويل» (Ali, 4 Dec): one tool, two ways.
//   نقاط — the layer becomes pixels (an image layer), at a chosen resolution;
//          its look is then tuned with the adjustment sliders.
//   مسار — text becomes outlines; an image is traced automatically: its
//          background is found and dropped, the shape becomes editable paths.
import { toSVG, svgToCanvas } from './core/export.js';
import { worldBounds } from './core/geometry.js';
import { imageObject, pathObject, translate, clone } from './core/model.js';
import { traceImageData, makeMask } from './core/trace.js';
import { transformD } from './core/svgpath.js';
import { loadImg } from './ui/panels.js';
import { toast } from './ui/dom.js';

/** Render one layer (with its look) to a PNG image layer in the same place. */
export async function rasterLayer(app, o, res = 2) {
  const src = o.rasterOf ? o.rasterOf : clone(o);
  const objs = [{ ...src, visible: true }];
  const svg = toSVG(app.doc, { objects: objs, crop: 'content', background: false });
  const m = svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/);
  const [x, y, w, h] = m ? m.slice(1).map(Number) : [0, 0, 100, 100];
  const long = Math.min(4000, Math.max(64, Math.round(Math.max(w, h) * res)));
  const c = await svgToCanvas(svg, long);
  const url = c.toDataURL('image/png');
  return imageObject(url, w, h, { name: (src.name || 'طبقة') + ' (نقاط)', m: translate(x, y), rasterOf: src, rasterRes: res });
}

export async function toPixels(app, res) {
  const list = app.selected.filter((o) => !o.locked);
  if (!list.length) return toast('اختر طبقة');
  const ids = [];
  for (const o of list) {
    if (o.type === 'image' && !o.rasterOf && res == null) { ids.push(o.id); continue; }
    const img = await rasterLayer(app, o, res ?? o.rasterRes ?? 2);
    if (o.adjust) img.adjust = o.adjust;
    app.replace(o.id, img);
    ids.push(img.id);
  }
  app.selection = ids;
  app.commit('نقاط');
  app.render({ panels: true });
}

async function imagePixels(o, maxSide = 1000) {
  const img = await loadImg(o.src);
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = hh;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, hh);
  return { data: g.getImageData(0, 0, w, hh).data, w, h: hh };
}

/** Average colour of the pixels that became the shape. */
function shapeColour(px) {
  const mask = makeMask(px.data, px.w, px.h, { mode: 'auto' });
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = 0, i = 0; j < mask.length; j++, i += 4) if (mask[j]) { r += px.data[i]; g += px.data[i + 1]; b += px.data[i + 2]; n++; }
  if (!n) return '#1b1b1b';
  const hx = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hx(r)}${hx(g)}${hx(b)}`;
}

/** Image → paths with the background removed automatically. */
export async function traceAuto(o) {
  const px = await imagePixels(o, 1200);
  let d = traceImageData(px.data, px.w, px.h, { mode: 'auto', despeckle: 'auto', smooth: 1 });
  if (!d) return null;
  d = transformD(d, [o.w / px.w, 0, 0, o.h / px.h, 0, 0]);
  const color = shapeColour(px);
  return pathObject(d, {
    name: (o.name || 'صورة').replace(/\.\w+$/, '') + ' (مسار)', m: o.m.slice(),
    style: { fills: [{ type: 'solid', color, opacity: 1 }], strokes: [], opacity: 1, shadow: null, glow: null, extrude: null, contour: null },
  });
}

export async function toPaths(app, convertSelection) {
  const list = app.selected.filter((o) => !o.locked);
  if (!list.length) return toast('اختر طبقة');
  const imgs = list.filter((o) => o.type === 'image');
  if (imgs.length !== list.length) {
    // text and other live layers: outlines
    const keep = app.selection.slice();
    app.selection = list.filter((o) => o.type !== 'image').map((o) => o.id);
    convertSelection(app);
    app.selection = [...app.selection, ...keep.filter((id) => imgs.some((i) => i.id === id))];
  }
  if (!imgs.length) return;
  toast('…', 'info', 4000);
  await new Promise((r) => setTimeout(r, 30));
  const ids = app.selection.filter((id) => !imgs.some((i) => i.id === id));
  for (const im of imgs) {
    let p = null;
    try { p = await traceAuto(im); } catch (e) { console.error(e); }
    if (!p) { toast('تعذّر', 'error'); ids.push(im.id); continue; }
    app.replace(im.id, p);
    ids.push(p.id);
  }
  app.selection = ids;
  app.commit('مسار');
  app.render({ panels: true });
  toast('✓');
}

export { worldBounds };
