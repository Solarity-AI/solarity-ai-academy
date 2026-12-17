#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Syntax-checks every script the site and the research engine run (the same files CI checks), on any OS.
import { readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGETS = [["research", ".mjs"], ["scripts", ".mjs"], ["docs", ".js"]];

/** Lists every non-test script under research/, scripts/, and docs/ checked by CI. */
export function listScriptFiles(root = ROOT) {
  return TARGETS.flatMap(([dir, ext]) =>
    readdirSync(join(root, dir))
      .filter((f) => f.endsWith(ext) && !f.endsWith(`.test${ext}`))
      .map((f) => `${dir}/${f}`));
}

/** Runs `node --check` across every listed script; returns `{ ok, files, bad }`. */
export function checkSyntax(root = ROOT, { stdio = "inherit", checkFile } = {}) {
  const check = checkFile ?? ((absPath) => spawnSync(process.execPath, ["--check", absPath], { stdio }).status === 0);
  const files = listScriptFiles(root);
  const bad = files.filter((f) => !check(join(root, f)));
  return { ok: bad.length === 0, files, bad };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length > 2) {
    const help = process.argv.length === 3 && (process.argv[2] === "--help" || process.argv[2] === "-h");
    (help ? console.log : console.error)(`Usage: node scripts/check-syntax.mjs   (part of npm run check)
  Runs node --check on every research/*.mjs, scripts/*.mjs and docs/*.js except tests; exit 1 names the broken files.`);
    process.exit(help ? 0 : 1);
  }
  const { ok, files, bad } = checkSyntax();
  if (!ok) {
    console.error(`\x1b[31m❌ syntax errors in ${bad.length} of ${files.length} files: ${bad.join(", ")}\x1b[0m`);
    process.exit(1);
  }
  console.log(`\x1b[32m✅ syntax ok · ${files.length} files\x1b[0m`);
}
