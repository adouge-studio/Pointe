/*
 * Mode hors ligne. L'appli s'ouvre depuis le cache, puis les fichiers sont mis à
 * jour en arrière-plan : une nouvelle version apparaît à l'ouverture suivante.
 */
const CACHE = "pointe-v1";
const FILES = [
  "./", "index.html", "css/style.css", "manifest.webmanifest",
  "js/calc.js", "js/store.js", "js/ui.js", "js/forms.js", "js/views.js", "js/app.js",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("pointe-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;

  // Sans les paramètres d'adresse, sinon une même page serait gardée en double.
  const key = request.url.split(/[?#]/)[0];
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key);
      const fresh = fetch(key, { cache: "no-cache" }).then((response) => {
        if (response.ok) return cache.put(key, response.clone()).then(() => response);
        return response;
      });
      if (!cached) return fresh;
      event.waitUntil(fresh.catch(() => {}));
      return cached;
    })
  );
});
