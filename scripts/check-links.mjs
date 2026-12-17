#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Checks that every library link still answers. Exit 1 lists the dead ones. Usage: npm run links
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { alive } from "../research/score.mjs";

/** Checks every resource URL with bounded concurrency and returns those that did not answer. */
export async function checkLinks(resources, { check = alive, concurrency = 12 } = {}) {
  const list = Array.isArray(resources) ? resources : [];
  const dead = [];
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const r = list[next++];
      if (!(await check(r.url))) dead.push(r);
    }
  };
  const limit = Math.max(1, Math.min(Math.floor(Number(concurrency) || 12), list.length || 1));
  await Promise.all(Array.from({ length: limit }, worker));
  return dead;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length > 2) {
    const help = process.argv.length === 3 && (process.argv[2] === "--help" || process.argv[2] === "-h");
    (help ? console.log : console.error)(`Usage: npm run links   (node scripts/check-links.mjs)
  Requests every library link in docs/data/resources.json (about 10 s); exit 1 lists the ones that did not answer.`);
    process.exit(help ? 0 : 1);
  }
  const { resources } = JSON.parse(readFileSync(new URL("../docs/data/resources.json", import.meta.url), "utf8"));
  const start = Date.now();
  const dead = await checkLinks(resources);
  const secs = Math.round((Date.now() - start) / 1000);
  if (!dead.length) {
    console.log(`\n\x1b[32m✅ All ${resources.length} links answer\x1b[0m (${secs} s)\n`);
  } else {
    console.log(`\n\x1b[31m❌ ${dead.length} of ${resources.length} links did not answer\x1b[0m (${secs} s)\n`);
    for (const r of dead) console.log(`   ${r.id}  ${r.url}`);
    console.log("");
    process.exitCode = 1;
  }
}
