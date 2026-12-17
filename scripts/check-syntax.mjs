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
const USAGE = `Usage: node scripts/check-syntax.mjs   (part of npm run check)
  Runs node --check on every research/*.mjs, scripts/*.mjs and docs/*.js except tests; exit 1 names the broken files.`;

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

/** CLI entrypoint for check-syntax.mjs; returns exit code 0 or 1. */
export function runCheckSyntaxCli(args = process.argv.slice(2), { root = ROOT, stdio = "inherit", checkFile, log = console.log, error = console.error } = {}) {
  if (args.length > 0) {
    const help = args.length === 1 && (args[0] === "--help" || args[0] === "-h");
    (help ? log : error)(USAGE);
    return help ? 0 : 1;
  }
  const { ok, files, bad } = checkSyntax(root, { stdio, checkFile });
  if (!ok) {
    error(`\x1b[31m❌ syntax errors in ${bad.length} of ${files.length} files: ${bad.join(", ")}\x1b[0m`);
    return 1;
  }
  log(`\x1b[32m✅ syntax ok · ${files.length} files\x1b[0m`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(runCheckSyntaxCli());
}
