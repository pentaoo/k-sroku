const CACHE="ks-v1-75a1bc46a90a2dd7",FILES=["index.html","app.js","style.css","ru.woff2","latin.woff2","logo.svg","flight.svg","mobile.svg","app.webmanifest","icon-192.png","icon-512.png","maskable.png"];
// CACHE and FILES are pinned to the content hash by tools/build.js
const base = self.registration.scope
const index = new URL('index.html', base).href
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, base), { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('ks-v1-') && key !== CACHE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method === 'POST' && req.url === base + 'share') {
    event.respondWith(
      (async () => {
        const form = await req.formData()
        const text = ['title', 'text', 'url']
          .map((k) => form.get(k))
          .filter(Boolean)
          .join('\n')
          .slice(0, 6000)
        return Response.redirect(base + '#shared=' + encodeURIComponent(text), 303)
      })(),
    )
    return
  }
  if (req.method !== 'GET' || !req.url.startsWith(base)) return
  const url = new URL(req.url)
  const path = url.pathname.slice(new URL(base).pathname.length)
  const main = path === '' || path === 'index.html'
  if (!main && !FILES.includes(path)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      return (await cache.match(main ? index : new URL(path, base))) || fetch(main ? index : req)
    })(),
  )
})
