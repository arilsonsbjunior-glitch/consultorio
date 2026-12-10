// Deixa o app instalável e abrindo rápido. Dados do consultório nunca ficam em cache.
const V = 'paz-oficial-53';
const SHELL = ['./', 'index.html', 'app.css', 'config.js', 'core.js', 'equipe.js', 'paciente.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // banco, pagamentos e vídeo: sempre online
  const req = e.request.mode === 'navigate' || /\.(js|css|webmanifest)$/.test(u.pathname) ? new Request(e.request, { cache: 'no-cache' }) : e.request; // sempre confere se há versão nova
  e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
