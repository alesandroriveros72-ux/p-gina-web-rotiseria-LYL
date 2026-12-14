// Service worker: guarda la app para que abra rápido (y sin conexión) y maneja los clics en las notificaciones.
const CACHE = 'segundo-cerebro-v3';
const SHELL = ['./', 'index.html', 'css/hud.css', 'js/app.js', 'js/core.js', 'js/particles.js', 'js/land-data.js', 'js/hands.js', 'js/desk.js',
  'js/notify.js', 'js/earth.js', 'js/voice.js', 'js/assistant.js', 'js/panels.js', 'js/services.js', 'js/icons.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

// mismo sitio: primero la red (para tener siempre la última versión) y, si falla, lo guardado
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
