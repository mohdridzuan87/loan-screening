/* History and Settings sheets. */
import { S, env, hooks, adopt, refreshCfg, loadData } from './state.js';
import * as Store from './store.js';
import { DEFAULT_CFG } from './scoring.js';
import { esc, rm, fmtDate, toast, parseMoney } from './util.js';

function open(title, html, label = 'Done') {
  const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.setAttribute('role', 'dialog'); scrim.setAttribute('aria-label', title);
  scrim.innerHTML = `<div class="sheetm"><header><h2>${esc(title)}</h2><button class="btn ghost sm" data-close>${label}</button></header><div class="body">${html}</div></div>`;
  document.body.appendChild(scrim);
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('ls:sync', scrim._sync || (() => {})); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  scrim.addEventListener('click', e => { if (e.target === scrim || e.target.closest('[data-close]')) close(); });
  return { scrim, close, body: scrim.querySelector('.body') };
}

/* ---------------- history ---------------- */
const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>';
export function openHistory() {
  const sh = open('History', '');
  const draw = () => {
    const rows = Store.loadHistory().filter(r => r && r.snap && r.customer && r.model);
    sh.body.innerHTML = rows.length ? rows.map(r => `<div class="hist" data-id="${esc(r.id)}" role="button" tabindex="0"><div class="hs" style="background:${esc(r.snap.color || '#0071e3')}">${esc(r.snap.score)}</div>
      <div class="hm"><b>${esc(r.customer.name || 'Customer')}</b><span>${esc(r.model.name || 'Custom price')} · ${rm(+r.snap.price || 0)}</span><span>${esc(fmtDate(r.updatedAt))}</span></div>
      <div class="hp"><b>Banks ${esc(r.snap.bank)}%</b>Toyota ${esc(r.snap.toyota)}%</div><button class="ib" data-del="${esc(r.id)}" aria-label="Delete ${esc(r.customer.name || 'screening')}">${TRASH}</button></div>`).join('')
      : '<p class="empty">No screenings yet. A screening is saved here when you reach the result.<br>History syncs through Google Drive when you are signed in.</p>';
  };
  draw();
  sh.body.addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); if (confirm('Delete this screening from History?')) { Store.deleteRecord(del.dataset.del); draw(); } return; }
    const row = e.target.closest('.hist'); if (!row) return;
    const r = Store.loadHistory().find(x => x.id === row.dataset.id); if (!r) return;
    adopt({ step: 4, reached: 4, ts: r.createdAt, customer: r.customer, model: r.model, rebateOn: !!r.rebateOn, depAuto: false, loan: r.loan, profile: r.profile, evidence: {}, notes: [], analysed: true, recordId: r.id, baseLoan: r.baseLoan || null });
    sh.close(); hooks.go(4, true);
  });
  sh.body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('hist')) { e.preventDefault(); e.target.click(); } });
}

/* ---------------- settings ---------------- */
const RULES = [
  ['rate', 'Flat rate % per year', '%', 'Used for the instalment in every screening unless changed on the loan screen.'],
  ['bankComfortDsr', 'Banks: comfortable DSR', '%', 'At or below this, with clean conduct, banks are rated High.'],
  ['bankMaxDsr', 'Banks: highest DSR', '%', 'Above this, banks are rated low.'],
  ['tcDsr', 'Toyota Capital: standard DSR', '%', ''],
  ['tcMaxDsr', 'Toyota Capital: highest DSR', '%', 'Allowed with a healthy bank balance or a guarantor.'],
  ['ezReduction', 'EZ Beli instalment cut', '%', 'Initial instalment compared with the 9-year instalment.'],
  ['marginMax', 'Usual bank margin of financing', '%', 'Loan above this share of the price lowers the bank result.'],
  ['varRecognition', 'Overtime, commission, bonus counted', '%', ''],
  ['seRecognition', 'Self-employed: share of money in counted', '%', ''],
  ['targetProb', 'Target for "approved with confidence"', '%', 'The recommendations aim for this.']
];
export function openSettings() {
  const s = env.settings, p = Store.loadProfile();
  const html = `<div class="card"><h2>Sales advisor</h2><p class="sub">Printed on the report. Shared with the Loan Calculator on this device.</p>
      <label class="fld"><span>Name</span><input class="in" data-sa="name" value="${esc(p.name)}" autocomplete="name"></label>
      <div class="row stack"><label class="fld"><span>Phone</span><input class="in" data-sa="phone" value="${esc(p.phone)}" inputmode="tel" autocomplete="tel"></label>
      <label class="fld"><span>Branch</span><input class="in" data-sa="branch" value="${esc(p.branch)}"></label></div></div>
    <div class="card"><h2>Google Drive</h2><p class="sub">Your screening history and these settings sync across your devices. Documents are never uploaded. The sign-in is shared with SA Hub.</p>
      <div class="drv" id="drvLine"><i></i><span id="drvTxt"></span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="drvIn">Sign in with Google</button><button class="btn sm sec" id="drvSync">Sync now</button><button class="btn sm sec" id="drvOut">Disconnect</button></div>
      <label class="sw" style="margin-top:10px"><div><b>Save report PDFs to Drive</b><small>Each PDF you download is also saved in SA Hub Data / Loan Screening Reports.</small></div><span class="tg"><input type="checkbox" data-set="driveReports" ${s.driveReports ? 'checked' : ''}><i></i></span></label></div>
    <div class="card"><h2>Lender rules</h2><p class="sub">The thresholds behind the approval chance. Change them when a bank or Toyota Capital changes its rules.</p>
      <details class="more"><summary>Show the rules</summary><div class="row stack">${RULES.map(([k, l, u, h]) => `<label class="fld"><span>${l}</span><div class="suffix" data-s="${u}"><input class="in" inputmode="decimal" data-set="${k}" value="${s[k]}"></div>${h ? `<div class="hint">${h}</div>` : ''}</label>`).join('')}</div>
      <button class="btn sec sm" id="rulesReset">Reset to defaults</button></details></div>
    <div class="card"><h2>Price data</h2><p class="sub" id="dataInfo"></p><button class="btn sec sm" id="dataRefresh">Check for newer prices</button></div>
    <div class="card"><h2>Privacy</h2><p class="sub" style="margin-bottom:0">Documents are read in this browser. They are not uploaded, not stored, and not sent to any AI service. Only the figures you confirm are saved, on this device and in your own Google Drive if you sign in. There is no server and no API key.</p></div>
    <p class="fine">Loan Screening 1.0. Estimates only: not a CTOS, CCRIS or bank score and not a lender decision.</p>`;
  const sh = open('Settings', html);
  const b = sh.body;
  const line = () => {
    const i = Store.syncInfo(), on = window.Drive && Drive.connected();
    document.getElementById('drvLine').className = 'drv ' + (i.state === 'busy' ? 'busy' : i.state === 'err' ? 'err' : on ? 'ok' : '');
    document.getElementById('drvTxt').textContent = i.state === 'busy' ? (i.message || 'Syncing…') : i.message || (on ? `Connected${i.email ? ' as ' + i.email : ''}${i.last ? '. Last sync ' + new Date(i.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}.` : 'Not connected.');
    document.getElementById('drvIn').hidden = !!on; document.getElementById('drvSync').hidden = !on; document.getElementById('drvOut').hidden = !on || window.self !== window.top;
  };
  line(); sh.scrim._sync = line; window.addEventListener('ls:sync', line);
  const info = () => { document.getElementById('dataInfo').textContent = `Toyota prices updated ${env.prices.updatedAt || 'n/a'}. Rebates: ${env.rebates.month || 'n/a'}.${env.meta.refreshedAt ? ' Checked by the 3-day refresh on ' + env.meta.refreshedAt.slice(0, 10) + '.' : ''}`; };
  info();
  b.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.sa) { const cur = Store.loadProfile(); cur[t.dataset.sa] = t.value; Store.saveProfile(cur); }
    else if (t.dataset.set && t.type !== 'checkbox') { const v = parseMoney(t.value); if (v >= 0 && v <= 1000) { env.settings[t.dataset.set] = v; Store.saveSettings(env.settings); refreshCfg(); } }
  });
  b.addEventListener('change', e => { const t = e.target; if (t.dataset.set && t.type === 'checkbox') { env.settings[t.dataset.set] = t.checked; Store.saveSettings(env.settings); } });
  b.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'drvIn') Store.signIn();
    else if (t.id === 'drvSync') Store.syncNow(true);
    else if (t.id === 'drvOut') { if (confirm('Disconnect Google Drive on this device? Your history stays on this device and in Drive.')) Store.signOut(); }
    else if (t.id === 'rulesReset') { if (confirm('Reset all lender rules to the defaults?')) { Object.assign(env.settings, DEFAULT_CFG); Store.saveSettings(env.settings); refreshCfg(); sh.body.querySelectorAll('[data-set]').forEach(i => { if (i.type !== 'checkbox') i.value = env.settings[i.dataset.set]; }); toast('Rules reset'); } }
    else if (t.id === 'dataRefresh') { t.disabled = true; await loadData(); info(); t.disabled = false; toast('Price data checked'); }
  });
  const origClose = sh.close;
  sh.scrim.addEventListener('click', e => { if (e.target === sh.scrim || e.target.closest('[data-close]')) { refreshCfg(); hooks.rerender(true); } });
  return sh;
}
