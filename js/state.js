/* Shared state of the screening in progress, plus the price data and settings. */
import { emptyProfile, hpMonthly } from './scoring.js';
import * as Store from './store.js';
import { debounce } from './util.js';

export const env = { prices: { byGrade: {} }, rebates: { byGrade: {} }, meta: {}, settings: Store.loadSettings(), cfg: null };
env.cfg = Store.cfgOf(env.settings);
export const hooks = { go() {}, rerender() {}, openSheet() {} };

export function fresh() {
  return {
    step: 1, reached: 1, ts: Date.now(),
    customer: { name: '', employment: 'salaried' },
    model: { name: '', price: 0 }, rebateOn: false, depAuto: true,
    loan: { price: 0, deposit: 0, years: 9, ez: false, rate: null },
    profile: emptyProfile(), evidence: {}, notes: [],
    files: [], pages: [], types: {}, consent: false, analysed: false, edited: false, busy: false,
    recordId: null, baseLoan: null
  };
}
export let S = fresh();
/* home: the app opens on the Home screen (previous customers and the New button); the four steps are shown when it is false */
export const ui = { home: false };
export const reset = () => { S = fresh(); };
export const adopt = o => { S = { ...fresh(), ...o }; };
/* open a saved screening on its result screen */
export function openRecord(r) {
  adopt({ step: 4, reached: 4, ts: r.createdAt, customer: r.customer, model: r.model, rebateOn: !!r.rebateOn, depAuto: false, loan: r.loan, profile: r.profile, evidence: {}, notes: [], analysed: true, recordId: r.id, baseLoan: r.baseLoan || null });
  hooks.go(4, true);
}
/* saved screenings that can be shown as a list */
export const savedList = () => Store.loadHistory().filter(r => r && r.snap && r.customer && r.model);

export const refreshCfg = () => { env.settings = Store.loadSettings(); env.cfg = Store.cfgOf(env.settings); };

/* ---------- price data ---------- */
export async function loadData() {
  const get = async f => { try { const r = await fetch(f, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [p, r, m] = await Promise.all([get('data/prices.json'), get('data/rebates.json'), get('data/meta.json')]);
  if (p && p.byGrade) env.prices = p;
  if (r && r.byGrade) env.rebates = r;
  if (m) env.meta = m;
}
const ORDER = ['Vios', 'Yaris', 'Yaris Cross', 'Corolla', 'Corolla Cross', 'Camry', 'Veloz', 'Innova Zenix', 'Fortuner', 'Hilux', 'Harrier', 'Alphard', 'Vellfire', 'Hiace'];
const FAMILIES = ['Corolla Cross', 'Yaris Cross', 'Innova Zenix'];
const family = n => FAMILIES.find(f => n.startsWith(f)) || n.split(' ')[0];
export function modelGroups() {
  const g = {};
  for (const [n, p] of Object.entries(env.prices.byGrade || {})) (g[family(n)] ||= []).push([n, p]);
  const keys = Object.keys(g).sort((a, b) => { const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });
  return keys.map(k => [k, g[k].sort((a, b) => a[1] - b[1])]);
}
export const rebateFor = name => +((env.rebates.byGrade || {})[name]) || 0;
/* price list with this month's rebate taken off, when the rebate switch is on */
export const adjustedPrices = () => {
  const o = {};
  for (const [n, p] of Object.entries(env.prices.byGrade || {})) o[n] = p - (S.rebateOn ? rebateFor(n) : 0);
  return o;
};

/* ---------- loan maths on the screen ---------- */
export const effPrice = () => Math.max(0, (+S.model.price || 0) - (S.rebateOn ? rebateFor(S.model.name) : 0));
export function syncLoan() {
  S.loan.price = effPrice();
  if (S.depAuto) S.loan.deposit = Math.round((S.loan.price * 0.1) / 100) * 100;
  if (S.loan.deposit > S.loan.price) S.loan.deposit = S.loan.price;
}
export const loanRate = () => (S.loan.rate != null && S.loan.rate > 0 ? S.loan.rate : env.cfg.rate);
export function quickLoan() {
  const price = S.loan.price, dep = Math.min(S.loan.deposit, price), principal = Math.max(0, price - dep);
  const years = S.loan.ez ? 9 : S.loan.years, rate = loanRate();
  const std = hpMonthly(principal, rate, years);
  return { price, dep, principal, years, rate, std, ez: S.loan.ez ? std * (1 - env.cfg.ezReduction / 100) : null, margin: price > 0 ? (principal / price) * 100 : 0 };
}

/* ---------- context for result + report ---------- */
export const loanForScoring = () => ({ price: S.loan.price, deposit: S.loan.deposit, years: S.loan.years, ez: S.loan.ez, rate: S.loan.rate != null && S.loan.rate > 0 ? S.loan.rate : undefined });

/* ---------- draft ---------- */
const persist = () => {
  if (!(S.model.price > 0) && !S.analysed) { Store.clearDraft(); return; }
  Store.saveDraft({ v: 1, savedAt: Date.now(), step: S.step, reached: S.reached, ts: S.ts, customer: S.customer, model: S.model, rebateOn: S.rebateOn, depAuto: S.depAuto, loan: S.loan,
    profile: S.profile, evidence: S.evidence, notes: S.notes, analysed: S.analysed, recordId: S.recordId, baseLoan: S.baseLoan });
};
export const saveDraftSoon = debounce(persist, 400);
export const saveDraftNow = persist;
export function restoreDraft() {
  const d = Store.loadDraft();
  if (!d || d.v !== 1) return false;
  const base = fresh();
  adopt({ ...base, step: d.step || 1, reached: d.reached || d.step || 1, ts: d.ts || Date.now(), customer: { ...base.customer, ...d.customer }, model: { ...base.model, ...d.model }, rebateOn: !!d.rebateOn, depAuto: d.depAuto !== false,
    loan: { ...base.loan, ...d.loan }, profile: d.profile || base.profile, evidence: d.evidence || {}, notes: d.notes || [], analysed: !!d.analysed, recordId: d.recordId || null, baseLoan: d.baseLoan || null });
  return S.model.price > 0 || S.analysed;
}
