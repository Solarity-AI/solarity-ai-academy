#!/usr/bin/env node
// Validates docs/data/resources.json: required fields, allowed values, unique ids and URLs.
// Usage: node scripts/validate.mjs [resources.json] [roadmaps.json]   (exit 1 on any problem; defaults to docs/data/)
import { readFileSync } from "node:fs";

const [file = new URL("../docs/data/resources.json", import.meta.url), roadmapsFile = new URL("../docs/data/roadmaps.json", import.meta.url)] = process.argv.slice(2);
const ALLOWED = {
  audience: ["engineers", "marketers", "video", "everyone"],
  type: ["guide", "course", "docs", "tool", "benchmark", "newsletter", "podcast"],
  level: ["beginner", "intermediate", "advanced"],
  pricing: ["free", "freemium", "paid"],
};
const REQUIRED = ["id", "title", "url", "publisher", "audience", "type", "level", "pricing", "summary", "why", "tags", "added"];

const errors = [];
let data;
try {
  data = JSON.parse(readFileSync(file, "utf8"));
} catch (e) {
  console.error(`\x1b[31m❌ Cannot parse resources.json: ${e.message}\x1b[0m`);
  process.exit(1);
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(data.updated ?? "")) errors.push(`"updated" must be YYYY-MM-DD`);
const ids = new Set();
const urls = new Set();
for (const [i, r] of (data.resources ?? []).entries()) {
  const at = `#${i} ${r.id ?? "(no id)"}`;
  for (const k of REQUIRED) if (r[k] === undefined || r[k] === "" || (Array.isArray(r[k]) && !r[k].length)) errors.push(`${at}: missing ${k}`);
  if (r.id && !/^[a-z0-9-]+$/.test(r.id)) errors.push(`${at}: id must be kebab-case`);
  if (ids.has(r.id)) errors.push(`${at}: duplicate id`);
  ids.add(r.id);
  const u = String(r.url ?? "").replace(/\/$/, "").toLowerCase();
  if (!/^https:\/\//.test(r.url ?? "")) errors.push(`${at}: url must start with https://`);
  if (urls.has(u)) errors.push(`${at}: duplicate url`);
  urls.add(u);
  // The pages call .map and .join on these, so text instead of a list would break the whole library page.
  for (const k of ["audience", "tags"]) if (r[k] !== undefined && (!Array.isArray(r[k]) || r[k].some((x) => typeof x !== "string"))) errors.push(`${at}: ${k} must be a list of text values`);
  for (const a of Array.isArray(r.audience) ? r.audience : []) if (!ALLOWED.audience.includes(a)) errors.push(`${at}: bad audience "${a}"`);
  for (const k of ["type", "level", "pricing"]) if (r[k] && !ALLOWED[k].includes(r[k])) errors.push(`${at}: bad ${k} "${r[k]}"`);
  if (r.added && !/^\d{4}-\d{2}-\d{2}$/.test(r.added)) errors.push(`${at}: added must be YYYY-MM-DD`);
  if ((r.summary ?? "").length > 240) errors.push(`${at}: summary over 240 characters`);
  if ((r.why ?? "").length > 160) errors.push(`${at}: why over 160 characters`);
}

// Roadmaps: every linked resource id must exist in the library.
try {
  const rm = JSON.parse(readFileSync(roadmapsFile, "utf8"));
  for (const role of rm.roles) for (const l of role.levels) for (const s of l.steps) {
    for (const k of ["title", "do", "check"]) if (!s[k]) errors.push(`roadmap ${role.id}/${l.level}: step missing ${k}`);
    for (const id of s.resources) if (!ids.has(id)) errors.push(`roadmap ${role.id}/${l.level} "${s.title}": unknown resource id ${id}`);
  }
} catch (e) {
  errors.push(`roadmaps.json: ${e.message}`);
}

if (errors.length) {
  console.error(`\n\x1b[31m❌ ${errors.length} problem(s) in the library data\x1b[0m\n`);
  for (const e of errors) console.error(`   ⚠ ${e}`);
  console.error("");
  process.exit(1);
}
console.log(`\n\x1b[32m✅ resources.json valid · ${ids.size} resources\x1b[0m\n`);
