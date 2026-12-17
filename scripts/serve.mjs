#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Zero-dependency preview of the static site in docs/, for people and agents. Port: PORT env or --port, default 8770.
//   node scripts/serve.mjs            → http://localhost:8770/
//   PORT=8771 node scripts/serve.mjs  → a 2nd copy, e.g. from another worktree
//   node scripts/serve.mjs --port 0   → any free port (what the tests use); the start line names it
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { unknownFlags, missingFlagValues } from "../research/lib.mjs";

const DOCS = join(dirname(fileURLToPath(import.meta.url)), "..", "docs");
const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(`Usage: npm run serve   (node scripts/serve.mjs [--port <n>])
  Serves docs/ at http://localhost:8770/ (also under /solarity-ai-academy/, as GitHub Pages does) until stopped.
  Another port: --port <n> or PORT=<n>; --port 0 picks a free one and the start line names it.`);
  process.exit(0);
}
const missing = missingFlagValues(argv, ["--port"]);
if (missing.length) {
  console.error(`\x1b[31m❌ missing value for ${missing.join(", ")}. See node scripts/serve.mjs --help\x1b[0m`);
  process.exit(1);
}
const unknown = unknownFlags(argv, ["--help", "-h"], ["--port"]);
if (unknown.length) {
  console.error(`\x1b[31m❌ unknown flag ${unknown.join(", ")}. See node scripts/serve.mjs --help\x1b[0m`);
  process.exit(1);
}
const rawPort = argv.includes("--port") ? argv[argv.indexOf("--port") + 1] : (process.env.PORT || "8770");
const PORT = /^\d+$/.test(String(rawPort).trim()) ? Number(rawPort) : NaN;
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  console.error(`\x1b[31m❌ invalid port "${rawPort}": use a whole number from 0 to 65535\x1b[0m`);
  process.exit(1);
}
// GitHub Pages serves the site under this path and answers unknown paths with 404.html; the preview does the same.
const BASE = "/solarity-ai-academy";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8" };

const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" });
    return res.end("Method Not Allowed");
  }
  const head = req.method === "HEAD";
  try {
    const raw = new URL(req.url, "http://x").pathname;
    let path = decodeURIComponent(raw);
    if (path === BASE) { res.writeHead(301, { location: `${BASE}/` }); return res.end(); }
    if (path.startsWith(`${BASE}/`)) path = path.slice(BASE.length) || "/";
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(DOCS, path));
    if (file !== DOCS && !file.startsWith(DOCS + sep)) throw Object.assign(new Error("outside docs"), { code: "ENOENT" });
    // Redirect to the address as asked (still encoded) with 1 leading slash, so it can never name another host.
    if ((await stat(file)).isDirectory()) { res.writeHead(301, { location: `${raw.replace(/^\/+/, "/")}/` }); return res.end(); }
    const buf = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "content-length": buf.length, "cache-control": "no-store" });
    res.end(head ? undefined : buf);
  } catch {
    const page = await readFile(join(DOCS, "404.html")).catch(() => "Not found");
    const body = typeof page === "string" ? Buffer.from(page) : page;
    res.writeHead(404, { "content-type": typeof page === "string" ? "text/plain; charset=utf-8" : TYPES[".html"], "content-length": body.length });
    res.end(head ? undefined : body);
  }
});
server.on("error", (e) => {
  console.error(`\x1b[31m❌ ${e.code === "EADDRINUSE" ? `port ${PORT} is busy: stop what is using it, or use another port: npm run serve -- --port ${PORT + 1}` : e.message}\x1b[0m`);
  process.exit(1);
}).listen(PORT, () => console.log(`\x1b[32m✅ Serving docs/ at http://localhost:${server.address().port}/\x1b[0m`));
