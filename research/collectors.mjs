// Free source collectors. Each returns Candidate[]: { url, title, source, signal, text, published }.
// A collector that fails or lacks a key logs and returns [] so one bad source never stops the run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, getJson, getText } from "./lib.mjs";

const day = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Feed text as written: XML entities decoded, so `?a=1&amp;b=2` is stored as the real address `?a=1&b=2`. */
export const xmlText = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null;
  if (code === null) return ENTITY[name.toLowerCase()];
  return code <= 0x10ffff ? String.fromCodePoint(code) : m;
});

export async function hn({ since }) {
  const queries = ["AI", "LLM", "agent", "Claude", "OpenAI", "Gemini", "prompt", "AI video", "MCP"];
  const out = [];
  for (const q of queries) {
    const d = await getJson(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=30&query=${encodeURIComponent(q)}&numericFilters=created_at_i>${since},points>60`);
    for (const h of d.hits || []) {
      const url = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
      out.push({ url, title: h.title, source: "hn", signal: h.points || 0, text: `${h.num_comments || 0} comments on Hacker News`, published: day(h.created_at_i) });
    }
  }
  return out;
}

export async function reddit({ since }) {
  const subs = ["LocalLLaMA", "ClaudeAI", "OpenAI", "ChatGPTCoding", "aivideo", "StableDiffusion", "PromptEngineering", "marketing", "SEO"];
  const out = [];
  for (const s of subs) {
    const d = await getJson(`https://www.reddit.com/r/${s}/top.json?t=day&limit=20`);
    for (const { data: p } of d.data?.children || []) {
      if (p.created_utc < since || p.stickied) continue;
      const url = p.is_self ? `https://www.reddit.com${p.permalink}` : p.url;
      out.push({ url, title: p.title, source: `reddit/${s}`, signal: p.score || 0, text: (p.selftext || "").slice(0, 400), published: day(p.created_utc) });
    }
  }
  return out;
}

export async function github({ since }) {
  // Established, fast-rising repos only: created in the last 90 days with 1,000+ stars. Brand-new repos with sudden
  // stars are often star-farmed or unsafe, so they reach the library only through the deep-research report.
  const from = new Date((since - 90 * 86400) * 1000).toISOString().slice(0, 10);
  const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const out = [];
  for (const topic of ["llm", "ai-agents", "mcp", "generative-ai", "ai-video"]) {
    const d = await getJson(`https://api.github.com/search/repositories?q=topic:${topic}+created:>${from}+stars:>1000&sort=stars&order=desc&per_page=10`, headers);
    for (const r of d.items || []) {
      out.push({ url: r.html_url, title: `${r.full_name}: ${r.description || ""}`.slice(0, 200), source: "github", signal: r.stargazers_count, text: `${r.stargazers_count} stars, created ${r.created_at.slice(0, 10)}, owner ${r.owner.type} ${r.owner.login}, ${r.language || "n/a"}`, published: r.created_at.slice(0, 10) });
    }
  }
  return out;
}

export async function papers() {
  const d = await getJson("https://huggingface.co/api/daily_papers?limit=30");
  return (Array.isArray(d) ? d : []).map((p) => ({
    url: `https://huggingface.co/papers/${p.paper?.id}`,
    title: p.paper?.title || p.title,
    source: "papers",
    signal: p.paper?.upvotes || 0,
    text: (p.paper?.summary || "").slice(0, 500),
    published: (p.publishedAt || "").slice(0, 10),
  }));
}

export async function youtube({ since }) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  const after = new Date((since - 2 * 86400) * 1000).toISOString();
  const out = [];
  for (const q of ["AI video tutorial", "Claude Code tutorial", "AI marketing workflow", "AI agents tutorial"]) {
    const d = await getJson(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=viewCount&maxResults=10&publishedAfter=${after}&q=${encodeURIComponent(q)}&key=${key}`);
    for (const v of d.items || []) out.push({ url: `https://www.youtube.com/watch?v=${v.id.videoId}`, title: v.snippet.title, source: "youtube", signal: 0, text: v.snippet.description.slice(0, 300), published: v.snippet.publishedAt.slice(0, 10) });
  }
  return out;
}

export async function rss({ since }) {
  const feeds = JSON.parse(readFileSync(join(ROOT, "research", "feeds.json"), "utf8"));
  const out = [];
  await Promise.allSettled(
    feeds.map(async (f) => {
      const xml = await getText(f.url);
      const items = xml.match(/<(item|entry)[\s\S]*?<\/\1>/g) || [];
      for (const it of items.slice(0, 15)) {
        const pick = (re) => xmlText((it.match(re)?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "")).trim();
        // Atom: the entry's page is its rel="alternate" link (or a link with no rel), never "replies", "self" or "edit".
        const atom = [...it.matchAll(/<link\b[^>]*>/g)].map(([tag]) => ({ rel: tag.match(/\brel="([^"]*)"/)?.[1] ?? "alternate", href: tag.match(/\bhref="([^"]+)"/)?.[1] })).find((l) => l.rel === "alternate" && l.href);
        const link = pick(/<link>([^<]+)<\/link>/) || xmlText(atom?.href ?? "");
        const date = new Date(pick(/<(?:pubDate|published|updated)>([^<]+)</));
        if (!link || isNaN(date) || date.getTime() / 1000 < since) continue;
        const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/).replace(/<[^>]+>/g, "");
        const text = pick(/<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
        out.push({ url: link, title, source: `rss/${f.name}`, signal: f.weight ?? 50, text, published: date.toISOString().slice(0, 10) });
      }
    }),
  );
  return out;
}

export const ALL = { hn, reddit, github, papers, youtube, rss };
