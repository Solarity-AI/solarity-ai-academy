#!/usr/bin/env node
// Syntax-checks every script the site and the research engine run (the same files CI checks), on any OS.
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [["research", ".mjs"], ["scripts", ".mjs"], ["docs", ".js"]].flatMap(([dir, ext]) =>
  readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(ext) && !f.endsWith(`.test${ext}`)).map((f) => `${dir}/${f}`));
const bad = files.filter((f) => spawnSync(process.execPath, ["--check", join(ROOT, f)], { stdio: "inherit" }).status !== 0);
if (bad.length) {
  console.error(`\x1b[31m❌ syntax errors in ${bad.length} of ${files.length} files: ${bad.join(", ")}\x1b[0m`);
  process.exit(1);
}
console.log(`\x1b[32m✅ syntax ok · ${files.length} files\x1b[0m`);
