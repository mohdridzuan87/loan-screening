/* SVG / HTML charts used on screen and in the report. Strings only, so html2canvas can paint them. */
import { BANDS } from './scoring.js';
import { esc } from './util.js';

const MIN = 300, MAX = 850;
const polar = (cx, cy, r, t) => { const a = Math.PI * (1 - t); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
const arc = (cx, cy, r, t0, t1) => {
  const [x0, y0] = polar(cx, cy, r, t0), [x1, y1] = polar(cx, cy, r, t1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/* CTOS-style half-circle gauge. opts: { size: 'lg'|'sm', dark: bool } */
export function gauge(score, band, opts = {}) {
  const cx = 110, cy = 104, r = 86, sw = 15, gap = 0.006;
  const segs = [...BANDS].reverse().map((b, i, a) => {
    const lo = b.min, hi = i + 1 < a.length ? a[i + 1].min : MAX + 1;
    return { b, t0: (lo - MIN) / (MAX - MIN), t1: Math.min(1, (hi - MIN) / (MAX - MIN)) };
  });
  const paths = segs.map(s => `<path d="${arc(cx, cy, r, s.t0 + gap, s.t1 - gap)}" stroke="${s.b.color}" stroke-width="${sw}" fill="none" stroke-linecap="butt"/>`).join('');
  const t = Math.min(1, Math.max(0, (score - MIN) / (MAX - MIN)));
  const [mx, my] = polar(cx, cy, r, t);
  const ink = opts.dark ? '#f5f5f7' : '#1d1d1f', sub = opts.dark ? '#a1a1a6' : '#6e6e73';
  return `<svg class="gauge" viewBox="0 0 220 132" role="img" aria-label="Credit score ${score}, ${esc(band.label)}" xmlns="http://www.w3.org/2000/svg">
    ${paths}
    <circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="11" fill="#fff" stroke="${band.color}" stroke-width="4"/>
    <text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="46" font-weight="700" letter-spacing="-1.5" fill="${ink}" font-family="inherit">${score}</text>
    <text x="${cx}" y="${cy + 8}" text-anchor="middle" font-size="14" font-weight="600" fill="${band.color}" font-family="inherit">${esc(band.label)}</text>
    <text x="${cx - r}" y="${cy + 26}" text-anchor="middle" font-size="10" fill="${sub}" font-family="inherit">300</text>
    <text x="${cx + r}" y="${cy + 26}" text-anchor="middle" font-size="10" fill="${sub}" font-family="inherit">850</text>
  </svg>`;
}

/* a labelled probability bar; thresholds at 55 and 80 */
export function probBar(prob, tier) {
  const color = prob >= 80 ? '#1f9d55' : prob >= 55 ? '#d99a00' : prob >= 35 ? '#ff9500' : '#ff3b30';
  return `<div class="pbar" role="img" aria-label="${prob}% ${esc(tier)}"><i style="width:${Math.max(2, prob)}%;background:${color}"></i><b style="left:55%"></b><b style="left:80%"></b></div>`;
}
export const probColor = p => (p >= 80 ? '#1f9d55' : p >= 55 ? '#b98600' : p >= 35 ? '#e07b00' : '#d92d20');

/* DSR meter with zones. zones: [{to, color}] ascending, last "to" is the axis max */
export function dsrMeter(value, zones, labels = []) {
  const max = zones[zones.length - 1].to;
  let from = 0;
  const segs = zones.map(z => { const w = ((z.to - from) / max) * 100; const s = `<i style="width:${w}%;background:${z.color}"></i>`; from = z.to; return s; }).join('');
  const pos = Math.min(100, Math.max(0, (value / max) * 100));
  const ticks = labels.map(l => `<span style="left:${(l.at / max) * 100}%">${esc(l.text)}</span>`).join('');
  return `<div class="meter"><div class="zones">${segs}</div><em style="left:${pos}%"><u></u></em><div class="ticks">${ticks}</div></div>`;
}

export const bandScale = score => {
  const total = MAX - MIN;
  const segs = [...BANDS].reverse().map((b, i, a) => {
    const hi = i + 1 < a.length ? a[i + 1].min : MAX + 1;
    return `<i style="width:${((hi - b.min) / (total + 1)) * 100}%;background:${b.color}"><span>${esc(b.label)}</span></i>`;
  }).join('');
  const pos = Math.min(100, Math.max(0, ((score - MIN) / total) * 100));
  return `<div class="bandscale"><div class="bands">${segs}</div><em style="left:${pos}%"></em></div>`;
};

export const pillarBar = v => {
  const color = v >= 75 ? '#1f9d55' : v >= 50 ? '#d99a00' : v >= 30 ? '#ff9500' : '#ff3b30';
  return `<div class="hbar"><i style="width:${Math.max(3, v)}%;background:${color}"></i></div>`;
};
