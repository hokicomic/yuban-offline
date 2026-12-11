// Cache only bundled dictionary assets; do not intercept user media or pages.
const cacheName='yuban-kuromoji-0.1.2-v3';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url),scope=self.registration.scope;
 const root=new URL('./assets/kuromoji/',scope);
 const workerPaths=['furigana-worker.js','furigana-kanji-worker.js'].map(name=>new URL(name,scope).pathname);
 if(url.origin!==root.origin || (!url.pathname.startsWith(root.pathname) && !workerPaths.includes(url.pathname)) || event.request.method!=='GET')return;

 let writeCache;
 const response=(async()=>{
  let cache;
  try {
   cache=await caches.open(cacheName);
   const saved=await cache.match(event.request);
   if(saved)return saved;
  }catch(_){/* A cache failure must still allow the network request. */}
  const fresh=await fetch(event.request,{cache:'reload'});
  if(cache && fresh.ok)writeCache=cache.put(event.request,fresh.clone()).catch(()=>{});
  return fresh;
 })();
 event.respondWith(response);
 event.waitUntil(response.then(()=>writeCache,()=>{}));
});
