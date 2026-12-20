// SPDX-License-Identifier: AGPL-3.0-or-later
// Офлайн-режим: під час встановлення кладе в кеш усі файли сайту однієї версії й далі віддає їх звідти.
// Список файлів і версію підставляє scripts/build.mjs; нова версія = новий кеш, старий видаляється.
const VERSION = "__VERSION__";
const FILES = __FILES__;
const CACHE = `pdf-cropping-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: "reload" — повз HTTP-кеш, щоб не змішати файли старої й нової версії
    await cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" })));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("pdf-cropping-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => { if (event.data === "skip-waiting") self.skipWaiting(); });

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true })
             ?? (req.mode === "navigate" ? await cache.match("./") : undefined);
    return hit ?? fetch(req);
  })());
});
