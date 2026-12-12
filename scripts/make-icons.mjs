/* Draws the Loan Screening app icon (Apple-style: gradient field, white glossy card with a credit gauge) and writes the PNGs.
   Run: npm run icons */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const polar = (cx, cy, r, t) => { const a = Math.PI * (1 - t); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
const arc = (cx, cy, r, t0, t1) => { const [x0, y0] = polar(cx, cy, r, t0), [x1, y1] = polar(cx, cy, r, t1); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };

function art(scale = 1) {
  const cx = 256, cy = 282, r = 98, segs = [['#ff453a', 0, .24], ['#ff9f0a', .25, .49], ['#ffd60a', .5, .74], ['#30d158', .75, 1]];
  const [nx, ny] = polar(cx, cy, r - 30, 0.8);
  const body = `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#64d2ff"/><stop offset="1" stop-color="#0a64d8"/></linearGradient>
    <radialGradient id="glow" cx="0.3" cy="0" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="card" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e6ecf4"/></linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <rect x="98" y="120" width="316" height="300" rx="58" fill="#04306e" opacity=".42" filter="url(#sh)" transform="translate(0 16)"/>
    <rect x="98" y="104" width="316" height="300" rx="58" fill="url(#card)"/>
    <rect x="98" y="104" width="316" height="300" rx="58" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="2"/>
    ${segs.map(([c, a, b]) => `<path d="${arc(cx, cy, r, a, b)}" stroke="${c}" stroke-width="28" fill="none" stroke-linecap="round"/>`).join('')}
    <path d="M${cx} ${cy}L${nx.toFixed(1)} ${ny.toFixed(1)}" stroke="#1d1d1f" stroke-width="13" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="21" fill="#1d1d1f"/><circle cx="${cx}" cy="${cy}" r="8" fill="#fff"/>
    <rect x="148" y="338" width="216" height="20" rx="10" fill="#d7dde8"/><rect x="148" y="338" width="150" height="20" rx="10" fill="#0a84ff"/>
  </g>`;
  return body;
}
const svg = (size, { round = true, scale = 1 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <clipPath id="c"><rect width="512" height="512" rx="${round ? 112 : 0}"/></clipPath>
  <g clip-path="url(#c)"><rect width="512" height="512" fill="url(#bg)"/>${art(scale)}<rect width="512" height="512" fill="url(#glow)"/></g></svg>`;
const png = (s, size) => new Resvg(s, { fitTo: { mode: 'width', value: size } }).render().asPng();
const w = (rel, buf) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); console.log('wrote', rel, buf.length); };

w('icons/icon-192.png', png(svg(512), 192));
w('icons/icon-512.png', png(svg(512), 512));
w('icons/apple-touch-icon.png', png(svg(512, { round: false }), 180));
w('icons/icon-maskable-512.png', png(svg(512, { round: false, scale: 0.78 }), 512));
w('icons/apps/loanscreening.png', png(svg(512, { round: false }), 288));
