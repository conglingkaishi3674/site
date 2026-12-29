/* HTML 先联网校验，正文直接交给浏览器，离线副本在后台核验。
   行情 API、第三方请求和带查询串的页面都不进入离线缓存。 */
const CACHE='pwa-v3';
const ASSETS=['/echarts.min.js','/icon-192.png','/icon-512.png','/manifest.json'];
const isHome=path=>path==='/'||path==='/index.html';
async function savePage(res) {
  if(res.status!==200||res.redirected||!/text\/html/i.test(res.headers.get('content-type')||''))return;
  const copy=res.clone();
  const text=await copy.text();
  if(!text.includes('window.PICK_SNAPSHOT=')||!text.includes('dataHealthBtn')||!/<\/html>\s*$/i.test(text))return;
  const store=await caches.open(CACHE);
  await store.put('/index.html',res);
}
self.addEventListener('install',e=>{
  // 首次访问已有正文，不再同时重复下载 / 与 /index.html。
  e.waitUntil((async()=>{
    const store=await caches.open(CACHE);
    const tasks=ASSETS.map(async path=>{
      if(!await store.match(path))await store.add(new Request(path,{cache:'no-cache'}));
    });
    if(!await store.match('/index.html')){
      tasks.push(fetch('/index.html',{cache:'no-cache'}).then(savePage));
    }
    await Promise.allSettled(tasks);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const names=await caches.keys();
    await Promise.all(names.filter(k=>/^pwa-v[12]$/.test(k)).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin||url.search||url.pathname.startsWith('/v1/'))return;
  if(isHome(url.pathname)&&req.mode==='navigate'){
    // 先复制响应流。缓存校验不阻塞 HTML 的首字节及后续解析。
    const network=fetch(req,{cache:'no-cache'});
    e.waitUntil(network.then(r=>savePage(r.clone())).catch(()=>{}));
    e.respondWith(network.catch(async err=>{
      const store=await caches.open(CACHE);
      const cached=await store.match('/index.html');
      if(!cached)throw err;
      return cached;
    }));
    return;
  }
  if(!ASSETS.includes(url.pathname))return;
  const hit=caches.open(CACHE).then(c=>c.match(req)).catch(()=>undefined);
  const refresh=fetch(req,{cache:'no-cache'});
  e.waitUntil(refresh.then(r=>{
    if(r.status!==200||r.redirected)return;
    const copy=r.clone();
    return caches.open(CACHE).then(c=>c.put(req,copy));
  }).catch(()=>{}));
  e.respondWith(hit.then(r=>r||refresh));
});
