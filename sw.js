const CACHE_NAME = 'yke-epc-y2225701-v4.7.12';
const APP_SHELL = [
  './',
  './index.html',
  './team.html',
  './manifest.webmanifest',
  './manifest-team.webmanifest',
  './assets/yke-logo.png',
  './assets/favicon.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './css/design-system.css?v=4.7.12',
  './css/components.css?v=4.7.12',
  './css/print.css?v=4.7.12',
  './js/config.js',
  './js/templates.js',
  './js/live-snapshot.js',
  './js/board-baseline.js',
  './js/billing-data.js',
  './js/contract-pct-data.js',
  './js/vendor-billing-data.js',
  './js/cable-list-data.js',
  './js/cable-engine.js',
  './js/billing-engine.js',
  './js/storage.js',
  './js/api.js',
  './js/gemini-client.js',
  './js/seed-data.js',
  './js/utils.js',
  './js/app.js',
  './js/pages/home.js',
  './js/pages/assistant.js',
  './js/pages/board.js',
  './js/pages/floor-step-matrix.js',
  './js/pages/cable-list.js',
  './js/pages/project-progress.js',
  './js/pages/pipe-pressure.js',
  './js/pages/tracker.js',
  './js/pages/calendar.js',
  './js/pages/docs.js',
  './js/pages/specs.js',
  './js/pages/diary.js',
  './js/pages/billing.js',
  './js/pages/vendor-billing.js',
  './js/pages/submittals.js',
  './js/pages/qa.js',
  './js/pages/blockers.js',
  './js/pages/self-check.js',
  './js/pages/mir-pdf.js',
  './js/pages/inspect.js',
  './js/pages/defects.js',
  './js/pages/plans.js',
  './js/pages/calc.js',
  './js/pages/command-hub.js',
  './js/pages/reports.js',
  './js/pages/settings.js',
  './js/gas-source.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com') || url.hostname.includes('drive.google.com') || url.hostname.includes('open-meteo.com')) {
    return;
  }

  // Network-First with ETag revalidation so GitHub Pages 600s HTTP cache updates immediately while offline work still falls back to cache
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
