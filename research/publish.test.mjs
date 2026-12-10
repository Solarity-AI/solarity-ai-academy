// The generated feed and README block must match the library, and checking them must write nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { publish } from "./publish.mjs";
import { ROOT } from "./lib.mjs";

const files = [join(ROOT, "docs", "feed.xml"), join(ROOT, "README.md")];
const mtimes = () => files.map((f) => statSync(f).mtimeMs);

test("feed.xml and the README library block are up to date with resources.json", () => {
  const before = mtimes();
  assert.deepEqual(publish({ write: false }), []);
  assert.deepEqual(mtimes(), before);
});

test("--help prints usage and writes nothing", () => {
  const before = mtimes();
  const run = spawnSync(process.execPath, [join(ROOT, "research", "publish.mjs"), "--help"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Usage: node research\/publish\.mjs/);
  assert.deepEqual(mtimes(), before);
});

test("the feed names itself and gives each audience its own category", () => {
  const feed = readFileSync(join(ROOT, "docs", "feed.xml"), "utf8");
  assert.match(feed, /<atom:link href="[^"]+feed\.xml" rel="self" type="application\/rss\+xml"\/>/);
  assert.doesNotMatch(feed, /<category>[^<]*,[^<]*<\/category>/);
});

test("on a made-up library: the feed keeps the newest 50, escapes XML, and the README block lists 10 per role", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "academy-publish-"));
  const roles = ["engineers", "marketers", "video"];
  const day = (i) => `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`;
  const resources = Array.from({ length: 55 }, (_, i) => ({ id: `r${i}`, title: `Resource ${String(i).padStart(2, "0")}`, url: `https://example.com/${i}`, audience: [roles[i % 3]], why: `Why ${i}.`, summary: `What ${i}.`, added: day(i) }));
  resources.push({ id: "tricky", title: `Tools & <Tricks> "for" everyone's | table`, url: "https://example.com/a_(b)", audience: ["everyone"], why: "R&D <fast>", summary: "x", added: "2026-12-31" });
  const f = { libFile: join(dir, "resources.json"), feedFile: join(dir, "feed.xml"), readmeFile: join(dir, "README.md") };
  writeFileSync(f.libFile, JSON.stringify({ updated: "2026-12-31", resources }));
  writeFileSync(f.feedFile, "");
  writeFileSync(f.readmeFile, "# Academy\r\n\r\nIntro.\r\n\r\n## Suggest a resource\r\n\r\nOpen an issue.\r\n");
  assert.deepEqual(publish({ ...f, write: false }).length, 2, "both files start out of date");
  publish(f);
  assert.deepEqual(publish({ ...f, write: false }), [], "a second run finds nothing to change");
  const feed = readFileSync(f.feedFile, "utf8");
  assert.equal(feed.match(/<item>/g).length, 50);
  assert.match(feed, /<item>\s+<title>Tools &amp; &lt;Tricks&gt; &quot;for&quot; everyone&apos;s \| table<\/title>/, "the newest item comes first, escaped");
  assert.doesNotMatch(feed, /<guid isPermaLink="false">r[0-4]<\/guid>/, "the 5 oldest are left out");
  assert.match(feed, /<lastBuildDate>Thu, 31 Dec 2026 12:00:00 GMT<\/lastBuildDate>/);
  const readme = readFileSync(f.readmeFile, "utf8");
  assert.match(readme, /Intro\.\n\n<!-- LIBRARY:START -->\n## Newest resources\n\n56 resources in the library · updated 2026-12-31/, "the block goes in before Suggest a resource");
  assert.match(readme, /<!-- LIBRARY:END -->\n\n## Suggest a resource/);
  const sections = readme.split("### ").slice(1);
  assert.equal(sections.length, 3);
  for (const s of sections) {
    assert.equal(s.match(/^\| \[/gm).length, 10, s.split("\n")[0]);
    assert.ok(s.includes(String.raw`| [Tools & \<Tricks\> "for" everyone's \| table](https://example.com/a_%28b%29) | R&D \<fast\> | 2026-12-31 |`), "an everyone resource is in every role's list, escaped");
  }
});
