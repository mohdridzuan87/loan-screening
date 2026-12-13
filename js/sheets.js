/* History and Settings sheets. */
import { S, env, hooks, refreshCfg, loadData, syncLoan, modelGroups, rebateFor, saveDraftSoon, openRecord, savedList } from './state.js';
import * as Store from './store.js';
import * as Steps from './steps.js';
import { localOrders, driveOrders, mergeOrders, matchGrade, niceName } from './vso.js';
import { DEFAULT_CFG } from './scoring.js';
import { esc, rm, fmtDate, toast, parseMoney } from './util.js';
import { ringHtml, mountRings, setRing } from './ring.js';

function open(title, html, label = 'Done') {
  const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.setAttribute('role', 'dialog'); scrim.setAttribute('aria-label', title);
  scrim.innerHTML = `<div class="sheetm"><header><h2>${esc(title)}</h2><button class="btn ghost sm" data-close>${label}</button></header><div class="body">${html}</div></div>`;
  document.body.appendChild(scrim);
  const closers = [];
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('ls:sync', scrim._sync || (() => {})); closers.splice(0).forEach(f => f()); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  scrim.addEventListener('click', e => { if (e.target === scrim || e.target.closest('[data-close]')) close(); });
  return { scrim, close, body: scrim.querySelector('.body'), onClose: f => closers.push(f) };
}

/* ---------------- history ---------------- */
export function openHistory() {
  const sh = open('Saved screenings', '<div class="srchw" hidden><input class="in srch" type="search" placeholder="Search name or model" autocomplete="off" aria-label="Search saved screenings"></div><div id="hl"></div>');
  const wrap = sh.body.querySelector('.srchw'), q = sh.body.querySelector('.srch'), list = sh.body.querySelector('#hl');
  const draw = () => {
    const all = savedList(), t = q.value.trim().toLowerCase();
    wrap.hidden = all.length <= 5;
    const rows = t ? all.filter(r => `${r.customer.name} ${r.model.name} ${fmtDate(r.updatedAt)}`.toLowerCase().includes(t)) : all;
    list.innerHTML = rows.length ? rows.map(r => Steps.histRow(r, true)).join('')
      : all.length ? '<p class="empty">Nothing matches that search.</p>'
        : '<p class="empty">No saved screenings yet. A screening is saved here when you reach the result.<br>The list syncs through Google Drive when you are signed in.</p>';
  };
  draw();
  q.addEventListener('input', draw);
  const onData = () => draw();
  window.addEventListener('ls:data', onData);
  sh.onClose(() => window.removeEventListener('ls:data', onData));
  sh.body.addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); if (confirm('Delete this screening from the saved list?')) { Store.deleteRecord(del.dataset.del); draw(); } return; }
    const row = e.target.closest('.hist'); if (!row) return;
    const r = savedList().find(x => x.id === row.dataset.id); if (!r) return;
    sh.close(); openRecord(r);
  });
  sh.body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('hist')) { e.preventDefault(); e.target.click(); } });
}

/* ---------------- settings ---------------- */
const RULES = [
  ['rate', 'Flat rate % per year', '%', 'Used for the instalment in every screening unless changed on the loan screen.'],
  ['consComfortDsr', 'Conservative banks: healthy DSR', '%', 'Maybank, Public Bank, CIMB. Below this, with clean conduct, they are rated High.'],
  ['consHighDsr', 'Conservative banks: high commitment above', '%', 'Needs a strong profile above this.'],
  ['consMaxDsr', 'Conservative banks: highest DSR', '%', 'Above this, they are rated low.'],
  ['bankComfortDsr', 'Flexible banks: healthy DSR', '%', 'RHB, AmBank, Hong Leong. Below this, with clean conduct, they are rated High.'],
  ['bankHighDsr', 'Flexible banks: high commitment above', '%', 'Needs a strong profile above this.'],
  ['bankMaxDsr', 'Flexible banks: highest DSR', '%', 'Above this, they are rated low.'],
  ['tcDsr', 'Toyota Capital: healthy DSR', '%', 'Below this, with clean conduct, it is rated High.'],
  ['tcHighDsr', 'Toyota Capital: high commitment above', '%', 'Needs a strong profile above this.'],
  ['tcMaxDsr', 'Toyota Capital: usual highest DSR', '%', 'Allowed with a healthy bank balance or a guarantor.'],
  ['tcCaseDsr', 'Toyota Capital: case by case up to', '%', 'Above the usual highest, only with a strong profile. Above this it is rated very low.'],
  ['ezReduction', 'EZ Beli instalment cut', '%', 'Initial instalment compared with the 9-year instalment.'],
  ['marginMax', 'Usual bank margin of financing', '%', 'Loan above this share of the price lowers the result. Below it, a smaller loan raises the result a little.'],
  ['ltvBonusMax', 'Smaller loan bonus (most)', 'pts', 'Approval points added when the loan is 30 points or more below the usual margin: less risk for the lender.'],
  ['rateRelief', 'Better rate example', '%', 'Flat rate a lender may take off a smaller loan. Only used for the example saving, never counted as a promise.'],
  ['varRecognition', 'Overtime, commission, bonus counted', '%', ''],
  ['addRecognition', 'Additional income counted (when valid)', '%', 'Rental, commission or part-time income. Counted only when the customer can show proof, or it appears in the bank statement.'],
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
      <div class="drv" id="drvLine">${ringHtml({ key: 'drive', state: 'idle', p: 0, size: 'sm' })}<span id="drvTxt"></span></div>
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
    setRing('drive', i.state === 'busy' ? 'busy' : i.state === 'err' ? 'fail' : on ? 'done' : 'idle', -1);   // syncing has no percentage, so the ring turns instead
    document.getElementById('drvTxt').textContent = i.state === 'busy' ? (i.message || 'Syncing…') : i.message || (on ? `Connected${i.email ? ' as ' + i.email : ''}${i.last ? '. Last sync ' + new Date(i.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}.` : 'Not connected.');
    document.getElementById('drvIn').hidden = !!on; document.getElementById('drvSync').hidden = !on; document.getElementById('drvOut').hidden = !on || window.self !== window.top;
  };
  mountRings(b); line(); sh.scrim._sync = line; window.addEventListener('ls:sync', line);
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

/* ---------------- model picker (own list: every row reads from the left, unlike the phone's wheel) ---------------- */
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
export function openModelPicker() {
  const groups = modelGroups();
  const sh = open('Model and variant', '<div class="srchw"><input class="in srch" type="search" placeholder="Search, e.g. fortuner or 1.5g" autocomplete="off" aria-label="Search models"></div><div id="mlist"></div>', 'Cancel');
  const list = sh.body.querySelector('#mlist'), q = sh.body.querySelector('.srch');
  const draw = () => {
    const t = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const row = (n, p) => { const on = S.model.name === n, rb = rebateFor(n);
      return `<button type="button" class="prow ${on ? 'on' : ''}" data-n="${esc(n)}"><span class="mt"><b>${esc(n)}</b><small>${rm(p)}${rb > 0 ? ' · rebate ' + rm(rb) : ''}</small></span>${on ? TICK : ''}</button>`; };
    let html = t.length ? '' : `<button type="button" class="prow ${S.model.name ? '' : 'on'}" data-n=""><span class="mt"><b>Custom price</b><small>Not from the price list. Type the price yourself.</small></span>${S.model.name ? '' : TICK}</button>`;
    for (const [f, items] of groups) {
      const rows = items.filter(([n]) => t.every(w => (f + ' ' + n).toLowerCase().includes(w)));
      if (rows.length) html += `<div class="mgrp">${esc(f)}</div>` + rows.map(([n, p]) => row(n, p)).join('');
    }
    list.innerHTML = html || '<p class="empty">No model matches that. Clear the search, or choose Custom price.</p>';
  };
  draw();
  q.addEventListener('input', draw);
  list.addEventListener('click', e => { const b = e.target.closest('.prow'); if (!b) return; Steps.pickModel(b.dataset.n); sh.close(); });
  const on = list.querySelector('.prow.on'); if (on && S.model.name) on.scrollIntoView({ block: 'center' });
}

/* ---------------- VSO order: fill the customer name and the car variant ---------------- */
const vsoDate = s => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : s || '');
export function openVso() {
  const sh = open('VSO order', '<p class="empty">Looking for your VSO orders…</p>', 'Cancel');
  let all = localOrders(), note = null;   // note: { msg, fail } shown under the list with a ring
  const draw = () => {
    const t = (sh.body.querySelector('.srch') || {}).value || '';
    const words = t.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = all.filter(o => { const d = o.data; const hay = [d.name, d.model_desc, d.colour_desc, d.orderno].join(' ').toLowerCase(); return words.every(w => hay.includes(w)); });
    const search = all.length > 5 ? `<div class="srchw"><input class="in srch" type="search" value="${esc(t)}" placeholder="Search name, model or order no." autocomplete="off" aria-label="Search VSO orders"></div>` : '';
    const body = rows.length ? rows.map(o => { const d = o.data;
      return `<button type="button" class="prow vrow" data-id="${esc(o.id)}"><span class="mt"><b>${esc(niceName(d.name) || 'No name yet')}</b><small>${esc(d.model_desc || 'No model yet')}${d.colour_desc ? ' · ' + esc(d.colour_desc) : ''}</small><small class="m">${esc([d.orderno, vsoDate(d.date)].filter(Boolean).join(' · '))}</small></span></button>`; }).join('')
      : `<p class="empty">${all.length ? 'No order matches that.' : 'No VSO orders found yet.<br>Create one in VSO Order, then come back.' + (window.Drive && Drive.connected() ? '' : '<br>Orders made on another phone show here once you sign in to Google Drive in Settings.')}</p>`;
    sh.body.innerHTML = search + body + (note ? `<p class="fine lookup">${ringHtml({ key: 'vso', state: note.fail ? 'fail' : 'busy', p: -1, size: 'sm' })}<span>${esc(note.msg)}</span></p>` : '');
    mountRings(sh.body);
    const q = sh.body.querySelector('.srch'); if (q && t) { q.focus(); q.setSelectionRange(t.length, t.length); }
  };
  draw();
  sh.body.addEventListener('input', e => { if (e.target.classList.contains('srch')) draw(); });
  if (window.Drive && Drive.connected()) {
    note = { msg: 'Checking Google Drive for more orders…' }; draw();
    driveOrders().then(list => { all = mergeOrders(all, list); note = null; }).catch(() => { note = { msg: 'Could not reach Google Drive. Showing the orders on this device.', fail: true }; })
      .finally(() => { if (sh.scrim.isConnected) draw(); });
  }
  sh.body.addEventListener('click', e => {
    const b = e.target.closest('.vrow'); if (!b) return;
    const o = all.find(x => x.id === b.dataset.id); if (!o) return; const d = o.data;
    const name = niceName(d.name).slice(0, 60); if (name) S.customer.name = name;
    const grades = Object.keys(env.prices.byGrade || {}), g = d.model_desc ? matchGrade(d.model_desc, grades) : null;
    let msg = name ? 'Filled from VSO: ' + name : 'Filled from VSO';
    if (g) { Steps.pickModel(g); msg += ' · ' + g; }
    else {
      if (d.model_desc) { Steps.pickModel(''); S.model.price = 0; syncLoan(); msg += '. ' + d.model_desc + ' is not in the Toyota price list, so choose a similar model or type the price.'; }
      hooks.rerender();
    }
    saveDraftSoon(); sh.close(); toast(msg);
  });
}
