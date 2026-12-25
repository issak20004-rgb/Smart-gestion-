// Service worker : réseau d'abord, cache en secours (pour ouvrir l'appli hors ligne)
const CACHE = "smart-gestion-v16";
const FICHIERS = ["./", "./index.html", "./styles.css", "./app.js", "./stock.js", "./atelier.js", "./rapports.js", "./historique.js", "./planche.js", "./defauts.js", "./graphique.js", "./impression.js", "./config.js",
  "./manifest.json", "./assets/logo.png", "./assets/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((noms) =>
    Promise.all(noms.filter((n) => n !== CACHE).map((n) => caches.delete(n)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Les données Supabase ne sont jamais mises en cache
  const autorise = url.origin === location.origin || url.hostname === "cdn.jsdelivr.net";
  if (e.request.method !== "GET" || !autorise) return;
  e.respondWith(
    fetch(e.request, url.origin === location.origin ? { cache: "no-cache" } : {})
      .then((reponse) => {
        if (reponse.ok) {
          const copie = reponse.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copie));
        }
        return reponse;
      })
      .catch(() => caches.match(e.request))
  );
});
