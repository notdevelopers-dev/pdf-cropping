// SPDX-License-Identifier: AGPL-3.0-or-later
// Мінімальний локальний сервер для dist/ з правильними MIME-типами (.mjs, .wasm).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(import.meta.dirname, "..", process.argv[2] ?? "dist");
const port = Number(process.env.PORT ?? 8765);
const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript",
  ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  ".md": "text/markdown; charset=utf-8", ".png": "image/png", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8", "": "text/plain; charset=utf-8" };

http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, "http://x").pathname); }
  catch { res.writeHead(400).end("Bad request"); return; }   // напр. обірване %-кодування
  let file = path.join(dir, url.endsWith("/") ? url + "index.html" : url);
  if (!file.startsWith(dir + path.sep) && file !== dir) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(data);
  });
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/`));
