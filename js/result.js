/* Screen 4: the result (score, approval chance, what to do) and the report viewer / exporter. */
import { S, env, hooks, loanForScoring, adjustedPrices, rebateFor, saveDraftSoon, loanRate } from './state.js';
import { evaluate, PILLARS, hpMonthly, approval, depositEffect } from './scoring.js';
import { gauge, probBar, probColor, dsrMeter, bandScale, pillarBar } from './charts.js';
import { insights } from './insights.js';
import { buildReport, makePdf, reportName, EMP, tierWord } from './report.js';
import * as Store from './store.js';
import { esc, rm, uid, toast, debounce } from './util.js';

let R = null;
export const calc = () => (R = evaluate(S.profile, loanForScoring(), env.cfg, adjustedPrices()));
export const ctx = () => ({
  customer: S.customer, model: S.model, loan: { price: S.loan.price, deposit: S.loan.deposit, years: S.loan.ez ? 9 : S.loan.years, ez: S.loan.ez, rate: loanRate() },
  profile: S.profile, result: R || calc(), cfg: env.cfg, sa: Store.loadProfile(), ts: S.ts
});

/* ---------- history ---------- */
export function saveHistory() {
  const r = R || calc();
  if (!S.recordId) S.recordId = uid();
  Store.saveRecord({ id: S.recordId, createdAt: S.ts, customer: S.customer, model: S.model, rebateOn: S.rebateOn, loan: S.loan, baseLoan: S.baseLoan, profile: S.profile,
    snap: { score: r.score.score, band: r.score.band.label, color: r.score.band.color, bank: r.approval.bank.prob, toyota: r.approval.toyota.prob, instalment: Math.round(r.approval.standardInstalment), price: S.loan.price } });
  saveDraftSoon();
}
const saveHistorySoon = debounce(saveHistory, 900);

/* ---------- parts ---------- */
const impactPill = i => (i === 'high' ? '<span class="pill hi">Biggest impact</span>' : i === 'medium' ? '<span class="pill md">Helps</span>' : '<span class="pill">Good practice</span>');
const chip = (label, a, b) => (a === b ? '' : `<span class="pill ${b > a ? 'up' : ''}">${label} ${a}% → ${b}%</span>`);

function heroHtml() {
  const q = ctx().loan;
  return `<h1>${esc(S.customer.name || 'Screening result')}</h1><p>${esc(S.model.name || 'Custom price')} · ${rm(q.price)} · ${rm(q.deposit)} deposit · ${q.years} years${q.ez ? ' (EZ Beli)' : ''}</p>`;
}
function partA() {
  const ap = R.approval, sc = R.score, k = ap.knock.length > 0;
  const better = !k && Math.abs(ap.bank.prob - ap.toyota.prob) >= 5 ? (ap.toyota.prob > ap.bank.prob ? 'toyota' : 'bank') : '';
  const route = (name, key, sub) => { const r = ap[key]; return `<div class="route"><div class="rn"><span>${name}</span>${better === key ? '<span class="best">Better first try</span>' : ''}</div>
    <div class="pv" style="color:${probColor(r.prob)}">${r.prob}<small>%</small></div><div class="tw">${esc(tierWord(r.prob, k))}</div>${probBar(r.prob, r.tier)}
    <div class="rr">${esc(r.reason)}</div>${key === 'bank' && r.types ? `<div class="bts">${r.types.map(t => `<div><span>${esc(t.name)}<small>${esc(t.examples)}</small></span><b style="color:${probColor(t.prob)}">${t.prob}%</b></div>`).join('')}</div>` : ''}
    <div class="rk"><div><span>DSR</span><b>${r.dsr > 900 ? 'n/a' : r.dsr.toFixed(0) + '%'}</b></div><div><span>${sub}</span><b>${rm(r.instalment)}</b></div><div><span>Left each month</span><b>${rm(Math.max(0, r.ndi))}</b></div></div></div>`; };
  const c = env.cfg, zn = (a, b) => [{ to: a, color: '#34c759' }, { to: b, color: '#ffcc00' }, { to: 90, color: '#ff3b30' }];
  const mrow = (name, sub, dsr, z) => `<div class="mrow"><div class="ml"><span style="font-weight:500">${name}<small>${sub}</small></span><span>${dsr > 900 ? 'n/a' : dsr.toFixed(0) + '%'}</span></div>${dsrMeter(Math.min(dsr, 90), z, [{ at: z[0].to, text: z[0].to + '%' }, { at: z[1].to, text: z[1].to + '%' }])}</div>`;
  return `<div class="card scorecard"><div class="eyebrow">Estimated credit score</div>${gauge(sc.score, sc.band, { dark: matchMedia('(prefers-color-scheme: dark)').matches })}${bandScale(sc.score)}
      <span class="conf ${sc.confidence.level}">Confidence in this result: ${sc.confidence.level}</span>
      <details class="more" style="text-align:left;margin-top:16px"><summary>What makes up the score</summary>${PILLARS.map(pl => `<div class="pl"><div class="pn"><span>${esc(pl.label)}<small>${esc(pl.hint)}</small></span><b>${sc.pillars[pl.id]}</b></div>${pillarBar(sc.pillars[pl.id])}</div>`).join('')}
      <p class="hint">${sc.capped ? 'The score is capped because of an adverse record.' : 'Weights: payment conduct 35%, debt 25%, cash flow 20%, job 15%, credit history 5%.'}</p></details></div>
    <div class="eyebrow" style="padding:6px 4px 8px">Chance of approval for this loan</div>
    <div class="routes">${route('Local banks', 'bank', 'Instalment')}${route('Toyota Capital', 'toyota', ap.ezInstalment ? 'Initial instalment' : 'Instalment')}</div>
    <div class="advice"><div class="eyebrow">Recommended route</div><p>${esc(R.advice)}</p></div>
    <div class="card"><h2>Debt service ratio</h2><p class="sub">Existing ${rm(ap.existing)} + new instalment against recognised income of ${rm(ap.income)}.</p>
      ${mrow('Conservative banks', `Maybank, Public Bank, CIMB · high commitment above ${c.consHighDsr}%`, ap.bank.dsr, zn(c.consComfortDsr, c.consMaxDsr))}
      ${mrow('Flexible banks', `RHB, AmBank, Hong Leong · high commitment above ${c.bankHighDsr}%`, ap.bank.dsr, zn(c.bankComfortDsr, c.bankMaxDsr))}
      ${mrow(ap.ezInstalment ? 'Toyota Capital (EZ Beli)' : 'Toyota Capital', `High commitment above ${c.tcHighDsr}% · up to ${c.tcCaseDsr}% case by case`, ap.toyota.dsr, zn(c.tcDsr, c.tcMaxDsr))}
      <p class="hint">Green: healthy. Yellow: needs a strong profile, and above the high commitment mark it counts as high commitment. Red: usually declined.</p></div>`;
}
function partB() {
  const ap = R.approval, ins = insights(S.profile, ap, env.cfg);
  const li = (a, cls) => `<ul class="ticks2 ${cls}">${a.map(t => `<li>${esc(t)}</li>`).join('') || '<li class="none">Nothing notable</li>'}</ul>`;
  const acts = R.actions.map((a, i) => `<div class="act"><i>${i + 1}</i><div style="min-width:0"><b>${esc(a.title)}</b><p>${esc(a.detail)}</p>
      <div class="tg2">${impactPill(a.impact)}${a.after ? chip('Banks', a.before.bank, a.after.bank) + chip('Toyota Capital', a.before.toyota, a.after.toyota) : ''}${a.apply ? `<button class="btn sm sec" data-apply="${i}">Apply</button>` : ''}</div></div></div>`).join('');
  const alts = R.alternatives.length || (R.budget > 0 && ap.price > R.budget) ? `<div class="card"><h2>Other options</h2>
      ${R.budget > 0 && ap.price > R.budget ? `<p class="sub">With the same deposit percentage and tenure, the highest price that reaches ${env.cfg.targetProb}% is about <b>${rm(R.budget)}</b>.</p>` : ''}
      ${R.alternatives.map((v, i) => `<div class="alt"><div><b>${esc(v.name)}</b><small>${rm(v.price)} · about ${rm(v.instalment)} a month · ${v.prob}% via ${v.route === 'toyota' ? 'Toyota Capital' : 'banks'}</small></div><button class="btn sm sec" data-alt="${i}">Use</button></div>`).join('')}</div>` : '';
  return `<div class="card"><h2>What to do to get approved</h2><p class="sub">In order of impact. Apply one to see the result change above.</p>${acts}</div>${alts}
    <div class="card"><div class="cols2"><div><h3 class="g">What helps</h3>${li(ins.good, '')}</div><div><h3 class="w">What hurts</h3>${li(ins.bad, 'x')}</div></div></div>`;
}
function whatIfHtml() {
  const max = Math.max(0, Math.floor((S.loan.price * 0.5) / 500) * 500);
  const yrs = [3, 4, 5, 6, 7, 8, 9].map(y => `<label><input type="radio" name="wiy" value="${y}" ${S.loan.years === y ? 'checked' : ''} ${S.loan.ez && y !== 9 ? 'disabled' : ''}><span>${y}</span></label>`).join('');
  return `<h2>Try different numbers</h2><p class="sub">Move the deposit or the tenure and watch the result change.</p>
    <div class="wi"><span>Deposit</span><b id="wiDep"></b></div><input type="range" id="wiRange" min="0" max="${max}" step="500" value="${Math.min(S.loan.deposit, max)}" aria-label="Deposit">
    <div class="hint" id="wiNote" style="margin-bottom:14px"></div>
    <div class="dep3" id="wiHelp"></div>
    <div class="fld"><span class="lbl">Tenure (years)</span><div class="seg" id="wiSeg">${yrs}</div></div>
    <label class="sw"><div><b>Toyota Capital EZ Beli</b><small>9 years, lower initial instalment</small></div><span class="tg"><input type="checkbox" id="wiEz" ${S.loan.ez ? 'checked' : ''}><i></i></span></label>
    <button class="btn ghost sm" id="wiReset" style="margin-top:8px">Back to the original setup</button>`;
}
/* How a higher deposit helps: smaller loan (less lender risk), lower instalment and DSR, better terms. Compared with the original setup when it is the same car. */
function helpHtml() {
  const q = R.approval, b = S.baseLoan && S.baseLoan.loan;
  let base = null;
  if (b && b.price === S.loan.price) base = approval(S.profile, { price: b.price, deposit: b.deposit, years: b.years, ez: b.ez, rate: b.rate != null && b.rate > 0 ? b.rate : undefined }, env.cfg);
  const e = depositEffect(q, base), v = e.vs, t = q.terms;
  const dsr = d => (d > 900 ? 'n/a' : d.toFixed(0) + '%');
  const row = (n, title, big, small) => `<div class="d3"><i>${n}</i><div><b>${title}<span>${big}</span></b><small>${small}</small></div></div>`;
  const loanSub = `Borrowing less lowers the lender's risk and the loan-to-value (LTV).${v && Math.abs(v.loan) >= 1 ? ` ${rm(Math.abs(v.loan))} ${v.loan > 0 ? 'less' : 'more'} than the original setup.` : ''}`;
  const instSub = (v && Math.abs(v.inst) >= 1 ? `${v.inst > 0 ? 'Saves' : 'Costs'} ${rm(Math.abs(v.inst))} a month against the original setup. DSR ${dsr(base.bank.dsr)} → ${dsr(q.bank.dsr)} for banks. ` : `DSR ${dsr(q.bank.dsr)} for banks. `)
    + `Every extra ${rm(e.step)} of deposit saves about ${rm(e.perStep)} a month${e.dsrPerStep != null ? ` (${e.dsrPerStep.toFixed(1)} points of DSR)` : ''}.`;
  const termsSub = `${t.note}${t.monthlySaving >= 1 && t.tier !== 'weak' ? ` If the lender takes ${t.relief}% off the flat rate, that saves about ${rm(t.monthlySaving)} a month (${rm(t.totalSaving)} over the loan). It is not guaranteed: ask for it.` : ''}`;
  const gain = v && (v.bank !== 0 || v.toyota !== 0) ? `<div class="d3g ${v.bank >= 0 && v.toyota >= 0 ? 'up' : ''}">Chance against the original setup: banks ${base.bank.prob}% → ${q.bank.prob}% · Toyota Capital ${base.toyota.prob}% → ${q.toyota.prob}%</div>` : '';
  return `<div class="dh">How a higher deposit helps</div>${row(1, 'Smaller loan', `${rm(q.principal)} · ${q.margin.toFixed(0)}% of the price`, loanSub)}${row(2, 'Lower instalment', `${rm(q.standardInstalment)} a month`, instSub)}${row(3, 'Better terms', esc(t.label), esc(termsSub))}${gain}`;
}
function updateWi() {
  const dep = document.getElementById('wiDep'); if (!dep) return;
  const hp = document.getElementById('wiHelp'); if (hp) hp.innerHTML = helpHtml();
  dep.textContent = rm(S.loan.deposit);
  const q = R.approval, pc = S.loan.price > 0 ? (S.loan.deposit / S.loan.price) * 100 : 0;
  document.getElementById('wiNote').textContent = `${pc.toFixed(0)}% of the price · loan ${rm(q.principal)} · instalment ${rm(q.standardInstalment)} a month${q.ezInstalment ? `, EZ Beli initial ${rm(q.ezInstalment)}` : ''}`;
  const rg = document.getElementById('wiRange'); if (rg && +rg.value !== S.loan.deposit) { rg.max = Math.max(+rg.max, S.loan.deposit); rg.value = S.loan.deposit; }
  document.querySelectorAll('#wiSeg input').forEach(i => { i.checked = +i.value === (S.loan.ez ? 9 : S.loan.years); i.disabled = S.loan.ez && i.value !== '9'; });
  const ez = document.getElementById('wiEz'); if (ez) ez.checked = S.loan.ez;
}
export function updateParts() {
  calc();
  const a = document.getElementById('rA'), b = document.getElementById('rB'), h = document.getElementById('rH');
  if (h) h.innerHTML = heroHtml(); if (a) a.innerHTML = partA(); if (b) b.innerHTML = partB();
  updateWi(); saveHistorySoon();
}
export function view4() {
  calc();
  if (!S.baseLoan) S.baseLoan = { loan: { ...S.loan }, model: { ...S.model }, rebateOn: S.rebateOn };
  saveHistory();
  return `<div class="hero" id="rH">${heroHtml()}</div><div id="rA">${partA()}</div><div class="card" id="rW">${whatIfHtml()}</div><div id="rB">${partB()}</div>
    <div class="card" id="rC"><h2>Report for the customer</h2><p class="sub">Three pages. The last page has the score and the next actions.</p>
      <div class="share"><button class="btn" data-act="report">View report</button><button class="btn sec" data-act="download">Download PDF</button></div>
      <div class="share" style="margin-top:10px"><button class="btn wa" data-act="share">${WA_ICON}Share to WhatsApp</button><button class="btn sec" data-act="print">Print</button></div></div>
    <p class="fine">Loan Screening gives an estimate from the documents supplied and the lender rules in Settings. It is not a CTOS, CCRIS or bank score and not a lender decision. Final approval, rate and margin are decided by the bank or Toyota Capital.</p>`;
}
export function afterView4() { updateWi(); }

/* ---------- what-if and apply ---------- */
function applyAction(a) {
  const ap = a.apply; if (!ap) return;
  if (ap.name) { S.model = { name: ap.name, price: env.prices.byGrade[ap.name] || ap.price }; if (!(rebateFor(ap.name) > 0)) S.rebateOn = false; S.loan.price = ap.price; }
  if (ap.deposit != null) S.loan.deposit = ap.deposit;
  if (ap.years) S.loan.years = ap.years;
  if (ap.ez) { S.loan.ez = true; S.loan.years = 9; }
  S.depAuto = false;
  const rg = document.getElementById('wiRange'); if (rg) rg.max = Math.max(0, Math.floor((S.loan.price * 0.5) / 500) * 500);
  updateParts(); toast('Applied. The result above has changed.');
}
export function onInput4(e) {
  const t = e.target;
  if (t.id === 'wiRange') { S.loan.deposit = +t.value; S.depAuto = false; updateParts(); return true; }
  if (t.name === 'wiy' && e.type === 'change') { S.loan.years = +t.value; updateParts(); return true; }
  if (t.id === 'wiEz' && e.type === 'change') { S.loan.ez = t.checked; if (t.checked) S.loan.years = 9; updateParts(); return true; }
  return false;
}
export function onClick4(e) {
  const t = e.target.closest('button'); if (!t) return false;
  if (t.dataset.apply != null) { applyAction(R.actions[+t.dataset.apply]); return true; }
  if (t.dataset.alt != null) {
    const v = R.alternatives[+t.dataset.alt]; if (!v) return true;
    const dep = Math.round((v.price * (S.loan.deposit / S.loan.price)) / 100) * 100;
    applyAction({ apply: { name: v.name, price: v.price, deposit: dep } }); return true;
  }
  if (t.id === 'wiReset') {
    if (S.baseLoan) { S.loan = { ...S.baseLoan.loan }; S.model = { ...S.baseLoan.model }; S.rebateOn = S.baseLoan.rebateOn; }
    const rg = document.getElementById('wiRange'); if (rg) rg.max = Math.max(0, Math.floor((S.loan.price * 0.5) / 500) * 500);
    updateParts(); toast('Back to the original setup'); return true;
  }
  if (t.dataset.act === 'report') { openReport(); return true; }
  if (t.dataset.act === 'download') { exportPdf('download', t); return true; }
  if (t.dataset.act === 'share') { exportPdf('share', t); return true; }
  if (t.dataset.act === 'print') { printReport(); return true; }
  return false;
}

/* ---------- report viewer and export ---------- */
let cache = { key: '', blob: null }, inflight = { key: '', p: null };
const cacheKey = () => JSON.stringify([S.loan, S.profile, S.customer, S.model, S.ts, env.cfg, Store.loadProfile()]);
async function getPdf(btn, label) {
  const key = cacheKey();
  if (cache.key === key && cache.blob) return cache.blob;
  const old = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Making PDF…'; }
  try {
    // one render at a time: the report preview warms the cache while the advisor may already tap a button
    if (!(inflight.p && inflight.key === key)) {
      calc();
      inflight = { key, p: makePdf(ctx()).then(blob => { cache = { key, blob }; return blob; }).finally(() => { inflight = { key: '', p: null }; }) };
    }
    return await inflight.p;
  } finally { if (btn) { btn.disabled = false; btn.innerHTML = label || old; } }
}
const pdfReady = () => cache.key === cacheKey() && !!cache.blob;
function saveBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
async function toDrive(blob, name, quiet) {
  if (!window.Drive || !Drive.connected()) { if (!quiet) toast('Sign in to Google Drive in Settings first.'); return false; }
  try { await Drive.uploadBlob(name, 'application/pdf', blob); toast('Saved to Google Drive: SA Hub Data / Loan Screening Reports'); return true; }
  catch (e) { toast('Could not save to Google Drive right now.'); return false; }
}
/* ---------- WhatsApp ---------- */
export const WA_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9.5 9.5c0 2.5 2.5 5 5 5l1-1.5-2-1-1 .8a4 4 0 0 1-2.3-2.3l.8-1-1-2z"/></svg>';
const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['%PDF'], 'r.pdf', { type: 'application/pdf' })] })); } catch (e) { return false; } };
const waUrl = text => 'https://wa.me/?text=' + encodeURIComponent(text);
function waText() {
  const c = ctx(), r = c.result, sa = c.sa, nm = (c.customer.name || '').trim();
  const lines = [
    'Loan Screening' + (nm ? ' for ' + nm : ''),
    `${c.model.name || 'Custom price'}: ${rm(c.loan.price)}, deposit ${rm(c.loan.deposit)}, ${c.loan.years} years${c.loan.ez ? ' (EZ Beli)' : ''}`,
    `Estimated credit score: ${r.score.score} (${r.score.band.label})`,
    `Chance of approval: local banks ${r.approval.bank.prob}%, Toyota Capital ${r.approval.toyota.prob}%`,
    'This is an estimate, not a lender decision. The full report (PDF) is attached.'
  ];
  if (sa.name) lines.push('', sa.name + (sa.phone ? ' · ' + sa.phone : ''));
  return lines.join('\n');
}

export async function exportPdf(mode, btn) {
  /* Share = WhatsApp. Phone: the share sheet opens with the PDF attached, pick WhatsApp. Computer: save the PDF and open
     WhatsApp with the summary typed in, then attach the PDF. The tab is opened inside the tap so the browser does not block it. */
  let wa = null;
  if (mode === 'share' && !canShareFiles()) { wa = window.open('', '_blank'); if (wa) wa.opener = null; }
  try {
    const label = btn && btn.innerHTML, wasReady = pdfReady();
    const blob = await getPdf(btn, label), name = reportName(ctx());
    if (mode === 'share') {
      const text = waText(), file = new File([blob], name, { type: 'application/pdf' });
      const viaWeb = () => { saveBlob(blob, name); if (wa) { wa.location.href = waUrl(text); toast('PDF saved. Attach it in the WhatsApp chat.'); } else { window.open(waUrl(text), '_blank', 'noopener'); toast('PDF saved. Attach it in WhatsApp.'); } };
      if (!wa && canShareFiles()) {
        try { await navigator.share({ files: [file], title: 'Loan Screening report', text }); }
        catch (e) {
          if (e && e.name === 'AbortError') { /* closed the sheet */ }
          else if (e && e.name === 'NotAllowedError' && !wasReady) toast('The PDF is ready. Tap Share to WhatsApp once more.'); // the tap expired while the PDF was made
          else viaWeb();
        }
      } else viaWeb();
    } else if (mode === 'drive') await toDrive(blob, name);
    else { saveBlob(blob, name); toast('PDF downloaded'); }
    if (mode !== 'drive' && env.settings.driveReports) toDrive(blob, name, true);
  } catch (e) { toast('The PDF could not be made: ' + ((e && e.message) || 'unknown error')); }
}
export function printReport() {
  calc();
  const root = document.getElementById('printRoot'); root.innerHTML = buildReport(ctx());
  const done = () => { root.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50);
}
export function openReport() {
  calc();
  const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.setAttribute('role', 'dialog'); scrim.setAttribute('aria-label', 'Report');
  scrim.innerHTML = `<div class="sheetm" style="max-width:760px;height:92dvh"><header><h2>Report</h2><button class="btn ghost sm" data-close>Close</button></header>
    <div class="rpt-top"><button class="btn sm" data-x="download">Download PDF</button><button class="btn sm wa" data-x="share">${WA_ICON}WhatsApp</button><button class="btn sm sec" data-x="print">Print</button><button class="btn sm sec" data-x="drive">Save to Drive</button></div>
    <div class="rpt-body" id="rptBody"></div></div>`;
  document.body.appendChild(scrim);
  setTimeout(() => { getPdf(null).catch(() => {}); }, 600); // warm the PDF so Share to WhatsApp opens at once
  const body = scrim.querySelector('#rptBody'); body.innerHTML = '<div id="rptHold"></div>';
  const hold = body.firstChild; hold.innerHTML = buildReport(ctx());
  const sheets = [...hold.querySelectorAll('.sheet')];
  sheets.forEach(s => { const w = document.createElement('div'); w.className = 'sheet-wrap'; s.replaceWith(w); w.appendChild(s); });
  const fit = () => { const k = Math.min(1, (body.clientWidth - 20) / 794); hold.querySelectorAll('.sheet-wrap').forEach(w => { w.style.width = 794 * k + 'px'; w.style.height = 1123 * k + 'px'; w.firstChild.style.transform = `scale(${k})`; }); };
  fit(); const ro = new ResizeObserver(fit); ro.observe(body);
  const close = () => { ro.disconnect(); scrim.remove(); document.removeEventListener('keydown', esc2); };
  const esc2 = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc2);
  scrim.addEventListener('click', e => {
    if (e.target === scrim || e.target.closest('[data-close]')) return close();
    const b = e.target.closest('[data-x]'); if (!b) return;
    if (b.dataset.x === 'print') printReport(); else exportPdf(b.dataset.x, b);
  });
}
