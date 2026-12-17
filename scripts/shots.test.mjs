// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regression test for #220: `npm run shots` must lay each page out at the width it names. Headless Edge and Chrome
// never open a window narrower than about 500 px, so the old --window-size=360 shot was laid out at 492 px (and
// 1536 at 1512 px) while its file was still cut to 360 px: the phone rules in docs/styles.css never ran in it.
// The probe page below is green only at exactly 360, 1536 or 2560 px, so a shot at any other width is red.
// Skipped, with the reason, when no browser is installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), "shots.mjs");
const browser = findBrowser();
const skip = browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)";
const VIEWS = { phone: 360, laptop: 1536, monitor: 2560 };

const page = (viewportTag) => `<!doctype html><html><head>${viewportTag ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : ""}
<style>html, body { margin: 0; height: 100%; background: rgb(220, 0, 0); }
@media (width: 360px), (width: 1536px), (width: 2560px) { html, body { background: rgb(0, 200, 0); } }</style></head><body></body></html>`;

/** A PNG's width and its top-left pixel's RGB (the 1st pixel of the 1st row is stored as is under every PNG filter). */
function png(file) {
  const buf = readFileSync(file);
  const width = buf.readUInt32BE(16);
  const [depth, colorType] = [buf[24], buf[25]];
  assert.ok(depth === 8 && (colorType === 2 || colorType === 6), `unexpected PNG format (depth ${depth}, color type ${colorType})`);
  const idat = [];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at);
    if (buf.toString("latin1", at + 4, at + 8) === "IDAT") idat.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, rgb: [raw[1], raw[2], raw[3]] };
}

let server, out, run, bare;
before(async () => {
  if (skip) return;
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(page(!req.url.includes("no-viewport")));
  });
  await new Promise((ok) => server.listen(0, ok));
  out = mkdtempSync(join(tmpdir(), "academy-shots-test-"));
  const base = `http://localhost:${server.address().port}/`;
  // 2 runs side by side keep this test about as fast as 1: the probe at every width, and the page without a viewport
  // tag at the phone width only (on a phone it lays out at 980 px).
  const shots = (args) => new Promise((ok) => {
    const p = spawn(process.execPath, [SHOTS, ...args], { env: { ...process.env, BASE: base, OUT: out } });
    let log = "";
    p.stdout.on("data", (d) => { log += d; });
    p.stderr.on("data", (d) => { log += d; });
    const timer = setTimeout(() => p.kill(), 120000);
    p.on("close", (code) => { clearTimeout(timer); ok({ code, log }); });
  });
  // Run sequentially so 2 cold browser startups do not contend when node --test runs other browser suites in parallel.
  run = await shots(["probe.html"]);
  bare = await shots(["--view", "phone", "no-viewport.html"]);
});
after(() => {
  server?.close();
  if (out) rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("regression #220: every shot is laid out at the width it names (phone 360, laptop 1536, monitor 2560)", { skip }, () => {
  for (const [view, w] of Object.entries(VIEWS)) {
    const file = join(out, `probe-${view}.png`);
    assert.ok(existsSync(file), `no ${view} shot:\n${run.log}`);
    const { width, rgb } = png(file);
    assert.equal(width, w, `${view} shot is ${width} px wide`);
    assert.deepEqual(rgb, [0, 200, 0], `${view} shot was laid out at another width than ${w} px (red probe):\n${run.log}`);
  }
});

test("a page laid out at another width than the shot names fails loudly and saves no shot", { skip }, () => {
  assert.equal(run.code, 0, `the probe run fails:
${run.log}`);
  assert.equal(bare.code, 1, `exit code
${bare.log}`);
  assert.match(bare.log, /❌ phone .*laid out at 980 px, not 360 px/);
  assert.ok(!existsSync(join(out, "no-viewport-phone.png")), "no phone shot of the page that failed");
});
