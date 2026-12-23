// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regression tests for GitHub Actions workflows (daily-research.yml and check.yml).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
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

test("TC-277 daily-research cron runs once a week, on Monday, off :00 early in the Dallas day and passes the run date from research to publish", () => {
  const daily = workflow("daily-research.yml");
  assert.equal(daily.match(/\bcron:/g)?.length, 1, "exactly 1 schedule, so the run never fires twice a week");
  const m = daily.match(/cron:\s*["'](\d+)\s+(\d+)\s+\*\s+\*\s+1["']/);
  assert.ok(m, "daily-research.yml must define a weekly cron on Monday (day of week 1)");
  const [, min, hour] = m.map(Number);
  assert.notEqual(min, 0, "cron must run off the top of the hour (:00) to avoid peak GitHub Actions queue delays");
  assert.ok(hour >= 6 && hour <= 8, `cron hour ${hour} UTC should land in early morning America/Chicago (00:xx–03:xx) so schedule delays stay on the same date`);
  assert.match(daily, /date:\s*\$\{\{\s*steps\.run\.outputs\.date\s*\}\}/, "research job must expose the run date output");
  assert.match(daily, /needs\.research\.outputs\.date/, "publish job must use the date stamped by research instead of recomputing after midnight");
});

test("TC-277 the research workflow says weekly in everything a person reads: its name, steps, commit, pull request, alert issue and comments", () => {
  const daily = workflow("daily-research.yml");
  assert.match(daily, /^name: Weekly research$/m);
  assert.equal(daily.match(/msg="content: weekly research \$day /g)?.length, 2, "the branch commit and the squash commit");
  assert.match(daily, /--title "Weekly research \$day: /);
  assert.match(daily, /title="Weekly brief failed"/);
  // Names that stay from the time it ran daily: this file and its concurrency group, the bot branch, the patch and the budget setting.
  const words = daily.replace(/daily-research|bot\/daily-|daily[.-]patch|DAILY_BUDGET_USD/g, "");
  assert.doesNotMatch(words, /daily|today|nightly/i, "no text is left from the daily run");
});

test("TC-379 daily-research publish rebases onto latest origin/main before check, retries merge, alert forwards research date, and tracked text has no broken UTF-8", () => {
  const daily = workflow("daily-research.yml");
  const publishJob = daily.slice(daily.indexOf("\n  publish:\n"), daily.indexOf("\n  alert:\n"));
  const alertJob = daily.slice(daily.indexOf("\n  alert:\n"));

  // publish checks out full history, fetches origin/main and rebases onto origin/main before running npm run check.
  assert.match(publishJob, /fetch-depth:\s*0/, "publish checkout must fetch history so rebase onto origin/main has a common ancestor");
  const fetchIdx = publishJob.indexOf("git fetch origin main");
  const rebaseIdx = publishJob.indexOf("git rebase origin/main");
  const checkIdx = publishJob.indexOf("run: npm run check");
  assert.ok(fetchIdx > 0 && rebaseIdx > fetchIdx && checkIdx > rebaseIdx, "publish must fetch and rebase onto origin/main before npm run check");

  // publish retries gh pr merge on transient post-create mergeability races.
  assert.match(publishJob, /for\s+attempt\s+in\s+1\s+2\s+3[\s\S]*?gh pr merge/, "publish must retry gh pr merge up to 3 times on transient errors");

  // alert forwards needs.research.outputs.date instead of always recomputing Dallas date after midnight.
  assert.match(alertJob, /needs\.research\.outputs\.date/, "alert job must forward needs.research.outputs.date");
  assert.match(alertJob, /day="\$\{DAY:-/, "alert job must prefer DAY from research outputs and fall back to Dallas date");

  // No tracked text file contains U+FFFD replacement bytes from broken UTF-8 encoding.
  const files = spawnSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n")
    .filter((f) => f && !/\.(png|jpe?g|webp|woff2|ico)$/i.test(f));
  const broken = files.filter((f) => readFileSync(join(ROOT, f), "utf8").includes("\uFFFD"));
  assert.deepEqual(broken, [], `tracked text files must not contain U+FFFD broken UTF-8 bytes: ${broken.join(", ")}`);
});

test("TC-403 daily-research artifact retention-days stays within the repo maximum of 3 days", () => {
  const daily = workflow("daily-research.yml");
  const m = daily.match(/retention-days:\s*(\d+)/);
  assert.ok(m, "daily-research.yml sets retention-days on daily-patch upload");
  assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= 3, `retention-days ${m[1]} exceeds repository max of 3 days`);
});

test("TC-433 daily-research resets conflicted derived files to origin/main (--ours) before regenerating with publish.mjs", () => {
  const daily = workflow("daily-research.yml");
  const publishJob = daily.slice(daily.indexOf("\n  publish:\n"), daily.indexOf("\n  alert:\n"));
  const oursIdx = publishJob.indexOf("git checkout --ours -- docs/feed.xml docs/briefs.xml README.md");
  const pubIdx = publishJob.indexOf("node research/publish.mjs");
  assert.ok(oursIdx > 0 && pubIdx > oursIdx, "rebase conflict recovery must reset derived files with --ours before running publish.mjs");
});

test("TC-488 check workflow cancels superseded runs on the same pull request ref", () => {
  const check = workflow("check.yml");
  const block = check.match(/^concurrency:\s*\r?\n(?:\s+.*\r?\n?)+/m)?.[0] ?? "";
  assert.ok(block, "check.yml must declare a top-level concurrency block");
  assert.match(block, /group:\s*.*github\.ref/, "check.yml concurrency group must scope to github.ref");
  assert.match(block, /cancel-in-progress:\s*true/, "check.yml must cancel superseded PR runs in progress");
});

