// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Free source collectors. Each returns Candidate[]: { url, title, source, signal, text, published }.
// A collector that fails or lacks a key logs and returns [] so one bad source never stops the run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, getJson, getText } from "./lib.mjs";

const day = (sec) => {
  if (!Number.isFinite(sec)) return "";
  const dt = new Date(sec * 1000);
  return Number.isNaN(dt.getTime()) ? "" : dt.toISOString().slice(0, 10);
};
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Feed text as written: XML entities decoded, so `?a=1&amp;b=2` is stored as the real address `?a=1&b=2`. */
export const xmlText = (s) => String(s ?? "").replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null;
  if (code === null) return ENTITY[name.toLowerCase()];
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) && code !== 0xfffe && code !== 0xffff ? String.fromCodePoint(code) : m;
});

/**
 * Runs `ask` for each query and joins the results. A query that fails is passed to `warn` and skipped, so 1 rate
 * limit or blocked page never loses the queries before and after it; a source whose every query fails throws.
 * `concurrency` queries run at once (default 1, one after another); results and warnings keep the queries' order.
 */
export async function eachQuery(queries, ask, warn = () => {}, concurrency = 1) {
  const got = [];
  let next = 0;
  const worker = async () => {
    while (next < queries.length) {
      const i = next++;
      try { got[i] = { items: await ask(queries[i]) }; } catch (e) { got[i] = { e }; }
    }
  };
  const limit = Math.max(1, Math.floor(Number(concurrency) || 1));
  await Promise.all(Array.from({ length: Math.min(limit, queries.length) }, worker));
  const out = [];
  let failed = 0;
  let last;
  queries.forEach((q, i) => {
    const { items, e } = got[i];
    if (e) { failed++; last = e; warn(`${q}: ${String(e?.message ?? e).slice(0, 80)}`); } else out.push(...items);
  });
  if (queries.length && failed === queries.length) throw last;
  return out;
}

export async function hn({ since, warn }) {
  // Security stories get fewer points than the week's big AI stories. Their queries go first, under their own label:
  // shortlist keeps a story's 1st copy and takes turns between labels, so they always reach scoring.
  const security = ["AI security", "prompt injection"];
  const queries = [...security, "AI", "LLM", "agent", "Claude", "OpenAI", "Gemini", "prompt", "AI video", "MCP"];
  return eachQuery(queries, async (q) => {
    const d = await getJson(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=100&query=${encodeURIComponent(q)}&numericFilters=created_at_i>${since},points>60`);
    return (d?.hits || []).filter((h) => h && (h.url || h.objectID)).map((h) => {
      const url = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
      return { url, title: h.title || "", source: security.includes(q) ? "hn/security" : "hn", signal: h.points || 0, text: `${h.num_comments || 0} comments on Hacker News`, published: day(h.created_at_i) };
    });
    // 3 at a time: HN's queries one by one were the whole collect step's wait (Algolia allows 10,000 an hour).
    // Reddit and GitHub stay 1 at a time: both rate-limit bursts.
  }, warn, 3);
}

export async function reddit({ since, warn }) {
  const subs = ["LocalLLaMA", "ClaudeAI", "OpenAI", "ChatGPTCoding", "aivideo", "StableDiffusion", "PromptEngineering", "marketing", "SEO"];
  return eachQuery(subs, async (s) => {
    const d = await getJson(`https://www.reddit.com/r/${s}/top.json?t=week&limit=50`);
    const out = [];
    for (const child of d?.data?.children || []) {
      const p = child?.data;
      if (!p || p.created_utc < since || p.stickied) continue;
      const url = p.is_self ? (p.permalink ? `https://www.reddit.com${p.permalink}` : "") : p.url;
      if (!url) continue;
      out.push({ url, title: p.title || "", source: `reddit/${s}`, signal: p.score || 0, text: (p.selftext || "").slice(0, 400), published: day(p.created_utc) });
    }
    return out;
  }, warn);
}

export async function github({ since, warn }) {
  // Established, fast-rising repos only: created in the last 90 days with 1,000+ stars. Brand-new repos with sudden
  // stars are often star-farmed or unsafe, so they reach the library only through the deep-research report.
  const from = new Date((since - 90 * 86400) * 1000).toISOString().slice(0, 10);
  const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  // 1 security topic, first and under its own label as in hn: the other AI security topics list mostly jailbreak kits.
  return eachQuery(["agent-security", "llm", "ai-agents", "mcp", "generative-ai", "ai-video"], async (topic) => {
    const d = await getJson(`https://api.github.com/search/repositories?q=topic:${topic}+created:>${from}+stars:>1000&sort=stars&order=desc&per_page=10`, headers);
    return (d?.items || []).filter((r) => r?.html_url && r?.created_at).map((r) => ({
      url: r.html_url,
      title: `${r.full_name || ""}: ${r.description || ""}`.slice(0, 200),
      source: topic === "agent-security" ? "github/security" : "github",
      signal: r.stargazers_count || 0,
      text: `${r.stargazers_count || 0} stars, created ${String(r.created_at).slice(0, 10)}, owner ${r.owner?.type || "Unknown"} ${r.owner?.login || "unknown"}, ${r.language || "n/a"}`,
      published: String(r.created_at).slice(0, 10),
    }));
  }, warn);
}

/** The ISO week ("2026-W53") of a time in seconds: the year of that week's Thursday, and which Thursday of the year it is. */
function isoWeek(sec) {
  const d = new Date(sec * 1000);
  const thursday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = new Date(thursday).getUTCFullYear();
  return `${year}-W${String(1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86400000))).padStart(2, "0")}`;
}

export async function papers({ since }) {
  // The week's most upvoted papers: the ISO week 4 days after `since` is the one that ended the day before a Monday run.
  const d = await getJson(`https://huggingface.co/api/daily_papers?week=${isoWeek(since + 4 * 86400)}&limit=100`);
  return (Array.isArray(d) ? d : []).filter((p) => p?.paper?.id).map((p) => ({
    url: `https://huggingface.co/papers/${p.paper.id}`,
    title: p.paper.title || p.title || "",
    source: "papers",
    signal: p.paper.upvotes || 0,
    text: (p.paper.summary || "").slice(0, 500),
    published: (p.publishedAt || "").slice(0, 10),
  }));
}

export async function youtube({ since, warn }) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  const after = new Date((since - 2 * 86400) * 1000).toISOString();
  return eachQuery(["AI video tutorial", "Claude Code tutorial", "AI marketing workflow", "AI agents tutorial", "AI security tutorial"], async (q) => {
    const d = await getJson(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=viewCount&maxResults=10&publishedAfter=${after}&q=${encodeURIComponent(q)}&key=${key}`);
    return (d?.items || []).filter((v) => v?.id?.videoId && v?.snippet).map((v, i) => ({
      url: `https://www.youtube.com/watch?v=${v.id.videoId}`,
      title: xmlText(v.snippet.title || ""),
      source: "youtube",
      signal: 0 - i, // its place in the answer (most viewed first), so every query's best videos reach scoring
      text: xmlText(v.snippet.description || "").slice(0, 300),
      published: (v.snippet.publishedAt || "").slice(0, 10),
    }));
  }, warn);
}

export async function rss({ since, warn = () => {} }) {
  const feeds = JSON.parse(readFileSync(join(ROOT, "research", "feeds.json"), "utf8"));
  const out = [];
  await Promise.allSettled(
    feeds.map(async (f) => {
      let xml;
      try { xml = await getText(f.url); } catch (e) { warn(`${f.name}: ${String(e?.message ?? e).slice(0, 80)}`); return; }
      const items = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/g) || [];
      for (const it of items.slice(0, 100)) {
        const pick = (re, g = 1) => xmlText((it.match(re)?.[g] || "").replace(/<!\[CDATA\[|\]\]>/g, "")).trim();
        // Atom: the entry's page is its rel="alternate" link (or a link with no rel), never "replies", "self" or "edit".
        const atom = [...it.matchAll(/<link\b[^>]*>/g)].map(([tag]) => ({
          rel: tag.match(/\brel=(["'])([^"']*)\1/)?.[2] ?? "alternate",
          href: tag.match(/\bhref=(["'])([^"']+)\1/)?.[2],
        })).find((l) => l.rel === "alternate" && l.href);
        const link = pick(/<link(?:\s[^>]*[^/])?>([\s\S]*?)<\/link>/) || xmlText(atom?.href ?? "");
        const date = new Date(pick(/<(pubDate|published|updated|dc:date)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/i, 2));
        if (!link || isNaN(date) || date.getTime() / 1000 < since) continue;
        const title = pick(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        const text = pick(/<(description|summary)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/, 2).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
        out.push({ url: link, title, source: `rss/${f.name}`, signal: f.weight ?? 50, text, published: date.toISOString().slice(0, 10) });
      }
    }),
  );
  return out;
}

export const ALL = { hn, reddit, github, papers, youtube, rss };
