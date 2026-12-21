// SPDX-License-Identifier: AGPL-3.0-or-later
// Офлайн-режим: під час встановлення кладе в кеш усі файли сайту однієї версії й далі віддає їх звідти.
// Список файлів із їхніми SHA-256 і версію підставляє scripts/build.mjs; нова версія = новий кеш,
// старий видаляється.
const VERSION = "__VERSION__";
const FILES = __FILES__;            // [[шлях, sha256], ...]
const CACHE = `pdf-cropping-${VERSION}`;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (res) => hex(await crypto.subtle.digest("SHA-256", await res.clone().arrayBuffer()));

/**
 * Файл саме цієї версії. Спершу звичайний запит: його можна взяти з HTTP-кешу, куди сторінка
 * щойно поклала ті самі файли (тож 10 МБ WASM не завантажуються вдруге). Якщо вміст не той
 * (кеш браузера чи CDN ще тримає попередню версію) — запит повз кеш; не збіглося й так —
 * встановлення не вдається, і браузер спробує пізніше, а не змішає дві версії.
 */
async function fetchChecked([url, sha]) {
  for (const cache of ["default", "reload"]) {
    const res = await fetch(new Request(url, { cache }));
    if (res.ok && !res.redirected && await sha256(res) === sha) return res;
  }
  throw new Error(`${url} is not the file of version ${VERSION}`);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const responses = await Promise.all(FILES.map(fetchChecked));
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(([url], i) => cache.put(url, responses[i])));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("pdf-cropping-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
  // сторінка питає, якої версії воркер, що нею тепер керує (чи не оновили сайт в іншій вкладці)
  if (event.data === "version?") event.ports[0]?.postMessage({ version: VERSION });
});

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
