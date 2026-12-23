// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The weekly run's steps between the paid OpenAI calls: the deep report's link list, the shortlist, the budgeted
// scoring loop and scoreBatch's failure paths. OpenAI is a fetch stub here: nothing calls a paid or real API.
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CFG, spent, record } from "./lib.mjs";
import { parseDeepReport, shortlist, scoreWithinBudget, scoreBatch, SECURITY_SCOPE, SOURCE_CAPS, mergeDailyReport } from "./score.mjs";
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

test("run cap: scoring stops before a batch whose worst case would pass the budget, and a failed batch is skipped", async (t) => {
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
  assert.ok(net.calls[1].body.input.includes(SECURITY_SCOPE), "the scorer knows what belongs to security engineers");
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

test("TC-277 mergeDailyReport preserves earlier same-day briefs and accumulates added counts and cost", () => {
  const firstStats = "\n\n---\n\n**Run stats:** 100 candidates · 15 added.\n\n**Added today:**\n\n- [First](https://example.com/1) (engineers): Good.\n";
  const secondStats = "\n\n---\n\n**Run stats:** 80 candidates · 8 added.\n\n**Added today:**\n\n- [Second](https://example.com/2) (marketers): Also good.\n";
  const firstDeep = "# AI Daily Brief: 2026-12-15\n\n## Top 3 today\n\n- **First headline.** Details.";
  const secondDeep = "# AI Daily Brief: 2026-12-15\n\n## Top 3 today\n\n- **Second headline.** Details.";

  // 1st run on a fresh date.
  const r1 = mergeDailyReport({
    reports: [{ date: "2026-12-13", file: "reports/2026-12-13.md", added: 2, costUsd: 0.56, deep: true }],
    existingMarkdown: "",
    date: "2026-12-15",
    deepMarkdown: firstDeep,
    stats: firstStats,
    added: 15,
    costUsd: 0.82,
  });
  assert.equal(r1.reports.length, 2);
  assert.deepEqual(r1.reports[0], { date: "2026-12-15", file: "reports/2026-12-15.md", added: 15, costUsd: 0.82, deep: true });
  assert.equal(r1.markdown, firstDeep + firstStats);

  // 2nd run on the same date with a 2nd deep brief: accumulates added + cost and appends Later update without losing 1st brief.
  const r2 = mergeDailyReport({
    reports: r1.reports,
    existingMarkdown: r1.markdown,
    date: "2026-12-15",
    deepMarkdown: secondDeep,
    stats: secondStats,
    added: 8,
    costUsd: 0.65,
  });
  assert.equal(r2.reports.length, 2, "no duplicate date in reports.json");
  assert.deepEqual(r2.reports[0], { date: "2026-12-15", file: "reports/2026-12-15.md", added: 23, costUsd: 1.47, deep: true });
  assert.ok(r2.markdown.startsWith("# AI Daily Brief: 2026-12-15\n\n## Top 3 today\n\n- **First headline.**"), "1st brief stays at the top so RSS summary stays stable");
  assert.match(r2.markdown, /## Later update[\s\S]*### Top 3 today[\s\S]*Second headline/);
  assert.match(r2.markdown, /https:\/\/example\.com\/1/);
  assert.match(r2.markdown, /https:\/\/example\.com\/2/);

  // 2nd run on the same date WITHOUT a deep brief never overwrites an existing deep brief with the fallback message.
  const r3 = mergeDailyReport({
    reports: r1.reports,
    existingMarkdown: r1.markdown,
    date: "2026-12-15",
    deepMarkdown: null,
    stats: secondStats,
    added: 3,
    costUsd: 0.12,
  });
  assert.deepEqual(r3.reports[0], { date: "2026-12-15", file: "reports/2026-12-15.md", added: 18, costUsd: 0.94, deep: true });
  assert.doesNotMatch(r3.markdown, /No research report/);
  assert.match(r3.markdown, /First headline/);
  assert.match(r3.markdown, /## Later update/);
  assert.match(r3.markdown, /https:\/\/example\.com\/2/);

  // A later deep brief replaces an earlier non-deep fallback while preserving accumulated added + cost.
  const fallback = mergeDailyReport({ reports: [], existingMarkdown: "", date: "2026-12-16", deepMarkdown: null, stats: firstStats, added: 4, costUsd: 0.2 });
  assert.equal(fallback.reports[0].deep, false);
  assert.match(fallback.markdown, /^# AI Weekly Brief: 2026-12-16\n\nNo research report this week/);
  const promoted = mergeDailyReport({ reports: fallback.reports, existingMarkdown: fallback.markdown, date: "2026-12-16", deepMarkdown: secondDeep, stats: secondStats, added: 5, costUsd: 0.5 });
  assert.deepEqual(promoted.reports[0], { date: "2026-12-16", file: "reports/2026-12-16.md", added: 9, costUsd: 0.7, deep: true });
  assert.doesNotMatch(promoted.markdown, /No research report/);
  assert.match(promoted.markdown, /Second headline/);
  assert.match(promoted.markdown, /https:\/\/example\.com\/1/);
});

test("TC-321 parseDeepReport keeps earlier json code examples, scoreBatch prefers fenced JSON over prose braces, and parseBackfillList drops bad entries", async () => {
  // 1. Brief with an example ```json block in Try this today + trailing cited links block.
  const twoBlocks = [
    "# AI Daily Brief: 2026-12-16",
    "",
    "## Try this today",
    "",
    "```json",
    '{"mode": "eval"}',
    "```",
    "",
    "```json",
    JSON.stringify([{ url: "https://example.com/cited", title: "Cited", audience: ["engineers"], why: "Real pick." }]),
    "```",
  ].join("\n");
  const parsed = parseDeepReport(twoBlocks, "2026-12-16");
  assert.equal(parsed.problem, null);
  assert.match(parsed.markdown, /\{"mode": "eval"\}/, "example json block inside the brief stays intact");
  assert.deepEqual(parsed.links.map((l) => l.url), ["https://example.com/cited"]);

  // 2. scoreBatch schema-free fallback with braces in prose before fenced JSON.
  const resp = scored([]);
  resp.output[0].content[0].text = 'Here are the {scored} items:\n```json\n{"items":[{"url":"https://example.com/a","keep":true,"score":9}]}\n```';
  net = stubFetch([[/api\.openai\.com\/v1\/responses$/, () => json(resp)]]);
  const items = await scoreBatch(batch, { date: "2026-12-16" });
  assert.deepEqual(items, [{ url: "https://example.com/a", keep: true, score: 9 }]);
  net.restore();

  // 3. parseBackfillList tolerates mixed/null items without throwing away valid paid results.
  const { parseBackfillList } = await import("./backfill.mjs");
  assert.equal(typeof parseBackfillList, "function", "backfill.mjs exports parseBackfillList");
  const backText = 'Notes:\n```json\n{"ignored": true}\n```\n```json\n[null, {"title":"no url"}, {"url":"https://example.com/good","title":"Good","level":"beginner","why":"Useful"}]\n```';
  assert.deepEqual(parseBackfillList(backText, "engineers"), [
    { url: "https://example.com/good", title: "Good", source: "backfill/engineers", signal: 1000, text: "Useful (level: beginner; role: engineers)" },
  ]);
});

test("TC-336 mergeDailyReport matches standalone HR lines, and run.mjs skips zero-change writes, escapes Added this week links, dedupes known URLs, and uses the 3-role prompt", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { ROOT } = await import("./lib.mjs");
  // 1. Existing fallback with inline "---" before the standalone horizontal rule.
  const existing = "# AI Daily Brief: 2026-12-16\n\nNo report (pass `---` to test).\n\n---\n\n**Run stats:** 10 candidates · 1 added.\n";
  const merged = mergeDailyReport({
    reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.1, deep: false }],
    existingMarkdown: existing,
    date: "2026-12-16",
    deepMarkdown: "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Shipped.**",
    stats: "\n\n---\n\n**Run stats:** 20 candidates · 2 added.\n",
    added: 2,
    costUsd: 0.5,
  });
  const earlier = merged.markdown.split("## Earlier update")[1] || "";
  assert.doesNotMatch(earlier, /pass `---` to test/, "inline --- must not split Earlier update prematurely");
  assert.match(earlier, /\*\*Run stats:\*\* 10 candidates · 1 added\./);

  // 2. run.mjs exports formatRunStats safely without executing main, escapes Markdown links, guards zero-change writes, and uses 3 roles.
  const { formatRunStats, deepPrompt } = await import("./run.mjs");
  assert.equal(typeof formatRunStats, "function", "run.mjs exports formatRunStats without running CLI on import");
  const stats = formatRunStats({
    allCount: 5,
    sourceCount: 2,
    shortCount: 3,
    added: [{ title: "Guide [v2]", url: "https://example.com/a_(b)", audience: ["engineers"], why: "Useful." }],
    model: "test-model",
    spentUsd: 0.25,
    budgetUsd: 5,
  });
  assert.match(stats, /- \[Guide \\\[v2\\\]\]\(https:\/\/example\.com\/a_%28b%29\)/, "Added this week escapes brackets in titles and parens in URLs");
  assert.match(stats, /\$0\.25 of \$5 run budget\.\n\n\*\*Added this week:\*\*\n/, "the cap is per run, the list per week");

  const runSrc = readFileSync(join(ROOT, "research", "run.mjs"), "utf8");
  assert.match(runSrc, /if\s*\(known\.has\(normUrl\(r\.url\)\)\)\s*continue;/, "run.mjs skips already-known URLs before link check");
  assert.match(runSrc, /if\s*\(!DRY\s*&&\s*\(deep\s*\|\|\s*added\.length\)\)/, "run.mjs skips writing resources.json/publish on zero-change runs");
  assert.match(deepPrompt("2026-12-28"), /^3 concrete, copyable tips or prompts: 1 for software engineers, 1 for marketing engineers .*, 1 for security engineers /m, "the prompt asks for 1 tip per role");
});

test("shortlist: 1 busy feed never takes every place of its source, and each feed's best items go first", () => {
  const feed = (name, n, signal) => Array.from({ length: n }, (_, i) => cand(`https://${name}.example/${i}`, `rss/${name}`, signal - i / 100));
  const out = shortlist([...feed("busy", 25, 90), ...feed("a", 2, 80), ...feed("b", 3, 70), ...feed("c", 1, 70)], new Set());
  const of = (name) => out.filter((x) => x.source === `rss/${name}`).map((x) => x.url);
  assert.equal(out.length, SOURCE_CAPS.rss);
  assert.deepEqual(["busy", "a", "b", "c"].map((name) => of(name).length), [14, 2, 3, 1]);
  assert.deepEqual(of("busy"), Array.from({ length: 14 }, (_, i) => `https://busy.example/${i}`), "the busy feed's 14 best");
});

test("TC-366 shortlist prefers highest-signal/deep duplicate over earlier low-signal collector copy and backfill pre-filters with isHttps", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { ROOT } = await import("./lib.mjs");
  const cands = [
    ...Array.from({ length: 24 }, (_, i) => ({ url: `https://example.com/rss-${i}`, source: "rss/blog", signal: 100 - i })),
    { url: "https://example.com/shared-pick", source: "rss/blog", signal: 40 },
    null,
    { url: "https://example.com/no-source", signal: 50 },
    { url: "https://example.com/shared-pick?utm_source=deep", source: "deep", signal: 1000 },
  ];
  const out = shortlist(cands, new Set());
  const shared = out.find((x) => x.url.startsWith("https://example.com/shared-pick"));
  assert.ok(shared, "paid deep-research pick must not be shadowed and dropped by an earlier low-signal RSS duplicate");
  assert.equal(shared.source, "deep", "highest-signal deep copy wins deduplication");
  assert.ok(out.some((x) => x.url === "https://example.com/no-source"), "entry without source is handled safely");

  const backfillSrc = readFileSync(join(ROOT, "research", "backfill.mjs"), "utf8");
  assert.match(backfillSrc, /isHttps\(x\??\.url\)/, "backfill.mjs pre-filters candidates with isHttps before paying for scoring");
});

test("TC-413 shortlist handles prototype-named sources safely without crashing or inheriting SOURCE_CAPS", () => {
  const out = shortlist([
    { url: "https://example.com/c1", source: "constructor", signal: 50 },
    { url: "https://example.com/c2", source: "toString/feed", signal: 40 },
    { url: "https://example.com/c3", source: "__proto__", signal: 30 },
  ], new Set());
  assert.equal(out.length, 3, "prototype-named sources group safely and apply the default cap");
});

test("TC-423 slug trims trailing hyphens after slicing to 60 chars and backfill rejects Object.prototype role names", async () => {
  const { slug } = await import("./score.mjs");
  const s = slug(`${"a".repeat(59)} next`);
  assert.equal(s, "a".repeat(59), "slug must not end with a trailing hyphen after 60-char truncation");
  assert.equal(s.endsWith("-"), false);

  const { parseRoles, ROLES } = await import("./backfill.mjs");
  assert.equal(typeof parseRoles, "function", "backfill.mjs exports parseRoles");
  assert.deepEqual(parseRoles(), { roles: ["engineers", "marketers", "security"], badRoles: [] }, "every role by default");
  assert.ok(ROLES.security.includes(SECURITY_SCOPE), "the security pass gets the same scope as the brief");
  assert.deepEqual(parseRoles("engineers,marketers"), { roles: ["engineers", "marketers"], badRoles: [] });
  assert.deepEqual(parseRoles("engineers,toString,constructor"), { roles: ["engineers", "toString", "constructor"], badRoles: ["toString", "constructor"] });
});

test("TC-438 parseDeepReport and parseBackfillList parse uppercase and spaced JSON code fences", async () => {
  const { parseBackfillList } = await import("./backfill.mjs");
  const deepUpper = `# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n- Item.\n\n\`\`\`JSON\n[{"url":"https://example.com/u","title":"Upper","audience":["engineers"],"why":"Fast."}]\n\`\`\`\n`;
  const parsed = parseDeepReport(deepUpper, "2026-12-16");
  assert.equal(parsed.problem, null, "uppercase ```JSON fence is parsed cleanly");
  assert.equal(parsed.links.length, 1);
  assert.doesNotMatch(parsed.markdown, /```JSON/, "uppercase JSON link block is removed from published brief");

  const bfUpper = `Here is the list:\n\`\`\` JSON\n[{"url":"https://example.com/bf","title":"BF","level":"beginner","why":"Good."}]\n\`\`\``;
  const bf = parseBackfillList(bfUpper, "engineers");
  assert.ok(Array.isArray(bf) && bf.length === 1 && bf[0].url === "https://example.com/bf", "backfill parses uppercase/spaced ``` JSON fence");
});

test("TC-451 scoreBatch parses valid raw JSON directly so an item summary mentioning a JSON code block never drops the batch", async () => {
  const payload = {
    items: [{
      url: "https://example.com/a",
      keep: true,
      score: 9,
      title: "Fence guide",
      summary: "Shows ```json {}``` inside structured prompts.",
    }],
  };
  net = stubFetch([[/\/responses$/, () => json({ id: "resp_raw", model: "m", status: "completed", usage: { input_tokens: 100, output_tokens: 50 }, output_text: JSON.stringify(payload) })]]);
  const items = await scoreBatch([cand("https://example.com/a", "hn")], { date: "2026-12-16" });
  assert.equal(items.length, 1, "raw JSON response is parsed directly without being hijacked by a fenced snippet inside a string");
  assert.equal(items[0].title, "Fence guide");
});

test("TC-456 mergeDailyReport demotes ## headings to ### without mutating ## comments inside fenced code blocks", () => {
  const merged = mergeDailyReport({
    reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.5, deep: true }],
    existingMarkdown: "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n- Earlier.\n",
    date: "2026-12-16",
    deepMarkdown: "# AI Daily Brief: 2026-12-16\n\n## Try this today\n\n```bash\n## bash comment stays 2 hashes\necho ok\n```\n",
    stats: "\n\n---\n\n**Run stats:** second.\n",
    added: 0,
    costUsd: 0.2,
  });
  assert.match(merged.markdown, /### Try this today/, "real ## heading is demoted to ###");
  assert.match(merged.markdown, /```bash\n## bash comment stays 2 hashes\n/, "## comment inside fenced code block is preserved unchanged");
});

test("TC-504 collectSources isolates partial warnings and total source failures without losing healthy sources", async () => {
  const { collectSources } = await import("./run.mjs");
  const { all, counts } = await collectSources({
    since: 1700000000,
    sources: {
      healthy: async () => [{ url: "https://example.com/a", title: "A", source: "healthy", signal: 10 }],
      partial: async ({ warn }) => {
        warn("sub1: HTTP 429");
        return [{ url: "https://example.com/b", title: "B", source: "partial", signal: 5 }];
      },
      broken: async () => { throw new Error("HTTP 403 forbidden"); },
    },
  });
  assert.deepEqual(all.map((x) => x.url), ["https://example.com/a", "https://example.com/b"]);
  assert.equal(counts.healthy, 1);
  assert.match(counts.partial, /^1 \(1 failed, first: sub1: HTTP 429\)$/);
  assert.match(counts.broken, /^failed \(HTTP 403 forbidden\)$/);
});

test("weekly run: collectors look back over the whole week, and 1 run adds up to 30 resources", async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { collectSources, runDaily } = await import("./run.mjs");
  let asked;
  await collectSources({ sources: { hn: async ({ since }) => { asked = since; return []; } } });
  const days = (Date.now() / 1000 - asked) / 86400;
  assert.ok(days >= 7 && days < 9, `looks back ${days} days`);

  const cap = CFG.dailyBudgetUsd;
  const dir = mkdtempSync(join(tmpdir(), "academy-weekly-cap-"));
  t.after(() => { CFG.dailyBudgetUsd = cap; rmSync(dir, { recursive: true, force: true }); });
  CFG.dailyBudgetUsd = spent() + 5;
  writeFileSync(join(dir, "resources.json"), JSON.stringify({ updated: "2026-12-21", resources: [] }));
  // 35 good items: 15 from Hacker News and 20 from feeds, the most those 2 sources send to scoring.
  const urls = Array.from({ length: 35 }, (_, i) => `https://example.com/${i}`);
  net = stubFetch([[/api\.openai\.com\/v1\/responses$/, () => json(scored(urls.map((url, i) => ({
    url, keep: true, score: 9, title: `Pick ${i}`, publisher: "Ex", audience: ["security"], type: "guide", level: "beginner", pricing: "free", summary: "S.", why: "W.", tags: ["ai"],
  }))))]]);
  const res = await runDaily({
    date: "2026-12-28", dry: true, skipDeep: true, libFile: join(dir, "resources.json"), checkAlive: async () => true,
    sources: { hn: async () => urls.slice(0, 15).map((u) => cand(u, "hn")), rss: async () => urls.slice(15).map((u) => cand(u, "rss/x")) },
  });
  assert.equal(res.short.length, 35);
  assert.equal(res.added.length, 30);
});

test("TC-504 runDaily orchestrates deep report, scoring, link checks, MAX_NEW cap, zero-change guard, ledger checkpoint and GITHUB_OUTPUT", async (t) => {
  const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { runDaily } = await import("./run.mjs");

  const origBudget = CFG.dailyBudgetUsd;
  const origGhOut = process.env.GITHUB_OUTPUT;
  const dir = mkdtempSync(join(tmpdir(), "academy-run-daily-"));
  t.after(() => {
    CFG.dailyBudgetUsd = origBudget;
    if (origGhOut === undefined) delete process.env.GITHUB_OUTPUT;
    else process.env.GITHUB_OUTPUT = origGhOut;
    rmSync(dir, { recursive: true, force: true });
  });

  const makeSandbox = (sub) => {
    const root = join(dir, sub);
    mkdirSync(join(root, "docs", "data"), { recursive: true });
    mkdirSync(join(root, "docs", "reports"), { recursive: true });
    const files = {
      libFile: join(root, "docs", "data", "resources.json"),
      repDir: join(root, "docs", "reports"),
      indexFile: join(root, "docs", "data", "reports.json"),
      feedFile: join(root, "docs", "feed.xml"),
      readmeFile: join(root, "README.md"),
      briefsFile: join(root, "docs", "briefs.xml"),
      ledgerFile: join(root, "ledger.csv"),
      ghOut: join(root, "github-output.txt"),
    };
    writeFileSync(files.libFile, JSON.stringify({
      updated: "2026-12-15",
      resources: [{
        id: "existing-guide",
        title: "Existing Guide",
        url: "https://example.com/existing",
        publisher: "Example",
        audience: ["engineers"],
        type: "guide",
        level: "beginner",
        pricing: "free",
        summary: "Existing.",
        why: "Already curated.",
        tags: ["ai"],
        added: "2026-12-15",
      }],
    }, null, 2));
    writeFileSync(files.readmeFile, "# Academy\n\n## Suggest a resource\n");
    return files;
  };

  // 1. Full happy path: deep report + collector + scoring + dead-link drop + MAX_NEW cap + atomic publish + ledger + GITHUB_OUTPUT.
  const f1 = makeSandbox("full");
  CFG.dailyBudgetUsd = spent() + 5;
  process.env.GITHUB_OUTPUT = f1.ghOut;
  const deepMd = `# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Deep Pick shipped.** Details.\n\n\`\`\`json\n${JSON.stringify([
    { url: "https://example.com/deep-1", title: "Deep 1", audience: ["engineers"], why: "Deep pick." },
  ])}\n\`\`\`\n`;
  let openAiCalls = 0;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, () => {
      openAiCalls++;
      if (openAiCalls === 1) {
        return json({
          id: "resp_deep_504",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 1000, output_tokens: 400 },
          output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text: deepMd }] }],
        });
      }
      return json({
        id: "resp_score_504",
        model: "gpt-test",
        status: "completed",
        usage: { input_tokens: 500, output_tokens: 300 },
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              items: [
                { url: "https://example.com/deep-1", keep: true, score: 10, title: "Deep Pick", publisher: "Deep", audience: ["engineers"], type: "guide", level: "intermediate", pricing: "free", summary: "Deep summary.", why: "Deep why.", tags: ["agents"] },
                { url: "https://example.com/dead-link", keep: true, score: 9, title: "Dead Pick", publisher: "Dead", audience: ["engineers"], type: "tool", level: "beginner", pricing: "free", summary: "Dead summary.", why: "Dead why.", tags: ["tools"] },
                { url: "https://example.com/live-2", keep: true, score: 9, title: "Live Two", publisher: "Live", audience: ["marketers"], type: "course", level: "beginner", pricing: "free", summary: "Live 2.", why: "Why 2.", tags: ["seo"] },
                { url: "https://example.com/capped-3", keep: true, score: 8, title: "Capped Three", publisher: "Cap", audience: ["everyone"], type: "docs", level: "advanced", pricing: "free", summary: "Capped.", why: "Over cap.", tags: ["mcp"] },
              ],
            }),
          }],
        }],
      });
    }],
  ]);
  const res1 = await runDaily({
    date: "2026-12-16",
    ...f1,
    maxNew: 2,
    deepOpts: { pollSec: 0, maxWaitMin: 1, window: "2h", worstInputTokens: 10000, maxOutputTokens: 2000, maxToolCalls: 2 },
    sources: {
      hn: async () => [
        { url: "https://example.com/existing", title: "Dup", source: "hn", signal: 200 },
        { url: "https://example.com/dead-link", title: "Dead", source: "hn", signal: 150 },
        { url: "https://example.com/live-2", title: "Live 2", source: "hn", signal: 120 },
        { url: "https://example.com/capped-3", title: "Cap 3", source: "hn", signal: 110 },
      ],
    },
    checkAlive: async (u) => !u.includes("dead-link"),
  });
  net.restore();
  assert.equal(res1.added.length, 2, "MAX_NEW=2 caps additions after dropping dead-link");
  assert.deepEqual(res1.added.map((r) => r.url), ["https://example.com/deep-1", "https://example.com/live-2"]);
  const savedLib = JSON.parse(readFileSync(f1.libFile, "utf8"));
  assert.equal(savedLib.updated, "2026-12-16");
  assert.equal(savedLib.resources.length, 3);
  assert.ok(existsSync(join(f1.repDir, "2026-12-16.md")), "daily brief markdown written");
  assert.ok(existsSync(f1.feedFile) && existsSync(f1.briefsFile), "RSS feeds published");
  assert.match(readFileSync(f1.readmeFile, "utf8"), /3 resources in the library/, "README library block updated");
  const ledgerLines = readFileSync(f1.ledgerFile, "utf8").trimEnd().split("\n");
  assert.equal(ledgerLines.length, 3, "ledger has header + deep-report checkpoint + score row without duplication");
  assert.match(ledgerLines[1], /deep-report,resp_deep_504/);
  assert.match(ledgerLines[2], /score,resp_score_504/);
  assert.match(readFileSync(f1.ghOut, "utf8"), /^date=2026-12-16\nadded=2\ncost=\d+\.\d{2}\n$/m, "GITHUB_OUTPUT written");

  // 2. Budget guard skips deep report when worst-case exceeds budgetLeft(), and zero-change run writes no files.
  const f2 = makeSandbox("zero-change");
  delete process.env.GITHUB_OUTPUT;
  CFG.dailyBudgetUsd = spent() + 0.01;
  net = stubFetch([]); // zero OpenAI calls allowed when worst case exceeds budget
  const beforeLib = readFileSync(f2.libFile, "utf8");
  const res2 = await runDaily({
    date: "2026-12-16",
    ...f2,
    sources: { hn: async () => [{ url: "https://example.com/new-item", title: "New", source: "hn", signal: 100 }] },
    checkAlive: async () => true,
  });
  net.restore();
  assert.equal(res2.deep, null, "deep report skipped when worst-case exceeds budgetLeft()");
  assert.equal(res2.added.length, 0);
  assert.equal(readFileSync(f2.libFile, "utf8"), beforeLib, "zero-change run does not rewrite resources.json");
  assert.equal(existsSync(f2.indexFile), false, "zero-change run writes no reports.json");
  assert.equal(existsSync(f2.ledgerFile), false, "zero-change run with 0 paid calls writes no ledger");
});

test("TC-509 applyShortlist validates input, filters and dedupes entries, updates library atomically, and skips writes when nothing is new", async (t) => {
  const { mkdtempSync, readFileSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { applyShortlist } = await import("./backfill.mjs");

  const dir = mkdtempSync(join(tmpdir(), "academy-apply-509-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const libFile = join(dir, "resources.json");
  const initialLib = {
    updated: "2026-12-15",
    resources: [{
      id: "known-one",
      title: "Known One",
      url: "https://example.com/known",
      publisher: "Example",
      audience: ["engineers"],
      type: "guide",
      level: "beginner",
      pricing: "free",
      summary: "Known.",
      why: "Already in library.",
      tags: ["ai"],
      added: "2026-12-15",
    }],
  };
  writeFileSync(libFile, JSON.stringify(initialLib, null, 2));

  assert.throws(() => applyShortlist(join(dir, "missing.json"), { libFile, publishFn: () => {} }), /cannot read shortlist/i);
  const badFile = join(dir, "bad.json");
  writeFileSync(badFile, JSON.stringify({ stage: "incomplete" }));
  assert.throws(() => applyShortlist(badFile, { libFile, publishFn: () => {} }), /has no kept list/i);

  // Valid shortlist with a known URL, an http URL, a low-score item, and a duplicate valid URL.
  const validItem = {
    url: "https://example.com/fresh-1",
    keep: true,
    score: 9,
    title: "Fresh Backfill Guide",
    publisher: "Example",
    audience: ["engineers"],
    type: "guide",
    level: "intermediate",
    pricing: "free",
    summary: "Hands-on guide.",
    why: "Directly useful.",
    tags: ["agents"],
  };
  const shortlistFile = join(dir, "backfill-2026-12-16.json");
  writeFileSync(shortlistFile, JSON.stringify({
    kept: [
      { ...validItem, url: "https://www.example.com/known/?utm_source=x" },
      { ...validItem, url: "http://insecure.example/x" },
      { ...validItem, url: "https://example.com/low", score: 6 },
      { ...validItem, url: "https://www.example.com/fresh-1/", score: 8 },
      validItem,
    ],
  }));

  let published = 0;
  const applied = applyShortlist(shortlistFile, { date: "2026-12-16", libFile, publishFn: () => { published++; } });
  assert.equal(applied.added.length, 1, "only 1 unique valid new https 8+ entry is added");
  assert.equal(applied.added[0].score, 9, "highest-scored copy wins deduplication");
  assert.equal(applied.total, 2);
  assert.equal(published, 1, "publish runs once when new entries are added");
  const updatedLib = JSON.parse(readFileSync(libFile, "utf8"));
  assert.equal(updatedLib.updated, "2026-12-16");
  assert.deepEqual(updatedLib.resources.map((r) => r.url), ["https://example.com/known", "https://example.com/fresh-1"]);

  // Re-applying the exact same shortlist adds 0 items and skips writing/publishing.
  const before = readFileSync(libFile, "utf8");
  const second = applyShortlist(shortlistFile, { date: "2026-12-17", libFile, publishFn: () => { published++; } });
  assert.equal(second.added.length, 0);
  assert.equal(published, 1, "zero-new apply does not republish");
  assert.equal(readFileSync(libFile, "utf8"), before, "zero-new apply leaves resources.json untouched");
});

test("TC-509 runBackfill runs parallel deep passes under budget holds, checkpoints before scoring, filters dead links, and handles budget/parse failures", async (t) => {
  const { mkdtempSync, readFileSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { runBackfill } = await import("./backfill.mjs");

  const origBudget = CFG.dailyBudgetUsd;
  const dir = mkdtempSync(join(tmpdir(), "academy-backfill-509-"));
  t.after(() => {
    CFG.dailyBudgetUsd = origBudget;
    rmSync(dir, { recursive: true, force: true });
  });

  const libFile = join(dir, "resources.json");
  writeFileSync(libFile, JSON.stringify({
    updated: "2026-12-15",
    resources: [{ id: "known", title: "Known", url: "https://example.com/known", audience: ["engineers"], type: "guide", level: "beginner", pricing: "free", summary: "K.", why: "K.", tags: ["ai"], added: "2026-12-15" }],
  }));

  // 1. Happy path: 2 roles run in parallel, dedupe cross-role/known/non-https, checkpoint before score, drop dead link, write ledger without dupes.
  const out1 = join(dir, "backfill-full.json");
  const ledger1 = join(dir, "ledger-full.csv");
  CFG.dailyBudgetUsd = spent() + 5;
  let scoreCalls = 0;
  let checkpointAtScore = null;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, (url, init) => {
      const body = JSON.parse(init.body);
      const step = body.metadata?.step;
      if (step === "backfill-engineers") {
        return json({
          id: "resp_bf_eng",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 1000, output_tokens: 300 },
          output: [{
            type: "message",
            content: [{
              type: "output_text",
              text: "```json\n" + JSON.stringify([
                { url: "https://example.com/known", title: "Known", level: "beginner", why: "Dup." },
                { url: "http://plain.example/drop", title: "Http", level: "beginner", why: "Not https." },
                { url: "https://example.com/alive-pick", title: "Alive Pick", level: "beginner", why: "Great." },
                { url: "https://example.com/dead-pick", title: "Dead Pick", level: "intermediate", why: "Dead." },
              ]) + "\n```",
            }],
          }],
        });
      }
      if (step === "backfill-marketers") {
        return json({
          id: "resp_bf_mkt",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 900, output_tokens: 200 },
          output: [{
            type: "message",
            content: [{
              type: "output_text",
              text: "```json\n" + JSON.stringify([
                { url: "https://www.example.com/alive-pick/?utm_source=x", title: "Cross-role dup", level: "beginner", why: "Dup." },
                { url: "https://example.com/mkt-pick", title: "Mkt Pick", level: "advanced", why: "Useful." },
              ]) + "\n```",
            }],
          }],
        });
      }
      scoreCalls++;
      checkpointAtScore = JSON.parse(readFileSync(out1, "utf8"));
      return json({
        id: "resp_bf_score",
        model: "gpt-test",
        status: "completed",
        usage: { input_tokens: 400, output_tokens: 200 },
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              items: [
                { url: "https://example.com/alive-pick", keep: true, score: 9, title: "Alive Pick", publisher: "Ex", audience: ["engineers"], type: "guide", level: "beginner", pricing: "free", summary: "Alive.", why: "Great.", tags: ["ai"] },
                { url: "https://example.com/dead-pick", keep: true, score: 9, title: "Dead Pick", publisher: "Ex", audience: ["engineers"], type: "tool", level: "intermediate", pricing: "free", summary: "Dead.", why: "Dead.", tags: ["ai"] },
                { url: "https://example.com/mkt-pick", keep: true, score: 8, title: "Mkt Pick", publisher: "Ex", audience: ["marketers"], type: "course", level: "advanced", pricing: "free", summary: "Mkt.", why: "Useful.", tags: ["seo"] },
              ],
            }),
          }],
        }],
      });
    }],
  ]);

  const res1 = await runBackfill({
    date: "2026-12-16",
    roles: ["engineers", "marketers"],
    libFile,
    outFile: out1,
    ledgerFile: ledger1,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 10000, maxOutputTokens: 2000, maxToolCalls: 2 },
    scoreOpts: { maxOutputTokens: 2000 },
    checkAlive: async (u) => !u.includes("dead-pick"),
  });
  net.restore();

  assert.equal(scoreCalls, 1);
  assert.equal(checkpointAtScore?.stage, "deep research saved; scoring not finished", "checkpoint written to disk before scoreBatch starts");
  assert.equal(checkpointAtScore?.candidates?.length, 3, "checkpoint saves the 3 fresh deduped https candidates");
  assert.equal(res1.found, 6);
  assert.equal(res1.fresh, 3);
  assert.deepEqual(res1.kept.map((r) => r.url), ["https://example.com/alive-pick", "https://example.com/mkt-pick"]);
  const savedFinal = JSON.parse(readFileSync(out1, "utf8"));
  assert.equal(savedFinal.stage, undefined, "final shortlist replaces interim checkpoint stage");
  assert.equal(savedFinal.kept.length, 2);
  const ledgerLines = readFileSync(ledger1, "utf8").trimEnd().split("\n");
  assert.equal(ledgerLines.length, 4, "ledger has header + 2 deep passes + 1 score row without duplication");

  // 2. Budget hold caps parallel passes to 1 role, and scoring budget stop skips scoring without losing the paid checkpoint.
  const out2 = join(dir, "backfill-budget.json");
  const ledger2 = join(dir, "ledger-budget.csv");
  // Reserve per role: (10000*8 + 2000*40)/1e6 + 0 = $0.16 -> budget $0.20 allows 1st role only, holds out 2nd role, and stops before $0.58 scoring batch.
  CFG.dailyBudgetUsd = spent() + 0.2;
  const startedSteps = [];
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, (url, init) => {
      const step = JSON.parse(init.body).metadata?.step;
      startedSteps.push(step);
      return json({
        id: "resp_bf_single",
        model: "gpt-test",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 100 },
        output: [{ type: "message", content: [{ type: "output_text", text: '```json\n[{"url":"https://example.com/held","title":"Held","level":"beginner","why":"W."}]\n```' }] }],
      });
    }],
  ]);
  const res2 = await runBackfill({
    date: "2026-12-16",
    roles: ["engineers", "marketers"],
    libFile,
    outFile: out2,
    ledgerFile: ledger2,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 10000, maxOutputTokens: 2000, maxToolCalls: 0 },
    scoreOpts: { maxOutputTokens: 14000 },
    checkAlive: async () => true,
  });
  net.restore();
  assert.deepEqual(startedSteps, ["backfill-engineers"], "budget hold stops the 2nd parallel pass and budget guard stops scoring");
  assert.equal(res2.found, 1);
  assert.equal(res2.scored, 0);
  assert.deepEqual(res2.kept, []);

  // 3. Unparseable deep output and scoring HTTP 500 error degrade cleanly without throwing.
  const out3 = join(dir, "backfill-err.json");
  const ledger3 = join(dir, "ledger-err.csv");
  CFG.dailyBudgetUsd = spent() + 5;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, (url, init) => {
      const step = JSON.parse(init.body).metadata?.step;
      if (step === "backfill-engineers") {
        return json({
          id: "resp_bf_noparse",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 100, output_tokens: 50 },
          output: [{ type: "message", content: [{ type: "output_text", text: "No JSON block here." }] }],
        });
      }
      if (step === "backfill-marketers") {
        return json({
          id: "resp_bf_err_cand",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 100, output_tokens: 50 },
          output: [{ type: "message", content: [{ type: "output_text", text: '```json\n[{"url":"https://example.com/err-cand","title":"Err","level":"beginner","why":"W."}]\n```' }] }],
        });
      }
      return json({ error: "scoring outage" }, 500);
    }],
  ]);
  const res3 = await runBackfill({
    date: "2026-12-16",
    roles: ["engineers", "marketers"],
    libFile,
    outFile: out3,
    ledgerFile: ledger3,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 10000, maxOutputTokens: 2000, maxToolCalls: 0 },
    scoreOpts: { maxOutputTokens: 2000 },
    checkAlive: async () => true,
  });
  net.restore();
  assert.equal(res3.found, 1, "unparseable engineers pass yields 0 while marketers pass still contributes 1");
  assert.equal(res3.scored, 0, "500 scoring error is caught and logged without crashing");
  assert.deepEqual(res3.kept, []);
});

test("TC-573 runDaily skip/error/dry/merge paths and backfill raw-JSON/error recovery behave deterministically", async (t) => {
  const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { runDaily } = await import("./run.mjs");
  const { parseBackfillList, runBackfill } = await import("./backfill.mjs");

  const origBudget = CFG.dailyBudgetUsd;
  const dir = mkdtempSync(join(tmpdir(), "academy-branch-573-"));
  t.after(() => {
    CFG.dailyBudgetUsd = origBudget;
    rmSync(dir, { recursive: true, force: true });
  });

  const makeBox = (sub) => {
    const root = join(dir, sub);
    mkdirSync(join(root, "docs", "data"), { recursive: true });
    mkdirSync(join(root, "docs", "reports"), { recursive: true });
    const f = {
      libFile: join(root, "docs", "data", "resources.json"),
      repDir: join(root, "docs", "reports"),
      indexFile: join(root, "docs", "data", "reports.json"),
      feedFile: join(root, "docs", "feed.xml"),
      readmeFile: join(root, "README.md"),
      briefsFile: join(root, "docs", "briefs.xml"),
      ledgerFile: join(root, "ledger.csv"),
    };
    writeFileSync(f.libFile, JSON.stringify({ updated: "2026-12-15", resources: [] }, null, 2));
    writeFileSync(f.readmeFile, "# Academy\n\n## Suggest a resource\n");
    return f;
  };

  // 1. runDaily with noAi: true skips all OpenAI calls and writes nothing.
  const fNoAi = makeBox("no-ai");
  CFG.dailyBudgetUsd = spent() + 5;
  net = stubFetch([]);
  const rNoAi = await runDaily({
    date: "2026-12-16",
    noAi: true,
    ...fNoAi,
    sources: { hn: async () => [{ url: "https://example.com/hn1", title: "HN 1", source: "hn", signal: 100 }] },
  });
  net.restore();
  assert.equal(rNoAi.deep, null);
  assert.deepEqual(rNoAi.added, []);
  assert.equal(rNoAi.short.length, 1);

  // 2. runDaily catches deepReport HTTP 500 error cleanly and still scores collector items, while dry: true writes no files.
  const fDry = makeBox("dry-deep-err");
  CFG.dailyBudgetUsd = spent() + 5;
  let callN = 0;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, () => {
      callN++;
      if (callN === 1) return json({ error: "deep outage" }, 500);
      return json({
        id: "resp_score_dry",
        model: "gpt-test",
        status: "completed",
        usage: { input_tokens: 200, output_tokens: 100 },
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              items: [{ url: "https://example.com/dry-ok", keep: true, score: 9, title: "Dry OK", publisher: "Ex", audience: ["engineers"], type: "guide", level: "beginner", pricing: "free", summary: "S.", why: "W.", tags: ["ai"] }],
            }),
          }],
        }],
      });
    }],
  ]);
  const rDry = await runDaily({
    date: "2026-12-16",
    dry: true,
    ...fDry,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 1000, maxOutputTokens: 500, maxToolCalls: 0 },
    sources: { hn: async () => [{ url: "https://example.com/dry-ok", title: "Dry OK", source: "hn", signal: 90 }] },
    checkAlive: async () => true,
  });
  net.restore();
  assert.equal(rDry.deep, null, "failed deep report degrades to null instead of throwing");
  assert.equal(rDry.added.length, 1);
  assert.equal(existsSync(fDry.indexFile), false, "dry: true writes no reports.json");
  assert.equal(existsSync(fDry.ledgerFile), false, "dry: true writes no ledger.csv");

  // 3. runDaily handles non-completed deep report status ("cancelled") and existing same-day report merge with deep parse problem.
  const fMerge = makeBox("merge-problem");
  writeFileSync(fMerge.indexFile, JSON.stringify({ reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.2, deep: true }] }));
  writeFileSync(join(fMerge.repDir, "2026-12-16.md"), "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Earlier.**\n");
  CFG.dailyBudgetUsd = spent() + 5;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, () => json({
      id: "resp_deep_nolinks",
      model: "gpt-test",
      status: "completed",
      usage: { input_tokens: 200, output_tokens: 100 },
      output: [{ type: "message", content: [{ type: "output_text", text: "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Second.**" }] }],
    })],
  ]);
  const rMerge = await runDaily({
    date: "2026-12-16",
    ...fMerge,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 1000, maxOutputTokens: 500, maxToolCalls: 0 },
    sources: { hn: async () => [] },
  });
  net.restore();
  assert.ok(rMerge.deep && rMerge.deep.links.length === 0, "deep report without json block still publishes markdown");
  assert.match(readFileSync(join(fMerge.repDir, "2026-12-16.md"), "utf8"), /## Later update[\s\S]*Second\./);

  const fCancel = makeBox("deep-cancelled");
  CFG.dailyBudgetUsd = spent() + 5;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, () => json({ id: "resp_cancelled", model: "gpt-test", status: "cancelled", usage: { input_tokens: 100, output_tokens: 0 }, output: [] })],
  ]);
  const rCancel = await runDaily({
    date: "2026-12-16",
    ...fCancel,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 1000, maxOutputTokens: 500, maxToolCalls: 0 },
    sources: { hn: async () => [] },
  });
  net.restore();
  assert.equal(rCancel.deep, null, "non-completed deep report returns null without publishing a brief");

  // 4. parseBackfillList covers raw JSON array fallback, broken JSON, non-array JSON, and null input; runBackfill isolates a throwing pass.
  assert.deepEqual(
    parseBackfillList('Results: [{"url":"https://example.com/raw","title":"Raw","level":"beginner","why":"Good"}]', "engineers"),
    [{ url: "https://example.com/raw", title: "Raw", source: "backfill/engineers", signal: 1000, text: "Good (level: beginner; role: engineers)" }],
  );
  assert.equal(parseBackfillList("```json\n[{broken\n```", "engineers"), null);
  assert.equal(parseBackfillList('```json\n{"not":"array"}\n```', "engineers"), null);
  assert.equal(parseBackfillList(null, "engineers"), null);

  const bfBox = makeBox("bf-err");
  const bfOut = join(dir, "bf-err.json");
  const bfLedger = join(dir, "bf-err.csv");
  CFG.dailyBudgetUsd = spent() + 5;
  net = stubFetch([
    [/api\.openai\.com\/v1\/responses$/, (url, init) => {
      const step = JSON.parse(init.body).metadata?.step;
      if (step === "backfill-engineers") return json({ error: "pass error" }, 500);
      if (step === "backfill-marketers") {
        return json({
          id: "resp_bf_ok",
          model: "gpt-test",
          status: "completed",
          usage: { input_tokens: 100, output_tokens: 50 },
          output: [{ type: "message", content: [{ type: "output_text", text: '```json\n[{"url":"https://example.com/survive","title":"Survive","level":"beginner","why":"OK"}]\n```' }] }],
        });
      }
      return json({
        id: "resp_bf_sc",
        model: "gpt-test",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 50 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items: [{ url: "https://example.com/survive", keep: true, score: 9, title: "Survive", publisher: "Ex", audience: ["marketers"], type: "guide", level: "beginner", pricing: "free", summary: "S.", why: "OK", tags: ["seo"] }] }) }] }],
      });
    }],
  ]);
  const rBf = await runBackfill({
    date: "2026-12-16",
    roles: ["engineers", "marketers"],
    libFile: bfBox.libFile,
    outFile: bfOut,
    ledgerFile: bfLedger,
    deepOpts: { pollSec: 0, maxWaitMin: 1, worstInputTokens: 1000, maxOutputTokens: 500, maxToolCalls: 0 },
    scoreOpts: { maxOutputTokens: 500 },
    checkAlive: async () => true,
  });
  net.restore();
  assert.equal(rBf.found, 1, "throwing engineers pass does not abort marketers pass");
  assert.deepEqual(rBf.kept.map((x) => x.url), ["https://example.com/survive"]);
});
