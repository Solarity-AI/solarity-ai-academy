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
