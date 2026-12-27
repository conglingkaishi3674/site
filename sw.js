/* Service Worker：PWA 离线缓存。
   策略：缓存优先（Cache First），命中缓存立即返回，后台静默更新。
   只缓存静态骨架（index.html / echarts / 图标 / manifest），
   不缓存任何 /v1/* 动态数据接口（行情必须实时）。 */
const CACHE = 'pwa-v3';
const STATIC = ['/', '/index.html', '/echarts.min.js', '/icon-192.png', '/icon-512.png', '/manifest.json'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(STATIC.map(function(path){return new Request(path,{cache:'reload'});})); }).then(function () { self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { if (/^pwa-v[12]$/.test(k)) return caches.delete(k); }));
    }).then(function () { self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const url = new URL(e.request.url);
  /* 动态数据接口、非 GET、跨域请求，一律不缓存、直接放行 */
  if (e.request.method !== 'GET' || url.pathname.indexOf('/v1/') === 0 || url.origin !== self.location.origin) {
    return;
  }
  /* 页面导航：网络优先，失败回退缓存（保证总是最新，又能在离线时兜底） */
  if (e.request.mode === 'navigate') {
    e.respondWith(
      (async function () {
        try {
          const res=await fetch(e.request,{cache:'no-store'});
          if(!res.ok||res.redirected||!['/','/index.html'].includes(url.pathname)||url.search||
             !/text\/html/i.test(res.headers.get('content-type')||''))return res;
          try {
            const copy=res.clone();
            const source=await res.clone().text();
            if(source.includes('window.PICK_SNAPSHOT=')&&source.includes('dataHealthBtn')){
              const store=await caches.open(CACHE);
              await store.put('/index.html',copy);
            }
          } catch (_) {}
          return res;
        } catch (err) {
          if(!['/','/index.html'].includes(url.pathname))throw err;
          const cached=await caches.match('/index.html');
          if(!cached)throw err;
          return cached;
        }
      })()
    );
    return;
  }
  if(!STATIC.includes(url.pathname)||url.search)return;
  /* 静态资源：缓存优先 + 后台更新 */
  e.respondWith(
    caches.match(e.request).then(function (cached) {
      const fresh = fetch(e.request).then(function (res) {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, clone); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || fresh;
    })
  );
});
