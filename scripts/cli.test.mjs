// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Every command-line script answers --help with its usage and does nothing else. Before, `--help` made validate.mjs
// read a file named "--help", serve.mjs start a server, check-links.mjs request all 144 library links and
// check-syntax.mjs run its checks. research/run.mjs and backfill.mjs are left out: tests never spawn them (AGENTS.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { spawnPreview, startPreview } from "./preview-server.mjs";
import { checkLinks } from "./check-links.mjs";
import { launch } from "./shots.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NO_WORK = new URL("./no-work.mjs", import.meta.url).href;
const NEVER_SPAWNED = ["research/run.mjs", "research/backfill.mjs"];
const scripts = ["scripts", "research"].flatMap((dir) => readdirSync(join(ROOT, dir))
  .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => `${dir}/${f}`))
  .filter((f) => !NEVER_SPAWNED.includes(f))
  .filter((f) => /^#!|process\.argv/.test(readFileSync(join(ROOT, f), "utf8")));

test("every command-line script answers --help with its usage, without doing its work", () => {
  assert.ok(scripts.length >= 6, `found only ${scripts.join(", ")}`);
  for (const f of scripts) {
    const run = spawnSync(process.execPath, ["--import", NO_WORK, join(ROOT, f), "--help"], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
    assert.equal(run.status, 0, `${f} --help exited ${run.status}: ${run.stderr}`);
    assert.match(run.stdout, /^Usage: /m, `${f} --help printed no usage`);
  }
});

test("npm run test:fast runs every test file but the ones that open the browser (#247)", () => {
  const files = ["research", "scripts"].flatMap((dir) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".test.mjs")).map((f) => `${dir}/${f}`));
  const slow = files.filter((f) => /^const browser = findBrowser\(\);$/m.test(readFileSync(join(ROOT, f), "utf8")));
  assert.ok(slow.length > 0, "found no test file that opens the browser");
  const command = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts["test:fast"];
  const fast = globSync([...command.matchAll(/"([^"]+)"/g)].map((m) => m[1]), { cwd: ROOT }).map((f) => f.replaceAll("\\", "/"));
  assert.deepEqual(fast.sort(), files.filter((f) => !slow.includes(f)).sort(), "the pattern of test:fast in package.json leaves out exactly the files that open the browser");
});

test("TC-473 findBrowser resolves PATH BROWSER names and handles multi-line win32 lookup output", () => {
  const prev = process.env.BROWSER;
  try {
    process.env.BROWSER = "  node  ";
    const resolved = findBrowser();
    assert.ok(resolved && /(?:^|[\\/])node(?:\.exe)?$/i.test(resolved), `expected PATH-resolved node, got ${resolved}`);
  } finally {
    if (prev === undefined) delete process.env.BROWSER;
    else process.env.BROWSER = prev;
  }
  const calls = [];
  const winHit = findBrowser({
    env: { BROWSER: "chrome" },
    platform: "win32",
    exists: () => false,
    lookup: (cmd, args) => {
      calls.push([cmd, args]);
      return { status: 0, stdout: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\r\nC:\\other\\chrome.exe\r\n" };
    },
  });
  assert.deepEqual(calls, [["where", ["chrome"]]]);
  assert.equal(winHit, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
});

test("TC-473 spawnPreview enforces startup timeout and cleans up child process on timeout", async () => {
  let srv = null;
  try {
    await assert.rejects(
      async () => { srv = await spawnPreview(0, { timeoutMs: 1 }); },
      /timed out/i,
    );
  } finally {
    srv?.stop();
  }
});

test("TC-108 no script or test gives a program or a page less than 30 s: on a busy machine a shorter limit ends a healthy one", () => {
  // The research scripts also limit how long a web site may take (AbortSignal): that is not about this machine.
  const LIMITS = { scripts: /\b(?:timeout: |timeoutMs = |TIMEOUT = |t0 < |AbortSignal\.timeout\()(\d+)/g, research: /\b(?:timeout: |timeoutMs = )(\d+)/g };
  const limits = Object.entries(LIMITS).flatMap(([dir, limit]) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".mjs"))
    .flatMap((f) => [...readFileSync(join(ROOT, dir, f), "utf8").matchAll(limit)].map((m) => ({ at: `${dir}/${f}: ${m[0]}`, ms: Number(m[1]) }))));
  assert.ok(limits.length >= 8, `found only ${limits.length} limits: did their spelling change?`);
  assert.deepEqual(limits.filter((l) => l.ms < 30000).map((l) => l.at), []);
});

test("TC-473 check-links and check-syntax reject unknown flags even when paired with --help or -h", () => {
  for (const script of ["scripts/check-links.mjs", "scripts/check-syntax.mjs"]) {
    for (const args of [["--bogus", "--help"], ["--help", "--extra"], ["--bogus", "-h"]]) {
      const run = spawnSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
      assert.equal(run.status, 1, `${script} ${args.join(" ")} should exit 1, got ${run.status}`);
      assert.match(run.stderr, /^Usage: /m, `${script} ${args.join(" ")} should print usage to stderr`);
    }
  }
});

test("TC-519 checkLinks reports dead links while bounding worker concurrency", async () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, url: `https://example.com/${i}` }));
  let active = 0;
  let peak = 0;
  const dead = await checkLinks(items, {
    concurrency: 3,
    check: async (url) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((ok) => setTimeout(ok, 10));
      active--;
      return !url.endsWith("/2") && !url.endsWith("/5");
    },
  });
  assert.ok(peak >= 2 && peak <= 3, `expected bounded concurrency 2..3, got peak ${peak}`);
  assert.deepEqual(dead.map((r) => r.id).sort(), ["r2", "r5"]);
  assert.deepEqual(await checkLinks(items.slice(0, 2), { concurrency: 0, check: async () => true }), []);
  assert.deepEqual(await checkLinks([], { check: async () => false }), []);
});

test("TC-519 findBrowser covers direct BROWSER path, OS install candidates, Linux PATH fallback and null when absent", () => {
  // 1. Direct BROWSER file path hit without PATH lookup.
  let lookedUp = 0;
  assert.equal(findBrowser({
    env: { BROWSER: "/custom/chrome" },
    exists: (p) => p === "/custom/chrome",
    lookup: () => { lookedUp++; return { status: 1, stdout: "" }; },
  }), "/custom/chrome");
  assert.equal(lookedUp, 0);

  // 2. Blank BROWSER falls through to known install paths (macOS Chrome).
  assert.equal(findBrowser({
    env: { BROWSER: "   " },
    platform: "darwin",
    exists: (p) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    lookup: () => ({ status: 1, stdout: "" }),
  }), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

  // 3. Linux PATH fallback calls `which` and skips non-zero/blank stdout until a match is found.
  const probes = [];
  assert.equal(findBrowser({
    env: {},
    platform: "linux",
    exists: () => false,
    lookup: (cmd, args) => {
      probes.push([cmd, args[0]]);
      if (args[0] === "chromium") return { status: 0, stdout: "  \n" };
      if (args[0] === "microsoft-edge") return { status: 0, stdout: "/usr/bin/microsoft-edge\n" };
      return { status: 1, stdout: "" };
    },
  }), "/usr/bin/microsoft-edge");
  assert.deepEqual(probes, [["which", "google-chrome"], ["which", "chromium"], ["which", "chromium-browser"], ["which", "microsoft-edge"]]);

  // 4. Returns null when no candidate or PATH browser is found.
  assert.equal(findBrowser({
    env: { BROWSER: "missing-browser" },
    platform: "linux",
    exists: () => false,
    lookup: () => ({ status: 1, stdout: "" }),
  }), null);
});

test("TC-519 shots CLI validates flags/views/BASE and launch rejects promptly on spawn errors and early browser exits", async (t) => {
  const { createServer } = await import("node:http");
  const shots = join(ROOT, "scripts", "shots.mjs");
  const badFlag = spawnSync(process.execPath, [shots, "--bogus"], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
  assert.equal(badFlag.status, 1);
  assert.match(badFlag.stderr, /unknown flag --bogus/i);

  const badView = spawnSync(process.execPath, [shots, "--view", "phone,tablet"], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
  assert.equal(badView.status, 1);
  assert.match(badView.stderr, /unknown view "tablet"/i);

  const srv = createServer((_, res) => { res.writeHead(503); res.end("down"); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => srv.close());
  const deadBase = await new Promise((ok) => {
    const p = spawn(process.execPath, [shots, "index.html"], {
      cwd: ROOT,
      env: { ...process.env, BROWSER: process.execPath, BASE: `http://127.0.0.1:${srv.address().port}/` },
    });
    let stderr = "";
    p.stderr.on("data", (d) => { stderr += d; });
    p.on("close", (status) => ok({ status, stderr }));
  });
  assert.equal(deadBase.status, 1);
  assert.match(deadBase.stderr, /does not answer \(HTTP 503\)/i);

  // launch() rejects without hitting its close timeout on ENOENT spawn error and on early exit.
  let closeTimedOut = false;
  await assert.rejects(
    launch("no-such-browser-binary-for-test-519", { closeTimeoutMs: 100, onCloseTimeout: () => { closeTimedOut = true; } }),
    /ENOENT|spawn/i,
  );
  assert.equal(closeTimedOut, false, "launch() on spawn ENOENT must resolve exited without hitting closeTimeoutMs");
  await assert.rejects(
    launch(process.execPath, { closeTimeoutMs: 100, onCloseTimeout: () => { closeTimedOut = true; } }),
    /exited \(\d+\) before DevTools opened/i,
  );
  assert.equal(closeTimedOut, false, "launch() on early browser exit must resolve exited without hitting closeTimeoutMs");
});

test("TC-541 launch() reports close timeout deterministically on hung exit and never trips it on spawn error", async () => {
  const { EventEmitter } = await import("node:events");
  // 1. A child that ignores kill and never emits exit triggers onCloseTimeout deterministically.
  let signals = [];
  let closeTimeouts = 0;
  const hungSpawn = () => {
    const proc = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.pid = 99999;
    proc.exitCode = null;
    proc.kill = (signal = "SIGTERM") => { signals.push(signal); };
    return proc;
  };
  await assert.rejects(
    launch("stub-hung-browser", {
      spawnFn: hungSpawn,
      startTimeoutMs: 25,
      closeTimeoutMs: 30,
      onCloseTimeout: () => { closeTimeouts++; },
    }),
    /starting the browser: no answer/i,
  );
  assert.deepEqual(signals, ["SIGTERM", "SIGKILL"], "end() asks a live child with a pid to stop, then forces it to");
  assert.equal(closeTimeouts, 1, "end() invokes onCloseTimeout when exit never arrives");

  // 2. A child that emits error without exit rejects with ENOENT and never invokes kill or onCloseTimeout.
  signals = [];
  closeTimeouts = 0;
  const errSpawn = () => {
    const proc = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.pid = undefined;
    proc.exitCode = null;
    proc.kill = (signal = "SIGTERM") => { signals.push(signal); };
    queueMicrotask(() => proc.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" })));
    return proc;
  };
  await assert.rejects(
    launch("stub-enoent-browser", {
      spawnFn: errSpawn,
      closeTimeoutMs: 30,
      onCloseTimeout: () => { closeTimeouts++; },
    }),
    /ENOENT/,
  );
  assert.deepEqual(signals, [], "end() does not call kill() when spawn failed without a pid");
  assert.equal(closeTimeouts, 0, "end() resolves exited on error without waiting on closeTimeoutMs");

  // 3. Guard: cli.test.mjs checks close timeouts deterministically rather than via a tight < 2000 ms wall-clock threshold.
  const src = readFileSync(join(ROOT, "scripts", "cli.test.mjs"), "utf8");
  assert.doesNotMatch(src, /spawnErrMs\s*<\s*2000/, "avoid flaky wall-clock < 2000 ms launch assertions");
});

test("launch().end() forces a hung browser to end and lets go of the error pipe its helper still holds", { timeout: 60000 }, async (t) => {
  // On a busy machine Chrome can ignore the stop signal, and its helpers (crash handler, updater) can outlive it with its
  // error pipe: both kept every script and test file that called launch() open after its work. This stand-in does both.
  const browser = `process.on("SIGTERM", () => {});
    const helper = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: ["ignore", "ignore", "inherit"] });
    console.error("helper " + helper.pid); console.error("DevTools listening on ws://127.0.0.1:9/stand-in"); setInterval(() => {}, 1000);`;
  let proc, gone;
  let said = "";
  const spawnFn = (_browser, _args, opts) => {
    proc = spawn(process.execPath, ["-e", browser], opts);
    gone = new Promise((ok) => proc.once("exit", ok));
    proc.stderr.on("data", (d) => { said += d; });
    return proc;
  };
  const { end } = await launch("stand-in browser", { spawnFn, closeTimeoutMs: 200 });
  const helper = Number(said.match(/helper (\d+)/)[1]);
  t.after(() => { proc.kill("SIGKILL"); process.kill(helper); });
  await end();
  assert.ok(process.kill(helper, 0), "the helper outlives the browser");
  assert.equal(proc.stderr.destroyed, true, "the error pipe is closed on this side while the helper still holds the other");
  await gone;
  assert.ok(proc.signalCode, "the browser that ignored the stop signal was forced to end");
});

test("TC-519 serve returns 404 on malformed percent-encoding and application/octet-stream on unknown extensions", async (t) => {
  const base = await startPreview(t);
  const badPct = await fetch(`${base}/%E0%A4%A`);
  assert.equal(badPct.status, 404);
  assert.match(badPct.headers.get("content-type"), /text\/html/);

  const cname = await fetch(`${base}/CNAME`);
  assert.equal(cname.status, 200);
  assert.equal(cname.headers.get("content-type"), "application/octet-stream");
  assert.equal((await cname.text()).trim(), "academy.solarityai.com");
});

test("TC-565 serve.mjs handler and arg parser cover GET, HEAD, 405, redirects, traversal, unknown MIME, and missing 404.html in-process", async (t) => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { createPreviewServer, parseServeArgs } = await import("./serve.mjs");

  // 1. parseServeArgs covers help, defaults, PORT env, --port override, missing/unknown flags, and bad ports.
  assert.deepEqual(parseServeArgs(["--help"], {}), { help: true });
  assert.deepEqual(parseServeArgs(["-h"], {}), { help: true });
  assert.deepEqual(parseServeArgs([], {}), { port: 8770 });
  assert.deepEqual(parseServeArgs([], { PORT: "8775" }), { port: 8775 });
  assert.deepEqual(parseServeArgs(["--port", "0"], { PORT: "8775" }), { port: 0 });
  assert.match(parseServeArgs(["--port"], {}).error, /missing value for --port/i);
  assert.match(parseServeArgs(["--bogus"], {}).error, /unknown flag --bogus/i);
  assert.match(parseServeArgs(["--port", "70000"], {}).error, /invalid port/i);
  assert.match(parseServeArgs([], { PORT: "abc" }).error, /invalid port/i);

  // 2. In-process server over real docs/ covers GET, HEAD, 405, subpath/dir redirects, traversal, bad encoding, and MIME fallback.
  const srv = createPreviewServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => {
    srv.closeAllConnections?.();
    srv.close();
  });
  const base = `http://127.0.0.1:${srv.address().port}`;

  const rootGet = await fetch(`${base}/`);
  assert.equal(rootGet.status, 200);
  assert.equal(rootGet.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(rootGet.headers.get("cache-control"), "no-store");

  const rootHead = await fetch(`${base}/`, { method: "HEAD" });
  assert.equal(rootHead.status, 200);
  assert.ok(Number(rootHead.headers.get("content-length")) > 0);
  assert.equal(await rootHead.text(), "");

  const post = await fetch(`${base}/`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");

  const bareBase = await fetch(`${base}/solarity-ai-academy`, { redirect: "manual" });
  assert.equal(bareBase.status, 301);
  assert.equal(bareBase.headers.get("location"), "/solarity-ai-academy/");

  const subRoot = await fetch(`${base}/solarity-ai-academy/`);
  assert.equal(subRoot.status, 200);

  const dirRedir = await fetch(`${base}/assets`, { redirect: "manual" });
  assert.equal(dirRedir.status, 301);
  assert.equal(dirRedir.headers.get("location"), "/assets/");

  const traversal = await fetch(`${base}/..%2fpackage.json`);
  assert.equal(traversal.status, 404);
  assert.equal(traversal.headers.get("content-type"), "text/html; charset=utf-8");

  const badPct = await fetch(`${base}/%E0%A4%A`);
  assert.equal(badPct.status, 404);

  const cname = await fetch(`${base}/CNAME`);
  assert.equal(cname.status, 200);
  assert.equal(cname.headers.get("content-type"), "application/octet-stream");

  // 3. Temp docsDir without 404.html falls back cleanly to plain-text "Not found" on both GET and HEAD.
  const emptyDir = mkdtempSync(join(tmpdir(), "academy-serve-565-"));
  writeFileSync(join(emptyDir, "ping.txt"), "pong");
  const bareSrv = createPreviewServer(emptyDir);
  await new Promise((ok) => bareSrv.listen(0, "127.0.0.1", ok));
  t.after(() => {
    bareSrv.closeAllConnections?.();
    bareSrv.close();
    rmSync(emptyDir, { recursive: true, force: true });
  });
  const bareUrl = `http://127.0.0.1:${bareSrv.address().port}`;
  assert.equal(await (await fetch(`${bareUrl}/ping.txt`)).text(), "pong");
  const missGet = await fetch(`${bareUrl}/nope`);
  assert.equal(missGet.status, 404);
  assert.equal(missGet.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(await missGet.text(), "Not found");
  const missHead = await fetch(`${bareUrl}/nope`, { method: "HEAD" });
  assert.equal(missHead.status, 404);
  assert.equal(missHead.headers.get("content-length"), "9");
  assert.equal(await missHead.text(), "");
});

test("TC-591 check-syntax exports listScriptFiles and checkSyntax, catches broken temp scripts, and passes via CLI", async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { checkSyntax, listScriptFiles } = await import("./check-syntax.mjs");

  // 1. Real repo listing includes core runtime scripts and excludes every *.test.* file.
  const repoFiles = listScriptFiles();
  assert.ok(repoFiles.includes("scripts/check-syntax.mjs"));
  assert.ok(repoFiles.includes("research/run.mjs"));
  assert.ok(repoFiles.includes("docs/shared.js"));
  assert.ok(repoFiles.every((f) => !/\.test\.m?js$/.test(f)), "test files are excluded");

  // 2. Temp root with valid scripts, ignored test/non-JS files, and 2 real syntax errors.
  const dir = mkdtempSync(join(tmpdir(), "academy-syntax-591-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["research", "scripts", "docs"]) mkdirSync(join(dir, sub));
  writeFileSync(join(dir, "research", "ok.mjs"), "export const x = 1;\n");
  writeFileSync(join(dir, "research", "bad.test.mjs"), "const broken = (;\n"); // ignored test file
  writeFileSync(join(dir, "scripts", "broken.mjs"), "export const = ;\n");
  writeFileSync(join(dir, "docs", "bad.js"), "function nope( { }\n");
  writeFileSync(join(dir, "docs", "notes.txt"), "not javascript");

  assert.deepEqual(listScriptFiles(dir).sort(), [
    "docs/bad.js",
    "research/ok.mjs",
    "scripts/broken.mjs",
  ]);
  const failed = checkSyntax(dir, { stdio: "pipe" });
  assert.equal(failed.ok, false);
  assert.deepEqual([...failed.bad].sort(), ["docs/bad.js", "scripts/broken.mjs"]);

  // 3. After fixing the broken files, checkSyntax passes cleanly with 0 errors.
  writeFileSync(join(dir, "scripts", "broken.mjs"), "export const fixed = 1;\n");
  writeFileSync(join(dir, "docs", "bad.js"), "function fixed() { return true; }\n");
  const passed = checkSyntax(dir, { stdio: "pipe" });
  assert.equal(passed.ok, true);
  assert.deepEqual(passed.bad, []);

  // 4. Custom checkFile stub verifies delegation on the real repo without spawning 18 child processes.
  const seen = [];
  const stubbed = checkSyntax(undefined, { checkFile: (p) => { seen.push(p); return true; } });
  assert.equal(stubbed.ok, true);
  assert.equal(seen.length, repoFiles.length);
});

test("TC-605 check-syntax exposes runCheckSyntaxCli and cli.test.mjs avoids 15 s full-repo check-syntax spawns under parallel check", async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const mod = await import("./check-syntax.mjs");
  assert.equal(typeof mod.runCheckSyntaxCli, "function", "check-syntax.mjs exports runCheckSyntaxCli");

  const dir = mkdtempSync(join(tmpdir(), "academy-syntax-605-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["research", "scripts", "docs"]) mkdirSync(join(dir, sub));
  writeFileSync(join(dir, "research", "ok.mjs"), "export const a = 1;\n");
  writeFileSync(join(dir, "scripts", "bad.mjs"), "export const = ;\n");
  writeFileSync(join(dir, "docs", "ok.js"), "const b = 2;\n");

  const logs = [];
  const errs = [];
  assert.equal(mod.runCheckSyntaxCli(["--help"], { log: (m) => logs.push(m), error: (m) => errs.push(m) }), 0);
  assert.match(logs.join("\n"), /^Usage:/m);
  assert.equal(mod.runCheckSyntaxCli(["--bogus"], { log: (m) => logs.push(m), error: (m) => errs.push(m) }), 1);
  assert.match(errs.join("\n"), /^Usage:/m);

  errs.length = 0;
  assert.equal(mod.runCheckSyntaxCli([], { root: dir, stdio: "pipe", log: (m) => logs.push(m), error: (m) => errs.push(m) }), 1);
  assert.match(errs.join("\n"), /syntax errors in 1 of 3 files: scripts\/bad\.mjs/);

  writeFileSync(join(dir, "scripts", "bad.mjs"), "export const ok = 1;\n");
  logs.length = 0;
  assert.equal(mod.runCheckSyntaxCli([], { root: dir, stdio: "pipe", log: (m) => logs.push(m), error: (m) => errs.push(m) }), 0);
  assert.match(logs.join("\n"), /syntax ok · 3 files/);

  const cliSrc = readFileSync(join(ROOT, "scripts", "cli.test.mjs"), "utf8");
  assert.doesNotMatch(cliSrc, /spawnSync\(process\.execPath,\s*\[join\(ROOT,\s*"scripts",\s*"check-syntax\.mjs"\)\]/, "cli.test.mjs must not spawn full-repo check-syntax.mjs inside parallel node --test");
});
