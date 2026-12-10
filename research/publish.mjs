// Regenerates docs/feed.xml (RSS 2.0, newest 50) and the README library section from docs/data/resources.json.
// `--check` writes nothing and exits 1 when either file is out of date (part of `npm run check`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, writeAtomic } from "./lib.mjs";

const SITE = "https://solarity-ai.github.io/solarity-ai-academy/";
const AUD = { engineers: "Software engineers", marketers: "Marketers", video: "AI video creators" };
const x = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
// Model-written text goes into the README's Markdown table: escape what could end a cell or a link, or start markup.
export const md = (s) => String(s).replace(/[\\`*_[\]<>|]/g, "\\$&").replace(/\s+/g, " ");
// A link target that can't end the Markdown link early: brackets, angle brackets and spaces percent-encoded.
export const mdUrl = (u) => String(u).replace(/[()<>\s]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** Rewrites (or with write: false only compares) the feed and the README block. The file paths are for tests. */
export function publish({ write = true, libFile = join(ROOT, "docs", "data", "resources.json"), feedFile = join(ROOT, "docs", "feed.xml"), readmeFile = join(ROOT, "README.md") } = {}) {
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
    <description>The most practical AI resources for software engineers, marketers and AI video creators.</description>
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
  const next = /<!-- LIBRARY:START -->[\s\S]*<!-- LIBRARY:END -->/.test(readme)
    ? readme.replace(/<!-- LIBRARY:START -->[\s\S]*<!-- LIBRARY:END -->/, block)
    : readme.replace("## Suggest a resource", `${block}\n\n## Suggest a resource`);
  // Compared without carriage returns, so a Windows checkout with CRLF line endings is not reported as stale.
  const same = (file, text) => readFileSync(file, "utf8").replace(/\r\n/g, "\n") === text;
  const stale = [[feedFile, feed], [readmeFile, next]].filter(([file, text]) => !same(file, text)).map(([file]) => file);
  if (write) { writeAtomic(feedFile, feed); writeAtomic(readmeFile, next); }
  return stale;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log([
      "Usage: node research/publish.mjs [--check]",
      "  (no flag)  rewrite docs/feed.xml and the README library section from docs/data/resources.json",
      "  --check    write nothing; exit 1 if either file is out of date",
    ].join("\n"));
  } else if (args.includes("--check")) {
    const stale = publish({ write: false }).map((file) => file.slice(ROOT.length + 1).replace(/\\/g, "/"));
    if (stale.length) {
      console.error(`❌ out of date: ${stale.join(", ")}. Run: node research/publish.mjs`);
      process.exitCode = 1;
    } else console.log("✅ feed.xml and README library section are up to date");
  } else {
    publish();
    console.log("✅ feed.xml and README library section updated");
  }
}
