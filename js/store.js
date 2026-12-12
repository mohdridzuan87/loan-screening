/* Local storage + Google Drive sync for Loan Screening.
   Stored: settings and the history of finished screenings (figures only). Documents are never stored or uploaded.
   Sync merges by record id and updatedAt (newest wins); deletes are kept as tombstones so they also reach other devices. */
import { DEFAULT_CFG } from './scoring.js';

const K_HIST = 'ls.history', K_SET = 'ls.settings', K_DRAFT = 'ls.draft', K_SYNCED = 'ls.synced', K_EMAIL = 'ls.email', K_PROFILE = 'sa_profile';
const jget = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

export const DEFAULT_SETTINGS = { ...DEFAULT_CFG, driveReports: false };
/* DSR limits were revised (13 Dec 2026, conservative / flexible banks and Toyota Capital). A saved value that still equals the old default was never changed by the user, so it takes the new default. */
const OLD_DSR_DEFAULTS = { bankMaxDsr: 65, tcDsr: 65, tcMaxDsr: 72 };
export const loadSettings = () => {
  const saved = { ...jget(K_SET, {}) };
  for (const k of Object.keys(OLD_DSR_DEFAULTS)) if (+saved[k] === OLD_DSR_DEFAULTS[k]) delete saved[k];
  return { ...DEFAULT_SETTINGS, ...saved, updatedAt: saved.updatedAt || 0 };
};
export function saveSettings(s) { s.updatedAt = Date.now(); jset(K_SET, s); schedule(2500); }
export const cfgOf = s => { const c = {}; for (const k of Object.keys(DEFAULT_CFG)) c[k] = Number.isFinite(+s[k]) ? +s[k] : DEFAULT_CFG[k]; return c; };

/* shared with the Loan Calculator: who is the sales advisor */
export const loadProfile = () => { const p = jget(K_PROFILE, {}); return { name: p.name || '', phone: p.phone || '', branch: p.branch || '' }; };
export function saveProfile(p) { const cur = jget(K_PROFILE, {}); jset(K_PROFILE, { ...cur, name: p.name || '', phone: p.phone || '', branch: p.branch || '' }); }

export const loadDraft = () => jget(K_DRAFT, null);
export const saveDraft = d => jset(K_DRAFT, d);
export const clearDraft = () => { try { localStorage.removeItem(K_DRAFT); } catch (e) { /* ignore */ } };

/* ---------- history ---------- */
const live = r => !r.deleted;
export const allRecords = () => jget(K_HIST, []);
export const loadHistory = () => allRecords().filter(live).sort((a, b) => b.updatedAt - a.updatedAt);
export function saveRecord(rec) {
  const all = allRecords(), i = all.findIndex(r => r.id === rec.id);
  rec.updatedAt = Date.now();
  if (i >= 0) all[i] = rec; else all.push(rec);
  jset(K_HIST, all); schedule(2500); return rec;
}
export function deleteRecord(id) {
  const all = allRecords(), i = all.findIndex(r => r.id === id);
  if (i < 0) return;
  all[i] = { id, deleted: true, updatedAt: Date.now() };
  jset(K_HIST, all); schedule(2500);
}

/* ---------- Drive sync ---------- */
const emit = (type, detail) => window.dispatchEvent(new CustomEvent('ls:' + type, { detail }));
let timer = null, busy = false, again = false, state = 'off', message = '';
export const syncInfo = () => ({ state, message, last: jget(K_SYNCED, 0), email: localStorage.getItem(K_EMAIL) || '' });
function setState(s, m = '') { state = s; message = m; emit('sync', syncInfo()); }
export function schedule(ms = 2500) { clearTimeout(timer); timer = setTimeout(() => syncNow(false), ms); }

function normalize(x) {
  x = x && typeof x === 'object' ? x : {};
  const records = (Array.isArray(x.records) ? x.records : []).filter(r => r && r.id && r.updatedAt > 0);
  return { app: 'loanscreening', v: 1, records, settings: x.settings && typeof x.settings === 'object' ? x.settings : null };
}
function merge(a, b) {
  const map = new Map();
  for (const r of a.records.concat(b.records)) {
    const cur = map.get(r.id);
    if (!cur || r.updatedAt > cur.updatedAt) map.set(r.id, r);
  }
  const ta = a.settings && a.settings.updatedAt || 0, tb = b.settings && b.settings.updatedAt || 0;
  const settings = ta >= tb ? a.settings : b.settings;
  const records = [...map.values()].sort((x, y) => x.updatedAt - y.updatedAt || (x.id < y.id ? -1 : 1));
  // tombstones older than 90 days are dropped
  const cutoff = Date.now() - 90 * 86400000;
  return { app: 'loanscreening', v: 1, records: records.filter(r => !r.deleted || r.updatedAt > cutoff), settings };
}
const localSnap = () => normalize({ records: allRecords(), settings: jget(K_SET, null) });
const sameData = (x, y) => JSON.stringify(x) === JSON.stringify(y);

export async function syncNow(manual) {
  if (!window.Drive || !Drive.connected()) { setState('off', manual ? 'Sign in with Google first.' : ''); return; }
  if (busy) { again = true; return; }
  busy = true; setState('busy');
  try {
    const files = await Drive.findFiles();
    let m = localSnap(), prim = null;
    for (const f of files) {
      const d = await Drive.read(f.id);
      if (!d || d.app !== 'loanscreening') throw new Error('REMOTE_UNREADABLE');
      const n = normalize(d); m = merge(m, n);
      if (!prim) prim = { id: f.id, snap: n };
    }
    jset(K_HIST, m.records);
    if (m.settings) jset(K_SET, m.settings);
    if (!prim) await Drive.create(m); else if (!sameData(prim.snap, m)) await Drive.update(prim.id, m);
    jset(K_SYNCED, Date.now()); setState('ok'); emit('data', {});
  } catch (e) {
    const t = (e && e.message) || '';
    if (t === 'AUTH_EXPIRED' || t === 'popup_failed_to_open' || t === 'popup_closed' || t === 'NO_CLIENT_ID') setState('off', 'Sign in with Google again.');
    else if (t === 'REMOTE_UNREADABLE') setState('err', 'The Drive file could not be read, so nothing was changed.');
    else setState('err', "Couldn't sync right now. It will try again.");
  } finally { busy = false; if (again) { again = false; schedule(500); } }
}
export async function signIn() {
  if (!window.Drive) { setState('err', 'Google Drive could not load. Check the internet.'); return; }
  try {
    setState('busy', 'Opening Google…');
    await Drive.getToken(true);
    Drive.email().then(em => { if (em) { try { localStorage.setItem(K_EMAIL, em); } catch (e) { /* ignore */ } emit('sync', syncInfo()); } });
    await syncNow(true);
  } catch (e) { setState('off', "Couldn't connect to Google. Try again."); }
}
export function signOut() {
  if (window.Drive) Drive.forget();
  try { localStorage.removeItem(K_EMAIL); } catch (e) { /* ignore */ }
  setState('off', 'Disconnected on this device.');
}
export function startSync() {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(800); });
  setInterval(() => { if (!document.hidden) syncNow(false); }, 60000);
  setState(window.Drive && Drive.connected() ? 'ok' : 'off');
  if (window.Drive && Drive.connected()) schedule(1200);
}
