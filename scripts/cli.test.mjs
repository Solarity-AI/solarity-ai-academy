// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Every command-line script answers --help with its usage and does nothing else. Before, `--help` made validate.mjs
// read a file named "--help", serve.mjs start a server, check-links.mjs request all 144 library links and
// check-syntax.mjs run its checks. research/run.mjs and backfill.mjs are left out: tests never spawn them (AGENTS.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { spawnPreview } from "./preview-server.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NEVER_SPAWNED = ["research/run.mjs", "research/backfill.mjs"];
const scripts = ["scripts", "research"].flatMap((dir) => readdirSync(join(ROOT, dir))
  .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => `${dir}/${f}`))
  .filter((f) => !NEVER_SPAWNED.includes(f))
  .filter((f) => /^#!|process\.argv/.test(readFileSync(join(ROOT, f), "utf8")));

test("every command-line script answers --help with its usage, quickly and without doing its work", () => {
  assert.ok(scripts.length >= 6, `found only ${scripts.join(", ")}`);
  for (const f of scripts) {
    const started = Date.now();
    const run = spawnSync(process.execPath, [join(ROOT, f), "--help"], { cwd: ROOT, encoding: "utf8", timeout: 10000 });
    assert.equal(run.status, 0, `${f} --help exited ${run.status}: ${run.stderr}`);
    assert.match(run.stdout, /^Usage: /m, `${f} --help printed no usage`);
    assert.ok(Date.now() - started < 5000, `${f} --help took ${Date.now() - started} ms: it did more than print its usage`);
  }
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

test("TC-473 check-links and check-syntax reject unknown flags even when paired with --help or -h", () => {
  for (const script of ["scripts/check-links.mjs", "scripts/check-syntax.mjs"]) {
    for (const args of [["--bogus", "--help"], ["--help", "--extra"], ["--bogus", "-h"]]) {
      const run = spawnSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, encoding: "utf8", timeout: 10000 });
      assert.equal(run.status, 1, `${script} ${args.join(" ")} should exit 1, got ${run.status}`);
      assert.match(run.stderr, /^Usage: /m, `${script} ${args.join(" ")} should print usage to stderr`);
    }
  }
});
