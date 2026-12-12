/* Loan Screening: read documents on the device. No upload, no API.
   PDF with text   -> pdf.js (vendored)           -> visual lines (columns kept as 2+ spaces)
   Scanned PDF / photo -> Tesseract OCR (vendored) -> the same line format
   Output page: { file, pageNo, via: 'text'|'ocr', lines: string[], text: string } */

const BASE = new URL('../vendor/', import.meta.url);
const abs = p => new URL(p, BASE).href;

let pdfjsP = null;
export function loadPdfjs() {
  if (!pdfjsP) pdfjsP = import(abs('pdfjs/pdf.min.mjs')).then(m => {
    if (m.GlobalWorkerOptions) m.GlobalWorkerOptions.workerSrc = abs('pdfjs/pdf.worker.min.mjs');
    return m;
  });
  return pdfjsP;
}

/* Group pdf.js text items into visual lines; a wide gap becomes two spaces so columns survive. */
export function itemsToLines(items) {
  const its = [];
  for (const it of items) {
    const str = it.str;
    if (str == null || str === '') continue;
    const x = it.transform[4], y = it.transform[5];
    const h = Math.max(4, Math.hypot(it.transform[2], it.transform[3]) || it.height || 8);
    its.push({ str, x, y, w: it.width || str.length * h * 0.5, h });
  }
  its.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of its) {
    const r = rows.find(r => Math.abs(r.y - it.y) <= Math.max(2, it.h * 0.45));
    if (r) { r.items.push(it); r.y = (r.y * (r.items.length - 1) + it.y) / r.items.length; }
    else rows.push({ y: it.y, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.items.sort((a, b) => a.x - b.x);
    let s = '', prevEnd = null, prevH = 8;
    for (const it of r.items) {
      const t = it.str;
      if (prevEnd === null) s = t;
      else {
        const gap = it.x - prevEnd;
        const sep = gap > prevH * 1.1 ? '  ' : gap > prevH * 0.12 ? ' ' : '';
        s += (/^\s/.test(t) || /\s$/.test(s) ? '' : sep) + t;
      }
      prevEnd = it.x + it.w; prevH = it.h;
    }
    return s.replace(/[ \t]+$/g, '');
  }).filter(l => l.trim().length);
}

/* ---------------- OCR (lazy) ---------------- */
let ocrP = null, ocrWorker = null, ocrProgress = null;
const simdOk = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };

function loadScript(src) {
  return new Promise((res, rej) => {
    if (typeof document === 'undefined') return rej(new Error('OCR needs a browser'));
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s);
  });
}
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  if (!ocrP) ocrP = (async () => {
    if (!globalThis.Tesseract) await loadScript(abs('tesseract/tesseract.min.js'));
    const w = await globalThis.Tesseract.createWorker('eng', 1, {
      workerPath: abs('tesseract/worker.min.js'),
      corePath: abs('tesseract/' + (simdOk() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js')),
      langPath: abs('tesseract/'),
      gzip: true,
      logger: m => { if (ocrProgress && m && m.status === 'recognizing text') ocrProgress(m.progress || 0); }
    });
    await w.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '220' });
    ocrWorker = w; return w;
  })().catch(e => { ocrP = null; throw e; });
  return ocrP;
}
export async function closeOcr() { try { if (ocrWorker) await ocrWorker.terminate(); } catch (e) { /* ignore */ } ocrWorker = null; ocrP = null; }

/* light clean-up that helps OCR on phone photos: grayscale + contrast stretch */
function enhance(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0; d[i] = d[i + 1] = d[i + 2] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const lo2 = lo + (hi - lo) * 0.04, hi2 = hi - (hi - lo) * 0.12, span = Math.max(1, hi2 - lo2);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, ((d[i] - lo2) / span) * 255)); d[i] = d[i + 1] = d[i + 2] = v; }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
export async function ocrCanvas(canvas, onProgress) {
  const w = await getOcr();
  ocrProgress = onProgress || null;
  try {
    const r = await w.recognize(enhance(canvas));
    return String(r.data.text || '').split(/\r?\n/).map(l => l.replace(/[ \t]+$/g, '')).filter(l => l.trim().length);
  } finally { ocrProgress = null; }
}

/* ---------------- readers ---------------- */
async function imageToCanvas(file, maxSide = 2600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This image format is not supported. Use JPG, PNG or PDF.')); i.src = url; });
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const up = Math.max(1, Math.min(2, 1500 / Math.min(img.naturalWidth, img.naturalHeight))); // small screenshots are scaled up for OCR
    const s = k < 1 ? k : up;
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/* hooks: { status(msg), progress(0..1), pageDone(page) } */
export async function readFile(file, hooks = {}) {
  const st = m => hooks.status && hooks.status(m), pr = f => hooks.progress && hooks.progress(f);
  const name = file.name || 'document', pages = [];
  const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(name);
  if (isPdf) {
    const pdfjs = await loadPdfjs();
    const data = new Uint8Array(await file.arrayBuffer());
    let doc;
    try { doc = await pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise; }
    catch (e) { if (e && e.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and upload again.'); throw new Error('Could not open this PDF.'); }
    for (let n = 1; n <= doc.numPages; n++) {
      st(`Reading ${name}, page ${n} of ${doc.numPages}`); pr((n - 1) / doc.numPages);
      const pg = await doc.getPage(n);
      const tc = await pg.getTextContent();
      let lines = itemsToLines(tc.items), via = 'text';
      const chars = lines.join('').replace(/\s/g, '').length;
      if (chars < 60) {                      // no text layer: scanned PDF, read it as a picture
        st(`Scanning ${name}, page ${n} of ${doc.numPages} (OCR)`);
        const vp0 = pg.getViewport({ scale: 1 });
        const scale = Math.min(3, Math.max(1.5, 1800 / vp0.width));
        const vp = pg.getViewport({ scale });
        const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
        lines = await ocrCanvas(c, p => pr((n - 1 + p) / doc.numPages)); via = 'ocr';
      }
      const page = { file: name, pageNo: n, via, lines, text: lines.join('\n') };
      pages.push(page); hooks.pageDone && hooks.pageDone(page);
    }
    pr(1);
    return pages;
  }
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(name)) {
    st(`Scanning ${name} (OCR)`);
    const c = await imageToCanvas(file);
    const lines = await ocrCanvas(c, p => pr(p));
    const page = { file: name, pageNo: 1, via: 'ocr', lines, text: lines.join('\n') };
    pages.push(page); hooks.pageDone && hooks.pageDone(page); pr(1);
    return pages;
  }
  throw new Error('Unsupported file. Use PDF, JPG or PNG.');
}
