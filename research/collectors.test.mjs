// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The free collectors on hand-written API answers (fetch stub, no network): each source's fields, its time window,
// and the items it must skip. `since` is fixed, so nothing here depends on today's date.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib.mjs";
import { hn, reddit, github, papers, youtube, rss, eachQuery } from "./collectors.mjs";
import { shortlist, SOURCE_CAPS } from "./score.mjs";
import { stubFetch, json, text } from "./fetch-stub.mjs";

const since = Date.UTC(2026, 11, 9, 0, 0, 0) / 1000; // 2026-12-09 00:00 UTC
const after = since + 3600;
let net;
afterEach(() => net?.restore());

test("hn: story links, a Hacker News link for text posts, points as the signal, only stories after `since` asked for", async () => {
  net = stubFetch([[/hn\.algolia\.com/, (url) => json({ hits: new URL(url).searchParams.get("query") === "AI" ? [
    { objectID: "1", url: "https://example.com/post", title: "A tool", points: 120, num_comments: 40, created_at_i: after },
    { objectID: "2", url: null, title: "Ask HN: agents?", points: 80, created_at_i: after },
  ] : [] })]]);
  const out = await hn({ since });
  assert.deepEqual(out, [
    { url: "https://example.com/post", title: "A tool", source: "hn", signal: 120, text: "40 comments on Hacker News", published: "2026-12-09" },
    { url: "https://news.ycombinator.com/item?id=2", title: "Ask HN: agents?", source: "hn", signal: 80, text: "0 comments on Hacker News", published: "2026-12-09" },
  ]);
  assert.ok(net.calls.every((c) => c.url.includes(`numericFilters=created_at_i>${since},points>60`)));
});

test("reddit: skips pinned and older posts, links text posts to their thread", async () => {
  const post = (over) => ({ data: { title: "t", score: 10, created_utc: after, stickied: false, is_self: false, url: "https://example.com/x", permalink: "/r/x/1", selftext: "", ...over } });
  net = stubFetch([[/reddit\.com\/r\/LocalLLaMA\//, () => json({ data: { children: [post({ stickied: true }), post({ created_utc: since - 1, url: "https://example.com/old" }), post({ is_self: true, permalink: "/r/LocalLLaMA/comments/abc/", selftext: "body", score: 42 })] } })], [/reddit\.com/, () => json({})]]);
  const out = await reddit({ since });
  assert.deepEqual(out, [{ url: "https://www.reddit.com/r/LocalLLaMA/comments/abc/", title: "t", source: "reddit/LocalLLaMA", signal: 42, text: "body", published: "2026-12-09" }]);
});

test("reddit: a post without an address is skipped, and a post with only an address stays with an empty title and text", async () => {
  const post = (over) => ({ data: { created_utc: after, ...over } });
  net = stubFetch([[/reddit\.com\/r\/SEO\//, () => json({ data: { children: [post({ is_self: true }), post({ is_self: false }), post({ url: "https://example.com/kept" })] } })], [/reddit\.com/, () => json({ data: {} })]]);
  assert.deepEqual(await reddit({ since }), [{ url: "https://example.com/kept", title: "", source: "reddit/SEO", signal: 0, text: "", published: "2026-12-09" }]);
});

test("github: asks for repos created in the last 90 days with 1,000+ stars, and describes the owner for the scorer", async () => {
  net = stubFetch([[/api\.github\.com\/search\/repositories\?q=topic:llm\+/, () => json({ items: [{ html_url: "https://github.com/o/r", full_name: "o/r", description: null, stargazers_count: 4200, created_at: "2026-11-01T00:00:00Z", owner: { type: "Organization", login: "o" }, language: null }] })], [/api\.github\.com/, () => json({ items: [] })]]);
  const out = await github({ since });
  assert.deepEqual(out, [{ url: "https://github.com/o/r", title: "o/r: ", source: "github", signal: 4200, text: "4200 stars, created 2026-11-01, owner Organization o, n/a", published: "2026-11-01" }]);
  assert.match(net.calls[0].url, /created:>2026-09-10\+stars:>1000/);
});

test("github: the workflow's token goes with every search, and without a token no authorization is sent", async () => {
  const token = process.env.GITHUB_TOKEN;
  const sent = async () => {
    net = stubFetch([[/api\.github\.com/, () => json({ items: [] })]]);
    await github({ since });
    net.restore();
    assert.ok(net.calls.length > 1);
    return [...new Set(net.calls.map((c) => c.init.headers.authorization))];
  };
  try {
    process.env.GITHUB_TOKEN = "made-up";
    assert.deepEqual(await sent(), ["Bearer made-up"]);
    delete process.env.GITHUB_TOKEN;
    assert.deepEqual(await sent(), [undefined]);
  } finally {
    if (token === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = token;
  }
});

test("papers: a non-list answer gives nothing; papers link to their Hugging Face page", async () => {
  net = stubFetch([[/huggingface\.co\/api\/daily_papers/, () => json({ error: "maintenance" })]]);
  assert.deepEqual(await papers({ since }), []);
  net.restore();
  net = stubFetch([[/huggingface\.co\/api\/daily_papers/, () => json([{ paper: { id: "2612.00001", title: "P", upvotes: 7, summary: "S" }, publishedAt: "2026-12-09T08:00:00Z" }])]]);
  assert.deepEqual(await papers({ since }), [{ url: "https://huggingface.co/papers/2612.00001", title: "P", source: "papers", signal: 7, text: "S", published: "2026-12-09" }]);
  net.restore();
  // Only an id, and the title beside the paper instead of in it: the rest is empty, never "undefined".
  net = stubFetch([[/huggingface\.co\/api\/daily_papers/, () => json([{ paper: { id: "2612.00003" }, title: "Beside" }])]]);
  assert.deepEqual(await papers({ since }), [{ url: "https://huggingface.co/papers/2612.00003", title: "Beside", source: "papers", signal: 0, text: "", published: "" }]);
});

test("a Monday run asks for the whole week: Reddit's top of the week and the papers of the ISO week that just ended", async () => {
  net = stubFetch([[/reddit\.com/, () => json({})], [/huggingface\.co\/api\/daily_papers/, () => json([])]]);
  await reddit({ since });
  assert.ok(net.calls.length > 1 && net.calls.every((c) => c.url.includes("/top.json?t=week&")));
  // 3 Mondays, 07:17 UTC, each with the 8-day look-back of the real run; 2026 has 53 ISO weeks.
  for (const [monday, week] of [["2026-12-28", "2026-W52"], ["2027-01-04", "2026-W53"], ["2027-01-11", "2027-W01"]]) {
    await papers({ since: Date.parse(`${monday}T07:17:00Z`) / 1000 - 8 * 86400 });
    assert.equal(new URL(net.calls.at(-1).url).searchParams.get("week"), week, `run of ${monday}`);
  }
});

test("rss: a busy feed's whole week is read, not only its newest 15 items", async () => {
  const busy = `<rss><channel>${Array.from({ length: 40 }, (_, i) => `<item><title>Post ${i}</title><link>https://example.com/${i}</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item>`).join("")}</channel></rss>`;
  net = stubFetch([[/./, (url) => text(url === feeds[0].url ? busy : "<rss></rss>")]]);
  assert.equal((await rss({ since })).length, 40);
});

test("AI security has its own Hacker News and GitHub queries, and a small security story still reaches scoring next to 20 big ones", async () => {
  const big = Array.from({ length: 20 }, (_, i) => ({ objectID: `b${i}`, url: `https://example.com/big-${i}`, title: "Big", points: 900 - i, created_at_i: after }));
  const small = { objectID: "s", url: "https://example.com/small", title: "Small", points: 61, created_at_i: after };
  const hits = { "AI security": [small], "prompt injection": [], "AI": [...big, small] };
  net = stubFetch([[/hn\.algolia\.com/, (url) => json({ hits: hits[new URL(url).searchParams.get("query")] ?? big })]]);
  const short = shortlist(await hn({ since }), new Set());
  assert.equal(short.length, SOURCE_CAPS.hn);
  assert.equal(short.find((x) => x.url === small.url)?.source, "hn/security");
  net.restore();
  const repo = (name) => ({ html_url: `https://github.com/o/${name}`, full_name: `o/${name}`, stargazers_count: 2000, created_at: "2026-11-01T00:00:00Z" });
  net = stubFetch([[/topic:agent-security\+/, () => json({ items: [repo("guard")] })], [/api\.github\.com/, () => json({ items: [repo("other")] })]]);
  const repos = await github({ since });
  assert.deepEqual([...new Set(repos.map((r) => `${r.source} ${r.url}`))], ["github/security https://github.com/o/guard", "github https://github.com/o/other"]);
});

test("youtube: every query's most viewed videos reach scoring, AI security among them, not only the 1st query's", async (t) => {
  const key = process.env.YOUTUBE_API_KEY;
  t.after(() => { if (key === undefined) delete process.env.YOUTUBE_API_KEY; else process.env.YOUTUBE_API_KEY = key; });
  process.env.YOUTUBE_API_KEY = "test-key-not-real";
  net = stubFetch([[/googleapis\.com\/youtube/, (url) => {
    const q = new URL(url).searchParams.get("q");
    return json({ items: Array.from({ length: 10 }, (_, i) => ({ id: { videoId: `${q.replace(/\W/g, "")}${i}` }, snippet: { title: `${q} #${i}`, publishedAt: "2026-12-09T10:00:00Z" } })) });
  }]]);
  const short = shortlist(await youtube({ since }), new Set()).map((x) => x.title);
  assert.equal(short.length, SOURCE_CAPS.youtube);
  assert.equal(short.filter((x) => x.endsWith(" #0")).length, net.calls.length, "each query's top video");
  assert.ok(short.includes("AI security tutorial #0"));
});

test("youtube: without a key it asks nothing and gives nothing", async () => {
  const key = process.env.YOUTUBE_API_KEY;
  delete process.env.YOUTUBE_API_KEY;
  try {
    net = stubFetch([]); // any request would throw
    assert.deepEqual(await youtube({ since }), []);
    assert.equal(net.calls.length, 0);
  } finally {
    if (key !== undefined) process.env.YOUTUBE_API_KEY = key;
  }
});

const feeds = JSON.parse(readFileSync(join(ROOT, "research", "feeds.json"), "utf8"));
const RSS = `<?xml version="1.0"?><rss><channel><title>Feed</title>
<item><title><![CDATA[Tools & tricks]]></title><link>https://example.com/a?b=1&amp;c=2</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Use &amp; enjoy&lt;/p&gt;</description></item>
<item><title>Old</title><link>https://example.com/old</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>No date</title><link>https://example.com/nodate</link></item>
</channel></rss>`;
const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
<entry><title type="html">AT&amp;T &amp; agents</title><link rel="replies" href="https://example.org/post#comments"/><link rel="alternate" type="text/html" href="https://example.org/post?x=1&amp;y=2"/><published>2026-12-09T12:00:00Z</published><summary>Hi</summary></entry>
</feed>`;

test("rss: RSS items and Atom entries in the window, with their real addresses and plain titles; a dead feed is skipped", async () => {
  net = stubFetch([[(u) => u === feeds[0].url, () => text(RSS)], [(u) => u === feeds[1].url, () => text(ATOM)], [() => true, () => text("gone", 404)]]);
  const out = await rss({ since });
  assert.deepEqual(out.map((x) => [x.url, x.title, x.source]), [
    ["https://example.com/a?b=1&c=2", "Tools & tricks", `rss/${feeds[0].name}`],
    ["https://example.org/post?x=1&y=2", "AT&T & agents", `rss/${feeds[1].name}`],
  ]);
  assert.equal(out[0].signal, feeds[0].weight);
  assert.equal(out[0].text, "Use & enjoy");
  assert.equal(out[1].published, "2026-12-09");
});

test("rss: an Atom entry's page is its link without a rel when none says alternate, never its self, edit or replies link", async () => {
  const link = (rel) => `<link rel="${rel}" href="https://example.org/${rel}"/>`;
  const entry = (links) => `<entry><title>Post</title>${links}<updated>2026-12-09T12:00:00Z</updated></entry>`;
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom">${entry(`${link("self")}${link("edit")}${link("replies")}<link href="https://example.org/page"/>`)}${entry(link("self"))}</feed>`;
  net = stubFetch([[(u) => u === feeds[0].url, () => text(atom)], [() => true, () => text("gone", 404)]]);
  assert.deepEqual((await rss({ since })).map((x) => x.url), ["https://example.org/page"]);
});

test("xmlText decodes named and numeric entities once, and leaves unknown ones", async () => {
  const { xmlText } = await import("./collectors.mjs");
  assert.equal(xmlText("a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#8211; &#x2014;"), `a & b <c> "d" 'e' – —`);
  assert.equal(xmlText("&amp;lt;"), "&lt;", "decoded once, never twice");
  assert.equal(xmlText("&nbsp; &#xFFFFFFF;"), "&nbsp; &#xFFFFFFF;");
});

// Reliability pass: 1 failed query or feed is noted and skipped, never a lost source. 4xx answers here: a 5xx or a
// network drop would wait 3 s for get()'s retry.
test("1 failed query keeps the other queries' results and is reported through warn; only a source that fails every query fails", async () => {
  const notes = [];
  const warn = (m) => notes.push(m);
  net = stubFetch([[/hn\.algolia\.com/, (url) => {
    const q = new URL(url).searchParams.get("query");
    if (q === "LLM") return text("rate limited", 429);
    return json({ hits: q === "AI" || q === "MCP" ? [{ objectID: q, url: `https://example.com/${q}`, title: q, points: 99, created_at_i: after }] : [] });
  }]]);
  assert.deepEqual((await hn({ since, warn })).map((x) => x.url), ["https://example.com/AI", "https://example.com/MCP"], "the queries before and after the failed one are kept");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^LLM: HTTP 429/);
  net.restore();
  net = stubFetch([[/reddit\.com\/r\/ClaudeAI\//, () => text("blocked", 403)], [/reddit\.com\/r\/LocalLLaMA\//, () => json({ data: { children: [{ data: { title: "t", score: 5, created_utc: after, stickied: false, is_self: false, url: "https://example.com/r", permalink: "/r/x/1", selftext: "" } }] } })], [/reddit\.com/, () => json({})]]);
  assert.equal((await reddit({ since, warn })).length, 1, "1 blocked sub does not lose the others");
  assert.match(notes[1], /^ClaudeAI: HTTP 403/);
  net.restore();
  net = stubFetch([[/api\.github\.com/, () => text("forbidden", 403)]]);
  await assert.rejects(github({ since, warn }), /HTTP 403/, "a source whose every query fails still counts as failed");
});

test("rss: each dead feed is reported through warn by name, so a run's counts show feeds that stopped answering", async () => {
  const notes = [];
  net = stubFetch([[(u) => u === feeds[0].url, () => text(RSS)], [() => true, () => text("gone", 404)]]);
  const out = await rss({ since, warn: (m) => notes.push(m) });
  assert.equal(out.length, 1);
  assert.equal(notes.length, feeds.length - 1);
  assert.ok(notes.some((n) => n.startsWith(`${feeds[1].name}: HTTP 404`)), notes.join(" | "));
});

test("eachQuery: N queries at a time, results and warnings in the queries' order, and 1 at a time by default", async () => {
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  for (const [concurrency, most] of [[undefined, 1], [3, 3]]) {
    let running = 0;
    let peak = 0;
    const notes = [];
    // Later queries answer first, so an order kept only by timing would come out reversed.
    const out = await eachQuery(["a", "b", "c", "d", "e"], async (q) => {
      peak = Math.max(peak, ++running);
      await wait(("e".charCodeAt(0) - q.charCodeAt(0)) * 5);
      running--;
      if (q === "b" || q === "d") throw new Error(`HTTP 429 ${q}`);
      return [q];
    }, (m) => notes.push(m), concurrency);
    assert.equal(peak, most);
    assert.deepEqual(out, ["a", "c", "e"]);
    assert.deepEqual(notes, ["b: HTTP 429 b", "d: HTTP 429 d"]);
  }
  await assert.rejects(eachQuery(["x", "y"], async (q) => { throw new Error(`fail ${q}`); }, () => {}, 2), /fail y/, "every query failed: the last query's error, as before");
});

test("TC-301 collectors skip malformed items safely and rss parses CDATA links/dates and single-quoted Atom attributes", async () => {
  // 1. papers skips entries without paper.id instead of emitting /papers/undefined.
  net = stubFetch([[/huggingface\.co\/api\/daily_papers/, () => json([
    { title: "Missing id", paper: {} },
    { paper: { id: "2612.00002", title: "Good paper", upvotes: 3, summary: "Ok" }, publishedAt: "2026-12-09T08:00:00Z" },
  ])]]);
  assert.deepEqual((await papers({ since })).map((x) => x.url), ["https://huggingface.co/papers/2612.00002"]);
  net.restore();

  // 2. github tolerates missing owner/created_at and skips items without html_url.
  net = stubFetch([
    [/api\.github\.com\/search\/repositories\?q=topic:llm\+/, () => json({ items: [
      { full_name: "no/url" },
      { html_url: "https://github.com/a/b", full_name: "a/b", stargazers_count: 1500, created_at: "2026-11-05T00:00:00Z" },
    ] })],
    [/api\.github\.com/, () => json({ items: [] })],
  ]);
  const gh = await github({ since });
  assert.equal(gh.length, 1);
  assert.equal(gh[0].url, "https://github.com/a/b");
  net.restore();

  // 3. youtube tolerates missing snippet.description and skips items without videoId.
  const prevKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = "test-yt-key";
  try {
    net = stubFetch([
      [/googleapis\.com\/youtube\/v3\/search/, (u) => json({ items: u.includes("Claude") ? [
        { id: {}, snippet: { title: "Channel" } },
        { id: { videoId: "vid123" }, snippet: { title: "Good video", publishedAt: "2026-12-09T10:00:00Z" } },
      ] : [] })],
    ]);
    const yt = await youtube({ since });
    assert.deepEqual(yt, [{ url: "https://www.youtube.com/watch?v=vid123", title: "Good video", source: "youtube", signal: 0, text: "", published: "2026-12-09" }]);
  } finally {
    net.restore();
    if (prevKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevKey;
  }

  // 4. rss parses CDATA link/pubDate and single-quoted Atom attributes.
  const cdataRss = `<?xml version="1.0"?><rss><channel><item><title>CDATA item</title><link><![CDATA[https://example.com/cdata?a=1&b=2]]></link><pubDate><![CDATA[Wed, 09 Dec 2026 10:00:00 GMT]]></pubDate></item></channel></rss>`;
  const sqAtom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Single Quote</title><link rel='alternate' href='https://example.org/sq'/><published>2026-12-09T11:00:00Z</published></entry></feed>`;
  net = stubFetch([
    [(u) => u === feeds[0].url, () => text(cdataRss)],
    [(u) => u === feeds[1].url, () => text(sqAtom)],
    [() => true, () => text("gone", 404)],
  ]);
  const r = await rss({ since });
  assert.deepEqual(r.map((x) => [x.url, x.title]), [
    ["https://example.com/cdata?a=1&b=2", "CDATA item"],
    ["https://example.org/sq", "Single Quote"],
  ]);
});

test("TC-321 collectors handle missing HN/Reddit timestamps or IDs without crashing and rss matches item/entry word boundary", async () => {
  net = stubFetch([[/hn\.algolia\.com/, (url) => json({ hits: new URL(url).searchParams.get("query") === "AI" ? [
    { title: "No id or url", points: 70 },
    { objectID: "99", url: "https://example.com/no-ts", title: "Missing ts", points: 90 },
  ] : [] })]]);
  const h = await hn({ since });
  assert.deepEqual(h.map((x) => [x.url, x.published]), [["https://example.com/no-ts", ""]]);
  net.restore();

  net = stubFetch([
    [/reddit\.com\/r\/LocalLLaMA\//, () => json({ data: { children: [
      { data: { title: "Bad self", is_self: true, created_utc: after, score: 10 } },
      { data: { title: "No ts", is_self: false, url: "https://example.com/r-nots", score: 15 } },
    ] } })],
    [/reddit\.com/, () => json({})],
  ]);
  const rd = await reddit({ since });
  assert.deepEqual(rd.map((x) => [x.url, x.published]), [["https://example.com/r-nots", ""]]);
  net.restore();

  const wrappedRss = `<?xml version="1.0"?><rss><channel><items><item><title>Inside items</title><link>https://example.com/in-items</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item></items></channel></rss>`;
  net = stubFetch([[(u) => u === feeds[0].url, () => text(wrappedRss)], [() => true, () => text("gone", 404)]]);
  const r = await rss({ since });
  assert.deepEqual(r.map((x) => [x.url, x.title]), [["https://example.com/in-items", "Inside items"]]);
});

test("TC-366 rss parses attributed link tags and dc:date timestamps cleanly", async () => {
  const dcRss = `<?xml version="1.0"?><rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><item><title>DC Item</title><link xml:lang="en">https://example.com/dc-post</link><dc:date>2026-12-09T11:00:00Z</dc:date><description>Summary.</description></item></channel></rss>`;
  net = stubFetch([[(u) => u === feeds[0].url, () => text(dcRss)], [() => true, () => text("gone", 404)]]);
  const r = await rss({ since });
  assert.deepEqual(r.map((x) => [x.url, x.published]), [["https://example.com/dc-post", "2026-12-09"]]);
});

test("TC-388 youtube decodes HTML entities in snippet titles and descriptions", async () => {
  const prevKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = "test-yt-key";
  try {
    net = stubFetch([[/googleapis\.com\/youtube\/v3\/search/, (url) => {
      const q = new URL(url).searchParams.get("q");
      return json({
        items: q === "AI agents tutorial" ? [{
          id: { videoId: "vid123" },
          snippet: { title: "Claude &amp; MCP &#39;Quickstart&#39; &quot;2026&quot;", description: "Build &amp; ship agents.", publishedAt: "2026-12-09T10:00:00Z" },
        }] : [],
      });
    }]]);
    const out = await youtube({ since });
    assert.equal(out.length, 1);
    assert.equal(out[0].title, `Claude & MCP 'Quickstart' "2026"`);
    assert.equal(out[0].text, "Build & ship agents.");
  } finally {
    if (prevKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevKey;
  }
});

test("TC-423 eachQuery clamps bad concurrency, reddit skips null children, and rss avoids title/description prefix collisions", async () => {
  assert.deepEqual(await eachQuery(["a", "b"], async (q) => [q], () => {}, 0), ["a", "b"], "concurrency 0 clamps to 1");
  assert.deepEqual(await eachQuery(["a", "b"], async (q) => [q], () => {}, -2), ["a", "b"], "negative concurrency clamps to 1");
  assert.deepEqual(await eachQuery(["a", "b"], async (q) => [q], () => {}, Number.NaN), ["a", "b"], "NaN concurrency clamps to 1");

  net = stubFetch([
    [/reddit\.com\/r\/LocalLLaMA\//, () => json({ data: { children: [
      null,
      {},
      { data: { title: "Good post", score: 25, created_utc: after, stickied: false, is_self: false, url: "https://example.com/good-reddit", permalink: "/r/x/2", selftext: "" } },
    ] } })],
    [/reddit\.com/, () => json(null)],
  ]);
  const rd = await reddit({ since });
  assert.deepEqual(rd.map((x) => x.url), ["https://example.com/good-reddit"], "null child does not abort subreddit or drop sibling posts");
  net.restore();

  net = stubFetch([[/hn\.algolia\.com/, () => json(null)]]);
  assert.deepEqual(await hn({ since }), [], "null JSON payload from HN yields empty list");
  net.restore();

  const prefixRss = `<?xml version="1.0"?><rss><channel><item><title-slug>bad-prefix</title-slug><title>Real Title</title><link>https://example.com/prefix-safe</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><description-short>wrong</description-short><description>Real description</description></item></channel></rss>`;
  net = stubFetch([[(u) => u === feeds[0].url, () => text(prefixRss)], [() => true, () => text("gone", 404)]]);
  const r = await rss({ since });
  assert.equal(r.length, 1);
  assert.equal(r[0].title, "Real Title", "title ignores prefix-colliding <title-slug>");
  assert.equal(r[0].text, "Real description", "description ignores prefix-colliding <description-short>");
});

test("TC-451 xmlText leaves illegal XML 1.0 NUL, surrogate, and non-character numeric entities untouched", async () => {
  const { xmlText } = await import("./collectors.mjs");
  assert.equal(xmlText("&#0; &#x0; &#xD800; &#xDFFF; &#xFFFE; &#xFFFF;"), "&#0; &#x0; &#xD800; &#xDFFF; &#xFFFE; &#xFFFF;");
  assert.equal(xmlText("&#x1F600; &#65;"), "😀 A", "valid Astral and ASCII code points still decode cleanly");
});

test("TC-463 collectors tolerate out-of-range timestamps without RangeError and rss normalizes multiline titles with paired date tags", async () => {
  net = stubFetch([[/hn\.algolia\.com/, (url) => json({ hits: new URL(url).searchParams.get("query") === "AI" ? [
    { objectID: "77", url: "https://example.com/huge-ts", title: "Huge ts", points: 100, created_at_i: 1e16 },
  ] : [] })]]);
  const h = await hn({ since });
  assert.deepEqual(h.map((x) => [x.url, x.published]), [["https://example.com/huge-ts", ""]], "out-of-range timestamp produces empty published date instead of RangeError");
  net.restore();

  const multiRss = `<?xml version="1.0"?><rss><channel><item><title>\n  Multi-line\n    Title  \n</title><link>https://example.com/multiline</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item><item><title>Mismatched</title><link>https://example.com/mismatch</link><published>Wed, 09 Dec 2026 10:00:00 GMT</updated></item></channel></rss>`;
  net = stubFetch([[(u) => u === feeds[0].url, () => text(multiRss)], [() => true, () => text("gone", 404)]]);
  const r = await rss({ since });
  assert.deepEqual(r.map((x) => [x.url, x.title]), [["https://example.com/multiline", "Multi-line Title"]], "rss collapses multiline titles and rejects mismatched date open/close tags");
});
