// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Unit tests: passing network errors must not lose a paid research job or drop a good link.
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { runBackground, transient } from "./lib.mjs";
import { alive } from "./score.mjs";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
// The failure paths below log ❌ and ⚠ lines on purpose; keep them out of a passing `npm run check` (asserts are unchanged).
beforeEach((t) => { t.mock.method(console, "log", () => {}); });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const netDrop = () => Object.assign(new TypeError("fetch failed"), { name: "TypeError" });

test("transient errors are rate limits, server errors, timeouts and network drops", () => {
  for (const e of [{ status: 429 }, { status: 503 }, { name: "TimeoutError" }, netDrop()]) assert.equal(transient(e), true);
  for (const e of [{ status: 400 }, { status: 401 }, { status: 404 }, new Error("x")]) assert.equal(transient(e), false);
});

test("runBackground keeps polling through a network drop and a 503", async () => {
  process.env.OPENAI_API_KEY ||= "test-key-not-real";
  const answers = [() => json({ id: "r1", status: "queued" }), () => { throw netDrop(); }, () => json({ error: "busy" }, 503), () => json({ id: "r1", status: "completed" })];
  let calls = 0;
  globalThis.fetch = async () => answers[calls++]();
  const { resp } = await runBackground({ model: "m" }, { pollSec: 0 });
  assert.equal(resp.status, "completed");
  assert.equal(calls, 4);
});

test("runBackground stops at once on a real error such as 401", async () => {
  process.env.OPENAI_API_KEY ||= "test-key-not-real";
  const answers = [() => json({ id: "r1", status: "queued" }), () => json({ error: "bad key" }, 401)];
  let calls = 0;
  globalThis.fetch = async () => answers[calls++]();
  await assert.rejects(runBackground({ model: "m" }, { pollSec: 0 }), /OpenAI 401/);
});

test("alive tries a dropped link again before calling it dead", async () => {
  let calls = 0;
  globalThis.fetch = async () => { if (calls++ === 0) throw netDrop(); return new Response("", { status: 200 }); };
  assert.equal(await alive("https://example.com/", { waitMs: 0 }), true);
  assert.equal(calls, 2);
});

test("alive does not retry a real 404, and gives up after 2 drops", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("", { status: 404 }); };
  assert.equal(await alive("https://example.com/x", { waitMs: 0 }), false);
  assert.equal(calls, 1);
  calls = 0;
  globalThis.fetch = async () => { calls++; throw netDrop(); };
  assert.equal(await alive("https://example.com/y", { waitMs: 0 }), false);
  assert.equal(calls, 2);
});

test("TC-311 alive retries transient 5xx responses and cancels response bodies before returning", async () => {
  let calls = 0;
  let cancelled = 0;
  const makeResp = (status) => ({ status, body: { cancel: async () => { cancelled++; } } });
  globalThis.fetch = async () => (calls++ === 0 ? makeResp(503) : makeResp(200));
  assert.equal(await alive("https://example.com/flaky", { waitMs: 0 }), true);
  assert.equal(calls, 2, "503 triggers a retry");
  assert.equal(cancelled, 2, "response bodies are cancelled to avoid leaking sockets");
  calls = 0;
  globalThis.fetch = async () => { calls++; return makeResp(502); };
  assert.equal(await alive("https://example.com/down", { waitMs: 0 }), false);
  assert.equal(calls, 2, "gives up after 2 consecutive 5xx answers");
});

test("alive asks a site that refuses a browser's name (400) again without it, as ai.meta.com needs", async () => {
  const named = [];
  const site = (answer) => async (url, { headers } = {}) => { named.push(!!headers?.["user-agent"]); return new Response("", { status: answer(named.at(-1)) }); };
  globalThis.fetch = site((name) => (name ? 400 : 200));
  assert.equal(await alive("https://ai.meta.com/blog/", { waitMs: 0 }), true);
  assert.deepEqual(named, [true, false]);
  named.length = 0;
  globalThis.fetch = site(() => 400);
  assert.equal(await alive("https://example.com/bad", { waitMs: 0 }), false, "a page that answers 400 both times stays dead");
  assert.deepEqual(named, [true, false]);
});

test("TC-336 getText cancels response bodies on 5xx retries and final HTTP errors", async () => {
  const { getText } = await import("./lib.mjs");
  let cancelled = 0;
  let calls = 0;
  const makeResp = (status, bodyText = "") => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => bodyText,
    body: { cancel: async () => { cancelled++; } },
  });
  // Direct 404 cancels body immediately with no retry delay.
  globalThis.fetch = async () => { calls++; return makeResp(404, "not found"); };
  await assert.rejects(getText("https://example.com/missing"), /HTTP 404/);
  assert.equal(calls, 1);
  assert.equal(cancelled, 1, "404 response body must be cancelled before throwing");
  // Final 503 also cancels body (retryMs: 0 skips the 3 s production delay in tests).
  calls = 0;
  cancelled = 0;
  globalThis.fetch = async () => { calls++; return makeResp(503, "busy"); };
  await assert.rejects(getText("https://example.com/down", undefined, { retryMs: 0 }), /HTTP 503/);
  assert.equal(calls, 2);
  assert.equal(cancelled, 2, "both 503 response bodies must be cancelled");
});

test("TC-524 getText and getJson support retryMs: 0 for fast retries while keeping the 3000 ms production default", async () => {
  const { getJson, getText, ROOT } = await import("./lib.mjs");
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  let calls = 0;
  globalThis.fetch = async () => (calls++ === 0 ? new Response("busy", { status: 503 }) : new Response("recovered", { status: 200 }));
  assert.equal(await getText("https://example.com/flaky", {}, { retryMs: 0 }), "recovered");
  assert.equal(calls, 2);

  calls = 0;
  globalThis.fetch = async () => (calls++ === 0 ? new Response("err", { status: 502 }) : json({ ok: true }));
  assert.deepEqual(await getJson("https://example.com/flaky.json", {}, { retryMs: 0 }), { ok: true });
  assert.equal(calls, 2);

  const libSrc = readFileSync(join(ROOT, "research", "lib.mjs"), "utf8");
  assert.match(libSrc, /\{\s*retryMs\s*=\s*3000\s*\}\s*=\s*\{\}/, "production retryMs default stays 3000 ms");
});

test("runBackground falls back to the soonest window when a discount window is refused, and says which it used", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  const sent = [];
  const answers = [() => json({ error: "window not available" }, 400), () => json({ id: "r2", status: "completed" })];
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return answers[sent.length - 1](); };
  const { resp, window } = await runBackground({ model: "m" }, { window: "2h", pollSec: 0 });
  assert.equal(window, "soonest", "the ledger prices the call at the window really used");
  assert.equal(resp.status, "completed");
  assert.deepEqual(sent[0].background_options, { completion_window: "2h" });
  assert.equal(sent[1].background_options, undefined);
  assert.equal(sent[1].background, true);
});

test("runBackground does not retry a refused submit that is not a window problem", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ error: "bad key" }, 401); };
  await assert.rejects(runBackground({ model: "m" }, { window: "2h", pollSec: 0 }), /OpenAI 401/);
  assert.equal(calls, 1);
});

test("runBackground gives up after 5 passing errors in a row, and stops polling at the time limit", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  let calls = 0;
  globalThis.fetch = async () => (calls++ === 0 ? json({ id: "r3", status: "queued" }) : json({ error: "busy" }, 503));
  await assert.rejects(runBackground({ model: "m" }, { pollSec: 0 }), /OpenAI 503/);
  assert.equal(calls, 1 + 6, "1 submit, then 5 tolerated misses and the 6th that ends it");
  calls = 0;
  globalThis.fetch = async () => { calls++; return json({ id: "r4", status: "in_progress" }); };
  const { resp } = await runBackground({ model: "m" }, { pollSec: 0, maxWaitMin: 0 });
  assert.equal(resp.status, "in_progress", "an unfinished job comes back as is, and the caller records it");
  assert.equal(calls, 1);
});

test("outputText reads output_text first, else every message's text parts in order", async () => {
  const { outputText } = await import("./lib.mjs");
  assert.equal(outputText({ output_text: "direct", output: [] }), "direct");
  const resp = { output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text: "a" }, { type: "refusal", refusal: "no" }] }, { type: "message", content: [{ type: "output_text", text: "b" }] }] };
  assert.equal(outputText(resp), "a\nb");
  assert.equal(outputText({}), "");
});

// ---------- reliability pass (top10-reliability, 2026-12-10) ----------
import { stubFetch, json as stubJson } from "./fetch-stub.mjs";

test("writeAtomic: a write that fails keeps the old file and leaves no temp file behind", async () => {
  const { writeAtomic } = await import("./lib.mjs");
  const { mkdtempSync, mkdirSync, readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-atomic-fail-"));
  const target = join(dir, "resources.json");
  mkdirSync(target); // fault: the rename onto it fails (a folder can't be replaced by a file)
  assert.throws(() => writeAtomic(target, "new"));
  assert.ok(statSync(target).isDirectory(), "the old entry is untouched");
  assert.deepEqual(readdirSync(dir), ["resources.json"], "no .tmp file is left next to it");
});

test("runBackgroundOrCancel: a job still running at the time limit is cancelled and its worst case stays held", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  const { runBackgroundOrCancel, budgetLeft } = await import("./lib.mjs");
  const net = stubFetch([
    [/\/responses\/r5\/cancel$/, () => stubJson({ id: "r5", status: "cancelled" })],
    [/\/responses$/, () => stubJson({ id: "r5", status: "queued" })],
  ]);
  try {
    const before = budgetLeft();
    const { resp } = await runBackgroundOrCancel({ model: "m" }, { pollSec: 0, maxWaitMin: 0 }, 2.5);
    assert.equal(resp.status, "cancelled", "the caller sees the job was cancelled, not still running");
    assert.deepEqual(net.calls.map((c) => [c.init.method, new URL(c.url).pathname]), [["POST", "/v1/responses"], ["POST", "/v1/responses/r5/cancel"]]);
    assert.ok(Math.abs(before - budgetLeft() - 2.5) < 1e-9, "its unknown cost keeps the worst case out of the budget");
  } finally { net.restore(); }
});

test("runBackgroundOrCancel: polling that gives up cancels the job and holds its worst case; a finished job is left alone", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  const { runBackgroundOrCancel, budgetLeft } = await import("./lib.mjs");
  let net = stubFetch([
    [/\/responses\/r6\/cancel$/, () => stubJson({ id: "r6", status: "cancelled" })],
    [/\/responses\/r6$/, () => stubJson({ error: "busy" }, 503)],
    [/\/responses$/, () => stubJson({ id: "r6", status: "queued" })],
  ]);
  try {
    const before = budgetLeft();
    await assert.rejects(runBackgroundOrCancel({ model: "m" }, { pollSec: 0 }, 1.25), /OpenAI 503/);
    assert.equal(net.calls.at(-1).url, "https://api.openai.com/v1/responses/r6/cancel");
    assert.ok(Math.abs(before - budgetLeft() - 1.25) < 1e-9);
  } finally { net.restore(); }
  net = stubFetch([[/\/responses$/, () => stubJson({ id: "r7", status: "completed" })]]);
  try {
    const before = budgetLeft();
    const { resp } = await runBackgroundOrCancel({ model: "m" }, { pollSec: 0 }, 9);
    assert.equal(resp.status, "completed");
    assert.equal(net.calls.length, 1, "no cancel for a finished job");
    assert.equal(budgetLeft(), before, "a finished job's real cost is recorded by the caller, nothing held");
  } finally { net.restore(); }
});

test("runBackgroundOrCancel: a cancel that fails is logged, and the worst case is still held", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  const { runBackgroundOrCancel, budgetLeft } = await import("./lib.mjs");
  const net = stubFetch([
    [/\/cancel$/, () => stubJson({ error: "down" }, 500)],
    [/\/responses$/, () => stubJson({ id: "r8", status: "in_progress" })],
  ]);
  try {
    const before = budgetLeft();
    const { resp } = await runBackgroundOrCancel({ model: "m" }, { pollSec: 0, maxWaitMin: 0 }, 0.75);
    assert.equal(resp.status, "in_progress");
    assert.ok(Math.abs(before - budgetLeft() - 0.75) < 1e-9);
  } finally { net.restore(); }
});

test("scoreBatch: a 429 rate limit is tried once more after its Retry-After; a 2nd 429 fails the batch", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // fetch is stubbed: never the real key
  const { scoreBatch } = await import("./score.mjs");
  const limited = () => new Response(JSON.stringify({ error: "rate limit" }), { status: 429, headers: { "retry-after": "0" } });
  const ok = () => stubJson({ id: "s1", model: "m", usage: { input_tokens: 10, output_tokens: 10 }, output: [{ type: "message", content: [{ type: "output_text", text: '{"items":[{"url":"https://example.com/a","keep":true,"score":9}]}' }] }] });
  const batch = [{ url: "https://example.com/a", title: "A", source: "hn", signal: 1 }];
  let net = stubFetch([[/\/responses$/, (u, i, n) => (n === 0 ? limited() : ok())]]);
  try {
    assert.deepEqual(await scoreBatch(batch, { date: "2026-12-10" }), [{ url: "https://example.com/a", keep: true, score: 9 }]);
    assert.equal(net.calls.length, 2);
  } finally { net.restore(); }
  net = stubFetch([[/\/responses$/, limited]]);
  try {
    await assert.rejects(scoreBatch(batch, { date: "2026-12-10" }), /OpenAI 429/);
    assert.equal(net.calls.length, 2, "1 retry only: the daily job never loops on a rate limit");
  } finally { net.restore(); }
});

test("writeLedgerCsv: from= writes only the rows after an earlier save, so a checkpoint never duplicates a paid call", async () => {
  const { record, writeLedgerCsv, ledgerRows } = await import("./lib.mjs");
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const file = join(mkdtempSync(join(tmpdir(), "academy-ledger-from-")), "ledger.csv");
  record("deep", { id: "resp_deep", model: "m", usage: { output_tokens: 100 } }, "soonest");
  const saved = writeLedgerCsv("2026-12-10", file, ledgerRows().length - 1);
  assert.equal(saved, ledgerRows().length);
  record("score", { id: "resp_score", model: "m", usage: { output_tokens: 100 } }, "soonest");
  writeLedgerCsv("2026-12-10", file, saved);
  const rows = readFileSync(file, "utf8").trimEnd().split("\n").slice(1).map((l) => l.split(",")[2]);
  assert.deepEqual(rows, ["resp_deep", "resp_score"], "each paid call once, in order");
});

test("guard: research scripts write data files only through writeAtomic, and backfill saves paid lists before scoring", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { ROOT } = await import("./lib.mjs");
  for (const f of readdirSync(join(ROOT, "research")).filter((n) => n.endsWith(".mjs") && !n.endsWith(".test.mjs") && n !== "lib.mjs")) {
    const src = readFileSync(join(ROOT, "research", f), "utf8");
    // The only plain write allowed is the GitHub step output, appended with flag "a".
    for (const m of src.matchAll(/writeFileSync\(([^;]*)/g)) assert.match(m[1], /GITHUB_OUTPUT[\s\S]*flag: "a"/, `${f}: use writeAtomic, not writeFileSync(${m[1].slice(0, 40)}`);
  }
  const back = readFileSync(join(ROOT, "research", "backfill.mjs"), "utf8");
  const checkpoint = back.indexOf("saveCheckpoint(");
  assert.ok(checkpoint > 0 && checkpoint < back.indexOf("scoreBatch(batch"), "the paid deep lists are on disk before scoring starts");
  for (const f of ["run.mjs", "backfill.mjs"]) assert.match(readFileSync(join(ROOT, "research", f), "utf8"), /runBackgroundOrCancel\(/, `${f}: a deep job it stops waiting for is cancelled`);
});

test("TC-388 openai ignores blank Retry-After, treats non-JSON 200 as transient for polling, runBackground honors poll Retry-After, getText retries 429 with Retry-After, and run.mjs checkpoints ledger after deepReport", async () => {
  process.env.OPENAI_API_KEY = "test-key-not-real";
  const { openai, getText, ROOT } = await import("./lib.mjs");
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");

  // 1. Blank Retry-After header must not coerce to retryAfterSec: 0.
  globalThis.fetch = async () => new Response("rate limited", { status: 429, headers: { "retry-after": "   " } });
  await assert.rejects(openai("GET", "/responses/r1"), (e) => e.status === 429 && e.retryAfterSec === undefined);

  // 2. Non-JSON 200 OK during background polling is retried instead of aborting the paid job, and 429 Retry-After is honored.
  let calls = 0;
  const answers = [
    () => json({ id: "r9", status: "queued" }),
    () => new Response("<html>502 Bad Gateway</html>", { status: 200 }),
    () => new Response(JSON.stringify({ error: "rate limit" }), { status: 429, headers: { "retry-after": "0.06" } }),
    () => json({ id: "r9", status: "completed" }),
  ];
  const times = [];
  globalThis.fetch = async () => { times.push(Date.now()); return answers[calls++](); };
  const { resp } = await runBackground({ model: "m" }, { pollSec: 0 });
  assert.equal(resp.status, "completed");
  assert.equal(calls, 4, "non-JSON 200 and 429 during polling are both retried");
  assert.ok(times[3] - times[2] >= 45, `poll after 429 Retry-After: 0.06 waited ${times[3] - times[2]} ms, expected >= 45 ms`);

  // 3. getText retries HTTP 429 once when Retry-After is within cap.
  let gCalls = 0;
  globalThis.fetch = async () => (gCalls++ === 0
    ? new Response("slow down", { status: 429, headers: { "retry-after": "0" } })
    : new Response("ok-body", { status: 200 }));
  assert.equal(await getText("https://example.com/feed"), "ok-body");
  assert.equal(gCalls, 2);

  // 4. run.mjs checkpoints writeLedgerCsv right after deepReport() and appends remaining rows with from=.
  const runSrc = readFileSync(join(ROOT, "research", "run.mjs"), "utf8");
  const deepIdx = runSrc.indexOf("await deepReport()");
  const scoreIdx = runSrc.indexOf("scoreWithinBudget(");
  const checkpointIdx = runSrc.indexOf("writeLedgerCsv(DATE)", deepIdx);
  assert.ok(deepIdx > 0 && checkpointIdx > deepIdx && checkpointIdx < scoreIdx, "run.mjs must checkpoint writeLedgerCsv(DATE) after deepReport() before scoring");
  assert.match(runSrc, /writeLedgerCsv\(DATE,\s*undefined,\s*ledgerSaved\)/, "run.mjs must pass from=ledgerSaved on final writeLedgerCsv");
});
