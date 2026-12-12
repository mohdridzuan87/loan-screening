/* VSO Order -> Loan Screening: read the advisor's own VSO orders to fill the customer name and the car variant.
   Source 1: the VSO Order app's orders on this device (same site storage, key vso.orders.v1).
   Source 2: the VSO Order data file in Google Drive ("Data VSO Order"), for orders made on another device. Read only.
   Nothing here is sent anywhere, and nothing is written back to VSO Order. */

const KEY = 'vso.orders.v1';
const FILE = 'Data VSO Order';

const clean = o => o && o.id && !o.deleted && o.data && (String(o.data.name || '').trim() || String(o.data.model_desc || '').trim());

export function localOrders() {
  try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter(clean); } catch (e) { return []; }
}

/* orders from every VSO Order data file in the signed-in Drive; [] when not signed in or nothing found */
export async function driveOrders() {
  const D = typeof window !== 'undefined' ? window.Drive : null;
  if (!D || !D.connected()) return [];
  const files = await D.findFiles(FILE);
  const out = [];
  for (const f of files.slice(0, 5)) {
    const d = await D.read(f.id);
    if (d && Array.isArray(d.orders)) out.push(...d.orders);
  }
  return out.filter(clean);
}

/* same order in both places: the newer edit wins; newest first */
export function mergeOrders(...lists) {
  const m = new Map();
  for (const l of lists) for (const o of l) { const k = m.get(o.id); if (!k || (o.updated || 0) > (k.updated || 0)) m.set(o.id, o); }
  return [...m.values()].sort((a, b) => (b.updated || 0) - (a.updated || 0));
}

/* "AHMAD BIN ALI" -> "Ahmad bin Ali". Only an all-capitals name is changed; a name typed with mixed case is kept. */
const SMALL = new Set(['bin', 'binti', 'bte', 'bt', 'a/l', 'a/p']);
export function niceName(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase()) return t;
  return t.toLowerCase().split(' ').map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-'(@])([a-z])/g, (m, a, c) => a + c.toUpperCase()))).join(' ');
}

/* ---------- VSO variant text -> a grade in the Toyota price list ----------
   VSO writes "COROLLA 1.8G A/T", "FORTUNER 2.8 VRZ A/T 4X4", "HILUX D/CAB 2.4E AT 4X4";
   the price list writes "Corolla 1.8G", "Fortuner 2.8 VRZ AT 4WD", "Hilux Double Cab 2.4E AT 4WD".
   Both are turned into word lists, then compared. A variant that is not in the price list (GR86, BZ4X...) gives null. */
const norm = s => String(s || '').toLowerCase()
  .replace(/\ba\/t\b/g, ' at ').replace(/\bm\/t\b/g, ' mt ').replace(/\b4x4\b/g, ' 4wd ')
  .replace(/\bd\/cab\b/g, ' double cab ').replace(/\bs\/cab\b/g, ' single cab ')
  .replace(/\bgr[- ]?s\b/g, ' gr sport ').replace(/\bgr sport\b/g, ' gr sport ')
  .replace(/(\d)([a-z])/g, '$1 $2')          // 1.8g -> 1.8 g, 2.4t -> 2.4 t
  .replace(/[^a-z0-9.]+/g, ' ').trim().split(/\s+/)
  .map(w => (w === 'd' ? 'diesel' : w))
  .filter(w => w && w !== 'window' && w !== 'turbo' && w !== 'beli');
const FEATURE = new Set(['hev', 'bev', 'gr', 'sport', 'cross', 'lounge', 'executive', 'rogue', 'vrz', 'srz', '4wd', 'single', 'panel', 'slwb']);
const isCc = w => /^\d\.\d$/.test(w);
const GEAR = ['at', 'mt'];

function score(a, b) {
  const A = new Set(a), B = new Set(b);
  for (const w of FEATURE) if (A.has(w) !== B.has(w)) return 0;                         // HEV vs petrol, GR Sport vs normal, Cross vs not
  const ca = a.filter(isCc), cb = b.filter(isCc);
  if (ca.length && cb.length && ca.join() !== cb.join()) return 0;                      // 2.4 vs 2.8
  const ga = GEAR.find(g => A.has(g)), gb = GEAR.find(g => B.has(g));
  if (ga && gb && ga !== gb) return 0;                                                  // AT vs MT
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export function matchGrade(desc, grades) {
  const a = norm(desc); if (!a.length) return null;
  let best = null, bs = 0;
  for (const g of grades) { const s = score(a, norm(g)); if (s > bs) { bs = s; best = g; } }
  return bs >= 0.5 ? best : null;
}
