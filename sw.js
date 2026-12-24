/* Replaces the version 6 worker. Clears its saved app files, covers and chapters, then removes itself. Version 7 keeps no manga on the device. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^mc\d+-/.test(k)) await caches.delete(k); await self.registration.unregister(); for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => { }); })()));
