/* Screens 1 to 3: loan setup, documents, review. Rendering is by template strings; events are delegated from #view. */
import { S, env, hooks, rebateFor, syncLoan, quickLoan, saveDraftSoon, loanRate, savedList } from './state.js';
import { esc, rm, nf, parseMoney, getPath, setPath, toast, fmtDate } from './util.js';
import * as Store from './store.js';
import { readFile, closeOcr } from './extract.js';
import { analyse, TYPES } from './parse.js';
import { additionalIncome } from './scoring.js';
import { EMP } from './report.js';
import { ringHtml, mountRings, setRing } from './ring.js';

const nf2 = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 2 });
const show = v => (v == null || v === '' ? '' : nf2.format(v));
const tag = ev => (!ev ? '' : ev === 'auto' ? '<b class="tag auto">Read</b>' : ev === 'check' ? '<b class="tag check">Check</b>' : '<b class="tag miss">Enter</b>');
const money = (path, label, o = {}) => `<label class="fld"><span>${label}${tag(o.ev)}</span><div class="money"><input class="in" inputmode="decimal" autocomplete="off" data-f="${path}" data-t="money" value="${show(getPath(S, path))}" ${o.ph ? `placeholder="${o.ph}"` : ''}></div>${o.hint ? `<div class="hint">${o.hint}</div>` : ''}</label>`;
const intf = (path, label, o = {}) => `<label class="fld"><span>${label}${tag(o.ev)}</span><div class="suffix" ${o.unit ? `data-s="${o.unit}"` : ''}><input class="in" inputmode="numeric" autocomplete="off" data-f="${path}" data-t="int" value="${show(getPath(S, path))}"></div>${o.hint ? `<div class="hint">${o.hint}</div>` : ''}</label>`;
const tgl = (path, label, small = '', ev = '') => `<label class="sw"><div><b>${label}${tag(ev)}</b>${small ? `<small>${small}</small>` : ''}</div><span class="tg"><input type="checkbox" data-f="${path}" data-t="bool" ${getPath(S, path) ? 'checked' : ''}><i></i></span></label>`;
const tri = (path, label, a = 'Yes', b = 'No', ev = '') => { const v = getPath(S, path); return `<div class="fld"><span class="lbl">${label}${tag(ev)}</span><div class="tri" data-tri="${path}"><button type="button" data-v="true" class="${v === true ? 'on' : ''}">${a}</button><button type="button" data-v="false" class="${v === false ? 'on' : ''}">${b}</button><button type="button" data-v="null" class="${v == null ? 'on' : ''}">Not sure</button></div></div>`; };

/* ================= saved screenings (home screen and the saved list sheet) ================= */
const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
export const histRow = (r, withDelete) => `<div class="hist" data-id="${esc(r.id)}" role="button" tabindex="0"><div class="hs" style="background:${esc(r.snap.color || '#0071e3')}">${esc(r.snap.score)}</div>
  <div class="hm"><b>${esc(r.customer.name || 'Customer')}</b><span>${esc(r.model.name || 'Custom price')} · ${rm(+r.snap.price || 0)}</span><span>${esc(fmtDate(r.updatedAt))}</span></div>
  <div class="hp"><b>Banks ${esc(r.snap.bank)}%</b>Toyota ${esc(r.snap.toyota)}%</div>${withDelete ? `<button class="ib" data-del="${esc(r.id)}" aria-label="Delete ${esc(r.customer.name || 'screening')}">${TRASH}</button>` : ''}</div>`;
export { PLUS };

/* ================= 0. home: previous customers and the New button ================= */
const STEP_NAMES = ['Loan', 'Documents', 'Review', 'Result'];
/* the rows of the list; q filters by customer name, model or date */
export function homeListHtml(q = '') {
  const all = savedList(), t = q.trim().toLowerCase();
  const rows = t ? all.filter(r => `${r.customer.name} ${r.model.name} ${fmtDate(r.updatedAt)}`.toLowerCase().includes(t)) : all;
  if (rows.length) return rows.map(r => histRow(r, true)).join('');
  return all.length ? '<p class="empty">Nothing matches that search.</p>'
    : '<p class="empty">No saved customers yet.<br>A screening is saved here when it reaches the result, so you can open it again later. The list syncs through Google Drive when you are signed in.</p>';
}
/* Google Drive line on Home: the customers list syncs through Drive, so say whether it is connected, and give the button for it */
export function homeDriveHtml() {
  const i = Store.syncInfo(), on = !!(window.Drive && window.Drive.connected()), busy = i.state === 'busy';
  const hhmm = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const head = busy ? 'Syncing…' : i.state === 'err' ? 'Drive sync problem' : on ? (i.last ? 'Google Drive synced' : 'Google Drive connected') : 'Google Drive not connected';
  const sub = busy ? (i.message || 'Your customers list is being updated.')
    : i.message || (on ? `${i.email ? i.email + '. ' : ''}${i.last ? 'Last sync ' + hhmm(i.last) + '.' : 'Not synced yet.'}`
      : 'Sign in to keep the customers list on all your devices.');
  const state = busy ? 'busy' : i.state === 'err' ? 'fail' : on ? 'done' : 'idle';
  return `${ringHtml({ key: 'homedrv', state, p: -1, size: 'sm' })}<div class="t"><b>${head}</b><span>${esc(sub)}</span></div>`
    + `<button type="button" class="btn sm ${on ? 'sec' : ''}" data-act="${on ? 'drvsync' : 'drvin'}" ${busy ? 'disabled' : ''}>${on ? 'Sync now' : 'Sign in with Google'}</button>`;
}
export const refreshHomeDrive = () => { const el = document.getElementById('homeDrv'); if (el) { el.innerHTML = homeDriveHtml(); mountRings(el); } };
export function viewHome() {
  const all = savedList();
  const going = (S.model.price > 0 || S.analysed) && !S.recordId;   // started, but not at the result yet, so not in the list
  const resume = going ? `<div class="card resume"><div class="rm1"><div class="eyebrow">In progress</div><b>${esc(S.customer.name || 'New customer')}</b><span>${esc(S.model.name || 'Custom price')} · ${STEP_NAMES[(S.step || 1) - 1]}</span></div><button type="button" class="btn sm" data-act="resume">Continue</button></div>` : '';
  return `<div class="hero"><h1>Customers</h1><p>Open a customer you screened before, or start a new screening.</p></div>
  <div class="card homedrv" id="homeDrv">${homeDriveHtml()}</div>
  ${resume}
  <div class="eyebrow listhead">Previous customers${all.length ? ` · ${all.length}` : ''}</div>
  ${all.length > 4 ? '<div class="srchw"><input class="in srch" id="homeQ" type="search" placeholder="Search name or model" autocomplete="off" aria-label="Search previous customers"></div>' : ''}
  <div id="homeList">${homeListHtml()}</div>`;
}

/* ================= 1. loan setup ================= */
const DOC ='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h7.5L19 8v12.5H7z"/><path d="M14.5 3.5V8H19M9.5 12.5h6M9.5 16h6"/></svg>';
export function view1() {
  const emp = Object.entries(EMP).map(([k, v]) => `<label><input type="radio" name="emp" value="${k}" data-f="customer.employment" ${S.customer.employment === k ? 'checked' : ''}><span>${k === 'salaried' ? 'Salaried' : k === 'fresh_grad' ? 'Fresh grad' : 'Self-employed'}</span></label>`).join('');
  const yrs = [3, 4, 5, 6, 7, 8, 9].map(y => `<label><input type="radio" name="yrs" value="${y}" data-f="loan.years" data-t="int" ${S.loan.years === y ? 'checked' : ''} ${S.loan.ez && y !== 9 ? 'disabled' : ''}><span>${y}</span></label>`).join('');
  const rb = rebateFor(S.model.name);
  return `<div class="hero"><h1>Will the loan be approved?</h1><p>Set the car and the numbers. Then add the customer's documents. The answer is ready in a minute.</p></div>
  <div class="card"><div class="eyebrow">Customer</div>
    <button type="button" class="btn sec vsob" data-act="vso">${DOC}VSO order</button>
    <div class="hint vsoh">Fills the customer name and the car variant from a VSO order.</div>
    <label class="fld"><span>Name <em>(optional, shown on the report)</em></span><input class="in" data-f="customer.name" autocomplete="off" value="${esc(S.customer.name)}" placeholder="e.g. Ahmad bin Ali" maxlength="60"></label>
    <div class="fld" style="margin-bottom:0"><span class="lbl">Employment</span><div class="seg" role="radiogroup">${emp}</div></div></div>
  <div class="card"><div class="eyebrow">Car</div>
    <div class="fld"><span class="lbl">Model and variant</span><button type="button" class="in pick ${S.model.name ? '' : 'ph'}" data-act="model" aria-haspopup="dialog"><span>${S.model.name ? esc(S.model.name) : 'Choose from the Toyota price list…'}</span></button></div>
    <div id="rebateRow">${rb > 0 ? rebateRowHtml(rb) : ''}</div>
    <label class="fld" style="margin-bottom:0"><span>On-the-road price <em>(change it for a custom price)</em></span><div class="money"><input class="in" inputmode="decimal" autocomplete="off" data-f="model.price" data-t="money" value="${show(S.model.price)}" placeholder="0"></div>
      <div class="hint" id="priceHint">${priceHint()}</div></label></div>
  <div class="card"><div class="eyebrow">Deposit and tenure</div>
    <label class="fld"><span>Deposit</span><div class="money"><input class="in" id="depIn" inputmode="decimal" autocomplete="off" data-f="loan.deposit" data-t="money" value="${show(S.loan.deposit)}" placeholder="0"></div></label>
    <div class="chips" id="depChips" style="margin-bottom:16px">${[0, 5, 10, 15, 20, 30].map(p => `<button type="button" class="chip" data-dp="${p}">${p}%</button>`).join('')}</div>
    <div class="fld" style="margin-bottom:0"><span class="lbl">Tenure (years)</span><div class="seg" id="yrsSeg" role="radiogroup">${yrs}</div></div>
    <details class="more" style="margin-top:16px" ${S.loan.ez || S.loan.rate ? 'open' : ''}><summary>More options</summary>
      <label class="fld"><span>Flat rate % per year <em>(default ${env.cfg.rate}, changeable in Settings)</em></span><div class="suffix" data-s="%"><input class="in" inputmode="decimal" autocomplete="off" data-f="loan.rate" data-t="num" value="${S.loan.rate || ''}" placeholder="${env.cfg.rate}"></div></label>
      ${tgl('loan.ez', 'Toyota Capital EZ Beli', `Lower initial instalment over 9 years (about ${env.cfg.ezReduction}% less). Banks do not offer it.`)}
    </details></div>
  <div class="tile" id="tile">${tileHtml()}</div>`;
}
const rebateRowHtml = rb => `<label class="sw" style="border-top:0;padding-top:0"><div><b>Deduct ${esc(env.rebates.month || 'this month')} rebate</b><small>${rm(rb)} for this variant. Rebates differ by region and stock, so confirm before using it.</small></div><span class="tg"><input type="checkbox" data-f="rebateOn" data-t="bool" ${S.rebateOn ? 'checked' : ''}><i></i></span></label>`;
const priceHint = () => {
  const rb = rebateFor(S.model.name);
  if (S.rebateOn && rb > 0) return `Price used for the loan: <b>${rm(S.loan.price)}</b> after the ${rm(rb)} rebate.`;
  return S.model.name && env.prices.updatedAt ? `Toyota price list, updated ${esc(env.prices.updatedAt)}.` : 'Choose a model, or type the price.';
};
function tileHtml() {
  const q = quickLoan();
  return `<div class="eyebrow">Estimated instalment</div><div class="big">${rm(q.std)}<small> / month</small></div>
    <div class="kv"><div><span>Loan amount</span><b>${rm(q.principal)}</b></div><div><span>Margin</span><b>${q.margin.toFixed(0)}%</b></div><div><span>${q.ez != null ? 'EZ Beli initial' : 'Tenure'}</span><b>${q.ez != null ? rm(q.ez) : q.years + ' years'}</b></div></div>`;
}
export function updateTile() {
  const t = document.getElementById('tile'); if (t) t.innerHTML = tileHtml();
  const h = document.getElementById('priceHint'); if (h) h.innerHTML = priceHint();
  const chips = document.querySelectorAll('#depChips .chip');
  chips.forEach(c => { const pc = +c.dataset.dp; c.classList.toggle('on', S.loan.price > 0 && Math.abs(S.loan.deposit - Math.round((S.loan.price * pc) / 100 / 100) * 100) < 1); });
}
export function after1(path, el) {
  if (path === 'model.price') { syncLoan(); const d = document.getElementById('depIn'); if (d && S.depAuto) d.value = show(S.loan.deposit); }
  else if (path === 'rebateOn') { syncLoan(); const d = document.getElementById('depIn'); if (d && S.depAuto) d.value = show(S.loan.deposit); }
  else if (path === 'loan.deposit') { S.depAuto = false; S.loan.deposit = Math.min(Math.max(0, S.loan.deposit), S.loan.price || S.loan.deposit); }
  else if (path === 'loan.rate') { if (!(S.loan.rate > 0)) S.loan.rate = null; }
  else if (path === 'loan.ez') {
    if (S.loan.ez) S.loan.years = 9;
    document.querySelectorAll('#yrsSeg input').forEach(i => { i.disabled = S.loan.ez && i.value !== '9'; i.checked = +i.value === S.loan.years; });
  }
  updateTile();
}
export function pickModel(name) {
  S.model.name = name; S.model.price = name ? env.prices.byGrade[name] || 0 : S.model.price;
  if (!(rebateFor(name) > 0)) S.rebateOn = false;
  syncLoan();
  hooks.rerender();
}
export function setDeposit(pc) {
  S.depAuto = false; S.loan.deposit = Math.round((S.loan.price * pc) / 100 / 100) * 100;
  const d = document.getElementById('depIn'); if (d) d.value = show(S.loan.deposit);
  updateTile();
}

/* ================= 2. documents ================= */
const iconOf = f => (/pdf$/i.test(f.name) ? 'PDF' : 'IMG');
const size = b => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
export function view2() {
  return `<div class="hero"><h1>Add the documents</h1><p>Payslips, bank statements, CCRIS or CTOS report and bank reference. Choose several files, or one PDF that has them all.</p></div>
  <div class="card"><label class="consent"><input type="checkbox" id="consent" ${S.consent ? 'checked' : ''}><div><p>The customer agrees that their documents are read on this device to screen the loan (PDPA).</p><small>Nothing is uploaded. Files are read in this browser and are forgotten when you close or start a new screening.</small></div></label></div>
  <div class="drop ${S.consent ? '' : 'off'}" id="drop">
    <div class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5m0 0-4 4m4-4 4 4"/><path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg></div>
    <h3>Drop files here</h3><p>PDF, JPG or PNG. Text PDFs are read instantly. Scans and photos are read with on-device OCR, which takes a little longer.</p>
    <div class="acts"><button class="btn" data-act="pick">Choose files</button><button class="btn sec" data-act="cam">Take a photo</button></div>
    <div class="refrow"><button class="btn sec" data-act="pickref">${DOC}Add bank reference PDF</button><small>The existing monthly commitments and any additional income are read from it.</small></div></div>
  <div class="files" id="files">${filesHtml()}</div>
  <div id="prog" class="progbox" hidden>${ringHtml({ key: 'all', state: 'idle', p: 0, size: 'lg' })}<div class="hint" id="progTxt" role="status"></div></div>
  <div class="linkrow"><button data-act="sample">Try the sample documents</button><button data-act="manual">Skip and enter figures by hand</button></div>
  <p class="fine" style="margin-top:10px">Tip: use the most recent 3 months of payslips and 3 to 6 months of statements from the account that receives the salary. Include the CCRIS or CTOS report if you have it, because banks see it anyway.</p>`;
}
const ringOf = f => (f.status === 'reading' ? 'busy' : f.status === 'done' ? 'done' : f.status === 'error' ? 'fail' : 'idle');
export function filesHtml() {
  if (!S.files.length) return '';
  return S.files.map(f => `<div class="file fade-in"><div class="fi">${iconOf(f)}</div><div class="fm"><b>${esc(f.name)}${f.kind === 'bankref' ? ' <em class="kind">Bank reference</em>' : ''}</b><span class="${f.status === 'done' ? 'ok' : f.status === 'error' ? 'er' : ''}">${f.status === 'queued' ? size(f.size) : f.status === 'reading' ? 'Reading…' : f.status === 'error' ? esc(f.msg || 'Could not read') : `${f.pages} page${f.pages === 1 ? '' : 's'} read${f.ocr ? ' with OCR' : ''}`}</span></div>${ringHtml({ key: 'f' + f.id, state: ringOf(f), p: f.prog || 0 })}<button class="rm" data-rm="${f.id}" aria-label="Remove ${esc(f.name)}">×</button></div>`).join('');
}
export const renderFiles = () => { const el = document.getElementById('files'); if (el) { el.innerHTML = filesHtml(); mountRings(el); } hooks.updateBar && hooks.updateBar(); };
export function addFiles(list, kind) {
  const ok = [];
  for (const f of list) {
    const isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name), isImg = /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name);
    if (!isPdf && !isImg) { toast(`${f.name}: use PDF, JPG or PNG`); continue; }
    if (f.size > 30 * 1048576) { toast(`${f.name} is larger than 30 MB`); continue; }
    if (S.files.length + ok.length >= 14) { toast('Up to 14 files at a time'); break; }
    ok.push({ id: Math.random().toString(36).slice(2), file: f, name: f.name, size: f.size, status: 'queued', pages: 0, kind: kind || '' });
  }
  if (ok.length) { S.files.push(...ok); S.analysed = false; renderFiles(); }
}
export const removeFile = id => { S.files = S.files.filter(f => f.id !== id); S.analysed = false; renderFiles(); };
/* the big ring under the files: state is busy while reading, then done or fail */
const setProg = (fr, txt, state = 'busy') => {
  const p = document.getElementById('prog'), t = document.getElementById('progTxt');
  if (p) p.hidden = false; setRing('all', state, fr); if (t && txt != null) t.textContent = txt;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function loadSample() {
  try {
    const r = await fetch('samples/combined-sample.pdf'); if (!r.ok) throw new Error('missing');
    const f = new File([await r.blob()], 'sample-combined.pdf', { type: 'application/pdf' });
    S.files = []; S.consent = true; const c = document.getElementById('consent'); if (c) c.checked = true;
    const d = document.getElementById('drop'); if (d) d.classList.remove('off');
    addFiles([f]); toast('Sample documents added. They are made up, not a real customer.');
  } catch (e) { toast('The sample documents could not be loaded.'); }
}
export async function readAll() {
  if (S.busy || !S.files.length) return false;
  S.busy = true; S.pages = []; hooks.updateBar && hooks.updateBar();
  const total = S.files.length;
  setProg(0, 'Starting…');
  let usedOcr = false;
  for (let i = 0; i < total; i++) {
    const f = S.files[i]; f.status = 'reading'; f.prog = 0; renderFiles();
    const t0 = performance.now();
    try {
      const pages = await readFile(f.file, { status: m => setProg(i / total, m), progress: fr => { f.prog = fr; setRing('f' + f.id, 'busy', fr); setProg((i + fr) / total); } });
      if (f.kind) pages.forEach(p => { p.kind = f.kind; });   // a file added with "Add bank reference" is that document type
      f.pages = pages.length; f.ocr = pages.some(p => p.via === 'ocr'); usedOcr ||= f.ocr; f.status = 'done'; f.prog = 1; S.pages.push(...pages);
      setRing('f' + f.id, 'busy', 1);
    } catch (e) { f.status = 'error'; f.msg = e && e.message ? e.message : 'Could not read this file'; }
    await sleep(Math.max(0, 650 - (performance.now() - t0)));   // long enough to see the ring settle, as a tick or a dash
    renderFiles();
  }
  if (usedOcr) await closeOcr();
  S.busy = false;
  const failed = S.files.filter(f => f.status === 'error').length;
  const readable = S.pages.some(p => p.text.trim().length > 10);
  if (!readable) {
    setProg(S.files.filter(f => f.status === 'done').length / total, failed ? 'None of the files could be read.' : 'No readable text was found in these files.', 'fail');
    toast('No readable text was found. Try a clearer photo or a text PDF, or enter the figures by hand.'); hooks.updateBar && hooks.updateBar(); return false;
  }
  if (failed) { setProg(1 - failed / total, `${total - failed} of ${total} files read. ${failed} could not be read.`, 'fail'); toast(`${failed} file${failed > 1 ? 's' : ''} could not be read. The rest were used.`); await sleep(1400); }
  else { setProg(1, 'All files read.', 'done'); await sleep(550); }
  runAnalysis();
  return true;
}
export function runAnalysis() {
  const forced = {}; S.pages.forEach((p, i) => { if (p.kind) forced[i] = p.kind; });
  const r = analyse(S.pages, { employment: S.customer.employment, types: { ...forced, ...S.types } });
  r.pages.forEach((p, i) => { if (S.pages[i]) S.pages[i].type = p.type; }); // shown in "Pages found"
  S.profile = r.profile; S.evidence = r.evidence; S.notes = r.notes; S.analysed = true; S.edited = false;
  if (S.customer.employment === 'fresh_grad') S.profile.confirmed = S.profile.confirmed === true && S.profile.tenureMonths >= 3;
  saveDraftSoon();
}

/* ================= 3. review ================= */
export function view3() {
  const P = S.profile, ev = S.evidence, se = S.customer.employment === 'self_employed';
  const noIncome = se ? !(P.se.avgInflows > 0 || P.se.declaredNet > 0) : !(P.income.basic > 0 || P.income.net > 0);
  const notes = S.notes.length ? S.notes.map(n => `<div class="note"><span>•</span><span>${esc(n)}</span></div>`).join('') : '';
  const pages = S.pages.length ? `<div class="card"><h2>Pages found</h2><p class="sub">Each page is matched to a document type. Change it if a page was matched wrongly.</p>${S.pages.map((p, i) => {
    const t = (S.types[i]) || p.type;
    return `<div class="pg"><span>${esc(p.file)} · p.${p.pageNo}${p.via === 'ocr' ? ' (OCR)' : ''}</span><select data-pt="${i}" aria-label="Type of page ${i + 1}">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${t === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  }).join('')}</div>` : '';
  const incomeCard = se
    ? `<div class="card"><h2>Business income</h2><p class="sub">Banks usually count a share of the money coming in, or the net profit shown in the tax return.</p><div class="rv">${money('profile.se.avgInflows', 'Average money in per month', { ev: ev.se, hint: `Counted at ${env.cfg.seRecognition}%` })}${money('profile.se.declaredNet', 'Net income per month, if proven', { hint: 'Optional: from Form B or BE' })}</div></div>`
    : `<div class="card"><h2>Salary</h2><p class="sub">Monthly figures from the payslips. Variable pay is the average of the months supplied.</p><div class="rv">
        ${money('profile.income.basic', 'Basic salary', { ev: ev.basic })}${money('profile.income.fixed', 'Fixed allowances')}
        ${money('profile.income.variable', 'Overtime, commission, bonus', { hint: `${env.cfg.varRecognition}% is counted` })}${money('profile.income.statutory', 'EPF, SOCSO, EIS and tax', { ev: ev.statutory })}
        ${money('profile.income.loanDeductions', 'Loan deductions on payslip', { hint: 'Angkasa, co-op, PTPTN' })}${money('profile.income.net', 'Net pay', { ev: ev.net })}
      </div>${intf('profile.docs.payslips', 'Months of payslips supplied')}</div>`;
  const extra = `<div class="card"><h2>Additional income</h2><p class="sub">Rental, commission, part-time or other income. It is counted only when it is valid: the customer can show proof, or the same credit is seen in the bank statement.</p>
    <div class="rv">${money('profile.income.additional', 'Additional income per month', { ev: ev.additional, hint: `${env.cfg.addRecognition}% is counted when valid. Leave 0 if none.` })}</div>
    ${tgl('profile.income.additionalProof', 'Customer can show proof', 'Tax return, tenancy agreement, commission statement or EA form.')}
    <div class="addst" id="addSt" role="status">${addStatus()}</div></div>`;
  const job = `<div class="card"><h2>${se ? 'Business' : 'Job'}</h2><div class="rv">${intf('profile.tenureMonths', se ? 'Months in business' : 'Months in current job', { ev: ev.tenure, unit: 'months' })}</div>${se ? '' : tgl('profile.confirmed', 'Confirmed staff', 'Switch off for probation, contract or part-time.', ev.confirmed)}</div>`;
  const bank = `<div class="card"><h2>Bank account</h2>${tgl('profile.bank.present', 'Bank statement supplied')}
    <div ${P.bank.present ? '' : 'hidden'} id="bankFields"><div class="rv" style="margin-top:12px">${money('profile.bank.avgBalance', 'Average month-end balance')}${money('profile.bank.minBalance', 'Lowest balance')}${money('profile.bank.avgCredits', 'Average money in per month')}${money('profile.bank.unlistedDebits', 'Loan, card and BNPL debits', { hint: 'Monthly repayments seen in the statement' })}</div>
      ${intf('profile.docs.statementMonths', 'Months of statements', { unit: 'months' })}
      ${se ? '' : tri('profile.bank.salaryMatches', 'Salary credited matches the payslip')}
      ${tgl('profile.bank.returned', 'Returned (bounced) cheques')}${tgl('profile.bank.gambling', 'Gambling or unlicensed lender transactions')}${tgl('profile.bank.overdraft', 'Overdraft or near-zero balances')}</div></div>`;
  const credit = `<div class="card"><h2>Credit report and reference</h2>${tgl('profile.credit.verified', 'CCRIS or CTOS report supplied', 'Without it, the result is capped and marked less certain.', ev.credit)}
    <div class="rv" style="margin-top:12px">${money('profile.credit.commitments', 'Monthly commitments', { ev: ev.commitments, hint: 'From the report or the bank reference, or what the customer declares' })}
      <label class="fld"><span>Worst arrears, last 12 months${tag(ev.credit)}</span><select class="in" data-f="profile.credit.arrears" data-t="int">${[0, 1, 2, 3].map(n => `<option value="${n}" ${P.credit.arrears === n ? 'selected' : ''}>${n === 0 ? 'None' : n === 3 ? '3 months or more' : n + ' month' + (n > 1 ? 's' : '')}</option>`).join('')}</select></label>
      ${intf('profile.credit.facilities', 'Facilities listed')}${intf('profile.credit.ctos', 'CTOS score, if shown', { hint: '300 to 850. Leave 0 if none' })}</div>
    ${tgl('profile.credit.saa', 'Special Attention Account, AKPK or legal record')}${tgl('profile.credit.hasHistory', 'Has a credit history', 'Switch off for a first-time borrower with no facilities.')}
    ${tri('profile.credit.bankRefOk', 'Bank reference is satisfactory')}
    ${intf('profile.credit.accountAgeMonths', 'Age of the main account', { unit: 'months' })}</div>`;
  return `<div class="hero"><h1>Check the figures</h1><p>${S.analysed ? 'These were read from the documents. Fix anything that looks wrong, because the result uses exactly these numbers.' : 'Enter what you know. Fields left at zero are treated as unknown, so the result is less certain.'}</p></div>
    ${noIncome ? '<div class="note warn"><span>!</span><span>No income was found. Enter the salary or business income below.</span></div>' : ''}${notes}${incomeCard}${extra}${job}${bank}${credit}${pages}`;
}
/* whether the additional income counts, and why */
function addStatus() {
  const a = additionalIncome(S.profile, env.cfg);
  if (!(a.amount > 0)) return '';
  const seen = S.profile.bank.present && a.months > 0 ? `Matching credits are in the bank statement in ${a.hits} of ${a.months} month${a.months === 1 ? '' : 's'}.` : '';
  if (a.valid) return `<div class="note good"><span>✓</span><span><b>Counted: ${rm(a.counted)} a month</b> (${a.pct}% of ${rm(a.amount)}). ${a.traced ? seen : 'The customer can show proof.'}${a.traced && a.proof ? ' Proof is also available.' : ''}</span></div>`;
  return `<div class="note warn"><span>!</span><span><b>Not counted yet.</b> ${seen ? seen + ' It needs the same credit in at least ' + Math.max(1, Math.ceil(a.months * 0.6)) + ' of ' + a.months + ' months, or proof from the customer.' : 'Switch on "Customer can show proof", or add a bank statement that shows this income.'}</span></div>`;
}
export function after3(path) {
  S.edited = true;
  const P = S.profile;
  if (path === 'profile.income.additional' || path === 'profile.income.additionalProof' || path === 'profile.bank.present' || path === 'profile.docs.statementMonths') { const e = document.getElementById('addSt'); if (e) e.innerHTML = addStatus(); }
  if (path === 'profile.bank.present') { const f = document.getElementById('bankFields'); if (f) f.hidden = !P.bank.present; if (!P.bank.present) { P.docs.statementMonths = 0; P.bank.months = 0; } }
  if (path === 'profile.docs.statementMonths') P.bank.months = P.docs.statementMonths;
  if (path === 'profile.credit.verified') P.docs.credit = P.credit.verified;
  if (path === 'profile.credit.arrears') P.credit.arrears = Math.max(0, Math.min(3, P.credit.arrears | 0));
  if (path === 'profile.tenureMonths') P.tenureMonths = Math.max(0, P.tenureMonths | 0);
}
export function setTri(path, val) {
  const v = val === 'true' ? true : val === 'false' ? false : null;
  setPath(S, path, v); S.edited = true;
  document.querySelectorAll(`[data-tri="${path}"] button`).forEach(b => b.classList.toggle('on', b.dataset.v === String(v)));
  if (path === 'profile.credit.bankRefOk') S.profile.docs.bankRef = v !== null || S.profile.docs.bankRef;
  saveDraftSoon();
}
export function reclassify(i, type) {
  const go = () => { S.types[i] = type; runAnalysis(); hooks.rerender(); };
  if (S.edited && !confirm('Re-reading replaces the figures you changed by hand. Continue?')) { hooks.rerender(); return; }
  go();
}

/* ================= generic field commit ================= */
export function commit(el) {
  const f = el.dataset.f; if (!f) return false;
  const t = el.dataset.t || 'text';
  let v;
  if (t === 'money' || t === 'num') v = parseMoney(el.value);
  else if (t === 'int') v = Math.round(parseMoney(el.value));
  else if (t === 'bool') v = el.checked;
  else v = el.value;
  if (f === 'loan.years') { if (!el.checked) return true; }
  setPath(S, f, v);
  if (S.step === 1) after1(f, el); else if (S.step === 3) after3(f);
  saveDraftSoon();
  return true;
}
export const tidy = el => { if (el.dataset.t === 'money' || el.dataset.t === 'int') el.value = show(parseMoney(el.value)); };
