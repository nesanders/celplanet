// The game's service worker. Registering it with the game's own scope (/celplanet/) also takes the
// game out from under any caching service worker the hosting site runs over the whole domain.
//
// Offline copy: once the page says it runs as an installed app ({type: 'offline'}), every file the
// game needs (precache.json, written at build time: code, fonts, globe, music samples, every
// preset's map and topography) is saved in one cache and served from it; later launches fetch only
// the files whose hash changed. Pages load network-first so an update arrives as soon as it's
// online. Elevation tiles of squares played since are kept too (the page keeps their maps). Until
// the page asks, nothing is cached and every request goes to the network as before.
const CACHE = 'celplanet-offline';
const TILES = 'celplanet-tiles';
const META = '.saved-precache.json'; // the manifest of what's saved, kept beside it
const TILE_HOST = 'https://s3.amazonaws.com/elevation-tiles-prod/';
const MAX_TILES = 160;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const scoped = (path) => new URL(path, self.registration.scope).href;
const tell = async (msg) => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg); };

let syncing = null;
self.addEventListener('message', (e) => {
  if (e.data?.type === 'offline') e.waitUntil(syncing ||= sync(!!e.data.wav).finally(() => { syncing = null; }));
});

async function sync(wav) {
  const cache = await caches.open(CACHE);
  const oldRes = await cache.match(scoped(META));
  const old = oldRes ? await oldRes.json() : null;
  let man;
  try {
    const r = await fetch(scoped('precache.json'), { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    man = await r.json();
  } catch {
    // offline, or a dev server with no manifest: report what's already saved
    await tell(old ? { type: 'offline-ready', bytes: old.bytes, stale: true } : { type: 'offline-error' });
    return;
  }
  const want = { ...man.files, ...(wav ? man.wav : {}) };
  const had = { ...(old?.files ?? {}), ...(old?.wav ?? {}) };
  const keys = new Set((await cache.keys()).map((k) => k.url));
  const todo = Object.keys(want).filter((p) => had[p] !== want[p] || !keys.has(scoped(p)));
  let done = 0, failed = 0;
  await tell({ type: 'offline-progress', done, total: todo.length });
  const queue = todo.slice();
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p; (p = queue.shift()) !== undefined;) {
      try {
        const r = await fetch(scoped(p), { cache: 'reload' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await cache.put(scoped(p), r);
      } catch { failed++; }
      done++;
      if (done % 8 === 0 || done === todo.length) await tell({ type: 'offline-progress', done, total: todo.length });
    }
  }));
  // drop files the game no longer has (old hashed bundles, a removed preset)
  const keep = new Set(Object.keys(want).map(scoped));
  for (const k of await cache.keys()) if (!keep.has(k.url) && k.url !== scoped(META)) await cache.delete(k);
  if (failed) { await tell({ type: 'offline-error', failed }); return; }
  await cache.put(scoped(META), new Response(JSON.stringify(man), { headers: { 'content-type': 'application/json' } }));
  await tell({ type: 'offline-ready', bytes: man.bytes });
}

const saved = async () => !!(await (await caches.open(CACHE)).match(scoped(META)));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.url.startsWith(TILE_HOST)) { e.respondWith(tile(req)); return; }
  if (!req.url.startsWith(self.registration.scope)) return;
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  e.respondWith((async () => {
    const hit = await caches.match(url.origin + url.pathname, { cacheName: CACHE });
    return hit || fetch(req);
  })());
});

/** the game's page: the network's when it answers in time, else the saved one */
async function page(req) {
  const net = fetch(req);
  net.catch(() => {});
  const kept = caches.match(scoped('index.html'), { cacheName: CACHE });
  try {
    const r = await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]);
    if (r.ok || !(await kept)) return r;
  } catch { /* offline or slow */ }
  return (await kept) || net;
}

/** an elevation tile: the network's, kept for later once the offline copy exists; the kept one offline */
async function tile(req) {
  try {
    const r = await fetch(req);
    if (r.ok && (await saved())) {
      const c = await caches.open(TILES), copy = r.clone();
      trimTiles(c);
      await c.put(req.url, copy);
    }
    return r;
  } catch (err) {
    const hit = await caches.match(req.url, { cacheName: TILES });
    if (hit) return hit;
    throw err;
  }
}

async function trimTiles(c) {
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES + 1))) await c.delete(k);
}
