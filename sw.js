/* Loan Screening service worker: the app opens offline after the first visit.
   Pages, scripts and data: network first (so updates and the 3-day price refresh arrive), cache as the fallback.
   vendor/ (pdf.js, OCR engine and language data, html2canvas): cache first, because the files never change. */
const V = 'loan-screening-v2';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/report.css', 'js/app.js', 'js/state.js', 'js/steps.js', 'js/result.js', 'js/sheets.js', 'js/store.js',
  'js/scoring.js', 'js/parse.js', 'js/extract.js', 'js/report.js', 'js/charts.js', 'js/insights.js', 'js/pdfwrite.js', 'js/vso.js', 'js/util.js', 'js/drive.js', 'js/config.js', 'js/ring.js',
  'data/prices.json', 'data/rebates.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); } return res; })));
    return;
  }
  e.respondWith(fetch(req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' })).then(res => { if (res.ok) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
