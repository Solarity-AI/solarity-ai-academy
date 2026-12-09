#!/usr/bin/env node
// Daily research run: deep-research report (OpenAI, web search) + free collectors → dedupe → OpenAI scoring →
// link check → append to docs/data/resources.json → save the report → publish feed and README.
// Hard cap: every OpenAI call is priced at its worst case first; the run never passes CFG.dailyBudgetUsd.
// Flags: --no-ai (collect and report counts only), --skip-deep (no deep-research report), --dry (write nothing).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, CFG, say, color as c, today, normUrl, apiKey, openai, runBackground, outputText, record, budgetLeft, spent, worstCase, writeLedgerCsv, ledgerRows } from "./lib.mjs";
import { ALL } from "./collectors.mjs";
import { publish } from "./publish.mjs";

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry");
const NO_AI = args.has("--no-ai") || !apiKey();
const DATE = today();
const LIB = join(ROOT, "docs", "data", "resources.json");
const MAX_NEW = 15;
const MIN_SCORE = 8;

const DEEP = { effort: "medium", maxToolCalls: 40, maxOutputTokens: 40000, window: process.env.DEEP_WINDOW || "2h", worstInputTokens: 200000 };
const SCORE = { effort: "low", batch: 40, maxOutputTokens: 12000 };

const lib = JSON.parse(readFileSync(LIB, "utf8"));
const known = new Set(lib.resources.map((r) => normUrl(r.url)));
const audienceText = "software engineers, marketers (incl. marketing engineers) and AI video creators";

// ---------- 1. deep-research report ----------
async function deepReport() {
  const reserve = worstCase({ inputTokens: DEEP.worstInputTokens, maxOutputTokens: DEEP.maxOutputTokens, maxSearches: DEEP.maxToolCalls, window: DEEP.window });
  if (reserve > budgetLeft()) { say("⏸", c.y(`deep report skipped: worst case $${reserve.toFixed(2)} > $${budgetLeft().toFixed(2)} left`)); return null; }
  const input = `Today is ${DATE}. You are the research editor of Solarity AI Academy, a free public library of the most practical AI resources for ${audienceText}.

Research the last 48 hours on the web (official vendor blogs and docs, changelogs, GitHub, Hacker News, Reddit, YouTube, newsletters, X posts quoted on the web). Find what someone in each role can actually use today: new tools and features, strong tutorials, guides, courses, prompt techniques, workflows, open-source repos and benchmarks. Prefer primary sources. Skip funding news, opinion pieces, hype and anything paywalled.

Write a Markdown report, at most 900 words, exactly in this structure:

# AI Daily Brief: ${DATE}

## Top 3 today
3 bullets: what changed and why it matters, each with its source link.

## Software engineers
3–5 bullets: **Name** (link): what it is, 1 practical way to use it.

## Marketers
3–5 bullets, same format.

## AI video creators
3–5 bullets, same format.

## Try this today
3 concrete, copyable tips or prompts (1 per role).

Then, after the report, a fenced code block tagged json holding an array of the 10–20 best resource links you cited: [{"url": "...", "title": "...", "audience": ["engineers"|"marketers"|"video"], "why": "1 sentence"}]. Only links you opened and verified exist.`;
  say("🔎", `deep report: submitting (${CFG.model}, effort ${DEEP.effort}, window ${DEEP.window}, worst case $${reserve.toFixed(2)})`);
  const { resp, window } = await runBackground(
    { model: CFG.model, input, reasoning: { effort: DEEP.effort }, tools: [{ type: "web_search" }], max_tool_calls: DEEP.maxToolCalls, max_output_tokens: DEEP.maxOutputTokens, metadata: { project: "solarity-ai-academy", step: "deep-report", date: DATE } },
    { window: DEEP.window, maxWaitMin: 200 },
  );
  const k = record("deep-report", resp, window);
  say(resp.status === "completed" ? "✅" : "⚠", `deep report ${resp.status} · ${k.searches} searches · $${k.usd.toFixed(2)}`);
  if (resp.status !== "completed") return null;
  const text = outputText(resp);
  const m = text.match(/```json\s*([\s\S]*?)```/);
  let links = [];
  try { links = m ? JSON.parse(m[1]) : []; } catch { links = []; }
  const markdown = text.replace(/```json[\s\S]*?```/, "").trim();
  return { markdown, links, cost: k.usd };
}

// ---------- 2. collectors ----------
async function collect() {
  const since = Math.floor(Date.now() / 1000) - 36 * 3600;
  const counts = {};
  const all = [];
  await Promise.all(
    Object.entries(ALL).map(async ([name, fn]) => {
      try {
        const items = await fn({ since });
        counts[name] = items.length;
        all.push(...items);
      } catch (e) {
        counts[name] = `failed (${e.message.slice(0, 60)})`;
      }
    }),
  );
  return { all, counts };
}

function shortlist(cands) {
  const seen = new Set();
  const bySource = {};
  for (const x of cands) {
    if (!x.url || !/^https?:\/\//.test(x.url)) continue;
    const n = normUrl(x.url);
    if (known.has(n) || seen.has(n)) continue;
    seen.add(n);
    const s = x.source.split("/")[0];
    (bySource[s] ||= []).push(x);
  }
  const caps = { deep: 25, hn: 15, github: 12, papers: 8, rss: 20, reddit: 10, youtube: 10 };
  return Object.entries(bySource).flatMap(([s, xs]) => xs.sort((a, b) => b.signal - a.signal).slice(0, caps[s] ?? 10));
}

// ---------- 3. scoring ----------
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

async function score(batch) {
  const input = `You curate Solarity AI Academy, a library of the most PRACTICAL AI resources for ${audienceText}.
Score each candidate 1–10 for: would a busy practitioner in one of those roles learn or do something better after using it this week?
Give 8+ only to: official docs, strong tutorials/guides/courses, genuinely useful tools or open-source repos, solid benchmarks, high-signal newsletters/podcasts.
Set keep=false for: GitHub repos from unknown individual accounts unless clearly established (months old, widely used) — new repos with sudden stars may be star-farmed or unsafe; news recaps, funding/business news, opinion or drama threads, research papers without a usable artifact, paywalled pages, duplicates, anything you cannot judge.
For kept items write: a clean title (no site suffix), publisher, audience, type, level, pricing (your best judgment), summary (≤ 200 chars, what it is), why (≤ 140 chars, the practical takeaway), 2–4 lowercase kebab-case tags. Keep url exactly as given.

Candidates (JSON):
${JSON.stringify(batch.map((x) => ({ url: x.url, title: x.title, source: x.source, signal: x.signal, text: (x.text || "").slice(0, 300) })))}`;
  const body = (format) => ({
    model: CFG.model,
    input,
    reasoning: { effort: SCORE.effort },
    max_output_tokens: SCORE.maxOutputTokens,
    metadata: { project: "solarity-ai-academy", step: "score", date: DATE },
    ...(format ? { text: { format: { type: "json_schema", name: "scores", strict: true, schema: { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: ITEM_SCHEMA } } } } } } : {}),
  });
  let resp;
  try { resp = await openai("POST", "/responses", body(true)); }
  catch (e) { if (e.status !== 400) throw e; resp = await openai("POST", "/responses", body(false)); }
  const k = record("score", resp, "soonest");
  const text = outputText(resp);
  const json = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || "{}");
  say("🧮", `scored ${batch.length} · $${k.usd.toFixed(3)}`);
  return json.items || [];
}

// ---------- 4. link check ----------
async function alive(url) {
  try {
    const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36" }, signal: AbortSignal.timeout(15000) });
    return res.status < 400 || res.status === 403 || res.status === 429;
  } catch { return false; }
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "resource";
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);

// ---------- main ----------
say("🚀", c.b(`Solarity AI Academy daily research · ${DATE} · budget $${CFG.dailyBudgetUsd} · ${NO_AI ? "no AI (no key or --no-ai)" : CFG.model}`));
const deep = NO_AI || args.has("--skip-deep") ? null : await deepReport().catch((e) => (say("❌", c.r(`deep report failed: ${e.message}`)), null));
const { all, counts } = await collect();
if (deep) { counts.deep = deep.links.length; all.push(...deep.links.map((l) => ({ url: l.url, title: l.title, source: "deep", signal: 1000, text: `${l.why} (audience: ${(l.audience || []).join(", ")})`, published: DATE }))); }
const short = shortlist(all);
say("📥", `collected ${all.length} · new after dedupe ${short.length} · ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(" · ")}`);

let kept = [];
if (!NO_AI) {
  for (let i = 0; i < short.length; i += SCORE.batch) {
    const batch = short.slice(i, i + SCORE.batch);
    const reserve = worstCase({ inputTokens: 2500 + batch.length * 200, maxOutputTokens: SCORE.maxOutputTokens });
    if (reserve > budgetLeft()) { say("⏸", c.y(`budget stop: next batch worst case $${reserve.toFixed(2)} > $${budgetLeft().toFixed(2)} left`)); break; }
    try { kept.push(...(await score(batch))); } catch (e) { say("❌", c.r(`scoring failed: ${e.message}`)); }
  }
}
const shortByUrl = new Map(short.map((x) => [normUrl(x.url), x]));
kept = kept.filter((r) => r.keep && r.score >= MIN_SCORE && shortByUrl.has(normUrl(r.url))).sort((a, b) => b.score - a.score);

const added = [];
const ids = new Set(lib.resources.map((r) => r.id));
for (const r of kept) {
  if (added.length >= MAX_NEW) break;
  if (!(await alive(r.url))) { say("⚠", c.y(`dead link dropped: ${r.url}`)); continue; }
  let id = slug(r.title);
  for (let n = 2; ids.has(id); n++) id = `${slug(r.title)}-${n}`;
  ids.add(id);
  known.add(normUrl(r.url));
  added.push({
    id, title: clip(r.title, 120), url: r.url, publisher: clip(r.publisher || new URL(r.url).hostname, 60),
    audience: r.audience.length ? [...new Set(r.audience)] : ["everyone"], type: r.type, level: r.level, pricing: r.pricing,
    summary: clip(r.summary, 240), why: clip(r.why, 160), tags: r.tags.slice(0, 4).map(slug), added: DATE, score: r.score,
  });
}
say(added.length ? "✅" : "ℹ", `${added.length} new resources (of ${kept.length} scored ${MIN_SCORE}+)`);

if (!DRY) {
  if (added.length) { lib.resources.push(...added); }
  lib.updated = DATE;
  writeFileSync(LIB, JSON.stringify(lib, null, 2) + "\n");
  // report
  const repDir = join(ROOT, "docs", "reports");
  mkdirSync(repDir, { recursive: true });
  const indexFile = join(ROOT, "docs", "data", "reports.json");
  const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : { reports: [] };
  const stats = `\n\n---\n\n**Run stats:** ${all.length} candidates from ${Object.keys(counts).length} sources · ${short.length} new · ${added.length} added to the library · model ${CFG.model} · cost $${spent().toFixed(2)} of $${CFG.dailyBudgetUsd} daily budget.\n\n**Added today:**\n\n${added.map((r) => `- [${r.title}](${r.url}) (${r.audience.join(", ")}): ${r.why}`).join("\n") || "- Nothing new passed the 8/10 bar today."}\n`;
  const md = (deep?.markdown || `# AI Daily Brief: ${DATE}\n\nNo deep-research report today (budget or API unavailable).`) + stats;
  if (deep || added.length) {
    writeFileSync(join(repDir, `${DATE}.md`), md);
    index.reports = [{ date: DATE, file: `reports/${DATE}.md`, added: added.length, costUsd: Number(spent().toFixed(2)), deep: !!deep }, ...index.reports.filter((r) => r.date !== DATE)];
    writeFileSync(indexFile, JSON.stringify(index, null, 2) + "\n");
  }
  if (ledgerRows().length) writeLedgerCsv(DATE);
  publish();
}
say("💰", `spent $${spent().toFixed(2)} of $${CFG.dailyBudgetUsd}`);
if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `added=${added.length}\ncost=${spent().toFixed(2)}\n`, { flag: "a" });
