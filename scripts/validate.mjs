#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Validates docs/data/resources.json (required fields, allowed values, unique ids and URLs), roadmaps.json and reports.json.
// Usage: node scripts/validate.mjs [resources.json] [roadmaps.json] [reports.json]   (exit 1 on any problem; defaults to docs/data/)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// The allowed values and URL normalization live once, beside the research engine that writes them.
import { normUrl } from "../research/lib.mjs";
import { ALLOWED, isHttps } from "../research/score.mjs";

const DEFAULT_RESOURCES = new URL("../docs/data/resources.json", import.meta.url);
const DEFAULT_ROADMAPS = new URL("../docs/data/roadmaps.json", import.meta.url);
const DEFAULT_REPORTS = new URL("../docs/data/reports.json", import.meta.url);
const REQUIRED = ["id", "title", "url", "publisher", "audience", "type", "level", "pricing", "summary", "why", "tags", "added"];
const TEXT_FIELDS = ["id", "title", "url", "publisher", "type", "level", "pricing", "summary", "why", "added"];
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Validates resources, roadmaps and reports files; returns { ok, errors, count, parseError }. */
export function validateFiles(file = DEFAULT_RESOURCES, roadmapsFile = DEFAULT_ROADMAPS, reportsFile = DEFAULT_REPORTS) {
  const errors = [];
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { ok: false, errors: [`Cannot parse resources.json: ${e.message}`], count: 0, parseError: e.message };
  }
  const ids = new Set();
  const urls = new Set();
  if (!isObj(data)) {
    errors.push(`resources.json must be an object`);
  } else {
    if (!isDate(data.updated)) errors.push(`"updated" must be YYYY-MM-DD`);
    if (!Array.isArray(data.resources)) {
      errors.push(`"resources" must be a list`);
    } else for (const [i, r] of data.resources.entries()) {
      if (!isObj(r)) { errors.push(`#${i}: resource must be an object`); continue; }
      const at = `#${i} ${typeof r.id === "string" && r.id ? r.id : "(no id)"}`;
      for (const k of REQUIRED) {
        const v = r[k];
        if (v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length)) errors.push(`${at}: missing ${k}`);
      }
      for (const k of TEXT_FIELDS) if (r[k] !== undefined && r[k] !== null && typeof r[k] !== "string") errors.push(`${at}: ${k} must be text`);
      if (typeof r.id === "string" && r.id) {
        if (!/^[a-z0-9-]+$/.test(r.id)) errors.push(`${at}: id must be kebab-case`);
        if (ids.has(r.id)) errors.push(`${at}: duplicate id`);
        ids.add(r.id);
      }
      if (typeof r.url === "string" && r.url) {
        const u = normUrl(r.url);
        if (!/^https:\/\//.test(r.url)) errors.push(`${at}: url must start with https://`);
        else if (!isHttps(r.url)) errors.push(`${at}: url is not a valid https address`);
        if (urls.has(u)) errors.push(`${at}: duplicate url`);
        urls.add(u);
      }
      // The pages call .map and .join on these, so text instead of a list would break the whole library page.
      for (const k of ["audience", "tags"]) {
        if (r[k] === undefined) continue;
        if (!Array.isArray(r[k]) || r[k].some((x) => typeof x !== "string" || !x.trim())) errors.push(`${at}: ${k} must be a list of non-empty text values`);
        else if (new Set(r[k]).size !== r[k].length) errors.push(`${at}: duplicate ${k}`);
      }
      for (const a of Array.isArray(r.audience) ? r.audience : []) if (!ALLOWED.audience.includes(a)) errors.push(`${at}: bad audience "${a}": use ${ALLOWED.audience.join(", ")}`);
      for (const k of ["type", "level", "pricing"]) if (typeof r[k] === "string" && r[k] && !ALLOWED[k].includes(r[k])) errors.push(`${at}: bad ${k} "${r[k]}": use ${ALLOWED[k].join(", ")}`);
      if (typeof r.added === "string" && r.added && !isDate(r.added)) errors.push(`${at}: added must be YYYY-MM-DD`);
      if (r.score !== undefined && (typeof r.score !== "number" || !Number.isFinite(r.score) || r.score < 1 || r.score > 10)) errors.push(`${at}: score must be a number from 1 to 10`);
      if (typeof r.summary === "string" && r.summary.length > 240) errors.push(`${at}: summary over 240 characters`);
      if (typeof r.why === "string" && r.why.length > 160) errors.push(`${at}: why over 160 characters`);
    }
  }

  // Roadmaps: every linked resource id must exist in the library.
  try {
    const rm = JSON.parse(readFileSync(roadmapsFile, "utf8"));
    if (!isObj(rm)) {
      errors.push(`roadmaps.json must be an object`);
    } else if (!Array.isArray(rm.roles)) {
      errors.push(`roadmaps.json: "roles" must be a list`);
    } else {
      if (!rm.roles.length) errors.push(`roadmaps.json: "roles" must not be empty`);
      // Role ids and levels go into the pages' links and attributes, so they must be plain words.
      const roleIds = new Set();
      for (const role of rm.roles) {
        if (!isObj(role)) { errors.push(`roadmaps.json: role must be an object`); continue; }
        if (typeof role.id !== "string" || !/^[a-z0-9-]+$/.test(role.id)) errors.push(`roadmap role "${role.id}": id must be kebab-case`);
        else if (roleIds.has(role.id)) errors.push(`roadmap role "${role.id}": duplicate role id`);
        else roleIds.add(role.id);
        if (typeof role.label !== "string" || !role.label.trim()) errors.push(`roadmap ${role.id}: missing label`);
        if (!Array.isArray(role.levels)) { errors.push(`roadmap ${role.id}: "levels" must be a list`); continue; }
        if (!role.levels.length) errors.push(`roadmap ${role.id}: "levels" must not be empty`);
        const seenLevels = new Set();
        for (const l of role.levels) {
          if (!isObj(l)) { errors.push(`roadmap ${role.id}: level must be an object`); continue; }
          if (!ALLOWED.level.includes(l.level)) errors.push(`roadmap ${role.id}: bad level "${l.level}": use ${ALLOWED.level.join(", ")}`);
          else if (seenLevels.has(l.level)) errors.push(`roadmap ${role.id}: duplicate level "${l.level}"`);
          else seenLevels.add(l.level);
          for (const k of ["goal", "time", "outcome"]) if (typeof l[k] !== "string" || !l[k].trim()) errors.push(`roadmap ${role.id}/${l.level}: missing ${k}`);
          if (!Array.isArray(l.steps)) { errors.push(`roadmap ${role.id}/${l.level}: "steps" must be a list`); continue; }
          if (!l.steps.length) errors.push(`roadmap ${role.id}/${l.level}: "steps" must not be empty`);
          for (const s of l.steps) {
            if (!isObj(s)) { errors.push(`roadmap ${role.id}/${l.level}: step must be an object`); continue; }
            for (const k of ["title", "do", "check"]) if (typeof s[k] !== "string" || !s[k].trim()) errors.push(`roadmap ${role.id}/${l.level}: step missing ${k}`);
            if (!Array.isArray(s.resources)) { errors.push(`roadmap ${role.id}/${l.level} "${s.title}": "resources" must be a list`); continue; }
            if (!s.resources.length) errors.push(`roadmap ${role.id}/${l.level} "${s.title}": "resources" must not be empty`);
            const seenRes = new Set();
            for (const id of s.resources) {
              if (!ids.has(id)) errors.push(`roadmap ${role.id}/${l.level} "${s.title}": unknown resource id ${id}`);
              else if (seenRes.has(id)) errors.push(`roadmap ${role.id}/${l.level} "${s.title}": duplicate resource id ${id}`);
              else seenRes.add(id);
            }
          }
        }
      }
    }
  } catch (e) {
    errors.push(`roadmaps.json: ${e.message}`);
  }

  // Daily briefs index: the briefs page fetches each file, so it must be a brief under reports/, never another address.
  try {
    const parsed = JSON.parse(readFileSync(reportsFile, "utf8"));
    if (!isObj(parsed)) {
      errors.push(`reports.json must be an object`);
    } else {
      const { reports = [] } = parsed;
      if (!Array.isArray(reports)) {
        errors.push(`reports.json: "reports" must be a list`);
      } else {
        const reportsPath = reportsFile instanceof URL ? fileURLToPath(reportsFile) : reportsFile;
        const docsDir = dirname(dirname(reportsPath));
        const hasReportsDir = existsSync(join(docsDir, "reports"));
        const reportDates = new Set();
        for (const r of reports) {
          if (!isObj(r)) { errors.push(`reports.json: report entry must be an object`); continue; }
          const at = `reports.json ${r.date ?? "(no date)"}`;
          if (!isDate(r.date)) errors.push(`${at}: date must be YYYY-MM-DD`);
          else if (reportDates.has(r.date)) errors.push(`${at}: duplicate date`);
          else reportDates.add(r.date);
          if (r.file !== `reports/${r.date}.md`) errors.push(`${at}: file must be reports/<date>.md`);
          else if (hasReportsDir && !existsSync(join(docsDir, r.file))) errors.push(`${at}: missing file ${r.file}`);
          if (!Number.isInteger(r.added) || r.added < 0) errors.push(`${at}: added must be a whole number`);
          if (r.costUsd !== undefined && (typeof r.costUsd !== "number" || !Number.isFinite(r.costUsd) || r.costUsd < 0)) errors.push(`${at}: costUsd must be a non-negative number`);
          if (typeof r.deep !== "boolean") errors.push(`${at}: deep must be true or false`);
        }
      }
    }
  } catch (e) {
    if (e.code !== "ENOENT") errors.push(`reports.json: ${e.message}`);
  }

  return { ok: errors.length === 0, errors, count: ids.size, parseError: null };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(`Usage: node scripts/validate.mjs [resources.json] [roadmaps.json] [reports.json]   (npm run validate)
  Checks the library, the roadmaps' resource links and the briefs index; exit 1 lists every problem.
  With no files it checks docs/data/.`);
    process.exit(0);
  }
  const flags = argv.filter((a) => a.startsWith("-"));
  if (flags.length) {
    console.error(`\x1b[31m❌ unknown flag ${flags.join(", ")}: nothing was checked. See node scripts/validate.mjs --help\x1b[0m`);
    process.exit(1);
  }
  const [file = DEFAULT_RESOURCES, roadmapsFile = DEFAULT_ROADMAPS, reportsFile = DEFAULT_REPORTS] = argv;
  const res = validateFiles(file, roadmapsFile, reportsFile);
  if (res.parseError) {
    console.error(`\x1b[31m❌ Cannot parse resources.json: ${res.parseError}\x1b[0m`);
    process.exit(1);
  }
  if (!res.ok) {
    console.error(`\n\x1b[31m❌ ${res.errors.length} problem${res.errors.length === 1 ? "" : "s"} in the library data\x1b[0m\n`);
    for (const e of res.errors) console.error(`   ⚠ ${e}`);
    console.error("");
    process.exit(1);
  }
  console.log(`\n\x1b[32m✅ resources.json valid · ${res.count} resources\x1b[0m\n`);
}
