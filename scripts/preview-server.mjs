// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Starts the preview (scripts/serve.mjs) on a free port the system picks, so 2 test files, 2 worktrees or a test and
// `npm run shots` never collide on a port. Returns the base address, e.g. http://localhost:51234
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SERVE = join(dirname(fileURLToPath(import.meta.url)), "serve.mjs");

/** Starts the preview; `stop()` ends it. Used by `npm run shots` when no preview is running. */
export async function spawnPreview(port = 0) {
  const server = spawn(process.execPath, [SERVE, "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  const bound = await new Promise((ok, fail) => {
    server.stdout.on("data", (d) => { out += d; const m = out.match(/Serving docs\/ at http:\/\/localhost:(\d+)\//); if (m) ok(Number(m[1])); });
    server.stderr.on("data", (d) => { err += d; });
    server.on("error", fail);
    server.on("exit", (code) => fail(new Error(`the preview exited (${code}) before it started: ${err.trim() || out.trim()}`)));
  });
  return { base: `http://localhost:${bound}`, stop: () => server.kill() };
}

/** Test helper: the preview for 1 test, stopped when the test ends. */
export async function startPreview(t, port = 0) {
  const { base, stop } = await spawnPreview(port);
  t.after(stop);
  return base;
}
