// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Unit tests for the research engine's pure helpers: URL dedupe and the budget math behind the daily cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normUrl, worstCase, costOf } from "./lib.mjs";

test("normUrl drops scheme, www, tracking params, hash and trailing slash", () => {
  assert.equal(normUrl("https://www.Example.com/a/?utm_source=x&id=1#frag"), "example.com/a?id=1");
  assert.equal(normUrl("http://example.com/a"), normUrl("https://example.com/a/"));
  assert.equal(normUrl("https://x.com/p?ref=hn&fbclid=1&gclid=2"), "x.com/p");
});

test("normUrl keeps meaningful query params and falls back for non-URLs", () => {
  assert.equal(normUrl("https://youtube.com/watch?v=abc"), "youtube.com/watch?v=abc");
  assert.equal(normUrl("  Not A URL "), "not a url");
});

test("worstCase prices tokens, the discount window and web searches", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  near(worstCase({ inputTokens: 1e6, maxOutputTokens: 1e6 }), 48);
  near(worstCase({ inputTokens: 1e6, maxOutputTokens: 1e6, maxSearches: 10, window: "2h" }), 33.7);
  near(worstCase({ inputTokens: 1e6, maxOutputTokens: 0, window: "unknown-window" }), 8);
});

test("costOf counts cached input at the cached price and each web search", () => {
  const resp = { usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 500 }, output: [{ type: "web_search_call" }, { type: "message" }] };
  const k = costOf(resp);
  assert.deepEqual({ input: k.input, cached: k.cached, output: k.output, searches: k.searches }, { input: 1000, cached: 400, output: 500, searches: 1 });
  assert.ok(Math.abs(k.usd - 0.03496) < 1e-9, String(k.usd));
});

test("a call never costs more than its worst-case reservation (the daily cap's invariant)", () => {
  const resp = { usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 500 }, output: [{ type: "web_search_call" }] };
  for (const window of ["soonest", "2h", "8h"]) {
    assert.ok(costOf(resp, window).usd <= worstCase({ inputTokens: 1000, maxOutputTokens: 500, maxSearches: 1, window }) + 1e-12, window);
  }
  assert.equal(costOf({}).usd, 0);
});

test("writeAtomic replaces the whole file and leaves no temp file behind", async () => {
  const { writeAtomic } = await import("./lib.mjs");
  const { mkdtempSync, readFileSync, readdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-atomic-"));
  const f = join(dir, "lib.json");
  writeFileSync(f, "old");
  writeAtomic(f, "new");
  assert.equal(readFileSync(f, "utf8"), "new");
  assert.deepEqual(readdirSync(dir), ["lib.json"]);
});

test("the cost ledger gets 1 header and 1 priced row per call, appended, never rewritten", async () => {
  const { record, writeLedgerCsv, spent } = await import("./lib.mjs");
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const file = join(mkdtempSync(join(tmpdir(), "academy-ledger-")), "ledger.csv");
  const before = spent();
  const k = record("score", { id: "resp_1", model: "m-1", usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 500 }, output: [{ type: "web_search_call" }] }, "2h");
  assert.ok(Math.abs(spent() - before - k.usd) < 1e-12, "the run total grows by the call's cost");
  writeLedgerCsv("2026-12-10", file);
  writeLedgerCsv("2026-12-11", file);
  const lines = readFileSync(file, "utf8").trimEnd().split("\n");
  assert.equal(lines[0], "date,step,response_id,model,window,input_tokens,cached_tokens,output_tokens,web_searches,cost_usd");
  assert.equal(lines.filter((l) => l.startsWith("date,")).length, 1, "the header is written once");
  assert.equal(lines.at(-1), `2026-12-11,score,resp_1,m-1,2h,1000,400,500,1,${k.usd.toFixed(4)}`);
  for (const l of lines) assert.equal(l.split(",").length, 10, l);
});

test("TC-301 budgetLeft fails closed on NaN, Infinity or negative budget, and parseBudget / missingFlagValues reject bad inputs", async (t) => {
  const { CFG, budgetLeft, parseBudget, missingFlagValues } = await import("./lib.mjs");
  const orig = CFG.dailyBudgetUsd;
  t.after(() => { CFG.dailyBudgetUsd = orig; });
  for (const bad of [NaN, Infinity, -Infinity, -5]) {
    CFG.dailyBudgetUsd = bad;
    assert.ok(0.01 > budgetLeft(), `budgetLeft() must fail closed for ${bad}, got ${budgetLeft()}`);
  }
  assert.equal(typeof parseBudget, "function", "lib.mjs exports parseBudget");
  assert.equal(parseBudget(undefined, 5), 5);
  assert.equal(parseBudget("0", 5), 0);
  assert.equal(parseBudget("12.5", 5), 12.5);
  for (const bad of ["five", "Infinity", "-1", "   ", "NaN"]) {
    assert.throws(() => parseBudget(bad, 5), /invalid budget/i, `parseBudget rejects ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(missingFlagValues(["--apply"], ["--apply", "--budget"]), ["--apply"]);
  assert.deepEqual(missingFlagValues(["--budget", "--roles", "engineers"], ["--budget", "--roles"]), ["--budget"]);
  assert.deepEqual(missingFlagValues(["--budget", "-5"], ["--budget"]), []);
});

test("TC-321 costOf clamps uncached input tokens so cached > input never produces negative USD", () => {
  const k = costOf({ usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 500 }, output_tokens: 0 } });
  assert.ok(k.usd >= 0, `costOf must never be negative, got ${k.usd}`);
});

test("TC-366 normUrl sorts query parameters so reordered params dedupe to the same URL", () => {
  assert.equal(normUrl("https://example.com/watch?t=10&v=abc"), normUrl("https://example.com/watch?v=abc&t=10"));
});

test("TC-388 writeLedgerCsv escapes commas, quotes, and newlines per RFC 4180", async () => {
  const { record, writeLedgerCsv, ledgerRows } = await import("./lib.mjs");
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const file = join(mkdtempSync(join(tmpdir(), "academy-ledger-csv-")), "ledger.csv");
  const start = ledgerRows().length;
  record('score, "v2"\nline', { id: "resp,1", model: 'gpt-"test"', usage: { input_tokens: 10, output_tokens: 5 } }, "soonest");
  writeLedgerCsv("2026-12-16", file, start);
  const raw = readFileSync(file, "utf8");
  assert.match(raw, /"score, ""v2""\nline","resp,1","gpt-""test"""/, "CSV fields with commas, quotes, or newlines are quoted and escaped");
});

test("TC-413 worstCase and costOf ignore Object.prototype window keys so budget caps never turn NaN", async () => {
  const { budgetLeft } = await import("./lib.mjs");
  for (const w of ["toString", "constructor", "__proto__", "valueOf"]) {
    const reserve = worstCase({ inputTokens: 1e6, maxOutputTokens: 1e6, window: w });
    assert.equal(reserve, 48, `worstCase(window=${w}) falls back to discount 1, got ${reserve}`);
    assert.ok(Number.isFinite(reserve) && reserve > budgetLeft(), `worstCase(window=${w}) never bypasses budgetLeft()`);
    const k = costOf({ usage: { input_tokens: 1000, output_tokens: 500 } }, w);
    assert.ok(Number.isFinite(k.usd) && k.usd > 0, `costOf(window=${w}) returns finite USD, got ${k.usd}`);
  }
});

test("TC-438 missingFlagValues rejects empty/blank flag values and costOf/outputText tolerate null response entries", async () => {
  const { missingFlagValues, unknownFlags, outputText } = await import("./lib.mjs");
  assert.deepEqual(missingFlagValues(["--budget", "", "--roles", "   "], ["--budget", "--roles"]), ["--budget", "--roles"]);
  assert.deepEqual(unknownFlags(["--budget", ""], [], ["--budget"]), []);
  assert.equal(costOf(null).usd, 0, "costOf(null) returns 0 USD instead of throwing TypeError");
  assert.equal(costOf({ output: [null, { type: "web_search_call" }] }).searches, 1, "costOf skips null output items");
  assert.equal(outputText(null), "", "outputText(null) returns empty string");
  assert.equal(outputText({ output: [null, { type: "message", content: [null, { type: "output_text", text: "ok" }] }] }), "ok");
});

test("TC-573 apiKey reads BOM-trimmed key file or returns empty, openai fails with NOKEY when missing, and getText skips >10 s Retry-After", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { apiKey, openai, getText } = await import("./lib.mjs");

  const origKey = process.env.OPENAI_API_KEY;
  const origProfile = process.env.USERPROFILE;
  const realFetch = globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), "academy-apikey-573-"));
  t.after(() => {
    if (origKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = origKey;
    if (origProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = origProfile;
    globalThis.fetch = realFetch;
    rmSync(dir, { recursive: true, force: true });
  });

  // 1. Missing env and missing key file -> apiKey() returns "" and openai() fails closed with code NOKEY before fetch.
  delete process.env.OPENAI_API_KEY;
  process.env.USERPROFILE = dir;
  assert.equal(apiKey(), "");
  let fetchCalled = 0;
  globalThis.fetch = async () => { fetchCalled++; return new Response("unexpected", { status: 200 }); };
  await assert.rejects(openai("GET", "/responses/r1"), (e) => e.code === "NOKEY" && /OPENAI_API_KEY is not set/.test(e.message));
  assert.equal(fetchCalled, 0, "openai() must not call fetch when no API key is configured");

  // 2. Key file fallback strips UTF-8 BOM and surrounding whitespace.
  const cfgDir = join(dir, ".config", "deep-research");
  mkdirSync(cfgDir, { recursive: true });
  writeFileSync(join(cfgDir, "openai.key"), "\uFEFF  test-file-key-not-real \r\n");
  assert.equal(apiKey(), "test-file-key-not-real");

  // 3. Env key overrides key file and trims whitespace.
  process.env.OPENAI_API_KEY = "  test-env-key-not-real  ";
  assert.equal(apiKey(), "test-env-key-not-real");

  // 4. getText on HTTP 429 with Retry-After > 10 s fails immediately without sleeping or retrying.
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("too busy", { status: 429, headers: { "retry-after": "30" } }); };
  await assert.rejects(getText("https://example.com/slow-429", {}, { retryMs: 0 }), /HTTP 429/);
  assert.equal(calls, 1, "429 Retry-After exceeding 10 s cap is not retried");
});
