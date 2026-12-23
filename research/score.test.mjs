// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Unit tests for building library entries from scored research items.
import { test } from "node:test";
import assert from "node:assert/strict";
import { slug, toEntry } from "./score.mjs";

test("slug makes short, URL-safe ids", () => {
  assert.equal(slug("Hello, World! 2026"), "hello-world-2026");
  assert.equal(slug("  --  "), "resource");
  assert.ok(slug("a".repeat(100)).length <= 60);
});

const item = (over = {}) => ({
  title: "Structured Outputs", url: "https://example.com/x", publisher: "", audience: ["engineers", "engineers"],
  type: "docs", level: "beginner", pricing: "free", summary: "What it is.", why: "Why it matters.", tags: ["A B", "c", "d", "e", "f"], score: 9, ...over,
});

test("toEntry reserves a unique id and fills the library fields", () => {
  const ids = new Set(["structured-outputs"]);
  const e = toEntry(item(), ids, "2026-12-09");
  assert.equal(e.id, "structured-outputs-2");
  assert.ok(ids.has("structured-outputs-2"));
  assert.equal(e.publisher, "example.com");
  assert.deepEqual(e.audience, ["engineers"]);
  assert.deepEqual(e.tags, ["a-b", "c", "d", "e"]);
  assert.equal(e.added, "2026-12-09");
  assert.equal(e.score, 9);
});

test("toEntry falls back to everyone when no audience is given", () => {
  assert.deepEqual(toEntry(item({ audience: [] }), new Set(), "2026-12-09").audience, ["everyone"]);
});

test("security: accepted stores the collected https URL, never the model's echo, and drops invalid fields", async () => {
  const { accepted, isHttps } = await import("./score.mjs");
  const kept = (over) => item({ keep: true, ...over });
  const cands = [{ url: "https://example.com/Guide" }, { url: "http://plain.example.com/a" }];
  // normUrl ignores scheme and case, so these all "match" the candidate; only the candidate's URL may be stored.
  for (const url of ["javascript://example.com/guide", "http://example.com/guide", "https://EXAMPLE.com/GUIDE"]) {
    const [r] = accepted([kept({ url })], cands);
    assert.equal(r.url, "https://example.com/Guide");
  }
  assert.equal(accepted([kept({ url: "http://plain.example.com/a" })], cands).length, 0, "an http candidate is never stored");
  assert.equal(accepted([kept({ url: "https://other.example.com/" })], cands).length, 0, "a URL nobody collected is dropped");
  for (const bad of [{ type: "video" }, { level: "expert" }, { pricing: "cheap" }, { audience: ["everyone", "x"] }, { audience: "engineers" }, { keep: "yes" }, { score: 7 }, { score: "high" }, { title: 3 }, { why: "" }, { tags: [] }, { tags: [5, " "] }]) {
    assert.equal(accepted([kept({ url: "https://example.com/Guide", ...bad })], cands).length, 0, JSON.stringify(bad));
  }
  assert.deepEqual(accepted([kept({ url: "https://example.com/Guide", tags: ["ok", 5] })], cands)[0].tags, ["ok"]);
  // 2 echoes of 1 candidate give 1 item (the best), never a duplicate URL.
  assert.deepEqual(accepted([kept({ url: "https://example.com/Guide", score: 8 }), kept({ url: "http://example.com/guide", score: "10" })], cands).map((r) => r.score), [10]);
  for (const u of ["https://a.b/c", "https://a.b/?q=1"]) assert.ok(isHttps(u), u);
  for (const u of ["http://a.b", "javascript:alert(1)", "https://a b", " https://a.b", "https:/a", null]) assert.ok(!isHttps(u), String(u));
});

test("an item for security engineers gets in, and an unknown audience is still dropped, also next to a known one", async () => {
  const { accepted } = await import("./score.mjs");
  const cands = [{ url: "https://example.com/a" }];
  const audiences = (audience) => accepted([item({ keep: true, url: "https://example.com/a", audience })], cands).map((r) => toEntry(r, new Set(), "2026-12-28").audience);
  assert.deepEqual(audiences(["security"]), [["security"]]);
  assert.deepEqual(audiences(["engineers", "security"]), [["engineers", "security"]]);
  assert.deepEqual(audiences(["hackers"]), []);
  assert.deepEqual(audiences(["security", "hackers"]), []);
});

test("security: hostile model output still gives library entries the validator accepts", async () => {
  const { accepted } = await import("./score.mjs");
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
  const cands = [{ url: "https://example.com/Guide" }, { url: "https://example.org/b" }];
  const long = "word ".repeat(200);
  const hostile = [
    item({ keep: true, url: "javascript://example.com/guide", score: 9 }),
    item({ keep: true, url: "https://EXAMPLE.com/GUIDE", score: 10, publisher: 7 }),
    item({ keep: true, url: "http://example.org/b", score: 9, title: long, summary: long, why: long, tags: ["!!!", 5], audience: [] }),
    item({ keep: true, url: "https://example.org/b", score: 8, tags: [] }),
  ];
  const lib = JSON.parse(readFileSync(join(ROOT, "docs", "data", "resources.json"), "utf8"));
  const ids = new Set(lib.resources.map((r) => r.id));
  const added = accepted(hostile, cands).map((r) => toEntry(r, ids, "2026-12-10"));
  assert.equal(added.length, 2);
  lib.resources.push(...added);
  const dir = mkdtempSync(join(tmpdir(), "academy-accepted-"));
  writeFileSync(join(dir, "resources.json"), JSON.stringify(lib));
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "validate.mjs"), join(dir, "resources.json")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("TC-301 clip normalizes whitespace without collapsing to bare ellipsis and toEntry trims text and deduplicates tags", async () => {
  const { clip } = await import("./score.mjs");
  assert.equal(clip("   " + "a".repeat(30), 10), "a".repeat(9) + "…");
  assert.equal(clip("  hello\n  world  ", 40), "hello world");
  const e = toEntry(item({ title: "  Clean Title \n", summary: "  One\ntwo. ", why: "  Helps fast. ", tags: ["AI Agents", "ai-agents", "MCP", "mcp", "evals"] }), new Set(), "2026-12-16");
  assert.equal(e.title, "Clean Title");
  assert.equal(e.summary, "One two.");
  assert.equal(e.why, "Helps fast.");
  assert.deepEqual(e.tags, ["ai-agents", "mcp", "evals"]);
});

test("TC-321 accepted rejects scores above 10 or Infinity", async () => {
  const { accepted } = await import("./score.mjs");
  const cands = [{ url: "https://example.com/a" }];
  assert.equal(accepted([item({ keep: true, url: "https://example.com/a", score: 11 })], cands).length, 0);
  assert.equal(accepted([item({ keep: true, url: "https://example.com/a", score: Infinity })], cands).length, 0);
  assert.equal(accepted([item({ keep: true, url: "https://example.com/a", score: 10 })], cands).length, 1);
});

test("TC-468 slug, xmlText and clip handle null/undefined and small clip limits without crashing or exceeding limit", async () => {
  const { clip } = await import("./score.mjs");
  const { xmlText } = await import("./collectors.mjs");
  assert.equal(slug(null), "resource");
  assert.equal(slug(undefined), "resource");
  assert.equal(xmlText(null), "");
  assert.equal(xmlText(undefined), "");
  assert.equal(clip("abcdef", 0), "");
  assert.equal(clip("abcdef", 1), "…");
});

test("TC-573 isHttps returns false on unparseable https URLs and mergeDailyReport promotes non-deep briefs without an HR divider", async () => {
  const { isHttps, mergeDailyReport } = await import("./score.mjs");
  assert.equal(isHttps("https://[bad"), false);
  assert.equal(isHttps("https://example.com:999999/bad"), false);

  const promoted = mergeDailyReport({
    reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.1, deep: false }],
    existingMarkdown: "# AI Daily Brief: 2026-12-16\n\nFallback note with no horizontal rule.\n",
    date: "2026-12-16",
    deepMarkdown: "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Promoted.**",
    stats: "\n\n---\n\n**Run stats:** ok.\n",
    added: 2,
    costUsd: 0.4,
  });
  assert.equal(promoted.entry.deep, true);
  assert.equal(promoted.entry.added, 3);
  assert.match(promoted.markdown, /## Earlier update\n\n# AI Daily Brief: 2026-12-16\n\nFallback note with no horizontal rule\./);
});
