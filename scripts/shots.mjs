#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Screenshots of the preview at the 3 widths DESIGN.md checks (phone 360, laptop 1536, monitor 2560), with the Edge
// or Chrome already installed: no dependencies. Starts its own preview on a free port when none answers at 8770.
//   npm run shots                       → the 4 pages into .shots/
//   npm run shots -- roadmaps.html      → 1 page
//   BASE=http://localhost:8771/ npm run shots   → a preview you started on another port
// Each width is set with DevTools device emulation, not --window-size: headless browsers never open a window
// narrower than about 500 px (#220). Every shot checks the page's own innerWidth and fails loudly on a mismatch.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { spawnPreview } from "./preview-server.mjs";
import { missingFlagValues } from "../research/lib.mjs";

/** Ensures BASE ends with a trailing slash so relative page paths preserve subpath prefixes (e.g. /solarity-ai-academy/). */
export const normalizeBase = (raw) => `${(String(raw ?? "").trim() || "http://localhost:8770/").replace(/\/+$/, "")}/`;

/** Builds a clean PNG filename for a page + view without leading/trailing hyphens or double dashes. */
export const shotName = (page, view) => `${String(page).replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").replace(/-html$/, "") || "page"}-${view}.png`;

const VIEWS = [["phone", 360, 780], ["laptop", 1536, 960], ["monitor", 2560, 1440]];
const PAGES = ["index.html", "roadmaps.html", "reports.html", "404.html"];
/** The longest wait for the browser, for 1 answer of it and for a page's content, in the tests too. Only a hung one uses it up: a healthy browser on a busy machine can need over 30 s. */
export const TIMEOUT = 60000;
/** Resolves in the page once every change is drawn: 2 frames lay it out and ask for its fonts, the fonts arrive, 2 more frames draw them. */
export const DRAWN = `(async () => {
  const frames = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  await frames();
  await document.fonts.ready;
  await frames();
})()`;
const CLEANUP = 5000; // the browser and its profile are thrown away: never wait long for a hung one to tidy up

const within = (promise, what, ms = TIMEOUT) => {
  let timer;
  return Promise.race([promise, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`${what}: no answer in ${ms / 1000} s`)), ms); })])
    .finally(() => clearTimeout(timer));
};

/** Starts the browser headless with a throwaway profile and returns its DevTools address and a way to end it. */
export async function launch(browser, { startTimeoutMs = TIMEOUT, closeTimeoutMs = 10000, onCloseTimeout, spawnFn = spawn } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "academy-shots-"));
  const proc = spawnFn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--hide-scrollbars",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  // Node emits "error" without "exit" when spawning fails (e.g. ENOENT), so resolve exited on error too.
  const exited = new Promise((ok) => {
    proc.once("exit", ok);
    proc.once("error", () => ok(null));
  });
  const end = async () => {
    if (proc.pid && proc.exitCode === null) proc.kill();
    await within(exited, "closing the browser", closeTimeoutMs).catch((timeoutErr) => {
      onCloseTimeout?.(timeoutErr);
      // A hung browser never answers on its DevTools connection either, and that connection keeps this process open: force it to end.
      proc.kill("SIGKILL");
      return within(exited, "forcing the browser to close", closeTimeoutMs).catch(() => {});
    });
    // A helper that outlives the browser (crash handler, updater) still holds its error pipe, which keeps this process open too.
    proc.stderr?.destroy?.();
    // Each browser profile is about 7 MB: remove this run's own temp profile (a locked file just leaves it to the OS).
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
  };
  try {
    const ws = await within(new Promise((ok, fail) => {
      proc.on("error", fail);
      proc.stderr.on("data", (d) => { err += d; const m = err.match(/DevTools listening on (ws:\/\/\S+)/); if (m) ok(m[1]); });
      exited.then((code) => fail(new Error(`the browser exited (${code}) before DevTools opened: ${err.trim().slice(-300)}`)));
    }), "starting the browser", startTimeoutMs);
    return { ws, end };
  } catch (e) {
    await end();
    throw e;
  }
}

/** A minimal Chrome DevTools Protocol client over Node's built-in WebSocket. */
export async function connect(url) {
  if (typeof WebSocket !== "function") throw new Error(`Node ${process.versions.node} has no built-in WebSocket: use Node 22+ (see .nvmrc)`);
  const ws = new WebSocket(url);
  const pending = new Map();
  const listeners = new Set();
  let id = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { ok, fail, method } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result);
    } else for (const l of listeners) l(m);
  };
  await within(new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error("could not connect to the browser's DevTools")); }), "connecting to DevTools");
  let closed = false;
  const failAll = (reason) => {
    closed = true;
    for (const { fail, method } of pending.values()) fail(new Error(`${method}: ${reason}`));
    pending.clear();
  };
  ws.onclose = () => failAll("DevTools connection closed");
  ws.onerror = () => failAll("DevTools connection errored");
  const send = (method, params = {}, sessionId, ms = TIMEOUT) => {
    if (closed || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error(`${method}: DevTools connection is not open`));
    const reqId = ++id;
    return within(new Promise((ok, fail) => {
      pending.set(reqId, { ok, fail, method });
      try { ws.send(JSON.stringify({ id: reqId, method, params, sessionId })); } catch (err) { pending.delete(reqId); fail(err); }
    }), method, ms).finally(() => pending.delete(reqId));
  };
  return {
    send,
    listen: (l) => {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    close: () => { closed = true; ws.close(); },
  };
}

/** Shoots each page at each view; returns 1 result per shot. A shot whose page lays out at another width is not saved. */
export async function shoot({ browser, base, out, pages = PAGES, views = VIEWS, log = console.log }) {
  mkdirSync(out, { recursive: true });
  const { ws, end } = await launch(browser);
  const results = [];
  try {
    const cdp = await connect(ws);
    try {
      // Isolated browser context avoids default-profile first-run stalls and keeps shots clean across runs.
      const { browserContextId } = await cdp.send("Target.createBrowserContext");
      let targetId;
      let unlisten;
      try {
        ({ targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId }));
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
        const on = (method, params) => cdp.send(method, params, sessionId);
        await on("Page.enable");
        await on("Page.setLifecycleEventsEnabled", { enabled: true });
        await on("Emulation.setScrollbarsHidden", { hidden: true });
        // Each navigation has its own loader id: wait for that load's network-idle event, never an earlier page's.
        const idle = new Set();
        let wake = () => {};
        unlisten = cdp.listen((m) => {
          if (m.sessionId === sessionId && m.method === "Page.lifecycleEvent" && m.params.name === "networkIdle") { idle.add(m.params.loaderId); wake(); }
        });
        for (const page of pages) {
          for (const [view, width, height] of views) {
            const file = join(out, shotName(page, view));
            rmSync(file, { force: true }); // never leave an older shot behind under a failed one's name
            const result = { page, view, width, height, file, ok: false };
            try {
              // A phone is a mobile viewport: the page's viewport tag decides its layout width, as on a real phone.
              await on("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: view === "phone" });
              const nav = await on("Page.navigate", { url: new URL(page, base).href });
              if (nav.errorText) throw new Error(nav.errorText);
              await within(new Promise((ok) => { wake = () => idle.has(nav.loaderId) && ok(); wake(); }), "loading the page");
              const { result: r } = await on("Runtime.evaluate", { expression: "document.fonts.ready.then(() => innerWidth)", awaitPromise: true, returnByValue: true });
              result.laidOut = r.value;
              if (r.value !== width) throw new Error(`laid out at ${r.value} px, not ${width} px, so the shot would not show the ${width} px design (a page without a viewport tag does this on phones). Nothing saved.`);
              const { data } = await on("Page.captureScreenshot", { format: "png" });
              writeFileSync(file, Buffer.from(data, "base64"));
              result.ok = true;
              log(`✅ ${view.padEnd(7)} ${width}×${height}  ${file}`);
            } catch (e) {
              result.error = e.message;
              log(`❌ ${view.padEnd(7)} ${width}×${height}  ${page}: ${e.message}`);
            }
            results.push(result);
          }
        }
      } finally {
        unlisten?.();
        if (targetId) await cdp.send("Target.closeTarget", { targetId }, undefined, CLEANUP).catch(() => {});
        await cdp.send("Target.disposeBrowserContext", { browserContextId }, undefined, CLEANUP).catch(() => {});
      }
      await cdp.send("Browser.close", {}, undefined, CLEANUP).catch(() => {});
    } finally {
      cdp.close();
    }
  } finally {
    await end();
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: npm run shots [-- [--view phone|laptop|monitor] <page> ...]
  Screenshots at exactly 360, 1536 and 2560 px into .shots/ (default pages: ${PAGES.join(" ")}).
  --view <name>  only that width (repeat it, or phone,laptop); a faster loop while working on 1 screen size
  Uses the preview at http://localhost:8770/ (npm run serve), or starts its own on a free port when none answers.
  Env: BASE (another preview address), OUT (another folder), BROWSER (path to Edge or Chrome).`);
    process.exit(0);
  }
  const missing = missingFlagValues(args, ["--view"]);
  if (missing.length) {
    console.error(`❌ missing value for ${missing.join(", ")}: nothing was run. See npm run shots -- --help`);
    process.exit(1);
  }
  const pages = [];
  const wanted = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--view") wanted.push(...String(args[++i] ?? "").split(","));
    else if (args[i].startsWith("-")) {
      console.error(`❌ unknown flag ${args[i]}: nothing was run. See npm run shots -- --help`);
      process.exit(1);
    } else pages.push(args[i]);
  }
  const bad = wanted.filter((v) => !VIEWS.some(([name]) => name === v));
  if (bad.length) {
    console.error(`❌ unknown view ${bad.map((v) => `"${v}"`).join(", ")}: use ${VIEWS.map(([name]) => name).join(", ")}`);
    process.exit(1);
  }
  const views = wanted.length ? VIEWS.filter(([name]) => wanted.includes(name)) : VIEWS;
  const browser = findBrowser();
  if (!browser) {
    console.error("❌ No Edge or Chrome found. Set BROWSER=<path to the browser>.");
    process.exit(1);
  }
  const answers = (url) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT) }).then((res) => { res.body?.cancel?.().catch(() => {}); return res.ok || Promise.reject(new Error(`HTTP ${res.status}`)); });
  let base = normalizeBase(process.env.BASE);
  let preview;
  try {
    await answers(base);
  } catch (err) {
    if (process.env.BASE) {
      console.error(`❌ ${base} does not answer (${err.message}). Start that preview first, or leave BASE unset to let shots start one.`);
      process.exit(1);
    }
    preview = await spawnPreview(0);
    base = `${preview.base}/`;
    console.log(`ℹ no preview at http://localhost:8770/, so shots started one at ${base}`);
  }
  let results = [];
  try {
    results = await shoot({ browser, base, out: resolve(process.env.OUT || ".shots"), pages: pages.length ? pages : PAGES, views });
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exitCode = 1;
  } finally {
    preview?.stop();
  }
  const failed = results.filter((r) => !r.ok).length;
  if (results.length) console.log(failed ? `❌ ${failed} of ${results.length} shots failed` : `✅ ${results.length} shot${results.length === 1 ? "" : "s"}`);
  if (failed) process.exitCode = 1;
}
