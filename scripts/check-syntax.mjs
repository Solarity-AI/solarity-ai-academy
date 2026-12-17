#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Syntax-checks every script the site and the research engine run (the same files CI checks), on any OS.
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

if (process.argv.length > 2) {
  const help = process.argv.length === 3 && (process.argv[2] === "--help" || process.argv[2] === "-h");
  (help ? console.log : console.error)(`Usage: node scripts/check-syntax.mjs   (part of npm run check)
  Runs node --check on every research/*.mjs, scripts/*.mjs and docs/*.js except tests; exit 1 names the broken files.`);
  process.exit(help ? 0 : 1);
}
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [["research", ".mjs"], ["scripts", ".mjs"], ["docs", ".js"]].flatMap(([dir, ext]) =>
  readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(ext) && !f.endsWith(`.test${ext}`)).map((f) => `${dir}/${f}`));
const bad = files.filter((f) => spawnSync(process.execPath, ["--check", join(ROOT, f)], { stdio: "inherit" }).status !== 0);
if (bad.length) {
  console.error(`\x1b[31m❌ syntax errors in ${bad.length} of ${files.length} files: ${bad.join(", ")}\x1b[0m`);
  process.exit(1);
}
console.log(`\x1b[32m✅ syntax ok · ${files.length} files\x1b[0m`);
