/* SharIA · trabajador de servicio.
 *
 * La cáscara de la app (chat, red, iconos) queda en caché para que abra al
 * instante y siga disponible con mala cobertura. Las respuestas de la IA y los
 * archivos NUNCA se guardan: siempre van a la red y a tu propio PC.
 */
const CACHE = 'sharia-shell-v6';
const SHELL = ['/', '/red', '/styles.css', '/app.js', '/sw-register.js', '/manifest.webmanifest', '/icon-180.png', '/icon-192.png', '/icon-512.png'];

// Página mínima cuando no hay red ni caché: nunca una pantalla en blanco.
const OFFLINE = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#070707"><title>SharIA sin conexión</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070707;
color:#fff;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px}
div{max-width:360px;text-align:center}h1{font-size:22px;margin:0 0 10px}
p{color:#aaa;margin:0 0 18px}a{display:inline-block;background:#fff;color:#000;
text-decoration:none;font-weight:700;border-radius:10px;padding:11px 18px}</style></head>
<body><div><h1>Sin conexión con el PC</h1>
<p>Comprueba que SharIA siga abierta en el PC y que este equipo esté en la misma red.</p>
<a href="/">Reintentar</a></div></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/media/') || url.pathname === '/health') {
    return;
  }

  // Navegación: primero la red (para recibir mejoras al momento); si falla, caché.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // No se guardan errores ni enlaces de conexión de un solo uso.
          if (response.ok && !url.search) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request, { ignoreSearch: true })
            .then((hit) => hit || caches.match('/'))
            .then((hit) => hit || new Response(OFFLINE, {
              headers: { 'content-type': 'text/html; charset=utf-8' },
            })),
        ),
    );
    return;
  }

  // Recursos estáticos: caché primero y actualización en segundo plano.
  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      });
    }),
  );
});
