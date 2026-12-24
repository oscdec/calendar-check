/* Serves the app for tests: the real files, pointed at the local Firebase emulators. */
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", webmanifest: "application/manifest+json" };
export const serve = port => new Promise(res => { const s = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  let body = fs.readFileSync(f);
  if (p === "/js/firebase-config.js") body = 'export const firebaseConfig={apiKey:"test",authDomain:"localhost",projectId:"demo-calcheck",emulator:{auth:9099,firestore:8181}};';
  if (p === "/index.html") body = body.toString().replace("connect-src 'self'", "connect-src 'self' http://localhost:9099 http://localhost:8181");
  r.writeHead(200, { "content-type": TYPES[f.split(".").pop()] || "text/plain" }); r.end(body); }).listen(port, () => res(s)); });
