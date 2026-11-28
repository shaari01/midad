// Builds «دليل-كلمة.pdf» and «دليل-كلمة.docx» from the same data as the
// in-app tools guide. Usage: npm run build && node scripts/guide.mjs
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun,
  WidthType, AlignmentType, HeadingLevel, BorderStyle, ShadingType, VerticalAlign,
} from 'docx';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'); }
const { chromium } = pw;
const PORT = 4181;
const OUT = process.argv[2] || '.';
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
const stop = () => { try { process.kill(-server.pid, 'SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('preview did not start')), 30000);
  server.stdout.on('data', (d) => { if (String(d).includes('localhost')) { clearTimeout(t); res(); } });
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await page.goto(`http://localhost:${PORT}/`);
await page.waitForFunction(() => window.midad?.booted);
await page.evaluate(() => window.midad.closeStart());
const data = await page.evaluate(() => window.midad.guideData());
const names = [...new Set(data.flatMap((s) => [s.icon, ...s.items.map((i) => i.icon)]))];
const svgs = {};
for (const n of names) svgs[n] = await page.evaluate((x) => window.midad.iconSVG(x), n);

// icons as PNG for the DOCX (dark strokes on white)
const pngs = await page.evaluate(async (svgs) => {
  const out = {};
  for (const [n, s] of Object.entries(svgs)) {
    const src = s.replace(/currentColor/g, '#1f1f1f').replace(/width="24"/, 'width="96"').replace(/height="24"/, 'height="96"');
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 96;
    c.getContext('2d').drawImage(img, 0, 0, 96, 96);
    out[n] = c.toDataURL('image/png').split(',')[1];
  }
  return out;
}, svgs);

const today = new Date().toISOString().slice(0, 10);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fontURL = 'data:font/ttf;base64,' + fs.readFileSync('public/fonts/Cairo.ttf').toString('base64');
const ic = (n, cls = 'ic') => `<span class="${cls}">${svgs[n].replace(/width="24"/, 'width="18"').replace(/height="24"/, 'height="18"')}</span>`;

/* ---------------- PDF ---------------- */
const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
@font-face { font-family: Cairo; src: url(${fontURL}); }
@page { size: A4; margin: 16mm 14mm; }
body { font-family: Cairo, sans-serif; color: #1f1f1f; font-size: 11pt; }
h1 { font-size: 24pt; margin: 0; color: #121212; }
.sub { color: #666; margin: 2px 0 14px; }
h2 { font-size: 14pt; color: #8a6a00; border-bottom: 2px solid #E6B422; padding-bottom: 3px; margin: 18px 0 6px; display: flex; gap: 6px; align-items: center; break-after: avoid; }
table { width: 100%; border-collapse: collapse; }
tr { break-inside: avoid; }
td { border-bottom: 1px solid #e3e3e3; padding: 5px 4px; vertical-align: middle; }
td.i { width: 26px; } td.n { width: 30%; font-weight: 700; } td.k { width: 18%; text-align: left; direction: ltr; font-family: monospace; color: #555; }
.ic svg { display: block; } h2 .ic svg { stroke: #8a6a00; }
</style></head><body>
<h1>دليل كلمة</h1>
<p class="sub">دليل الأدوات: كل تبويب وأدواته، ووظيفة كل أداة، واختصارها على اللابتوب. ${today}</p>
${data.map((s) => `<h2>${ic(s.icon)}${esc(s.label)}</h2><table>${s.items.map((it) => `<tr><td class="i">${ic(it.icon)}</td><td class="n">${esc(it.label)}</td><td>${esc(it.hint)}</td><td class="k">${esc(it.key || '')}</td></tr>`).join('')}</table>`).join('')}
</body></html>`;
const pdfPage = await browser.newPage();
await pdfPage.setContent(html, { waitUntil: 'load' });
await pdfPage.evaluate(() => document.fonts.ready);
await pdfPage.pdf({ path: path.join(OUT, 'دليل-كلمة.pdf'), format: 'A4', printBackground: true });

/* ---------------- DOCX ---------------- */
const F = 'Cairo';
const run = (text, o = {}) => new TextRun({ text, font: F, rightToLeft: true, ...o });
const para = (children, o = {}) => new Paragraph({ bidirectional: true, children, ...o });
const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const line = { style: BorderStyle.SINGLE, size: 4, color: 'E3E3E3' };
const borders = { top: none, left: none, right: none, bottom: line };
const cell = (children, w, o = {}) => new TableCell({ children, width: { size: w, type: WidthType.PERCENTAGE }, borders, verticalAlign: VerticalAlign.CENTER, ...o });
const img = (n, s = 16) => new ImageRun({ type: 'png', data: Buffer.from(pngs[n], 'base64'), transformation: { width: s, height: s } });

const children = [
  para([run('دليل كلمة', { bold: true, size: 48 })], { heading: HeadingLevel.TITLE }),
  para([run(`دليل الأدوات: كل تبويب وأدواته، ووظيفة كل أداة، واختصارها على اللابتوب. ${today}`, { color: '666666', size: 21 })]),
];
for (const s of data) {
  children.push(para([img(s.icon, 18), run('  ' + s.label, { bold: true, size: 28, color: '8A6A00' })], { heading: HeadingLevel.HEADING_2, spacing: { before: 300, after: 100 }, keepNext: true }));
  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: true,
    rows: s.items.map((it) => new TableRow({ cantSplit: true, children: [
      cell([para([img(it.icon)], { alignment: AlignmentType.CENTER })], 6),
      cell([para([run(it.label, { bold: true, size: 21 })])], 28),
      cell([para([run(it.hint || '', { size: 20 })])], 50),
      cell([new Paragraph({ alignment: AlignmentType.LEFT, children: [new TextRun({ text: it.key || '', font: 'Consolas', size: 18, color: '555555' })] })], 16),
    ] })),
  }));
}
const doc = new Document({
  creator: 'كلمة', title: 'دليل كلمة', description: 'دليل الأدوات',
  styles: { default: { document: { run: { font: F, rightToLeft: true } } } },
  sections: [{ properties: { page: { margin: { top: 900, bottom: 900, left: 800, right: 800 } } }, children }],
});
fs.writeFileSync(path.join(OUT, 'دليل-كلمة.docx'), await Packer.toBuffer(doc));

await browser.close();
stop();
console.log(`guide: ${data.length} sections, ${data.reduce((n, s) => n + s.items.length, 0)} items`);
process.exit(0);
