// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regenerates docs/feed.xml (RSS 2.0, newest 50 resources) and the README library section from docs/data/resources.json,
// and docs/briefs.xml (RSS 2.0, newest 30 briefs) from docs/data/reports.json and the briefs in docs/reports/.
// `--check` writes nothing and exits 1 when any of the 3 is out of date (part of `npm run check`).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, unknownFlags, writeAtomic } from "./lib.mjs";

const SITE = "https://academy.solarityai.com/";
const AUD = { engineers: "Software engineers", marketers: "Marketing engineers", security: "Security engineers" };
const x = (s) => String(s)
  .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "")
  .replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
// Model-written text goes into the README's Markdown table: escape what could end a cell or a link, or start markup.
export const md = (s) => String(s).replace(/[\\`*_[\]<>|]/g, "\\$&").replace(/\s+/g, " ");
// A link target that can't end the Markdown link or split a table cell early: brackets, angle brackets, pipes and spaces percent-encoded.
export const mdUrl = (u) => String(u).replace(/[()<>\s|]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** A brief's date as its page shows it: "Wednesday, December 9, 2026". */
const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
// Markdown to 1 line of plain text: link text kept (including escaped/nested brackets and balanced-paren URLs), code/emphasis marks dropped without eating snake_case underscores.
const plain = (s) => {
  const esc = [];
  return String(s).replace(/\x00/g, "")
    .replace(/\\([\\`*_[\]<>|])/g, (_, ch) => `\x00${esc.push(ch) - 1}\x00`)
    .replace(/\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\((?:[^()\s]+|\([^()\s]*\))*\)/g, "$1")
    .replace(/[`*]/g, "")
    .replace(/(^|[\s("“‘])_([^_\n]+)_(?=$|[\s.,;:!?)"”’])/g, "$1$2")
    .replace(/\x00(\d+)\x00/g, (_, i) => esc[Number(i)])
    .replace(/\s+/g, " ").trim();
};
/** A brief's feed summary: the bold lead (or opening sentence) of each pick in its 1st section ("Top 3 this week"), then how many resources it added. */
export function briefSummary(markdown, added) {
  const first = String(markdown ?? "").replace(/\r\n/g, "\n").split(/^## /m)[1] ?? "";
  const leads = [...first.matchAll(/^\s*(?:[-*]|\d+\.)\s+(.+)$/gm)].map((m) => {
    const bold = m[1].match(/^\*\*(.+?)\*\*/);
    if (bold) return plain(bold[1]);
    const text = plain(m[1]);
    return text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text;
  }).filter(Boolean);
  return [...leads, `${added} resource${added === 1 ? "" : "s"} added to the library.`].join(" ");
}

/** A brief's feed title: the name in its own H1, so the daily briefs from before the weekly run keep theirs, then its date. */
const briefTitle = (markdown, date) => `${markdown.match(/^\uFEFF?# +(AI (?:Daily|Weekly) Brief)\b/m)?.[1] ?? "AI Weekly Brief"}: ${longDate(date)}`;

/** The briefs feed: 1 item per brief, newest first, each linking to that brief's own address on the site. */
function briefsFeed(reports, docsDir, updated) {
  const newest = [...reports].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const items = newest.slice(0, 30).map((r) => {
    const file = join(docsDir, ...String(r.file).split("/"));
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const link = `${SITE}reports.html?date=${r.date}`;
    return `    <item>
      <title>${x(briefTitle(text, r.date))}</title>
      <link>${x(link)}</link>
      <guid isPermaLink="true">${x(link)}</guid>
      <pubDate>${new Date(`${r.date}T12:00:00Z`).toUTCString()}</pubDate>
      <description>${x(briefSummary(text, r.added))}</description>
    </item>
`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Solarity AI Academy · AI Weekly Brief</title>
    <link>${SITE}reports.html</link>
    <atom:link href="${SITE}briefs.xml" rel="self" type="application/rss+xml"/>
    <description>A weekly AI research brief for software engineers, marketing engineers and security engineers: what changed, what to use, and what to try this week.</description>
    <image>
      <url>${SITE}assets/brand/solarity-sun-mark-on-navy-192.png</url>
      <title>Solarity AI Academy · AI Weekly Brief</title>
      <link>${SITE}reports.html</link>
    </image>
    <language>en</language>
    <lastBuildDate>${new Date(`${newest[0]?.date ?? updated}T12:00:00Z`).toUTCString()}</lastBuildDate>
${items}  </channel>
</rss>
`;
}

/** Rewrites (or with write: false only compares) the 2 feeds and the README block. The file paths are for tests. */
export function publish({ write = true, libFile = join(ROOT, "docs", "data", "resources.json"), feedFile = join(ROOT, "docs", "feed.xml"), readmeFile = join(ROOT, "README.md"),
  reportsFile = join(ROOT, "docs", "data", "reports.json"), briefsFile = join(ROOT, "docs", "briefs.xml") } = {}) {
  const lib = JSON.parse(readFileSync(libFile, "utf8"));
  const newest = [...lib.resources].sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title));

  const items = newest.slice(0, 50).map((r) => `    <item>
      <title>${x(r.title)}</title>
      <link>${x(r.url)}</link>
      <guid isPermaLink="false">${x(r.id)}</guid>
      <pubDate>${new Date(`${r.added}T12:00:00Z`).toUTCString()}</pubDate>
${r.audience.map((a) => `      <category>${x(a)}</category>`).join("\n")}
      <description>${x(`${r.why} — ${r.summary}`)}</description>
    </item>`).join("\n");
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Solarity AI Academy</title>
    <link>${SITE}</link>
    <atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml"/>
    <description>Practical AI resources for software engineers, marketing engineers and security engineers.</description>
    <image>
      <url>${SITE}assets/brand/solarity-sun-mark-on-navy-192.png</url>
      <title>Solarity AI Academy</title>
      <link>${SITE}</link>
    </image>
    <language>en</language>
    <lastBuildDate>${new Date(`${lib.updated}T12:00:00Z`).toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>
`;

  const sections = Object.entries(AUD).map(([k, label]) => {
    const rows = newest.filter((r) => r.audience.includes(k) || r.audience.includes("everyone")).slice(0, 10)
      .map((r) => `| [${md(r.title)}](${mdUrl(r.url)}) | ${md(r.why)} | ${md(r.added)} |`).join("\n");
    return `### ${label}\n\n| Resource | Why it matters | Added |\n| --- | --- | --- |\n${rows}`;
  }).join("\n\n");
  const block = `<!-- LIBRARY:START -->\n## Newest resources\n\n${lib.resources.length} resources in the library · updated ${lib.updated} · [browse all](${SITE}) · [RSS](${SITE}feed.xml)\n\n${sections}\n<!-- LIBRARY:END -->`;
  const readme = readFileSync(readmeFile, "utf8").replace(/\r\n/g, "\n");
  let next;
  if (/<!-- LIBRARY:START -->[\s\S]*<!-- LIBRARY:END -->/.test(readme)) {
    next = readme.replace(/<!-- LIBRARY:START -->[\s\S]*<!-- LIBRARY:END -->/, () => block);
  } else if (readme.includes("## Suggest a resource")) {
    next = readme.replace("## Suggest a resource", () => `${block}\n\n## Suggest a resource`);
  } else {
    throw new Error(`README ${readmeFile} is missing both <!-- LIBRARY:START -->...<!-- LIBRARY:END --> and "## Suggest a resource"`);
  }
  // Compared without carriage returns, so a Windows checkout with CRLF line endings is not reported as stale.
  const same = (file, text) => existsSync(file) && readFileSync(file, "utf8").replace(/\r\n/g, "\n") === text;
  const reports = existsSync(reportsFile) ? JSON.parse(readFileSync(reportsFile, "utf8")).reports ?? [] : [];
  const briefs = briefsFeed(reports, dirname(dirname(reportsFile)), lib.updated);
  const stale = [[feedFile, feed], [readmeFile, next], [briefsFile, briefs]].filter(([file, text]) => !same(file, text)).map(([file]) => file);
  if (write) { writeAtomic(feedFile, feed); writeAtomic(readmeFile, next); writeAtomic(briefsFile, briefs); }
  return stale;
}

/** Runs the publish CLI; returns the process exit code so --check stale reporting and write paths can be tested in-process. */
export function runPublishCli(args = process.argv.slice(2), { publishFn = publish, root = ROOT, log = console.log, err = console.error } = {}) {
  if (args.includes("--help") || args.includes("-h")) {
    log([
      "Usage: node research/publish.mjs [--check]",
      "  (no flag)  rewrite docs/feed.xml and the README library section from docs/data/resources.json,",
      "             and docs/briefs.xml from docs/data/reports.json and the briefs in docs/reports/",
      "  --check    write nothing; exit 1 if any of the 3 is out of date",
    ].join("\n"));
    return 0;
  }
  const unknown = unknownFlags(args, ["--help", "-h", "--check"]);
  if (unknown.length) {
    err(`❌ unknown flag ${unknown.join(", ")}: nothing was written. See node research/publish.mjs --help`);
    return 1;
  }
  if (args.includes("--check")) {
    const normRoot = `${String(root).replace(/\\/g, "/").replace(/\/+$/, "")}/`;
    const stale = publishFn({ write: false }).map((file) => {
      const norm = String(file).replace(/\\/g, "/");
      return norm.startsWith(normRoot) ? norm.slice(normRoot.length) : norm;
    });
    if (stale.length) {
      err(`❌ out of date: ${stale.join(", ")}. Run: node research/publish.mjs`);
      return 1;
    }
    log("✅ feed.xml, briefs.xml and README library section are up to date");
    return 0;
  }
  publishFn();
  log("✅ feed.xml, briefs.xml and README library section updated");
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = runPublishCli(process.argv.slice(2));
}
