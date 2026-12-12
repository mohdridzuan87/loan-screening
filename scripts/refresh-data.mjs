/* Refreshes the Toyota price and rebate data used by Loan Screening.
   Runs in GitHub Actions every 3 days (and by hand: npm run refresh).
   It only READS two public JSON files published by the Toyota Loan Calculator site and writes data/*.json here.
   It never touches another repository, so it cannot interfere with their updates.
   If a download fails or looks wrong, the old data is kept. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.DATA_BASE || 'https://mohdridzuan87.github.io/toyota-loan-calculator/';
const FILES = [
  { name: 'prices.json', minGrades: 10, min: 1 },   // every price must be above zero
  { name: 'rebates.json', minGrades: 5, min: 0 }    // some grades legitimately have no rebate (0)
];

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const write = (f, obj) => fs.writeFileSync(f, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8' }); // UTF-8 without BOM

async function get(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return JSON.parse((await res.text()).replace(/^\uFEFF/, ''));
  } finally { clearTimeout(t); }
}

const valid = (o, minGrades, min) => o && typeof o === 'object' && o.byGrade && typeof o.byGrade === 'object'
  && Object.keys(o.byGrade).length >= minGrades && Object.values(o.byGrade).every(v => typeof v === 'number' && v >= min && v < 5e6);

const changed = [], kept = [];
for (const { name, minGrades, min } of FILES) {
  const dest = path.join(root, 'data', name);
  try {
    const next = await get(BASE + name);
    if (!valid(next, minGrades, min)) throw new Error('unexpected shape, ' + Object.keys((next && next.byGrade) || {}).length + ' grades');
    const cur = readJson(dest);
    if (JSON.stringify(cur) !== JSON.stringify(next)) { write(dest, next); changed.push(name); }
    else kept.push(name + ' (unchanged)');
  } catch (e) {
    kept.push(name + ' (kept old: ' + e.message + ')');
  }
}

write(path.join(root, 'data', 'meta.json'), { refreshedAt: new Date().toISOString(), source: BASE, changed });
console.log('Updated:', changed.join(', ') || 'nothing');
console.log('Kept:', kept.join('; ') || 'nothing');
