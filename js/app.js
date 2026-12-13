/* Loan Screening: boot, navigation between the four steps, global events. */
import { S, ui, env, hooks, loadData, restoreDraft, reset, saveDraftSoon, syncLoan, refreshCfg, openRecord, savedList, saveDraftNow } from './state.js';
import * as Steps from './steps.js';
import * as Res from './result.js';
import * as Sheets from './sheets.js';
import * as Store from './store.js';
import { toast } from './util.js';
import { mountRings } from './ring.js';

const $ = s => document.querySelector(s);
const view = $('#view'), bNext = $('#bNext'), bBack = $('#bBack');
const NAMES = ['Loan', 'Documents', 'Review', 'Result'];

/* ---------- rendering ---------- */
function renderSteps() {
  $('#steps').innerHTML = NAMES.map((t, i) => {
    const n = i + 1, cls = S.step === n ? 'cur' : S.step > n || S.reached > n ? 'done' : '';
    return `<button class="${cls}" data-s="${n}" ${n > S.reached ? 'disabled' : ''} role="tab" aria-selected="${S.step === n}"><i></i>${t}</button>`;
  }).join('');
}
function updateBar() {
  bNext.disabled = false;
  if (ui.home) { bBack.hidden = true; bNext.innerHTML = Steps.PLUS + 'New screening'; return; }
  bBack.hidden = false;
  bBack.textContent = S.step === 4 ? 'Edit figures' : S.step === 1 ? 'Home' : 'Back';
  if (S.step === 1) bNext.textContent = 'Continue';
  else if (S.step === 2) {
    if (S.busy) { bNext.disabled = true; bNext.innerHTML = '<span class="spin"></span> Reading…'; }
    else if (!S.files.length) { bNext.disabled = true; bNext.textContent = 'Add documents to continue'; }
    else if (!S.consent) { bNext.disabled = true; bNext.textContent = 'Tick the customer consent first'; }
    else bNext.textContent = S.analysed ? 'Continue to review' : 'Read documents';
  } else if (S.step === 3) bNext.textContent = 'See the result';
  else bNext.textContent = 'View report';
}
hooks.updateBar = updateBar;

function render(keepScroll) {
  const y = keepScroll ? window.scrollY : 0;
  document.body.classList.toggle('home', ui.home);
  if (ui.home) {   // Home: previous customers, the New button in the bottom bar, no step bar
    $('#steps').innerHTML = ''; view.innerHTML = Steps.viewHome(); updateBar();
    window.scrollTo(0, y); document.title = 'Loan Screening';
    return;
  }
  const fn = [Steps.view1, Steps.view2, Steps.view3, Res.view4][S.step - 1];
  view.innerHTML = fn();
  mountRings(view);
  if (S.step === 1) Steps.updateTile();
  if (S.step === 2) bindDrop();
  if (S.step === 4) Res.afterView4();
  renderSteps(); updateBar();
  window.scrollTo(0, y);
  document.title = S.step === 4 ? 'Result · Loan Screening' : 'Loan Screening';
}
hooks.rerender = keep => render(keep !== false);

/* ---------- navigation ---------- */
const hasIncome = () => (S.customer.employment === 'self_employed' ? S.profile.se.avgInflows > 0 || S.profile.se.declaredNet > 0 : S.profile.income.basic > 0 || S.profile.income.net > 0);
function prepProfile() {
  S.profile.employment = S.customer.employment;
  S.profile.docs.credit = !!S.profile.credit.verified;
  if (S.profile.bank.present && !S.profile.docs.statementMonths) S.profile.docs.statementMonths = S.profile.bank.months || 1;
}
export function go(n, force) {
  if (n === S.step && !force && !ui.home) return;
  if (n > S.step) {
    if (S.step === 1 && !(S.loan.price > 0)) { toast('Choose a model or type the price first.'); return; }
    if (S.step === 1 && S.loan.deposit >= S.loan.price) { toast('The deposit must be less than the price.'); return; }
    if (S.step === 3 && !hasIncome()) { toast('Enter the income first. Without it there is nothing to assess.'); return; }
  }
  if (n >= 3) prepProfile();
  if (n === 4 && S.step !== 4 && !force) S.baseLoan = null;
  ui.home = false;
  S.step = n; S.reached = Math.max(S.reached || 1, n);
  saveDraftSoon(); render(false);
}
hooks.go = go;

async function next() {
  if (ui.home) return startNew();
  if (S.step === 2) {
    if (S.busy || !S.files.length || !S.consent) return;
    if (!S.analysed) { const ok = await Steps.readAll(); if (ok) go(3); else { render(true); } return; }
    go(3); return;
  }
  if (S.step === 4) { Res.openReport(); return; }
  go(S.step + 1);
}
function manual() {
  S.analysed = false; S.pages = []; S.files = [];
  go(3);
}

/* ---------- events ---------- */
bNext.addEventListener('click', next);
bBack.addEventListener('click', () => (S.step === 1 ? goHome() : go(S.step === 4 ? 3 : S.step - 1)));
$('#steps').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) go(+b.dataset.s); });

const refreshHomeList = () => { const l = $('#homeList'), q = $('#homeQ'); if (l) l.innerHTML = Steps.homeListHtml(q ? q.value : ''); };
function redrawHome() {   // draw Home again (the list changed), keeping what was typed in the search box
  const v = ($('#homeQ') || {}).value || ''; render(true);
  const q = $('#homeQ'); if (q && v) { q.value = v; refreshHomeList(); }
}
view.addEventListener('input', e => {
  const t = e.target;
  if (ui.home) { if (t.id === 'homeQ') refreshHomeList(); return; }
  if (S.step === 4 && Res.onInput4(e)) return;
  if (t.dataset.f && t.type !== 'radio' && t.type !== 'checkbox' && t.tagName !== 'SELECT') Steps.commit(t);
});
view.addEventListener('change', e => {
  const t = e.target;
  if (ui.home) return;
  if (S.step === 4 && Res.onInput4(e)) return;
  if (t.id === 'consent') { S.consent = t.checked; const d = $('#drop'); if (d) d.classList.toggle('off', !S.consent); updateBar(); return; }
  if (t.dataset.pt != null) { Steps.reclassify(+t.dataset.pt, t.value); return; }
  if (t.dataset.f) { Steps.commit(t); Steps.tidy(t); }
});
view.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && ui.home && e.target.classList && e.target.classList.contains('hist')) { e.preventDefault(); e.target.click(); }
});
view.addEventListener('click', e => {
  if (ui.home) {   // Home: delete a saved customer, open one, resume the one in progress, start a new one
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); if (confirm('Delete this screening from the saved list?')) { Store.deleteRecord(del.dataset.del); redrawHome(); } return; }
    const row = e.target.closest('.hist');
    if (row) { const r = savedList().find(x => x.id === row.dataset.id); if (r) openRecord(r); return; }
    const a = e.target.closest('[data-act]'); const act = a && a.dataset.act;
    if (act === 'resume') { ui.home = false; render(false); }
    else if (act === 'drvin') Store.signIn();
    else if (act === 'drvsync') Store.syncNow(true);
    else if (act === 'new') startNew();
    return;
  }
  if (S.step === 4 && Res.onClick4(e)) return;
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.dp) return Steps.setDeposit(+b.dataset.dp);
  if (b.dataset.rm) return Steps.removeFile(b.dataset.rm);
  const tri = b.closest('[data-tri]'); if (tri) return Steps.setTri(tri.dataset.tri, b.dataset.v);
  const a = b.dataset.act;
  if (a === 'pick') $('#fileIn').click();
  else if (a === 'cam') $('#camIn').click();
  else if (a === 'sample') Steps.loadSample().then(updateBar);
  else if (a === 'manual') manual();
  else if (a === 'model') Sheets.openModelPicker();
  else if (a === 'vso') Sheets.openVso();
  else if (a === 'pickref') $('#refIn').click();
});
$('#refIn').addEventListener('change', e => { Steps.addFiles([...e.target.files], 'bankref'); e.target.value = ''; });
$('#fileIn').addEventListener('change', e => { Steps.addFiles([...e.target.files]); e.target.value = ''; });
$('#camIn').addEventListener('change', e => { Steps.addFiles([...e.target.files]); e.target.value = ''; });
function bindDrop() {
  const d = $('#drop'); if (!d) return;
  ['dragenter', 'dragover'].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.remove('over'); }));
  d.addEventListener('drop', e => { if (S.consent && e.dataTransfer) Steps.addFiles([...e.dataTransfer.files]); });
}
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

$('#btnSet').addEventListener('click', Sheets.openSettings);
/* Home: previous customers. The screening in progress is kept as it is (it is saved as a draft). */
let updateReady = false;   // a newer version of the app was installed while a screening was open
function goHome() {
  saveDraftNow();   // what was typed so far waits on Home, also after a reload
  if (updateReady) { location.reload(); return; }
  ui.home = true; render(false);
}
$('#btnHist').addEventListener('click', goHome);
const brand = $('.brand'); brand.setAttribute('role', 'button'); brand.tabIndex = 0; brand.style.cursor = 'pointer';
brand.addEventListener('click', goHome);
brand.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); } });
/* New: a blank screening. One that has not reached the result is not saved, so ask first. */
function startNew() {
  const dirty = (S.model.price > 0 || S.analysed) && !S.recordId;
  if (dirty && !confirm('Start a new screening? This one has not reached the result yet, so it will not be kept.')) return;
  reset(); Store.clearDraft(); ui.home = false; render(false);
}
$('#btnNew').addEventListener('click', startNew);
window.addEventListener('ls:sync', e => {
  if (ui.home) Steps.refreshHomeDrive();
  const dot = $('#drvDot'), st = e.detail.state;
  dot.hidden = st === 'off'; dot.className = 'dot ' + (st === 'busy' ? 'busy' : st === 'err' ? 'err' : '');
});
window.addEventListener('ls:data', () => { refreshCfg(); if (ui.home && !(document.activeElement && document.activeElement.id === 'homeQ')) redrawHome(); });
window.addEventListener('resize', () => { if (S.step === 4) { /* charts are fluid */ } });

/* ---------- boot ---------- */
(async function boot() {
  if (window.self !== window.top) document.documentElement.classList.add('embedded');
  else { const h = $('#hubLink'); h.hidden = false; h.href = '../sa-hub/'; }
  await loadData();
  const resumed = restoreDraft();
  if (resumed && S.step === 2) { S.step = 1; }
  ui.home = true;   // the app opens on Home; a screening in progress waits there under "In progress"
  render(false);
  Store.startSync();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const had = !!navigator.serviceWorker.controller;   // true when this is an update, not the first visit
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {   // a newer version took over: use it now on Home, or when the user gets back to Home
      if (!had) return;
      if (ui.home) location.reload(); else updateReady = true;
    });
  }
  window.LS = { S: () => S, env, go, Steps, Res, render }; // handle for browser tests
})();
