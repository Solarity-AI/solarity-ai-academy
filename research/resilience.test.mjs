// Unit tests: passing network errors must not lose a paid research job or drop a good link.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { runBackground, transient } from "./lib.mjs";
import { alive } from "./score.mjs";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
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
