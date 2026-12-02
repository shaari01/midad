// Font registry: built-in OFL fonts shipped inside the app, plus fonts the
// user imports (kept in IndexedDB, never installed on the device).
import * as hb from 'harfbuzzjs';

export const BUILTIN_FONTS = [
  { id: 'amiri', name: 'الأميري', style: 'نسخ', file: 'Amiri-Regular.ttf', license: 'SIL OFL 1.1 — Khaled Hosny' },
  { id: 'arefruqaa', name: 'عارف رقعة', style: 'رقعة', file: 'ArefRuqaa-Regular.ttf', license: 'SIL OFL 1.1 — Abdullah Aref' },
  { id: 'thuluth', name: 'ثلث مشرف', style: 'ثلث', file: 'AMoshrefThulth.ttf', license: 'SIL OFL 1.1 — Ali Moshref' },
  { id: 'diwani', name: 'ديواني 2', style: 'ديواني', file: 'Diwani2.ttf', license: 'Future Soft Egypt 1998 (رفعه أ. علي)' },
  { id: 'nastaliq', name: 'عماد نستعليق', style: 'فارسي (نستعليق)', file: 'UrduEmadNastaliq.ttf', license: 'غير مذكورة في الملف (رفعه أ. علي)' },
  { id: 'satarekufic', name: 'ستاره كوفي', style: 'كوفي مربع', file: 'SatareKUFIC-Bold.ttf', license: 'SIL OFL 1.1 — The Satare KUFIC Project Authors' },
  // soft modern fonts: offered to the user, shown only once chosen (up to five)
  { id: 'elmessiri', name: 'المسيري', style: 'لين حديث', file: 'ElMessiri.ttf', license: 'SIL OFL 1.1 — Mohamed Gaber', soft: true },
  { id: 'jomhuria', name: 'جمهورية', style: 'لين عريض', file: 'Jomhuria-Regular.ttf', license: 'SIL OFL 1.1 — KB Studio', soft: true },
  { id: 'reemkufi', name: 'ريم كوفي', style: 'لين هندسي', file: 'ReemKufi.ttf', license: 'SIL OFL 1.1 — Khaled Hosny', soft: true },
  { id: 'lalezar', name: 'لاله‌زار', style: 'لين مستدير', file: 'Lalezar-Regular.ttf', license: 'SIL OFL 1.1 — Borna Izadpanah', soft: true },
  { id: 'cairo', name: 'القاهرة', style: 'لين بسيط', file: 'Cairo.ttf', license: 'SIL OFL 1.1 — Mohamed Gaber', soft: true },
];
/** Old ids kept so earlier projects still open in the replacement font. */
const ALIAS = { laylathuluth: 'thuluth', layladiwani: 'diwani' };
export const SOFT_FONTS = BUILTIN_FONTS.filter((f) => f.soft);
let softChosen = new Set();
/** The soft fonts the user chose to keep (the rest stay out of the lists). */
export function setSoftChoice(ids) { softChosen = new Set(ids || []); }
export function softChoice() { return [...softChosen]; }

const loaded = new Map(); // id -> Promise<FontHandle>
const userFonts = new Map(); // id -> {id,name,style,data}
let baseUrl = './fonts/';
let fetcher = async (url) => (await fetch(url)).arrayBuffer();

export function configureFonts({ base, fetchFn } = {}) {
  if (base) baseUrl = base;
  if (fetchFn) fetcher = fetchFn;
}

export function registerUserFont(rec) {
  userFonts.set(rec.id, rec);
  loaded.delete(rec.id);
}

export function removeUserFont(id) { userFonts.delete(id); loaded.delete(id); }

export function listFonts({ all = false } = {}) {
  return [...BUILTIN_FONTS.filter((f) => all || !f.soft || softChosen.has(f.id)), ...[...userFonts.values()].map((f) => ({ ...f, user: true }))];
}

export function fontInfo(id) {
  return listFonts({ all: true }).find((f) => f.id === (ALIAS[id] || id)) || BUILTIN_FONTS[0];
}

/** Build a font handle from raw bytes. */
export function makeHandle(id, data) {
  const blob = new hb.Blob(data);
  const face = new hb.Face(blob, 0);
  const font = new hb.Font(face);
  const upem = face.upem;
  const pathCache = new Map();
  const gsub = new Set(face.getTableFeatureTags('GSUB'));
  const altFeatures = [...gsub].filter((t) => /^(ss\d\d|salt|swsh|cv\d\d|jalt|calt|dlig)$/.test(t));
  // tatweel metrics for curved kashida
  const tat = font.glyph(0x0640) ?? font.nominalGlyph?.(0x0640);
  let kashida = null;
  if (tat) {
    const ext = font.glyphExtents(tat);
    if (ext && ext.height) kashida = { top: ext.yBearing, bottom: ext.yBearing + ext.height };
  }
  if (!kashida) kashida = { top: upem * 0.09, bottom: upem * 0.02 };
  const ext = font.hExtents();
  return {
    id, face, font, upem, altFeatures, kashida,
    ascender: ext?.ascender ?? upem * 0.8,
    descender: ext?.descender ?? -upem * 0.3,
    glyphPath(gid) {
      let p = pathCache.get(gid);
      if (p === undefined) { p = font.glyphToPath(gid); pathCache.set(gid, p); }
      return p;
    },
    glyphClass(gid) { try { return face.getGlyphClass(gid); } catch { return 0; } },
    hasGlyph(cp) { return !!font.glyph(cp); },
  };
}

export async function loadFont(id) {
  if (loaded.has(id)) return loaded.get(id);
  const p = (async () => {
    const u = userFonts.get(id);
    if (u) return makeHandle(id, u.data);
    const info = BUILTIN_FONTS.find((f) => f.id === (ALIAS[id] || id)) || BUILTIN_FONTS[0];
    const data = await fetcher(baseUrl + info.file);
    return makeHandle(info.id, data);
  })();
  loaded.set(id, p);
  p.catch(() => loaded.delete(id));
  return p;
}

/** Synchronous access once a font is loaded (null otherwise). */
const ready = new Map();
export async function ensureFont(id) {
  const h = await loadFont(id);
  ready.set(id, h);
  return h;
}
export function getFontSync(id) { return ready.get(id) || null; }

/** Read the family name from a user font file. */
export function readFontName(data) {
  try {
    const face = new hb.Face(new hb.Blob(data), 0);
    const names = face.listNames();
    const pick = (nid) => {
      const e = names.find((n) => n.nameId === nid && /^ar/.test(n.language)) || names.find((n) => n.nameId === nid);
      return e ? face.getName(e.nameId, e.language) : '';
    };
    return pick(4) || pick(1) || '';
  } catch { return ''; }
}

export { hb };

/** A CSS font family for a font id (for previews in HTML, e.g. the text window). */
const cssFamilies = new Map();
export async function cssFont(id) {
  const info = fontInfo(id);
  if (cssFamilies.has(info.id)) return cssFamilies.get(info.id);
  const fam = 'kf-' + info.id.replace(/[^a-z0-9_-]/gi, '');
  const p = (async () => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') return null;
    const u = userFonts.get(info.id);
    const data = u ? u.data : await fetcher(baseUrl + info.file);
    const ff = new FontFace(fam, data);
    await ff.load();
    document.fonts.add(ff);
    return fam;
  })().catch(() => null);
  cssFamilies.set(info.id, p);
  return p;
}
