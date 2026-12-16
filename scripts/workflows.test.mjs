// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regression tests for GitHub Actions workflows (daily-research.yml and check.yml).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflow = (name) => readFileSync(join(ROOT, ".github", "workflows", name), "utf8");

test("TC-273 daily-research bot PR skips redundant Check runs without skipping main Pages builds", () => {
  const daily = workflow("daily-research.yml");
  const check = workflow("check.yml");

  // publish runs npm run check before creating and merging the bot PR.
  const checkIdx = daily.indexOf("run: npm run check");
  const prIdx = daily.indexOf("gh pr create");
  assert.ok(checkIdx > 0 && prIdx > checkIdx, "daily-research.yml must run npm run check before gh pr create");

  // Branch commit carries [skip ci] so immediate merge + --delete-branch does not leave a 0-job failing Check run.
  const commitLine = daily.match(/git commit -m .*/)?.[0] ?? "";
  assert.match(commitLine, /\[skip ci\]/, "bot branch commit must include [skip ci] to avoid 0-job failing Check runs after immediate merge/delete-branch");

  // Squash merge sets an explicit subject without [skip ci] so the main commit keeps a clean message and triggers Pages.
  const mergeBlock = daily.match(/gh pr merge[\s\S]*?--delete-branch[^\n]*/)?.[0] ?? "";
  assert.match(mergeBlock, /--subject\b/, "gh pr merge --squash must set an explicit --subject without [skip ci]");
  assert.doesNotMatch(mergeBlock, /\[skip ci\]/, "the squashed main commit must not carry [skip ci]");

  // Defense in depth: Check workflow skips bot/daily-* pull requests because publish already ran npm run check.
  assert.match(check, /if:\s*[^\n]*!startsWith\(github\.head_ref,\s*'bot\/daily-'\)/, "check.yml must skip bot/daily-* pull requests");
});

test("TC-277 daily-research cron runs off :00 early in the Dallas day and passes the run date from research to publish", () => {
  const daily = workflow("daily-research.yml");
  const m = daily.match(/cron:\s*["'](\d+)\s+(\d+)\s+\*\s+\*\s+\*["']/);
  assert.ok(m, "daily-research.yml must define a daily cron");
  const [, min, hour] = m.map(Number);
  assert.notEqual(min, 0, "cron must run off the top of the hour (:00) to avoid peak GitHub Actions queue delays");
  assert.ok(hour >= 6 && hour <= 8, `cron hour ${hour} UTC should land in early morning America/Chicago (00:xx–03:xx) so schedule delays stay on the same date`);
  assert.match(daily, /date:\s*\$\{\{\s*steps\.run\.outputs\.date\s*\}\}/, "research job must expose the run date output");
  assert.match(daily, /needs\.research\.outputs\.date/, "publish job must use the date stamped by research instead of recomputing after midnight");
});

