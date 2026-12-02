// Offline somente leitura: o app e os dados já carregados abrem sem internet. Edições exigem conexão.
const V = 'v1', SHELL = 'shell-' + V, API = 'api-' + V;
const DATA = /^\/api\/(courses|events|public\/[\w-]+)$/;          // só GETs de leitura são guardados
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![SHELL, API].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'clear-api') e.waitUntil(caches.delete(API)); }); // ao entrar/sair da conta

async function networkFirst(req, name, key) {
  const c = await caches.open(name);
  try { const res = await fetch(req); if (res.ok) c.put(key || req, res.clone()); return res; }
  catch { return (await c.match(key || req)) || Response.error(); }
}
async function cacheFirst(req) {
  const hit = await caches.match(req); if (hit) return hit;
  const res = await fetch(req); if (res.ok) (await caches.open(SHELL)).put(req, res.clone()); return res;
}
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (DATA.test(u.pathname)) return e.respondWith(networkFirst(r, API));
  if (u.pathname.startsWith('/api/')) return;                      // login, importação, .ics: sempre pela rede
  if (r.mode === 'navigate') return e.respondWith(networkFirst(r, SHELL, '/'));
  e.respondWith(cacheFirst(r));
});
