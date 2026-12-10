// Test helper: starts the preview (scripts/serve.mjs) on a free port the system picks, so 2 test files or 2 worktrees
// never collide on a port, and stops it when the test ends. Returns the base address, e.g. http://localhost:51234
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SERVE = join(dirname(fileURLToPath(import.meta.url)), "serve.mjs");

export async function startPreview(t, port = 0) {
  const server = spawn(process.execPath, [SERVE, "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => server.kill());
  let out = "";
  const bound = await new Promise((ok, fail) => {
    server.stdout.on("data", (d) => { out += d; const m = out.match(/Serving docs\/ at http:\/\/localhost:(\d+)\//); if (m) ok(Number(m[1])); });
    server.on("exit", (code) => fail(new Error(`the preview exited (${code}) before it started: ${out}`)));
  });
  return `http://localhost:${bound}`;
}
