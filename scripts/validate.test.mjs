// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The data check is the gate the research bot's pull request passes before it merges itself: each rule it enforces
// gets a broken copy of the real data in a temp folder, and the check must name the problem and exit 1.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateFiles } from "./validate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f) => JSON.parse(readFileSync(join(ROOT, "docs", "data", f), "utf8"));
const dir = mkdtempSync(join(tmpdir(), "academy-validate-rules-"));
after(() => rmSync(dir, { recursive: true, force: true }));
/** Runs validateFiles in-process on edited copies of the 3 data files; `edit` changes them in place. */
function check(edit, name) {
  const files = { lib: data("resources.json"), rm: data("roadmaps.json"), rep: data("reports.json") };
  edit?.(files);
  const paths = ["lib", "rm", "rep"].map((k) => join(dir, `${name}-${k}.json`));
  for (const [i, k] of ["lib", "rm", "rep"].entries()) writeFileSync(paths[i], typeof files[k] === "string" ? files[k] : JSON.stringify(files[k]));
  const res = validateFiles(...paths);
  if (res.parseError) return { status: 1, stdout: "", stderr: `❌ Cannot parse resources.json: ${res.parseError}\n`, ...res };
  if (!res.ok) {
    return {
      status: 1,
      stdout: "",
      stderr: `❌ ${res.errors.length} problem${res.errors.length === 1 ? "" : "s"} in the library data\n${res.errors.map((e) => `   ⚠ ${e}`).join("\n")}\n`,
      ...res,
    };
  }
  return { status: 0, stdout: `✅ resources.json valid · ${res.count} resources\n`, stderr: "", ...res };
}

test("the real library, roadmaps and briefs pass, with the resource count", () => {
  const r = check(null, "ok");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`resources\\.json valid · ${data("resources.json").resources.length} resources`));
});

test("resources: duplicates, bad links, missing fields, bad values and over-long text each fail by name", () => {
  const r = check(({ lib, rm }) => {
    // Break only resources no roadmap links, so every problem below is the one this test made.
    const linked = new Set(rm.roles.flatMap((role) => role.levels.flatMap((l) => l.steps.flatMap((s) => s.resources))));
    const [a, b, c, d, e, f, g, h, i, j, k] = lib.resources.filter((r) => !linked.has(r.id));
    b.id = a.id; // duplicate id
    c.url = `${a.url.toUpperCase()}/`.replace(/^HTTPS/, "https"); // same address, other case, trailing slash
    d.url = d.url.replace("https://", "http://");
    delete e.summary;
    f.tags = [];
    g.id = "Not Kebab";
    h.type = "video";
    i.added = "10/12/2026";
    j.summary = "x".repeat(241);
    k.why = "y".repeat(161);
    lib.updated = "today";
  }, "bad");
  assert.equal(r.status, 1);
  for (const msg of [/duplicate id/, /duplicate url/, /url must start with https:\/\//, /missing summary/, /missing tags/, /id must be kebab-case/, /bad type "video"/, /added must be YYYY-MM-DD/, /summary over 240 characters/, /why over 160 characters/, /"updated" must be YYYY-MM-DD/]) {
    assert.match(r.stderr, msg);
  }
  assert.match(r.stderr, /11 problems in the library data/, "1 line per problem, nothing else");
  assert.match(r.stderr, /bad type "video": use guide, /, "a bad value names the allowed ones");
});

test("text at the limits passes: a 240-character summary and a 160-character why", () => {
  const r = check(({ lib }) => { lib.resources[0].summary = "s".repeat(240); lib.resources[0].why = "w".repeat(160); }, "limits");
  assert.equal(r.status, 0, r.stderr);
});

test("roadmaps: a step that links a resource the library lacks, or misses its check, fails", () => {
  const r = check(({ rm }) => {
    const step = rm.roles[0].levels[0].steps[0];
    step.resources = [...step.resources, "no-such-resource"];
    delete rm.roles[1].levels[1].steps[0].check;
    rm.roles[2].levels[2].steps[5].resources = ["no-such-security-resource"];
  }, "roadmap");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown resource id no-such-resource/);
  assert.match(r.stderr, /roadmap security\/advanced "[^"]+": unknown resource id no-such-security-resource/);
  assert.match(r.stderr, /step missing check/);
});

test("a library file that is not JSON stops the check at once, and a missing briefs index is fine", () => {
  const bad = check((f) => { f.lib = '{"resources": [ '; }, "unparsable");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Cannot parse resources\.json/);
  const noBriefs = validateFiles(join(ROOT, "docs", "data", "resources.json"), join(ROOT, "docs", "data", "roadmaps.json"), join(dir, "no-such-reports.json"));
  assert.equal(noBriefs.ok, true, noBriefs.errors.join("\n"));
});

test("briefs index: a deep flag that is not true or false fails", () => {
  const r = check(({ rep }) => { rep.reports[0].deep = "yes"; }, "brief");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /deep must be true or false/);
});

test("TC-277 briefs index: duplicate dates fail validation", () => {
  const r = check(({ rep }) => { rep.reports.push({ ...rep.reports[0] }); }, "dup-brief");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /duplicate date/);
});

test("TC-306 validator rejects impossible calendar dates, malformed https URLs and non-array fields, and has no raw ESC bytes", () => {
  assert.equal((readFileSync(join(ROOT, "scripts", "validate.mjs"), "utf8").match(/\x1b/g) || []).length, 0, "no raw ESC bytes in validate.mjs source");
  const badDates = check(({ lib, rep }) => {
    lib.updated = "2026-02-30";
    lib.resources[0].added = "2026-13-45";
    lib.resources[1].url = "https://example.com/has space";
    rep.reports[0].date = "2026-04-31";
    rep.reports[0].file = "reports/2026-04-31.md";
  }, "bad-dates-and-url");
  assert.equal(badDates.status, 1);
  assert.match(badDates.stderr, /"updated" must be YYYY-MM-DD/);
  assert.match(badDates.stderr, /added must be YYYY-MM-DD/);
  assert.match(badDates.stderr, /url is not a valid https address/);
  assert.match(badDates.stderr, /date must be YYYY-MM-DD/);

  const nonArrays = check((f) => {
    f.lib.resources = "not-a-list";
    f.rm.roles = "not-a-list";
    f.rep.reports = "not-a-list";
  }, "non-arrays");
  assert.equal(nonArrays.status, 1);
  assert.match(nonArrays.stderr, /"resources" must be a list/);
  assert.match(nonArrays.stderr, /"roles" must be a list/);
  assert.match(nonArrays.stderr, /"reports" must be a list/);
  assert.doesNotMatch(nonArrays.stderr, /TypeError/);
});

test("TC-311 validator catches normalized duplicate URLs and missing brief markdown files, and the docs match the roadmaps and the weekly run", async () => {
  const { mkdirSync } = await import("node:fs");
  // 1. Normalized duplicate URL (www + tracking param + fragment) fails validation.
  const dupNorm = check(({ lib, rm }) => {
    const linked = new Set(rm.roles.flatMap((role) => role.levels.flatMap((l) => l.steps.flatMap((s) => s.resources))));
    const [a, b] = lib.resources.filter((r) => !linked.has(r.id));
    const u = new URL(a.url);
    const host = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
    b.url = `https://${host}${u.pathname}?utm_source=openai#top`;
  }, "dup-norm-url");
  assert.equal(dupNorm.status, 1);
  assert.match(dupNorm.stderr, /duplicate url/);

  // 2. Missing brief markdown file when a sibling reports/ directory exists fails validation.
  const docs = mkdtempSync(join(tmpdir(), "academy-validate-reports-"));
  try {
    mkdirSync(join(docs, "data"));
    mkdirSync(join(docs, "reports"));
    writeFileSync(join(docs, "data", "reports.json"), JSON.stringify({ reports: [{ date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, deep: true }] }));
    const missingMd = validateFiles(
      join(ROOT, "docs", "data", "resources.json"),
      join(ROOT, "docs", "data", "roadmaps.json"),
      join(docs, "data", "reports.json"),
    );
    assert.equal(missingMd.ok, false);
    assert.match(missingMd.errors.join("\n"), /missing file reports\/2026-12-16\.md/);
  } finally {
    rmSync(docs, { recursive: true, force: true });
  }

  // 3. The docs count the roadmaps the data holds, and describe the weekly run.
  const { roles } = data("roadmaps.json");
  const roadmaps = roles.reduce((n, r) => n + r.levels.length, 0);
  for (const doc of ["README.md", "AGENTS.md", "PLAN.md", "docs/what-is-proven.md"]) {
    // Without the README's library list: the weekly run writes it, and a resource may be about 5 roadmaps or a daily brief.
    const text = readFileSync(join(ROOT, doc), "utf8").replace(/<!-- LIBRARY:START -->[\s\S]*<!-- LIBRARY:END -->/, "");
    const counts = [...text.matchAll(/(\d+) roadmaps\b/g)];
    assert.ok(counts.length, `${doc} says how many roadmaps there are`);
    for (const m of counts) assert.equal(Number(m[1]), roadmaps, `${doc}: "${m[0]}"`);
    for (const m of text.matchAll(/(\d+) roles (?:×|with) 3 levels/g)) assert.equal(Number(m[1]), roles.length, `${doc}: "${m[0]}"`);
    assert.doesNotMatch(text, /Daily \d\d:\d\d|daily (run|brief|research)|17 7 \* \* \*/i, `${doc} still describes a daily run`);
  }
});

test("TC-359 validator handles null/non-object entries cleanly, rejects non-string or blank text, and catches duplicate roadmap roles or levels", () => {
  // 1. Null and primitive array entries never crash with uncaught TypeError.
  const nulls = check(({ lib, rm, rep }) => {
    lib.resources.push(null, "bad");
    rm.roles.push(null);
    rm.roles[0].levels.push(null);
    rm.roles[0].levels[0].steps.push(null);
    rep.reports.push(null);
  }, "null-entries");
  assert.equal(nulls.status, 1);
  assert.doesNotMatch(nulls.stderr, /TypeError/);
  assert.match(nulls.stderr, /resource must be an object/);
  assert.match(nulls.stderr, /role must be an object/);
  assert.match(nulls.stderr, /level must be an object/);
  assert.match(nulls.stderr, /step must be an object/);
  assert.match(nulls.stderr, /report entry must be an object/);

  // 2. Non-object JSON roots fail cleanly without TypeError.
  const nullRoots = check((f) => { f.lib = "null"; f.rm = "[]"; f.rep = "null"; }, "null-roots");
  assert.equal(nullRoots.status, 1);
  assert.doesNotMatch(nullRoots.stderr, /TypeError/);
  assert.match(nullRoots.stderr, /resources\.json must be an object/);

  // 3. Non-string and whitespace-only text fields fail validation.
  const badText = check(({ lib, rm }) => {
    lib.resources[0].title = 42;
    lib.resources[1].summary = ["not-text"];
    lib.resources[2].why = "   ";
    rm.roles[0].levels[0].steps[0].do = "   ";
  }, "bad-text");
  assert.equal(badText.status, 1);
  assert.match(badText.stderr, /title must be text/);
  assert.match(badText.stderr, /summary must be text/);
  assert.match(badText.stderr, /missing why/);
  assert.match(badText.stderr, /step missing do/);

  // 4. Duplicate roadmap role IDs, duplicate levels per role, and empty steps/resources arrays fail validation.
  const dupRoadmaps = check(({ rm }) => {
    rm.roles.push({ ...rm.roles[0], levels: [{ ...rm.roles[0].levels[0], steps: [] }] });
    rm.roles[0].levels.push({ ...rm.roles[0].levels[0] });
    rm.roles[1].levels[0].steps[0].resources = [];
  }, "dup-roadmaps");
  assert.equal(dupRoadmaps.status, 1);
  assert.match(dupRoadmaps.stderr, /duplicate role id/);
  assert.match(dupRoadmaps.stderr, /duplicate level/);
  assert.match(dupRoadmaps.stderr, /"steps" must not be empty/);
  assert.match(dupRoadmaps.stderr, /"resources" must not be empty/);
});

test("TC-414 validator rejects blank or duplicate tags/audience, bad resource score, missing roadmap metadata, and bad report costUsd", () => {
  const r = check(({ lib, rm, rep }) => {
    lib.resources[0].tags = ["mcp", "   "];
    lib.resources[1].tags = ["agents", "agents"];
    lib.resources[2].audience = ["engineers", "engineers"];
    lib.resources[3].score = "high";
    lib.resources[4].score = 11;
    rm.roles[0].label = "   ";
    delete rm.roles[0].levels[0].goal;
    rm.roles[0].levels[1].time = "";
    delete rm.roles[1].levels[0].outcome;
    rep.reports[0].costUsd = -0.5;
  }, "meta-and-score");
  assert.equal(r.status, 1);
  for (const pat of [
    /tags must be a list of non-empty text values/,
    /duplicate tags/,
    /duplicate audience/,
    /score must be a number from 1 to 10/,
    /missing label/,
    /missing goal/,
    /missing time/,
    /missing outcome/,
    /costUsd must be a non-negative number/,
  ]) assert.match(r.stderr, pat, `expected ${pat} in:\n${r.stderr}`);
});

test("TC-438 validator rejects empty roadmap roles or levels and duplicate step resource ids", () => {
  const emptyRoles = check(({ rm }) => { rm.roles = []; }, "empty-roles");
  assert.equal(emptyRoles.status, 1);
  assert.match(emptyRoles.stderr, /"roles" must not be empty/);

  const emptyLevelsAndDupRes = check(({ rm }) => {
    rm.roles[0].levels = [];
    const firstId = rm.roles[1].levels[0].steps[0].resources[0];
    rm.roles[1].levels[0].steps[0].resources = [firstId, firstId];
  }, "empty-levels-dup-res");
  assert.equal(emptyLevelsAndDupRes.status, 1);
  assert.match(emptyLevelsAndDupRes.stderr, /"levels" must not be empty/);
  assert.match(emptyLevelsAndDupRes.stderr, /duplicate resource id/);
});

test("TC-446 validator rejects triple-slash, credentialed, and malformed dot-host resource URLs", () => {
  const r = check(({ lib }) => {
    lib.resources[0].url = "https:///path";
    lib.resources[1].url = "https://user:pass@example.com/docs";
    lib.resources[2].url = "https://.com/bad";
  }, "bad-https-urls");
  assert.equal(r.status, 1);
  assert.equal((r.stderr.match(/url is not a valid https address/g) || []).length, 3, `expected 3 invalid https URL errors, got:\n${r.stderr}`);
});

test("TC-539 validateFiles validates default data in-process and CLI handles --help, unknown flags, and 0/1 exit codes", () => {
  const realCount = data("resources.json").resources.length;
  const direct = validateFiles();
  assert.deepEqual({ ok: direct.ok, errors: direct.errors, count: direct.count, parseError: direct.parseError }, {
    ok: true,
    errors: [],
    count: realCount,
    parseError: null,
  });

  const badJsonRmRep = check((f) => { f.rm = "{broken"; f.rep = "{broken"; }, "cli-bad-rm-rep");
  assert.equal(badJsonRmRep.status, 1);
  assert.match(badJsonRmRep.stderr, /roadmaps\.json:/);
  assert.match(badJsonRmRep.stderr, /reports\.json:/);

  const cli = (args) => spawnSync(process.execPath, [join(ROOT, "scripts", "validate.mjs"), ...args], { encoding: "utf8", timeout: 10000 });
  const okRun = cli([]);
  assert.equal(okRun.status, 0, okRun.stderr);
  assert.match(okRun.stdout, new RegExp(`resources\\.json valid · ${realCount} resources`));

  const badPath = join(dir, "cli-bad-lib.json");
  const broken = data("resources.json");
  broken.updated = "bad-date";
  writeFileSync(badPath, JSON.stringify(broken));
  const failRun = cli([badPath, join(ROOT, "docs", "data", "roadmaps.json"), join(ROOT, "docs", "data", "reports.json")]);
  assert.equal(failRun.status, 1);
  assert.match(failRun.stderr, /1 problem in the library data/);
  assert.match(failRun.stderr, /"updated" must be YYYY-MM-DD/);

  const unparsablePath = join(dir, "cli-unparsable.json");
  writeFileSync(unparsablePath, "{broken");
  const parseRun = cli([unparsablePath]);
  assert.equal(parseRun.status, 1);
  assert.match(parseRun.stderr, /Cannot parse resources\.json/);

  const helpRun = cli(["--help"]);
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /Usage: node scripts\/validate\.mjs/);

  const badFlag = cli(["--bogus"]);
  assert.equal(badFlag.status, 1);
  assert.match(badFlag.stderr, /unknown flag --bogus/);
});
