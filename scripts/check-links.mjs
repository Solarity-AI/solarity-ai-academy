#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Checks that every library link still answers. Exit 1 lists the dead ones. Usage: npm run links
import { readFileSync } from "node:fs";
import { alive } from "../research/score.mjs";

if (process.argv.length > 2) {
  const help = process.argv.length === 3 && (process.argv[2] === "--help" || process.argv[2] === "-h");
  (help ? console.log : console.error)(`Usage: npm run links   (node scripts/check-links.mjs)
  Requests every library link in docs/data/resources.json (about 10 s); exit 1 lists the ones that did not answer.`);
  process.exit(help ? 0 : 1);
}
const { resources } = JSON.parse(readFileSync(new URL("../docs/data/resources.json", import.meta.url), "utf8"));
const dead = [];
let next = 0;
const worker = async () => {
  while (next < resources.length) {
    const r = resources[next++];
    if (!(await alive(r.url))) dead.push(r);
  }
};
const start = Date.now();
await Promise.all(Array.from({ length: 12 }, worker));
const secs = Math.round((Date.now() - start) / 1000);
if (!dead.length) {
  console.log(`\n\x1b[32m✅ All ${resources.length} links answer\x1b[0m (${secs} s)\n`);
} else {
  console.log(`\n\x1b[31m❌ ${dead.length} of ${resources.length} links did not answer\x1b[0m (${secs} s)\n`);
  for (const r of dead) console.log(`   ${r.id}  ${r.url}`);
  console.log("");
  process.exitCode = 1;
}
