/* Progress ring: the round badge shown while a file is read or Google Drive syncs.
   Drawn from scratch with SVG and a small animation loop (no library, no video).
   - idle: a down arrow.
   - busy: the arrow collapses into a wavy line, a white ring fills around the edge and the
     percentage sits underneath. The wave settles as the progress reaches 100%.
   - done: the flat line turns into a tick.
   - fail: the badge turns red, the line stays as a dash, and the badge shakes once.
   Every shape has the same number of points, so one shape can change into another. */

const N = 25;                    // points per shape
const MORPH_MS = 480;            // time to change from one shape to the next
const WAVE_X0 = 19, WAVE_X1 = 45;
const NS = 'http://www.w3.org/2000/svg';
const LABEL = { idle: 'Waiting', busy: 'In progress', done: 'Done', fail: 'Failed' };

/* points along a path through the given corners, with the corners kept exactly */
export function resample(corners, n = N) {
  const seg = [], total = corners.slice(1).reduce((s, c, i) => { const l = Math.hypot(c[0] - corners[i][0], c[1] - corners[i][1]); seg.push(l); return s + l; }, 0);
  const steps = n - 1, per = seg.map(l => Math.max(1, Math.round(l / total * steps)));
  while (per.reduce((a, b) => a + b, 0) > steps) per[per.indexOf(Math.max(...per))]--;
  while (per.reduce((a, b) => a + b, 0) < steps) per[per.indexOf(Math.max(...per))]++;
  const out = [corners[0].slice()];
  per.forEach((k, i) => { const a = corners[i], b = corners[i + 1]; for (let j = 1; j <= k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); });
  return out;
}
export const SHAPES = {
  idle: resample([[32, 20], [32, 42], [24, 34], [32, 42], [40, 34]]),
  done: resample([[21, 33], [29, 41], [43, 25]]),
  fail: resample([[22, 32], [42, 32]])
};
/* the wave: phase moves it sideways, amp is its height. The ends stay on the middle line. */
export function wave(phase, amp) {
  return Array.from({ length: N }, (_, i) => { const u = i / (N - 1); return [WAVE_X0 + (WAVE_X1 - WAVE_X0) * u, 32 + amp * Math.sin(u * Math.PI * 2.2 + phase) * Math.sin(Math.PI * u)]; });
}
const ampOf = p => (p < 0 ? 4.2 : 4.6 * Math.pow(1 - Math.min(1, p), 0.8));
const shapeOf = (st, phase, p) => (st === 'busy' ? wave(phase, ampOf(p)) : SHAPES[st] || SHAPES.idle);
const pointsAttr = pts => pts.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ');
const ease = k => k * k * (3 - 2 * k);
const lerp = (a, b, k) => a.map((q, i) => [q[0] + (b[i][0] - q[0]) * k, q[1] + (b[i][1] - q[1]) * k]);
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- markup ---------- */
export function ringHtml({ key, state = 'idle', p = 0, size = '' }) {
  const st = LABEL[state] ? state : 'idle', shown = p < 0 ? 0 : Math.min(1, p);
  return `<span class="ring ${size}" data-rk="${key}" data-st="${st}" data-p="${p}" role="img" aria-label="${LABEL[st]}"><svg viewBox="0 0 64 64" aria-hidden="true">`
    + '<circle class="rg-bg" cx="32" cy="32" r="31.5"/>'
    + '<circle class="rg-track" cx="32" cy="32" r="26"/>'
    + `<circle class="rg-arc" cx="32" cy="32" r="26" pathLength="100" stroke-dasharray="${(shown * 100).toFixed(1)} 100" transform="rotate(-90 32 32)"${shown < 0.005 ? ' opacity="0"' : ''}/>`
    + `<polyline class="rg-glyph" points="${pointsAttr(shapeOf(st, 0, p))}"/>`
    + '<text class="rg-pct" x="32" y="47.5" text-anchor="middle"></text></svg></span>';
}

/* ---------- animation ---------- */
const reg = new Map();   // key -> state of that ring; kept when the list is drawn again, so a ring carries on where it was
let raf = 0;

function bind(r, el) {
  r.el = el; r.glyph = el.querySelector('.rg-glyph'); r.arc = el.querySelector('.rg-arc'); r.pct = el.querySelector('.rg-pct');
  r.lg = el.classList.contains('lg');
}
function change(r, st, p) {
  if (st !== r.st) {
    r.from = r.pts; r.t0 = performance.now(); r.st = st;
    if (st === 'done') r.p = 1; else if (st === 'idle') r.p = 0; else r.p = p;
    if (st === 'fail' && r.el) { r.el.classList.remove('shake'); void r.el.getBoundingClientRect(); r.el.classList.add('shake'); }
    if (st === 'done' && r.el) { r.el.classList.remove('pop'); void r.el.getBoundingClientRect(); r.el.classList.add('pop'); }
  } else if (st === 'busy') r.p = p;
  if (r.el) { r.el.dataset.st = st; r.el.dataset.p = r.p; r.el.setAttribute('aria-label', LABEL[st]); }
}
export function mountRings(root = document) {
  root.querySelectorAll('.ring[data-rk]').forEach(el => {
    const key = el.dataset.rk, st = el.dataset.st, p = parseFloat(el.dataset.p);
    let r = reg.get(key);
    if (!r) {
      r = { st, p, shown: p < 0 ? 0 : Math.max(0, p), phase: 0, rot: 0, dy: 0, last: 0, t0: 0, pts: shapeOf(st, 0, p), from: null };
      r.from = r.pts; reg.set(key, r);
      bind(r, el);
    } else {
      // the new markup shows its final state at once, so draw the shape the ring had and change from there
      const prev = r.st; bind(r, el);
      if (st !== prev || st === 'busy') change(r, st, p); else r.el.dataset.p = r.p;
    }
    draw(r, 0);
  });
  if (reg.size > 80) for (const [k, v] of reg) if (!(v.el && v.el.isConnected) && v.st !== 'busy') reg.delete(k);
  kick();
}
export function setRing(key, state, p = 0) {
  const r = reg.get(key); if (!r) return;
  if (!r.el || !r.el.isConnected) { const el = document.querySelector(`.ring[data-rk="${key}"]`); if (el) bind(r, el); }
  change(r, LABEL[state] ? state : 'idle', p); kick();
}
function kick() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0; let more = false;
  for (const r of reg.values()) if (r.el && r.el.isConnected && r.el.getClientRects().length && step(r, now)) more = true;   // rings that are not on screen are not drawn
  if (more) raf = requestAnimationFrame(frame);
}
function step(r, now) {
  const rm = reduced(), dt = r.last ? Math.min(3, (now - r.last) / 16.7) : 1; r.last = now;
  const busy = r.st === 'busy', det = busy && r.p >= 0;
  const goal = r.st === 'done' ? 1 : r.st === 'idle' ? 0 : det || r.st === 'fail' ? Math.max(0, r.p) : 0;
  const was = r.shown; r.shown = rm || Math.abs(goal - r.shown) < 0.002 ? goal : r.shown + (goal - r.shown) * Math.min(1, 0.14 * dt);
  if (busy) { if (!rm) { r.phase += 0.11 * dt; r.rot = (r.rot + 4.5 * dt) % 360; } }
  const dyGoal = busy && det && r.lg ? -5 : 0; r.dy = rm ? dyGoal : r.dy + (dyGoal - r.dy) * Math.min(1, 0.2 * dt);
  const k = rm ? 1 : Math.min(1, (now - r.t0) / MORPH_MS);
  const target = shapeOf(r.st, r.phase, r.p);
  r.pts = k < 1 ? lerp(r.from, target, ease(k)) : target;
  draw(r, 1);
  return busy || k < 1 || r.shown !== goal || r.shown !== was || Math.abs(r.dy - dyGoal) > 0.05;
}
function draw(r, moving) {
  if (!r.el) return;
  const dy = r.dy || 0, pts = dy ? r.pts.map(q => [q[0], q[1] + dy]) : r.pts;
  r.glyph.setAttribute('points', pointsAttr(pts));
  const indet = r.st === 'busy' && r.p < 0;
  if (indet) { r.arc.setAttribute('stroke-dasharray', '28 72'); r.arc.setAttribute('transform', `rotate(${(r.rot - 90).toFixed(1)} 32 32)`); r.arc.setAttribute('opacity', '1'); }
  else { r.arc.setAttribute('stroke-dasharray', `${(r.shown * 100).toFixed(1)} 100`); r.arc.setAttribute('transform', 'rotate(-90 32 32)'); r.arc.setAttribute('opacity', r.shown < 0.005 ? '0' : '1'); }
  r.pct.textContent = r.st === 'busy' && r.p >= 0 ? Math.round(r.shown * 100) + '%' : '';
}
