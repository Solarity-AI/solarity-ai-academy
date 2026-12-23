// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The generated feed and README block must match the library, and checking them must write nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { publish, briefSummary } from "./publish.mjs";
import { ROOT } from "./lib.mjs";

const files = [join(ROOT, "docs", "feed.xml"), join(ROOT, "README.md"), join(ROOT, "docs", "briefs.xml")];
const mtimes = () => files.map((f) => statSync(f).mtimeMs);

test("feed.xml, briefs.xml and the README library block are up to date with resources.json and reports.json", () => {
  const before = mtimes();
  assert.deepEqual(publish({ write: false }), []);
  assert.deepEqual(mtimes(), before);
});

test("--help prints usage and writes nothing", () => {
  const before = mtimes();
  const run = spawnSync(process.execPath, [join(ROOT, "research", "publish.mjs"), "--help"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Usage: node research\/publish\.mjs/);
  assert.deepEqual(mtimes(), before);
});

test("the feed names itself and gives each audience its own category", () => {
  const feed = readFileSync(join(ROOT, "docs", "feed.xml"), "utf8");
  assert.match(feed, /<atom:link href="[^"]+feed\.xml" rel="self" type="application\/rss\+xml"\/>/);
  assert.doesNotMatch(feed, /<category>[^<]*,[^<]*<\/category>/);
});

test("on a made-up library: the feed keeps the newest 50, escapes XML, and the README block lists 10 per role", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-publish-"));
  const roles = ["engineers", "marketers", "security"];
  const day = (i) => `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`;
  const resources = Array.from({ length: 55 }, (_, i) => ({ id: `r${i}`, title: `Resource ${String(i).padStart(2, "0")}`, url: `https://example.com/${i}`, audience: [roles[i % 3]], why: `Why ${i}.`, summary: `What ${i}.`, added: day(i) }));
  resources.push({ id: "tricky", title: `Tools & <Tricks> "for" everyone's | table`, url: "https://example.com/a_(b)", audience: ["everyone"], why: "R&D <fast>", summary: "x", added: "2026-12-31" });
  // No briefs here (the reports index is missing): the briefs feed is written empty, never to the real docs/briefs.xml.
  const f = { libFile: join(dir, "resources.json"), feedFile: join(dir, "feed.xml"), readmeFile: join(dir, "README.md"), reportsFile: join(dir, "data", "reports.json"), briefsFile: join(dir, "briefs.xml") };
  writeFileSync(f.libFile, JSON.stringify({ updated: "2026-12-31", resources }));
  writeFileSync(f.feedFile, "");
  writeFileSync(f.readmeFile, "# Academy\r\n\r\nIntro.\r\n\r\n## Suggest a resource\r\n\r\nOpen an issue.\r\n");
  assert.deepEqual(publish({ ...f, write: false }).length, 3, "the 2 feeds and the README start out of date");
  publish(f);
  assert.deepEqual(publish({ ...f, write: false }), [], "a second run finds nothing to change");
  const feed = readFileSync(f.feedFile, "utf8");
  assert.equal(feed.match(/<item>/g).length, 50);
  assert.match(feed, /<item>\s+<title>Tools &amp; &lt;Tricks&gt; &quot;for&quot; everyone&apos;s \| table<\/title>/, "the newest item comes first, escaped");
  assert.doesNotMatch(feed, /<guid isPermaLink="false">r[0-4]<\/guid>/, "the 5 oldest are left out");
  assert.match(feed, /<lastBuildDate>Thu, 31 Dec 2026 12:00:00 GMT<\/lastBuildDate>/);
  const readme = readFileSync(f.readmeFile, "utf8");
  assert.match(readme, /Intro\.\n\n<!-- LIBRARY:START -->\n## Newest resources\n\n56 resources in the library · updated 2026-12-31/, "the block goes in before Suggest a resource");
  assert.match(readme, /<!-- LIBRARY:END -->\n\n## Suggest a resource/);
  const sections = readme.split("### ").slice(1);
  assert.deepEqual(sections.map((s) => s.split("\n")[0]), ["Software engineers", "Marketing engineers", "Security engineers"], "1 section per role, in this order");
  for (const s of sections) {
    assert.equal(s.match(/^\| \[/gm).length, 10, s.split("\n")[0]);
    assert.ok(s.includes(String.raw`| [Tools & \<Tricks\> "for" everyone's \| table](https://example.com/a_%28b%29) | R&D \<fast\> | 2026-12-31 |`), "an everyone resource is in every role's list, escaped");
  }
});

// Growth pass (top10-growth, 2026-12-10): "Subscribe with RSS" on the briefs page gave a feed of library resources only.
test("the briefs feed has 1 item per brief, newest first, each linking to that brief's own address", async () => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-briefs-"));
  mkdirSync(join(dir, "data"));
  mkdirSync(join(dir, "reports"));
  // 32 briefs, 2026-12-02 back to 2026-11-01, newest first as reports.json keeps them.
  const days = Array.from({ length: 32 }, (_, i) => new Date(Date.UTC(2026, 11, 2 - i)).toISOString().slice(0, 10));
  const reports = days.map((date, i) => ({ date, file: `reports/${date}.md`, added: i === 0 ? 1 : 3, costUsd: 0.5, deep: true }));
  writeFileSync(join(dir, "data", "reports.json"), JSON.stringify({ reports }));
  // Written with Windows line endings, as a checkout on Windows may have them.
  writeFileSync(join(dir, "reports", "2026-12-02.md"), ["# AI Daily Brief: 2026-12-02", "", "## Top 3 today", "", "- **Tools & <Tricks> ship.** More text.",
    "- **A [linked](https://example.com) `code` pick.** Text.", "", "## Marketers", "", "- **Not a top pick.** Text.", ""].join("\r\n"));
  writeFileSync(join(dir, "resources.json"), JSON.stringify({ updated: "2026-12-02", resources: [{ id: "a", title: "A", url: "https://example.com/a", audience: ["engineers"], why: "W.", summary: "S.", added: "2026-12-02" }] }));
  writeFileSync(join(dir, "README.md"), "# Academy\n\n## Suggest a resource\n");
  const f = { libFile: join(dir, "resources.json"), feedFile: join(dir, "feed.xml"), readmeFile: join(dir, "README.md"), reportsFile: join(dir, "data", "reports.json"), briefsFile: join(dir, "briefs.xml") };
  publish(f);
  assert.deepEqual(publish({ ...f, write: false }), [], "a second run finds nothing to change");
  const feed = readFileSync(f.briefsFile, "utf8");
  assert.equal(feed.match(/<item>/g).length, 30, "the newest 30 briefs");
  assert.match(feed, /<atom:link href="https:\/\/academy\.solarityai\.com\/briefs\.xml" rel="self"/);
  assert.match(feed, /<item>\s+<title>AI Daily Brief: Wednesday, December 2, 2026<\/title>\s+<link>https:\/\/academy\.solarityai\.com\/reports\.html\?date=2026-12-02<\/link>/, "the newest brief comes first and links to its own address");
  assert.match(feed, /<description>Tools &amp; &lt;Tricks&gt; ship\. A linked code pick\. 1 resource added to the library\.<\/description>/, "the Top 3 leads as escaped plain text, then the count");
  assert.doesNotMatch(feed, /Not a top pick/);
  assert.match(feed, /<description>3 resources added to the library\.<\/description>/, "a brief whose file is missing still gets an item");
  assert.match(feed, /<lastBuildDate>Wed, 02 Dec 2026 12:00:00 GMT<\/lastBuildDate>/);
  assert.doesNotMatch(feed, /date=2026-11-0[12]</, "the 2 oldest are left out");
  // The real briefs feed: every brief in the index is an item, and the briefs page subscribes to it.
  const real = readFileSync(join(ROOT, "docs", "briefs.xml"), "utf8");
  const index = JSON.parse(readFileSync(join(ROOT, "docs", "data", "reports.json"), "utf8")).reports;
  assert.equal((real.match(/<item>/g) || []).length, Math.min(30, index.length));
  const page = readFileSync(join(ROOT, "docs", "reports.html"), "utf8");
  assert.match(page, /<a href="briefs\.xml">Subscribe with RSS<\/a>/, "the briefs page's Subscribe link is the briefs feed");
  assert.match(page, /<link rel="alternate" type="application\/rss\+xml" title="[^"]+" href="briefs\.xml">/);
  assert.equal(briefSummary("", 0), "0 resources added to the library.");
});

test("each brief keeps its own name in the briefs feed: past daily briefs stay daily, weekly ones and briefs with no heading or file say weekly", async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-brief-titles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "data"));
  mkdirSync(join(dir, "reports"));
  const briefs = {
    "2026-12-28": "# AI Weekly Brief: 2026-12-28\r\n\r\n## Top 3 this week\r\n",
    "2026-12-22": "\uFEFF# AI Daily Brief: 2026-12-22\n\n## Top 3 today\n",
    "2026-12-21": "No heading here.\n",
    "2026-12-20": null, // its file is missing
  };
  for (const [date, md] of Object.entries(briefs)) if (md) writeFileSync(join(dir, "reports", `${date}.md`), md);
  writeFileSync(join(dir, "data", "reports.json"), JSON.stringify({ reports: Object.keys(briefs).map((date) => ({ date, file: `reports/${date}.md`, added: 1, costUsd: 0.5, deep: true })) }));
  writeFileSync(join(dir, "resources.json"), JSON.stringify({ updated: "2026-12-28", resources: [] }));
  writeFileSync(join(dir, "README.md"), "# Academy\n\n## Suggest a resource\n");
  publish({ libFile: join(dir, "resources.json"), feedFile: join(dir, "feed.xml"), readmeFile: join(dir, "README.md"), reportsFile: join(dir, "data", "reports.json"), briefsFile: join(dir, "briefs.xml") });
  const feed = readFileSync(join(dir, "briefs.xml"), "utf8");
  assert.deepEqual([...feed.matchAll(/<item>\s+<title>([^<]+)</g)].map((m) => m[1]), [
    "AI Weekly Brief: Monday, December 28, 2026",
    "AI Daily Brief: Tuesday, December 22, 2026",
    "AI Weekly Brief: Monday, December 21, 2026",
    "AI Weekly Brief: Sunday, December 20, 2026",
  ]);
  assert.match(feed, /<channel>\s+<title>[^<]*AI Weekly Brief<\/title>/);
  assert.match(feed, /<description>A weekly AI research brief for software engineers, marketing engineers and security engineers:/);
  // The real feed: every item has a title with a name, and the briefs from before the weekly run stay daily.
  const real = [...readFileSync(join(ROOT, "docs", "briefs.xml"), "utf8").matchAll(/<item>\s+<title>(AI \w+ Brief): [^<]+<\/title>\s+<link>[^<]*date=([\d-]+)</g)];
  assert.equal(real.length, Math.min(30, JSON.parse(readFileSync(join(ROOT, "docs", "data", "reports.json"), "utf8")).reports.length));
  for (const [, name, date] of real) if (date <= "2026-12-22") assert.equal(name, "AI Daily Brief", `${date} keeps its daily name`);
});

test("the deep-research prompt asks for a weekly brief: the last 7 days, 1 section per role in order, the security scope word for word", async () => {
  const { deepPrompt } = await import("./run.mjs");
  const prompt = deepPrompt("2026-12-28");
  assert.deepEqual(prompt.match(/^#+ .+$/gm), ["# AI Weekly Brief: 2026-12-28", "## Top 3 this week", "## Software engineers", "## Marketing engineers", "## Security engineers", "## Try this week"]);
  assert.match(prompt, /^Today is 2026-12-28\./);
  assert.match(prompt, /Research the last 7 days on the web/);
  assert.match(prompt, /about 1,200 words/);
  assert.doesNotMatch(prompt, /daily|48 hours/i);
  assert.ok(prompt.includes('"audience": ["engineers"|"marketers"|"security"]'), "the cited links may name the 3 roles");
  assert.ok(prompt.includes("Security engineers: people who secure AI systems and use AI in security work. Wanted: primary guidance on AI application and agent security, prompt injection, model and data supply chain, AI red teaming and evals, detection and response for AI systems, AI in security operations, AI risk standards and law. Not wanted: exploit recipes for real targets, vendor ads without method, news without a lesson."), "the security scope");
});

test("a weekly run writes the brief of that Monday with 3 role sections, in order, and names it weekly in the feed even when the report's own heading is off", async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { CFG, spent } = await import("./lib.mjs");
  const { stubFetch, json } = await import("./fetch-stub.mjs");
  const { runDaily } = await import("./run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "academy-weekly-brief-"));
  const env = { OPENAI_API_KEY: process.env.OPENAI_API_KEY, GITHUB_OUTPUT: process.env.GITHUB_OUTPUT }, cap = CFG.dailyBudgetUsd;
  process.env.OPENAI_API_KEY = "test-key-not-real"; // never the real key: the stub answers every request
  delete process.env.GITHUB_OUTPUT;
  CFG.dailyBudgetUsd = spent() + 5;
  const pick = (name) => `- **${name}** ([source](https://example.com/${name.toLowerCase()})): what it is, and 1 way to use it.`;
  const report = ["# AI Weekly Brief, week of December 28", "", "## Top 3 this week", "- **A model shipped.** Details.", "", "## Software engineers", pick("Coder"), "", "## Marketing engineers", pick("Video"), "", "## Security engineers", pick("Shield"), "", "## Try this week", "1. Try it.", ""].join("\n");
  const net = stubFetch([[/api\.openai\.com\/v1\/responses$/, () => json({ id: "resp_weekly", model: "gpt-test", status: "completed", usage: { input_tokens: 1000, output_tokens: 400 }, output: [{ type: "message", content: [{ type: "output_text", text: report }] }] })]]);
  t.after(() => {
    net.restore();
    CFG.dailyBudgetUsd = cap;
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "docs", "data"), { recursive: true });
  mkdirSync(join(dir, "docs", "reports"));
  const at = (...p) => join(dir, ...p);
  writeFileSync(at("docs", "data", "resources.json"), JSON.stringify({ updated: "2026-12-22", resources: [] }));
  writeFileSync(at("README.md"), "# Academy\n\n## Suggest a resource\n");
  await runDaily({
    date: "2026-12-28", sources: {}, checkAlive: async () => true, deepOpts: { pollSec: 0, maxWaitMin: 1 },
    libFile: at("docs", "data", "resources.json"), repDir: at("docs", "reports"), indexFile: at("docs", "data", "reports.json"),
    feedFile: at("docs", "feed.xml"), readmeFile: at("README.md"), briefsFile: at("docs", "briefs.xml"), ledgerFile: at("ledger.csv"),
  });
  const brief = readFileSync(at("docs", "reports", "2026-12-28.md"), "utf8");
  assert.deepEqual(brief.match(/^## .+$/gm), ["## Top 3 this week", "## Software engineers", "## Marketing engineers", "## Security engineers", "## Try this week"]);
  assert.match(net.calls[0].body.input, /^## Software engineers\n[^#]+## Marketing engineers\n[^#]+## Security engineers\n/m, "the report was asked for with the 3 role sections");
  const feed = readFileSync(at("docs", "briefs.xml"), "utf8");
  assert.deepEqual([...feed.matchAll(/<item>\s+<title>([^<]+)</g)].map((m) => m[1]), ["AI Weekly Brief: Monday, December 28, 2026"]);
});

test("the research run is scheduled once a week: 5 weeks give 5 Mondays, 7 days apart", () => {
  const crons = [...readFileSync(join(ROOT, ".github", "workflows", "daily-research.yml"), "utf8").matchAll(/^\s*- cron:\s*(.+)$/gm)].map((m) => m[1].match(/^["']([^"']+)["']/)?.[1]);
  assert.equal(crons.length, 1, "exactly 1 cron");
  const fields = crons[0].split(" ");
  assert.equal(fields.length, 5);
  for (const f of fields) assert.match(f, /^(\*|\d+)$/, `cron field ${f} is not a plain number or *, which is all this test reads`);
  const [minute, hour, dayOfMonth, month, weekday] = fields;
  assert.equal(dayOfMonth, "*", "with a day of the month set too, cron fires on either day");
  const hit = (field, value) => field === "*" || Number(field) === value;
  const start = Date.UTC(2026, 11, 23);
  const fires = Array.from({ length: 35 * 24 * 60 }, (_, i) => new Date(start + i * 60000))
    .filter((d) => hit(minute, d.getUTCMinutes()) && hit(hour, d.getUTCHours()) && hit(month, d.getUTCMonth() + 1) && hit(weekday, d.getUTCDay()));
  assert.equal(fires.length, 5, "5 runs in 5 weeks");
  assert.deepEqual(fires.map((d) => d.getUTCDay()), [1, 1, 1, 1, 1], "each on a Monday");
  assert.deepEqual(fires.slice(1).map((d, i) => (d - fires[i]) / 86400000), [7, 7, 7, 7], "7 days apart");
});

test("briefSummary falls back to the opening sentence when Top 3 bullets have no bold lead, and every real feed item carries a headline", () => {
  const md = [
    "# AI Daily Brief: 2026-12-15",
    "",
    "## Top 3 today",
    "",
    "- [Tool 1.7.0](https://example.com/1) shipped with **safe** output. Extra sentence.",
    "- [Tool 2.1.3](https://example.com/2) added `/eval`. More detail.",
    "",
    "## Software engineers",
    "",
    "- **Ignored.**",
  ].join("\n");
  assert.equal(
    briefSummary(md, 2),
    "Tool 1.7.0 shipped with safe output. Tool 2.1.3 added /eval. 2 resources added to the library.",
  );
  const real = readFileSync(join(ROOT, "docs", "briefs.xml"), "utf8");
  for (const [, desc] of real.matchAll(/<item>[\s\S]*?<description>([^<]+)<\/description>/g)) {
    assert.doesNotMatch(desc, /^\d+ resources? added to the library\.$/, `briefs.xml item missing Top 3 summary: ${desc}`);
  }
});

test("TC-296 briefSummary parses * and numbered bullets, keeps snake_case and paren URLs clean, and publish.mjs rejects unknown flags", () => {
  const md = [
    "# AI Daily Brief: 2026-12-16",
    "",
    "## Top 3 today",
    "",
    "* **Use `creative_id` with [Wiki](https://en.wikipedia.org/wiki/Prompt_(AI)).** More text.",
    "1. **Numbered *pick* shipped.** Details.",
  ].join("\n");
  assert.equal(
    briefSummary(md, 2),
    "Use creative_id with Wiki. Numbered pick shipped. 2 resources added to the library.",
  );
  const before = mtimes();
  const bad = spawnSync(process.execPath, [join(ROOT, "research", "publish.mjs"), "--chekc"], { encoding: "utf8" });
  assert.equal(bad.status, 1, "unknown flag must exit 1 without rewriting feeds");
  assert.match(bad.stderr, /unknown flag --chekc/);
  assert.deepEqual(mtimes(), before, "unknown flag leaves feed and README untouched");
});

test("TC-336 publish preserves literal $&, $$ and $' in README and strips illegal XML 1.0 control characters from feeds", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-publish-336-"));
  mkdirSync(join(dir, "data"));
  mkdirSync(join(dir, "reports"));
  const f = {
    libFile: join(dir, "resources.json"),
    feedFile: join(dir, "feed.xml"),
    readmeFile: join(dir, "README.md"),
    reportsFile: join(dir, "data", "reports.json"),
    briefsFile: join(dir, "briefs.xml"),
  };
  writeFileSync(f.libFile, JSON.stringify({
    updated: "2026-12-16",
    resources: [{
      id: "dollar-ctrl",
      title: "Save $$ with $& and $' tokens\x00\x07",
      url: "https://example.com/dollar",
      audience: ["everyone"],
      why: "Keep $& literal\x0B\x1F.",
      summary: "No control\x08 bytes.",
      added: "2026-12-16",
    }],
  }));
  writeFileSync(f.reportsFile, JSON.stringify({ reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.5, deep: true }] }));
  writeFileSync(join(dir, "reports", "2026-12-16.md"), "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Clean\x0C feed\x00.** Details.\n");
  writeFileSync(f.readmeFile, "# Academy\n\nIntro.\n\n## Suggest a resource\n\nOpen an issue.\n");

  // Run twice: 1st inserts before "## Suggest a resource", 2nd replaces <!-- LIBRARY:START -->...<!-- LIBRARY:END -->.
  publish(f);
  publish(f);
  const readme = readFileSync(f.readmeFile, "utf8");
  assert.match(readme, /Save \$\$ with \$& and \$' tokens/, "README keeps literal $$, $&, $' without JS replacement expansion");
  assert.doesNotMatch(readme, /## Suggest a resource[\s\S]*## Suggest a resource/, "no duplicated heading from $& expansion");
  assert.equal((readme.match(/<!-- LIBRARY:START -->/g) || []).length, 1, "exactly 1 LIBRARY:START marker after 2nd publish");
  assert.deepEqual(publish({ ...f, write: false }), [], "README and feeds stay up to date after publish");

  const illegalXml = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;
  assert.equal(illegalXml.test(readFileSync(f.feedFile, "utf8")), false, "feed.xml contains no illegal XML 1.0 control characters");
  assert.equal(illegalXml.test(readFileSync(f.briefsFile, "utf8")), false, "briefs.xml contains no illegal XML 1.0 control characters");
});

test("TC-423 briefSummary strips consecutive and parenthesized underscore italics while keeping snake_case intact", () => {
  const md = [
    "# AI Daily Brief: 2026-12-16",
    "",
    "## Top 3 today",
    "",
    "- **_Fast_ _clean_ guide (_important_) for `prompt_cache` and my_var.** Details.",
  ].join("\n");
  assert.equal(
    briefSummary(md, 1),
    "Fast clean guide (important) for prompt_cache and my_var. 1 resource added to the library.",
  );
});

test("TC-443 briefSummary unescapes backslash-escaped links and strips URLs from nested-bracket links cleanly", () => {
  const md = [
    "# AI Daily Brief: 2026-12-16",
    "",
    "## Top 3 today",
    "",
    "- **[Guide \\[v2\\]](https://example.com/a) and Tool\\_v2 shipped.** Details.",
    "- **[[2612.00001] Paper Title](https://huggingface.co/papers/2612.00001) published.** More.",
  ].join("\n");
  assert.equal(
    briefSummary(md, 2),
    "Guide [v2] and Tool_v2 shipped. [2612.00001] Paper Title published. 2 resources added to the library.",
  );
});

test("TC-451 publish sorts briefs newest first in briefs.xml and strips illegal XML non-characters and lone surrogates", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-publish-451-"));
  mkdirSync(join(dir, "data"));
  mkdirSync(join(dir, "reports"));
  const f = {
    libFile: join(dir, "resources.json"),
    feedFile: join(dir, "feed.xml"),
    readmeFile: join(dir, "README.md"),
    reportsFile: join(dir, "data", "reports.json"),
    briefsFile: join(dir, "briefs.xml"),
  };
  writeFileSync(f.libFile, JSON.stringify({
    updated: "2026-12-16",
    resources: [{ id: "a", title: "Clean\uFFFE\uD800 Title", url: "https://example.com/a", audience: ["engineers"], why: "W\uFFFF.", summary: "S.", added: "2026-12-16" }],
  }));
  // Deliberately unsorted reports.json: oldest listed before newest.
  writeFileSync(f.reportsFile, JSON.stringify({
    reports: [
      { date: "2026-12-10", file: "reports/2026-12-10.md", added: 1, costUsd: 0.5, deep: true },
      { date: "2026-12-16", file: "reports/2026-12-16.md", added: 2, costUsd: 0.6, deep: true },
    ],
  }));
  writeFileSync(join(dir, "reports", "2026-12-10.md"), "# AI Daily Brief: 2026-12-10\n\n## Top 3 today\n\n- **Older.**\n");
  writeFileSync(join(dir, "reports", "2026-12-16.md"), "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Newer.**\n");
  writeFileSync(f.readmeFile, "# Academy\n\n## Suggest a resource\n");
  publish(f);
  const feed = readFileSync(f.feedFile, "utf8");
  const briefs = readFileSync(f.briefsFile, "utf8");
  assert.doesNotMatch(feed, /[\uFFFE\uFFFF\uD800-\uDFFF]/, "feed.xml strips XML non-characters and lone surrogates");
  assert.match(briefs, /<lastBuildDate>Wed, 16 Dec 2026 12:00:00 GMT<\/lastBuildDate>/, "briefs.xml lastBuildDate uses newest brief even when index is unsorted");
  assert.ok(briefs.indexOf("2026-12-16") < briefs.indexOf("2026-12-10"), "briefs.xml lists newest brief before older brief");
  const reportsJs = readFileSync(join(ROOT, "docs", "reports.js"), "utf8");
  assert.match(reportsJs, /\.sort\(\(a,\s*b\)\s*=>\s*String\(b\.date\)\.localeCompare\(String\(a\.date\)\)\)/, "reports.js sorts briefs newest first");
});

test("TC-463 publish throws clearly when README lacks both LIBRARY markers and Suggest a resource heading", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-publish-463-"));
  const f = {
    libFile: join(dir, "resources.json"),
    feedFile: join(dir, "feed.xml"),
    readmeFile: join(dir, "README.md"),
    reportsFile: join(dir, "data", "reports.json"),
    briefsFile: join(dir, "briefs.xml"),
  };
  writeFileSync(f.libFile, JSON.stringify({ updated: "2026-12-16", resources: [{ id: "a", title: "A", url: "https://example.com/a", audience: ["engineers"], why: "W.", summary: "S.", added: "2026-12-16" }] }));
  writeFileSync(f.readmeFile, "# Academy\n\nNo library markers or suggest section here.\n");
  assert.throws(() => publish({ ...f, write: false }), /LIBRARY:START|Suggest a resource/i, "publish must fail loudly when README has no library anchor");
});

test("TC-468 mdUrl percent-encodes pipe characters so URLs cannot split README Markdown table cells", async () => {
  const { mdUrl } = await import("./publish.mjs");
  assert.equal(mdUrl("https://example.com/search?q=a|b"), "https://example.com/search?q=a%7Cb", "pipe in URL is percent-encoded");
});

test("TC-560 publish CLI --check reports stale files with exit 1 without writing and handles empty library and reports cleanly", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { runPublishCli } = await import("./publish.mjs");

  const dir = mkdtempSync(join(tmpdir(), "academy-publish-560-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "docs", "data"), { recursive: true });
  mkdirSync(join(dir, "docs", "reports"), { recursive: true });
  const f = {
    libFile: join(dir, "docs", "data", "resources.json"),
    feedFile: join(dir, "docs", "feed.xml"),
    readmeFile: join(dir, "README.md"),
    reportsFile: join(dir, "docs", "data", "reports.json"),
    briefsFile: join(dir, "docs", "briefs.xml"),
  };
  writeFileSync(f.libFile, JSON.stringify({ updated: "2026-12-16", resources: [] }));
  writeFileSync(f.reportsFile, JSON.stringify({ reports: [] }));
  writeFileSync(f.feedFile, "stale-feed");
  writeFileSync(f.briefsFile, "stale-briefs");
  writeFileSync(f.readmeFile, "# Academy\n\n## Suggest a resource\n");

  const logs = [];
  const errs = [];
  const publishFn = (opts) => publish({ ...f, ...opts });
  const opts = { publishFn, root: dir, log: (m) => logs.push(m), err: (m) => errs.push(m) };

  // 1. --check on stale files exits 1, names all 3 relative paths, and writes nothing.
  assert.equal(runPublishCli(["--check"], opts), 1);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /out of date: docs\/feed\.xml, README\.md, docs\/briefs\.xml/);
  assert.equal(readFileSync(f.feedFile, "utf8"), "stale-feed", "--check must not overwrite stale feed.xml");
  assert.equal(readFileSync(f.briefsFile, "utf8"), "stale-briefs", "--check must not overwrite stale briefs.xml");
  assert.equal(readFileSync(f.readmeFile, "utf8"), "# Academy\n\n## Suggest a resource\n", "--check must not modify README.md");

  // 2. Write mode regenerates valid empty-catalog outputs, and a follow-up --check exits 0.
  assert.equal(runPublishCli([], opts), 0);
  assert.match(logs.at(-1), /updated/);
  const feed = readFileSync(f.feedFile, "utf8");
  const briefs = readFileSync(f.briefsFile, "utf8");
  const readme = readFileSync(f.readmeFile, "utf8");
  assert.equal((feed.match(/<item>/g) || []).length, 0, "empty library emits 0 feed items");
  assert.match(feed, /<lastBuildDate>Wed, 16 Dec 2026 12:00:00 GMT<\/lastBuildDate>/);
  assert.equal((briefs.match(/<item>/g) || []).length, 0, "empty reports emits 0 brief items");
  assert.match(briefs, /<lastBuildDate>Wed, 16 Dec 2026 12:00:00 GMT<\/lastBuildDate>/, "empty briefs feed falls back lastBuildDate to library updated date");
  assert.match(readme, /0 resources in the library · updated 2026-12-16/);
  assert.match(readme, /### Software engineers[\s\S]*### Marketing engineers[\s\S]*### Security engineers/);

  assert.equal(runPublishCli(["--check"], opts), 0);
  assert.match(logs.at(-1), /up to date/);

  // 3. --help and unknown flags never invoke publishFn.
  let called = 0;
  const guardOpts = { publishFn: () => { called++; return []; }, root: dir, log: (m) => logs.push(m), err: (m) => errs.push(m) };
  assert.equal(runPublishCli(["--help"], guardOpts), 0);
  assert.equal(runPublishCli(["--bogus"], guardOpts), 1);
  assert.match(errs.at(-1), /unknown flag --bogus/);
  assert.equal(called, 0);

  // 4. Real CLI --check exits 0 against the repo without touching tracked files.
  const before = mtimes();
  const realCheck = spawnSync(process.execPath, [join(ROOT, "research", "publish.mjs"), "--check"], { encoding: "utf8", timeout: 30000 });
  assert.equal(realCheck.status, 0, realCheck.stderr);
  assert.match(realCheck.stdout, /up to date/);
  assert.deepEqual(mtimes(), before);
});
