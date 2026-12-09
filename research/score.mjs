// Shared scoring, link check and entry building for the daily run and the backfill.
import { CFG, say, openai, outputText, record } from "./lib.mjs";

export const AUDIENCE_TEXT = "software engineers, marketers (incl. marketing engineers) and AI video creators";

const ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["url", "keep", "score", "title", "publisher", "audience", "type", "level", "pricing", "summary", "why", "tags"],
  properties: {
    url: { type: "string" },
    keep: { type: "boolean" },
    score: { type: "integer" },
    title: { type: "string" },
    publisher: { type: "string" },
    audience: { type: "array", items: { type: "string", enum: ["engineers", "marketers", "video", "everyone"] } },
    type: { type: "string", enum: ["guide", "course", "docs", "tool", "benchmark", "newsletter", "podcast"] },
    level: { type: "string", enum: ["beginner", "intermediate", "advanced"] },
    pricing: { type: "string", enum: ["free", "freemium", "paid"] },
    summary: { type: "string" },
    why: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
  },
};

/** Scores candidates with OpenAI; returns the model's items (keep, score and entry fields). */
export async function scoreBatch(batch, { date, effort = "low", maxOutputTokens = 12000, step = "score" }) {
  const input = `You curate Solarity AI Academy, a library of the most PRACTICAL AI resources for ${AUDIENCE_TEXT}.
Score each candidate 1–10 for: would a busy practitioner in one of those roles learn or do something better after using it this week?
Give 8+ only to: official docs, strong tutorials/guides/courses, genuinely useful tools or open-source repos, solid benchmarks, high-signal newsletters/podcasts/YouTube channels.
Set keep=false for: GitHub repos from unknown individual accounts unless clearly established (months old, widely used) — new repos with sudden stars may be star-farmed or unsafe; news recaps, funding/business news, opinion or drama threads, research papers without a usable artifact, paywalled pages, discontinued products, duplicates, anything you cannot judge.
For kept items write: a clean title (no site suffix), publisher, audience, type, level, pricing (your best judgment), summary (≤ 200 chars, what it is), why (≤ 140 chars, the practical takeaway), 2–4 lowercase kebab-case tags. Keep url exactly as given.

Candidates (JSON):
${JSON.stringify(batch.map((x) => ({ url: x.url, title: x.title, source: x.source, signal: x.signal, text: (x.text || "").slice(0, 300) })))}`;
  const body = (format) => ({
    model: CFG.model,
    input,
    reasoning: { effort },
    max_output_tokens: maxOutputTokens,
    metadata: { project: "solarity-ai-academy", step, date },
    ...(format ? { text: { format: { type: "json_schema", name: "scores", strict: true, schema: { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: ITEM_SCHEMA } } } } } } : {}),
  });
  let resp;
  try { resp = await openai("POST", "/responses", body(true)); }
  catch (e) { if (e.status !== 400) throw e; resp = await openai("POST", "/responses", body(false)); }
  const k = record(step, resp, "soonest");
  const json = JSON.parse(outputText(resp).match(/\{[\s\S]*\}/)?.[0] || "{}");
  say("🧮", `scored ${batch.length} · $${k.usd.toFixed(3)}`);
  return json.items || [];
}

/** True when the link answers (403/429 bot walls count as alive). A network error or timeout is tried again before the link counts as dead. */
export async function alive(url, { tries = 2, waitMs = 1500 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36" }, signal: AbortSignal.timeout(15000) });
      return res.status < 400 || res.status === 403 || res.status === 429;
    } catch {
      if (i >= tries) return false;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "resource";
export const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);

/** Builds a library entry from a scored item; reserves a unique id in `ids`. */
export function toEntry(r, ids, date) {
  let id = slug(r.title);
  for (let n = 2; ids.has(id); n++) id = `${slug(r.title)}-${n}`;
  ids.add(id);
  return {
    id, title: clip(r.title, 120), url: r.url, publisher: clip(r.publisher || new URL(r.url).hostname, 60),
    audience: r.audience.length ? [...new Set(r.audience)] : ["everyone"], type: r.type, level: r.level, pricing: r.pricing,
    summary: clip(r.summary, 240), why: clip(r.why, 160), tags: r.tags.slice(0, 4).map(slug), added: date, score: r.score,
  };
}
