const CACHE='my-music-shell-v4';
const ROOT=new URL('./',self.location.href).href;
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(['./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./cloud-config.js','./cloud-sync.js']);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('my-music-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||!r.url.startsWith(ROOT))return;if(r.mode==='navigate'){e.respondWith((async()=>{try{const response=await fetch(r);if(response.ok){const c=await caches.open(CACHE);await c.put(ROOT+'index.html',response.clone());return response}}catch{}return (await caches.match(ROOT+'index.html'))||Response.error()})());return}e.respondWith((async()=>{return (await caches.match(r))||fetch(r)})())});
