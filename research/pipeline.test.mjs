// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The daily run's steps between the paid OpenAI calls: the deep report's link list, the shortlist, the budgeted
// scoring loop and scoreBatch's failure paths. OpenAI is a fetch stub here: nothing calls a paid or real API.
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CFG, spent, record } from "./lib.mjs";
import { parseDeepReport, shortlist, scoreWithinBudget, scoreBatch, SOURCE_CAPS } from "./score.mjs";
import { stubFetch, json } from "./fetch-stub.mjs";

process.env.OPENAI_API_KEY = "test-key-not-real"; // never the real key: every request below hits the stub
let net;
afterEach(() => net?.restore());
// The failure paths below log ❌ and ⚠ lines on purpose; keep them out of a passing `npm run check` (asserts are unchanged).
beforeEach((t) => { t.mock.method(console, "log", () => {}); });

const report = (block) => `# AI Daily Brief: 2026-12-10\n\n## Top 3 today\n- one\n\n\`\`\`json\n${block}\n\`\`\`\n`;

test("deep report: a good link list becomes deep candidates and leaves the brief without the json block", () => {
  const { markdown, links, problem } = parseDeepReport(report(JSON.stringify([{ url: "https://example.com/a", title: "A", audience: ["engineers", "video"], why: "Use it." }])), "2026-12-10");
  assert.equal(problem, null);
  assert.equal(markdown, "# AI Daily Brief: 2026-12-10\n\n## Top 3 today\n- one");
  assert.deepEqual(links, [{ url: "https://example.com/a", title: "A", source: "deep", signal: 1000, text: "Use it. (audience: engineers, video)", published: "2026-12-10" }]);
});

test("regression: a link list that is not a list of objects is dropped with a note, never a crash after the paid report", () => {
  // Before: run.mjs called deep.links.map(...) and l.audience.join(...) outside any try, so any of these ended the
  // daily run after the deep report was paid for, before the cost ledger and the library were written.
  const { links, problem } = parseDeepReport(report('{"links": [{"url": "https://example.com/a"}]}'), "2026-12-10");
  assert.deepEqual(links, []);
  assert.match(problem, /not a JSON array/);
  const mixed = parseDeepReport(report(JSON.stringify([null, 7, "https://x.example/", { title: "no url" }, { url: 5 }, { url: "https://example.com/b", audience: "marketers" }, { url: "https://example.com/c", audience: [1, "video"], why: 3 }])), "2026-12-10");
  assert.equal(mixed.problem, null);
  assert.deepEqual(mixed.links.map((l) => [l.url, l.text]), [["https://example.com/b", " (audience: marketers)"], ["https://example.com/c", " (audience: video)"]]);
  for (const l of mixed.links) assert.equal(typeof l.title, "string");
});

test("deep report: no json block or broken JSON keeps the brief and adds no links", () => {
  const none = parseDeepReport("# Brief\n\nNo links today.", "2026-12-10");
  assert.deepEqual([none.markdown, none.links], ["# Brief\n\nNo links today.", []]);
  assert.match(none.problem, /no json link block/);
  const broken = parseDeepReport(report('[{"url": "https://example.com/a",'), "2026-12-10");
  assert.deepEqual(broken.links, []);
  assert.match(broken.problem, /not valid JSON/);
});

const cand = (url, source, signal = 1) => ({ url, source, signal, title: url });

test("shortlist: https only, nothing already in the library, 1 per address, capped per source by signal", () => {
  const known = new Set(["example.com/known"]);
  const hn = Array.from({ length: 20 }, (_, i) => cand(`https://hn.example/${i}`, "hn", i));
  const out = shortlist([
    cand("http://plain.example/a", "rss/x"), cand("javascript:alert(1)", "deep"), cand("https://www.example.com/known/?utm_source=x", "deep"),
    cand("https://example.com/new", "reddit/LocalLLaMA", 5), cand("https://www.example.com/new/", "reddit/ClaudeAI", 9),
    cand("https://other.example/x", "somewhere-new"), ...hn,
  ], known);
  assert.deepEqual(out.filter((x) => x.source.startsWith("reddit")).map((x) => x.url), ["https://example.com/new"], "the first copy of an address wins");
  assert.ok(!out.some((x) => !x.url.startsWith("https://")), "no http or javascript link");
  assert.ok(!out.some((x) => x.url.includes("known")), "a library address is never scored again");
  const kept = out.filter((x) => x.source === "hn").map((x) => x.signal);
  assert.equal(kept.length, SOURCE_CAPS.hn);
  assert.deepEqual(kept, [...kept].sort((a, b) => b - a));
  assert.equal(Math.min(...kept), 20 - SOURCE_CAPS.hn, "the highest-signal stories are the ones kept");
  assert.equal(out.filter((x) => x.source === "somewhere-new").length, 1, "an unknown source still gets the default cap");
});

test("daily cap: scoring stops before a batch whose worst case would pass the budget, and a failed batch is skipped", async (t) => {
  const cap = CFG.dailyBudgetUsd;
  t.after(() => { CFG.dailyBudgetUsd = cap; });
  // Each batch of 40 reserves $0.564 (10,500 input + 12,000 output tokens) and really costs $0.30 (7,500 output tokens).
  CFG.dailyBudgetUsd = spent() + 1.2;
  const calls = [];
  const score = async (part, opts) => {
    calls.push({ n: part.length, ...opts });
    record("test-score", { id: `r${calls.length}`, usage: { output_tokens: 7500 } }, "soonest");
    if (calls.length === 2) throw new Error("model answered nonsense");
    return part.map((x) => ({ url: x.url }));
  };
  const cands = Array.from({ length: 200 }, (_, i) => cand(`https://example.com/${i}`, "hn"));
  const kept = await scoreWithinBudget(cands, { date: "2026-12-10", batch: 40, maxOutputTokens: 12000 }, score);
  assert.equal(calls.length, 3, "batches 1-3 fit; batch 4's worst case ($0.564) is more than the $0.30 left");
  assert.equal(kept.length, 80, "batch 2 failed and was skipped, batches 1 and 3 kept");
  assert.ok(spent() <= CFG.dailyBudgetUsd + 1e-9, `spent $${spent()} within the cap`);
  assert.deepEqual(calls[0], { n: 40, date: "2026-12-10", effort: "low", maxOutputTokens: 12000, step: "score" });
});

const scored = (items) => ({ id: "resp_s", model: "m", status: "completed", usage: { input_tokens: 1000, output_tokens: 500 }, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items }) }] }] });
const batch = [cand("https://example.com/a", "hn")];

test("scoreBatch: a model that refuses the JSON schema (400) is asked again without it", async () => {
  net = stubFetch([[/api\.openai\.com\/v1\/responses$/, (url, init, n) => (n === 0 ? json({ error: "schema not supported" }, 400) : json(scored([{ url: "https://example.com/a", keep: true, score: 9 }])))]]);
  const items = await scoreBatch(batch, { date: "2026-12-10", step: "score-test" });
  assert.deepEqual(items, [{ url: "https://example.com/a", keep: true, score: 9 }]);
  assert.equal(net.calls.length, 2);
  assert.equal(net.calls[0].body.text.format.type, "json_schema");
  assert.equal(net.calls[1].body.text, undefined);
  assert.equal(net.calls[1].body.metadata.step, "score-test");
  assert.match(net.calls[1].body.input, /Candidates \(JSON\):\n\[\{"url":"https:\/\/example\.com\/a"/);
});

test("scoreBatch: a server error is not retried, and a truncated answer fails after its cost is counted", async () => {
  net = stubFetch([[/api\.openai\.com/, () => json({ error: "down" }, 500)]]);
  await assert.rejects(scoreBatch(batch, { date: "2026-12-10" }), /OpenAI 500/);
  assert.equal(net.calls.length, 1, "only a 400 gets the second, schema-free try");
  net.restore();
  const before = spent();
  const cut = scored([]);
  cut.output[0].content[0].text = '{"items": [{"url": "https://example.com/a"}, {"keep": tr';
  net = stubFetch([[/api\.openai\.com/, () => json(cut)]]);
  await assert.rejects(scoreBatch(batch, { date: "2026-12-10" }), SyntaxError);
  assert.ok(spent() > before, "the paid call is on the ledger even though its answer was unusable");
});

test("scoreBatch: an answer with no JSON or with items that are not a list scores nothing", async () => {
  for (const text of ["I could not score these.", '{"items": {"url": "https://example.com/a"}}', '{"items": "none"}']) {
    const resp = scored([]);
    resp.output[0].content[0].text = text;
    net = stubFetch([[/api\.openai\.com/, () => json(resp)]]);
    assert.deepEqual(await scoreBatch(batch, { date: "2026-12-10" }), [], text);
    net.restore();
  }
});
