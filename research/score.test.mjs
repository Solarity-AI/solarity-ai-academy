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
  for (const bad of [{ type: "video" }, { level: "expert" }, { pricing: "cheap" }, { audience: ["everyone", "x"] }, { audience: "engineers" }, { keep: "yes" }, { score: 7 }, { title: 3 }, { why: "" }]) {
    assert.equal(accepted([kept({ url: "https://example.com/Guide", ...bad })], cands).length, 0, JSON.stringify(bad));
  }
  assert.deepEqual(accepted([kept({ url: "https://example.com/Guide", tags: ["ok", 5] })], cands)[0].tags, ["ok"]);
  assert.deepEqual(accepted([kept({ url: "https://example.com/Guide", score: 8 }), kept({ url: "https://example.com/guide", score: 10, keep: true })], cands).map((r) => r.score), [10, 8]);
  for (const u of ["https://a.b/c", "https://a.b/?q=1"]) assert.ok(isHttps(u), u);
  for (const u of ["http://a.b", "javascript:alert(1)", "https://a b", " https://a.b", "https:/a", null]) assert.ok(!isHttps(u), String(u));
});
