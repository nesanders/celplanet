// A deliberately empty service worker for the game's own folder. The site this is hosted on may
// run a caching service worker over the whole domain; registering this one with the narrower
// /celplanet/ scope takes the game out from under it, so map requests go straight to the network.
// It has no fetch handler, so the browser doesn't route any request through it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
