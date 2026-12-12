/* Tiny PDF writer: one JPEG per page, A4. No library, works offline.
   pages: [{ jpeg: Uint8Array, w: pixels, h: pixels }] */
export function jpegsToPdf(pages, opt = {}) {
  const W = opt.w || 595.28, H = opt.h || 841.89;
  const enc = new TextEncoder(), chunks = [], offsets = [];
  let len = 0;
  const push = u8 => { chunks.push(u8); len += u8.length; };
  const str = s => push(enc.encode(s));
  const n = pages.length;
  str('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const obj = (id, body) => { offsets[id] = len; str(id + ' 0 obj\n'); body(); str('\nendobj\n'); };
  const kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  obj(1, () => str('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => str(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  const esc = s => String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?');
  obj(3, () => str(`<< /Title (${esc(opt.title || 'Loan Screening')}) /Creator (Loan Screening) /Producer (Loan Screening) >>`));
  pages.forEach((pg, i) => {
    const pid = 4 + i * 3, iid = pid + 1, cid = pid + 2;
    obj(pid, () => str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${iid} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${cid} 0 R >>`));
    obj(iid, () => {
      str(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`);
      push(pg.jpeg); str('\nendstream');
    });
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(cid, () => str(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  });
  const total = 4 + n * 3;
  const xref = len;
  str(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let id = 1; id < total; id++) str(String(offsets[id]).padStart(10, '0') + ' 00000 n \n');
  str(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export const dataUrlToBytes = url => {
  const b = atob(url.split(',')[1]), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
