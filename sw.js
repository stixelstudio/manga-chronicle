/* Manga Chronicle: keeps the app itself on the device so saved chapters open without internet.
   Google sign-in and Google Drive requests are never touched or stored here. */
const SHELL='mc6-shell-1', PDF='mc6-pdfjs-4.10.38', KEEP=[SHELL,PDF];
const CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const HOME=new URL('./',self.location).href;
self.addEventListener('install',e=>e.waitUntil((async()=>{
  await (await caches.open(PDF)).addAll(['pdfjs/pdf.min.mjs','pdfjs/pdf.worker.min.mjs']);
  await (await caches.open(SHELL)).addAll(['./','favicon.ico','favicon-32.png','icon-512.png','apple-touch-icon.png'].map(u=>new Request(u,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  // Only old copies of the app are cleared. Saved chapters (mc6-offline) and covers (mc6-covers) are left alone.
  for(const k of await caches.keys())if(/^mc6-(shell|pdfjs)-/.test(k)&&!KEEP.includes(k))await caches.delete(k);
  await self.clients.claim();
})()));
async function page(req){
  const c=await caches.open(SHELL), old=await c.match(HOME);
  const net=fetch(req).then(async r=>{if(r.ok&&!r.redirected)await c.put(HOME,r.clone());return r});
  if(!old)return net;
  net.catch(()=>{});
  // Newest version when the network answers in time, otherwise the copy on this device
  return Promise.race([net.then(r=>r.ok?r:old).catch(()=>old),new Promise(r=>setTimeout(()=>r(old),3000))]).then(r=>r===old?old.clone():r);
}
async function first(req,name){
  const c=await caches.open(name), hit=await c.match(req.url);if(hit)return hit;
  const r=await fetch(req);if(r.ok)c.put(req.url,r.clone()).catch(()=>{});return r;
}
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=r.url.split('#')[0];
  if(r.mode==='navigate'){const p=u.split('?')[0];if(p===HOME||p===HOME+'index.html')e.respondWith(page(r))}
  else if(u.startsWith(HOME+'pdfjs/')||u.startsWith(CDN))e.respondWith(first(r,PDF));
  else if(/^(favicon|icon-|apple-touch-icon)/.test(u.slice(HOME.length))&&u.startsWith(HOME))e.respondWith(first(r,SHELL));
});
