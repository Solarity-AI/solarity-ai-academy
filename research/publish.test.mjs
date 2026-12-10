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
