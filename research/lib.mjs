// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Shared helpers for the weekly research engine: OpenAI calls, cost tracking with a hard budget per run, URLs, dates.
import { readFileSync, existsSync, appendFileSync, mkdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Parses a USD budget value, rejecting NaN, Infinity, blank text or negative numbers so a typo never bypasses the cap. */
export function parseBudget(raw, fallback) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const trimmed = String(raw).trim();
  if (!trimmed) throw new Error(`invalid budget "${raw}": must be a finite non-negative number`);
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid budget "${raw}": must be a finite non-negative number`);
  return n;
}

export const CFG = {
  model: process.env.OPENAI_MODEL || "gpt-6.2-astra",
  // Hard cap in USD across every OpenAI call of one run (owner rule: $5 per run; the name is from the daily run). Invalid values fail closed (NaN → budgetLeft() = -Infinity).
  dailyBudgetUsd: (() => { try { return parseBudget(process.env.DAILY_BUDGET_USD, 5); } catch { return NaN; } })(),
  // Prices per 1M tokens for the model above (same table as the owner's deep-research runner, checked 2026-11-25).
  price: { in: 8, cached: 0.4, out: 40, searchPerCall: 0.01 },
  discount: { soonest: 1, "2h": 0.7, "8h": 0.6 },
};

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };
/** Writes a whole file or nothing: a crash mid-write leaves the old file, never a half-written one. */
export function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  } catch (e) {
    // A failed write or rename (disk full, a file locked on Windows) must not leave a stray .tmp that `git add -A` commits.
    rmSync(tmp, { force: true });
    throw e;
  }
}
export const say = (icon, msg) => console.log(`\n${icon} ${msg}`);
export const color = c;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Today's date in Dallas, YYYY-MM-DD. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());

/** Normalized URL for dedupe: https, no www, no tracking params, no hash, no trailing slash, lower-case host. */
export function normUrl(u) {
  try {
    const x = new URL(u.trim());
    x.hash = "";
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|ref_src$|source$|fbclid$|gclid$)/i.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    const host = x.hostname.toLowerCase().replace(/^www\./, "");
    return `${host}${x.pathname.replace(/\/+$/, "")}${x.search}`.toLowerCase();
  } catch {
    return String(u).trim().toLowerCase();
  }
}

/** Valued flags given without a following value (or followed immediately by another flag), so scripts fail fast instead of reading undefined. */
export function missingFlagValues(argv, valued = []) {
  const missing = [];
  for (let i = 0; i < argv.length; i++) {
    if (!valued.includes(argv[i])) continue;
    const next = argv[i + 1];
    if (next === undefined || !String(next).trim() || /^--?[a-z]/i.test(next)) missing.push(argv[i]);
    else i++;
  }
  return missing;
}

/** Flags a script doesn't know (`valued` ones take the next word), so a typo stops it before it spends credit or writes files. */
export function unknownFlags(argv, flags, valued = []) {
  const bad = [];
  for (let i = 0; i < argv.length; i++) {
    if (valued.includes(argv[i])) {
      if (argv[i + 1] !== undefined && !/^--?[a-z]/i.test(argv[i + 1])) i++;
    } else if (!flags.includes(argv[i])) bad.push(argv[i]);
  }
  return bad;
}

export function apiKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
  const file = join(process.env.USERPROFILE || homedir(), ".config", "deep-research", "openai.key");
  if (existsSync(file)) return readFileSync(file, "utf8").replace(/^﻿/, "").trim();
  return "";
}

// ---------- budget ----------
let spentUsd = 0;
// Worst cases of background jobs this run stopped waiting for: their real cost never reaches the ledger.
let heldUsd = 0;
const ledger = [];
export const spent = () => spentUsd;
// Fail closed: a non-finite or negative budget leaves -Infinity so every `reserve > budgetLeft()` guard stops spending.
export const budgetLeft = () => (Number.isFinite(CFG.dailyBudgetUsd) && CFG.dailyBudgetUsd >= 0 ? CFG.dailyBudgetUsd - spentUsd - heldUsd : -Infinity);

const discountFor = (window) => (Object.hasOwn(CFG.discount, window) ? CFG.discount[window] : 1);

/** Worst-case cost of a call before sending it, so the run never passes its cap. */
export function worstCase({ inputTokens, maxOutputTokens, maxSearches = 0, window = "soonest" }) {
  const p = CFG.price;
  return ((inputTokens * p.in + maxOutputTokens * p.out) / 1e6) * discountFor(window) + maxSearches * p.searchPerCall;
}

export function costOf(resp, window = "soonest") {
  const u = resp?.usage || {};
  const input = u.input_tokens || 0;
  const cached = u.input_tokens_details?.cached_tokens || 0;
  const output = u.output_tokens || 0;
  const searches = (Array.isArray(resp?.output) ? resp.output : []).filter((i) => i?.type === "web_search_call").length;
  const p = CFG.price;
  const uncached = Math.max(0, input - cached);
  const usd = ((uncached * p.in + cached * p.cached + output * p.out) / 1e6) * discountFor(window) + searches * p.searchPerCall;
  return { input, cached, output, searches, usd };
}

export function record(step, resp, window) {
  const k = costOf(resp, window);
  spentUsd += k.usd;
  ledger.push({ step, id: resp.id, model: resp.model, window, ...k });
  return k;
}
export const ledgerRows = () => ledger;

/**
 * Appends this run's calls to the cost ledger (`file` is a temp file in tests; the real ledger is append-only).
 * `from` skips the rows an earlier call already saved; returns the row count to pass as `from` next time.
 */
const csvCell = (v) => {
  const s = String(v ?? "");
  return /[,"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export function writeLedgerCsv(date, file = join(ROOT, "research", "ledger.csv"), from = 0) {
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) appendFileSync(file, "date,step,response_id,model,window,input_tokens,cached_tokens,output_tokens,web_searches,cost_usd\n");
  for (const r of ledger.slice(from)) appendFileSync(file, [date, r.step, r.id, r.model, r.window, r.input, r.cached, r.output, r.searches, r.usd.toFixed(4)].map(csvCell).join(",") + "\n");
  return ledger.length;
}

// ---------- OpenAI Responses API ----------
export async function openai(method, path, body) {
  const key = apiKey();
  if (!key) throw Object.assign(new Error("OPENAI_API_KEY is not set"), { code: "NOKEY" });
  const res = await fetch(`https://api.openai.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  if (!res.ok) {
    const rawWait = res.headers?.get?.("retry-after")?.trim();
    const wait = rawWait ? Number(rawWait) : NaN; // seconds; blank, a date or no header gives NaN
    throw Object.assign(new Error(`OpenAI ${res.status}: ${text.slice(0, 300)}`), { status: res.status, ...(Number.isFinite(wait) && wait >= 0 ? { retryAfterSec: wait } : {}) });
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    // A truncated or proxy HTML 200 OK must be treated as transient so polling does not abort a running paid job.
    throw Object.assign(new Error(`OpenAI returned invalid JSON (${e.message}): ${text.slice(0, 200)}`), { status: 502 });
  }
}

/** True while a background response is still waiting or working at OpenAI. */
const stillRunning = (resp) => ["queued", "in_progress"].includes(resp.status);

/** Submit a background response and wait for it. Falls back to the soonest window when a discount window is refused. */
export async function runBackground(body, { window = "soonest", maxWaitMin = 180, pollSec = 30 } = {}) {
  const make = (w) => ({ ...body, background: true, store: true, ...(w !== "soonest" ? { background_options: { completion_window: w } } : {}) });
  let used = window;
  let resp;
  try {
    resp = await openai("POST", "/responses", make(window));
  } catch (e) {
    if (window === "soonest" || e.status !== 400) throw e;
    say("⚠", c.y(`window ${window} refused, using soonest`));
    used = "soonest";
    resp = await openai("POST", "/responses", make("soonest"));
  }
  const end = Date.now() + maxWaitMin * 60000;
  let misses = 0;
  let waitSec = pollSec;
  while (stillRunning(resp) && Date.now() < end) {
    await sleep(waitSec * 1000);
    waitSec = pollSec;
    try {
      resp = await openai("GET", `/responses/${resp.id}`);
      misses = 0;
    } catch (e) {
      // The paid job keeps running at OpenAI: a passing network or server error must not lose it.
      if (!transient(e) || ++misses > 5) throw Object.assign(e, { responseId: resp.id });
      if (Number.isFinite(e.retryAfterSec)) waitSec = Math.max(pollSec, Math.min(e.retryAfterSec, 120));
      say("⚠", c.y(`poll failed (${e.status || e.name}), trying again (${misses} of 5)`));
    }
  }
  return { resp, window: used };
}

/**
 * runBackground for the paid deep-research jobs: a job it stops waiting for (time limit, or polling that gives up)
 * would keep running and billing at OpenAI with no cost on the ledger, so it is cancelled and its worst case
 * (`reserveUsd`) stays out of the budget for the rest of the run. Returns what runBackground returns, or rethrows.
 */
export async function runBackgroundOrCancel(body, opts, reserveUsd) {
  const abandon = async (id) => {
    heldUsd += reserveUsd;
    try {
      const r = await openai("POST", `/responses/${id}/cancel`); // idempotent: a 2nd cancel returns the final state
      say("⏹", c.y(`stopped waiting: job ${id} ${r.status}; its worst case $${reserveUsd.toFixed(2)} stays held from the budget`));
      return r;
    } catch (e) {
      say("⚠", c.y(`could not cancel job ${id} (${e.status || e.name}): it may still finish and bill; $${reserveUsd.toFixed(2)} held from the budget`));
      return null;
    }
  };
  let out;
  try {
    out = await runBackground(body, opts);
  } catch (e) {
    if (e.responseId) await abandon(e.responseId);
    throw e;
  }
  if (stillRunning(out.resp)) out = { ...out, resp: (await abandon(out.resp.id)) || out.resp };
  return out;
}

/** True for errors worth retrying: rate limits, server errors, timeouts and network drops. */
export const transient = (e) => e?.status === 429 || e?.status >= 500 || ["TimeoutError", "AbortError", "TypeError"].includes(e?.name);

/** Plain text of a Responses API result. */
export function outputText(resp) {
  if (!resp) return "";
  if (typeof resp.output_text === "string" && resp.output_text) return resp.output_text;
  return (Array.isArray(resp.output) ? resp.output : [])
    .filter((o) => o?.type === "message")
    .flatMap((o) => (Array.isArray(o.content) ? o.content : []))
    .filter((p) => p?.type === "output_text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("\n");
}

/** An address safe to print in logs: no query string, where API keys travel (YouTube's `key=`). */
export const logUrl = (u) => {
  try { const x = new URL(u); return `${x.origin}${x.pathname}`; } catch { return "(bad address)"; }
};
const UA = "SolarityAIAcademyBot/1.0 (+https://github.com/Solarity-AI/solarity-ai-academy)";
/** GET with 1 retry after 3 s (configurable via retryMs for tests) on network errors and 5xx (sources like Hugging Face drop connections now and then). */
async function get(url, headers = {}, { retryMs = 3000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 && attempt < 2) {
        const rawWait = res.headers?.get?.("retry-after")?.trim();
        const wait = rawWait ? Number(rawWait) : NaN;
        if (Number.isFinite(wait) && wait >= 0 && wait <= 10) {
          res.body?.cancel?.().catch(() => {});
          await sleep(wait * 1000);
          continue;
        }
      }
      if (res.status >= 500 && attempt < 2) { res.body?.cancel?.().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
      if (!res.ok) { res.body?.cancel?.().catch(() => {}); throw Object.assign(new Error(`HTTP ${res.status} ${logUrl(url)}`), { final: true }); }
      return res;
    } catch (e) {
      if (e.final || attempt >= 2) throw e;
      if (retryMs > 0) await sleep(retryMs);
    }
  }
}
export const getJson = async (url, headers, opts) => (await get(url, headers, opts)).json();
export const getText = async (url, headers, opts) => (await get(url, headers, opts)).text();
