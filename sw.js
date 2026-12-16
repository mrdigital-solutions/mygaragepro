// Mise en cache de l'appli pour qu'elle marche sans Internet.
const CACHE = 'eas-clients-v66';
const FICHIERS = ['./', 'index.html', 'presentation.css', 'dossiers.js', 'parcours.js', 'interface.js', 'coffre.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'voiture.png', 'vehicules.js', 'pdf.js', 'documents.js', 'depenses.js', 'compta.js', 'aujourdhui.js', 'installer.js', 'licence.js', 'sync.js', 'cerfa15776-1.jpg', 'cerfa15776-2.jpg', 'cerfa13751.jpg'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour recevoir les mises à jour), cache si pas de connexion.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((r) => { // revérifie toujours la dernière version
      const copie = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copie));
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
