/* Luna service worker: lets the lab install as an app and run with no internet.

   - On install it saves the page, the scripts and the standard maps (about 18 MB).
   - The high-detail maps (about 30 MB more) are saved the first time the HD setting loads them.
   - Regional terrain (terrain/, about 28 MB in all) is saved tile by tile as you use it.
   - The planet maps (planets/, 0.7 MB) are saved the first time the planets are lined up in Compare.
   - The Expeditions height grids and lunar module model (expedition/, 27 MB) are saved the first time Expeditions opens.
   - Code and data lists are fetched fresh when online and fall back to the saved copy offline,
     so updates arrive on the next visit.
   - Map images never change between releases, so they are served from the saved copy.

   VERSION is a hash of every file below, written by tools/stamp_sw.py. Run that before publishing:
   a new VERSION makes browsers replace the whole saved copy. */
const VERSION = 'luna-94425e87e136';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'three.min.js',
  'orbit.js', 'origin.js', 'impact.js', 'deep.js', 'twofaces.js', 'earth_sdf.png', 'valley.js', 'valleygl.js', 'expeditions.js', 'observer.js', 'ground.js', 'astronomy.min.js', 'features.json', 'sites.json', 'stars.json', 'milkyway_4k.webp', 'learn.json', 'outlines.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-48.png',
  'color_4k.jpg', 'relief_4k.webp', 'height_1440.png', 'earth_2k.jpg', 'moon_2k.jpg'
];
const FONTS = 'luna-fonts';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('luna-') && k !== VERSION && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const isMap = p => /\.(jpg|png|webp)$/i.test(p);

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function fonts(req) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await fresh) || Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(isMap(url.pathname) ? cacheFirst(req) : networkFirst(req));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(fonts(req));
  }
});
