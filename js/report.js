/* The 3-page report (A4): 1 summary and verdict, 2 financial analysis, 3 scoring and next actions.
   buildReport() returns HTML. makePdf() paints each sheet with html2canvas and packs the JPEGs into a PDF (no server). */
import { esc, rm, rm2, pct, fmtDate } from './util.js';
import { gauge, probBar, probColor, dsrMeter, bandScale, pillarBar } from './charts.js';
import { PILLARS, normalizeProfile, commitments, additionalIncome } from './scoring.js';
import { insights, bringList } from './insights.js';
import { jpegsToPdf, dataUrlToBytes } from './pdfwrite.js';

export const EMP = { salaried: 'Salaried employee', fresh_grad: 'Fresh graduate', self_employed: 'Self-employed' };
export const tierWord = (prob, knock) => (knock ? 'Unlikely' : prob >= 80 ? 'Likely approved' : prob >= 55 ? 'Possible' : prob >= 35 ? 'Uncertain' : 'Unlikely');
const tierClass = (prob, knock) => (knock ? 'bad' : prob >= 80 ? 'good' : prob >= 55 ? 'mid' : prob >= 35 ? 'warn' : 'bad');
const ordinal = n => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th');

const head = (ctx, n) => `<header class="rh"><div class="brand"><span class="logo"></span>Wan Jasni Loan Screening</div>
  <div class="meta">${esc(fmtDate(ctx.ts))}${ctx.sa.name ? ' · ' + esc(ctx.sa.name) : ''}${ctx.sa.phone ? ' · ' + esc(ctx.sa.phone) : ''}${ctx.sa.branch ? ' · ' + esc(ctx.sa.branch) : ''}</div></header>`;
const foot = n => `<footer class="rf"><span>Indicative estimate from the documents supplied. Not a lender decision.</span><span>Page ${n} of 3</span></footer>`;

function verdict(title, r, ap, cfg, sub) {
  const k = ap.knock.length > 0;
  return `<div class="vcard ${tierClass(r.prob, k)}">
    <div class="vt">${esc(title)}</div>
    <div class="vp"><b style="color:${probColor(r.prob)}">${r.prob}</b><span>%</span></div>
    <div class="vw">${esc(tierWord(r.prob, k))}</div>
    ${probBar(r.prob, r.tier)}
    <div class="vr">${esc(r.reason)}</div>
    <div class="vs"><span>DSR <b>${r.dsr > 900 ? 'n/a' : r.dsr.toFixed(0) + '%'}</b></span><span>Left each month <b>${rm(Math.max(0, r.ndi))}</b></span><span>${esc(sub)} <b>${rm(r.instalment)}</b></span></div>
  </div>`;
}

function page1(ctx) {
  const { loan, result: R, cfg } = ctx, ap = R.approval, p = normalizeProfile(ctx.profile);
  const ins = insights(p, ap, cfg);
  const depPct = loan.price > 0 ? (loan.deposit / loan.price) * 100 : 0;
  const li = a => a.map(t => `<li>${esc(t)}</li>`).join('') || '<li class="none">Nothing notable</li>';
  return `<section class="sheet" data-page="1">${head(ctx)}
    <div class="rt"><h1>Loan screening report</h1>
      <p>${esc(ctx.customer.name || 'Customer')} · ${esc(EMP[p.employment] || '')}</p></div>
    <div class="stats">
      <div class="st wide"><label>Vehicle</label><b>${esc(ctx.model.name || 'Custom price')}</b></div>
      <div class="st"><label>Price</label><b>${rm(loan.price)}</b></div>
      <div class="st"><label>Deposit</label><b>${rm(loan.deposit)}</b><small>${depPct.toFixed(0)}% of price</small></div>
      <div class="st"><label>Loan amount</label><b>${rm(ap.principal)}</b><small>${ap.margin.toFixed(0)}% margin</small></div>
      <div class="st"><label>Tenure</label><b>${ap.years} years</b><small>${pct(ap.rate, 1)} flat p.a.</small></div>
      <div class="st"><label>Instalment</label><b>${rm(ap.standardInstalment)}</b><small>per month${ap.ezInstalment ? ' (standard)' : ''}</small></div>
      ${ap.ezInstalment ? `<div class="st"><label>EZ Beli initial</label><b>${rm(ap.ezInstalment)}</b><small>per month</small></div>` : ''}
    </div>
    <div class="vrow">${verdict('Local banks', ap.bank, ap, cfg, 'Instalment')}${verdict('Toyota Capital', ap.toyota, ap, cfg, ap.ezInstalment ? 'Initial' : 'Instalment')}</div>
    <div class="advice"><label>Recommended route</label><p>${esc(R.advice)}</p></div>
    <div class="scorerow">
      <div class="gcol">${gauge(R.score.score, R.score.band)}<div class="gnote">Estimated credit score<br>Confidence in this result: <b>${esc(R.score.confidence.level)}</b></div></div>
      <div class="lists"><div><h3 class="g">What helps</h3><ul class="ticks">${li(ins.good)}</ul></div><div><h3 class="w">What hurts</h3><ul class="crosses">${li(ins.bad)}</ul></div></div>
    </div>
    ${foot(1)}</section>`;
}

const row = (label, val, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${val}</td></tr>`;
function page2(ctx) {
  const { result: R, cfg } = ctx, ap = R.approval, p = normalizeProfile(ctx.profile), com = commitments(p), i = p.income;
  const se = p.employment === 'self_employed';
  const ai = additionalIncome(p, cfg);
  const incomeRows = se
    ? [row('Average monthly money in (statements)', rm(p.se.avgInflows)), p.se.declaredNet > 0 ? row('Declared net business income', rm(p.se.declaredNet)) : row(`Recognised at ${cfg.seRecognition}% of money in`, rm(p.se.avgInflows * cfg.seRecognition / 100))]
    : [row('Basic salary', rm(i.basic)), row('Fixed allowances', rm(i.fixed)), row(`Overtime, commission, bonus (average, ${cfg.varRecognition}% counted)`, rm(i.variable * cfg.varRecognition / 100)), row('Less statutory deductions (EPF, SOCSO, EIS, tax)', '-' + rm(i.statutory))];
  if (ai.amount > 0) incomeRows.push(ai.valid ? row(`Additional income of ${rm(ai.amount)} (${ai.pct}% counted, ${ai.traced ? 'seen in the statement' : 'proof shown'})`, rm(ai.counted)) : row(`Additional income of ${rm(ai.amount)}: not counted, no proof yet`, rm(0)));
  const zn = (a, b) => [{ to: a, color: '#34c759' }, { to: b, color: '#ffcc00' }, { to: 90, color: '#ff3b30' }];
  const mk = (dsr, z, name, sub) => `<div class="mrow"><div class="ml"><b>${esc(name)}<small>${esc(sub)}</small></b><span>${dsr > 900 ? 'n/a' : dsr.toFixed(0) + '%'}</span></div>${dsrMeter(Math.min(dsr, 90), z, [{ at: z[0].to, text: z[0].to + '%' }, { at: z[1].to, text: z[1].to + '%' }])}</div>`;
  const doc = (label, ok, detail) => `<div class="doc ${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : '–'}</i><div><b>${label}</b><span>${esc(detail)}</span></div></div>`;
  const flags = ap.flags.length ? ap.flags.map(f => `<li>${esc(f)}</li>`).join('') : '<li class="none">No red flags found in the documents supplied</li>';
  return `<section class="sheet" data-page="2">${head(ctx)}
    <div class="rt"><h1>Financial analysis</h1><p>How the income, commitments and cash position were read</p></div>
    <div class="two">
      <div><h2>Recognised monthly income</h2><table class="tb">${incomeRows.join('')}${row('<b>Recognised income</b>', '<b>' + rm(ap.income) + '</b>', 'tot')}</table></div>
      <div><h2>Monthly commitments</h2><table class="tb">
        ${row('Credit report or bank reference', p.credit.verified || com.bureau ? rm(com.bureau) : 'not supplied')}
        ${row('Payslip loan deductions', rm(com.payslip))}
        ${row('Recurring debits in bank statements', rm(com.bank))}
        ${row('Counted (highest of report and payslip + bank)', rm(ap.existing), 'tot')}
        ${row('New instalment', rm(ap.standardInstalment))}
        ${row('<b>Total commitments after the loan</b>', '<b>' + rm(ap.existing + ap.standardInstalment) + '</b>', 'tot')}</table></div>
    </div>
    <h2>Debt service ratio (DSR) against lender limits</h2>
    <div class="meters">${mk(ap.bank.dsr, zn(cfg.consComfortDsr, cfg.consMaxDsr), 'Conservative banks', `Maybank, Public Bank, CIMB · high commitment above ${cfg.consHighDsr}%`)}${mk(ap.bank.dsr, zn(cfg.bankComfortDsr, cfg.bankMaxDsr), 'Flexible banks', `RHB, AmBank, Hong Leong · high commitment above ${cfg.bankHighDsr}%`)}${mk(ap.toyota.dsr, zn(cfg.tcDsr, cfg.tcMaxDsr), ap.ezInstalment ? 'Toyota Capital (EZ Beli)' : 'Toyota Capital', `High commitment above ${cfg.tcHighDsr}% · up to ${cfg.tcCaseDsr}% case by case`)}</div>
    <p class="note">Green is healthy, yellow needs a strong profile, red is usually declined. A bigger deposit makes the loan smaller, lowers the instalment and DSR, and gives a stronger case for a better rate.</p>
    <h2>Cash position</h2>
    <div class="stats four">
      <div class="st"><label>Average balance</label><b>${p.bank.present ? rm(p.bank.avgBalance) : 'n/a'}</b></div>
      <div class="st"><label>Lowest balance</label><b>${p.bank.present ? rm(p.bank.minBalance) : 'n/a'}</b></div>
      <div class="st"><label>Average money in</label><b>${p.bank.present ? rm(p.bank.avgCredits) : 'n/a'}</b></div>
      <div class="st"><label>Salary matches payslip</label><b>${p.bank.salaryMatches === true ? 'Yes' : p.bank.salaryMatches === false ? 'No' : 'Not checked'}</b></div>
    </div>
    <h2>Documents checked</h2>
    <div class="docs">
      ${doc('Payslips', p.docs.payslips > 0 || se, se ? 'Not required for self-employed' : p.docs.payslips + ' month(s) read')}
      ${doc('Bank statements', p.docs.statementMonths > 0, p.docs.statementMonths ? p.docs.statementMonths + ' month(s) read' : 'Not supplied')}
      ${doc('Credit report',p.credit.verified, p.credit.verified ? p.credit.facilities + ' facilit' + (p.credit.facilities === 1 ? 'y' : 'ies') + ' listed' : 'Not supplied')}
      ${doc('Bank reference', p.docs.bankRef, p.docs.bankRef ? (p.credit.bankRefOk === false ? 'Conduct not satisfactory' : 'Conduct satisfactory') : 'Not supplied')}
    </div>
    <h2>Red flags</h2><ul class="crosses flags">${flags}</ul>
    ${foot(2)}</section>`;
}

function page3(ctx) {
  const { result: R, cfg } = ctx, ap = R.approval, sc = R.score, p = normalizeProfile(ctx.profile);
  const k = ap.knock.length > 0;
  const chip = (label, a, b) => (a === b ? '' : `<span class="chip ${b > a ? 'up' : 'down'}">${label} ${a}% → ${b}%</span>`);
  const acts = R.actions.slice(0, 5).map((a, n) => `<li><i>${n + 1}</i><div><b>${esc(a.title)}</b><span>${esc(a.detail)}</span>${a.after ? `<div class="chips">${chip('Banks', a.before.bank, a.after.bank)}${chip('Toyota Capital', a.before.toyota, a.after.toyota)}</div>` : ''}</div></li>`).join('');
  const bring = bringList(p).map(t => `<li>${esc(t)}</li>`).join('');
  const budget = R.budget > 0 && ap.price > R.budget ? `<p class="note">With the same deposit percentage and tenure, the price that reaches ${cfg.targetProb}% is about <b>${rm(R.budget)}</b>.</p>` : '';
  return `<section class="sheet" data-page="3">${head(ctx)}
    <div class="rt"><h1>Scoring and next actions</h1><p>Where this customer stands and what to do to get the loan approved</p></div>
    <div class="scoreblock">
      <div class="gcol">${gauge(sc.score, sc.band)}${bandScale(sc.score)}</div>
      <div class="pillars"><h2>What makes up the score</h2>${PILLARS.map(pl => `<div class="pl"><div class="pn"><span>${esc(pl.label)}</span><b>${sc.pillars[pl.id]}</b></div>${pillarBar(sc.pillars[pl.id])}</div>`).join('')}
        <p class="note">${sc.capped ? 'The score is capped because of an adverse record.' : 'Weights: conduct 35%, debt 25%, cash flow 20%, job 15%, history 5%.'}</p></div>
    </div>
    <div class="apprrow">
      <div><label>Local banks</label><b style="color:${probColor(ap.bank.prob)}">${ap.bank.prob}%</b>${probBar(ap.bank.prob, ap.bank.tier)}<span>${esc(tierWord(ap.bank.prob, k))}</span></div>
      <div><label>Toyota Capital</label><b style="color:${probColor(ap.toyota.prob)}">${ap.toyota.prob}%</b>${probBar(ap.toyota.prob, ap.toyota.tier)}<span>${esc(tierWord(ap.toyota.prob, k))}</span></div>
    </div>
    <h2>Next actions to get approved</h2>
    <ol class="actions">${acts || '<li><div><b>No action needed</b><span>Submit with complete documents.</span></div></li>'}</ol>
    ${budget}
    <h2>Bring these documents</h2><ul class="bring">${bring}</ul>
    <p class="disc">This screening is an estimate made on the device from the documents supplied by the customer. The credit score is an estimate and is not a bank score. Final approval, rate and margin are decided by the bank or Toyota Capital. Documents were read on the device and were not uploaded.</p>
    ${foot(3)}</section>`;
}

export function buildReport(ctx) { return page1(ctx) + page2(ctx) + page3(ctx); }

/* ---------- export ---------- */
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
}
export async function makePdf(ctx, onProgress) {
  if (!window.html2canvas) await loadScript(new URL('../vendor/html2canvas.min.js', import.meta.url).href);
  const box = document.createElement('div');
  box.className = 'export-root'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = buildReport(ctx);
  document.body.appendChild(box);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const sheets = [...box.querySelectorAll('.sheet')], pages = [];
    for (let n = 0; n < sheets.length; n++) {
      onProgress && onProgress(n / sheets.length);
      const c = await window.html2canvas(sheets[n], { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, width: 794, height: 1123, windowWidth: 794 });
      pages.push({ jpeg: dataUrlToBytes(c.toDataURL('image/jpeg', 0.92)), w: c.width, h: c.height });
    }
    onProgress && onProgress(1);
    return new Blob([jpegsToPdf(pages, { title: 'Loan Screening - ' + (ctx.customer.name || 'Customer') })], { type: 'application/pdf' });
  } finally { box.remove(); }
}
export function reportName(ctx) {
  const n = (ctx.customer.name || 'Customer').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'Customer';
  const d = new Date(ctx.ts), z = v => String(v).padStart(2, '0');
  return `Loan-Screening_${n}_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.pdf`;
}
