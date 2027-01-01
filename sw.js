// オフラインでも最後に取得したデータを表示するための最小サービスワーカー（単価くらべノート 日本版 v5）
var CACHE = "tanka-kurabe-jp-v5";
var ASSETS = [
  "./", "./index.html", "./style.css", "./calc.js", "./app.js", "./manifest.json", "./data/items.json",
  "./images/water.webp", "./images/cider.webp", "./images/suntorywater.webp", "./images/colazero.webp",
  "./images/mugicha.webp", "./images/jurokucha.webp", "./images/afternoontea.webp", "./images/pocari.webp",
  "./images/tissue.webp", "./images/dishsoap.webp", "./images/laundry.webp", "./images/wrap.webp",
  "./images/toilet.webp", "./images/gelball.webp", "./images/toothpaste.webp", "./images/ziploc.webp",
  "./images/ramen.webp", "./images/rice.webp", "./images/seafood.webp", "./images/donbei.webp",
  "./images/ajinomoto.webp", "./images/canolaoil.webp", "./images/seachicken.webp", "./images/spam.webp",
  "./images/shampoo.webp", "./images/bodywash.webp", "./images/handwash.webp", "./images/toothbrush.webp",
  "./images/battery.webp", "./images/febreeze.webp", "./images/milk.webp", "./images/sesameoil.webp",
  "./icons/icon-192.png", "./icons/icon-512.png"
];

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(ASSETS); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then(function (hit) {
      return hit || fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        return res;
      }).catch(function () { return hit; });
    })
  );
});
