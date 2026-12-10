// Regression tests from the QA pass of 2026-12-09: the pages' shared helpers, the data check, the preview server
// and the research scripts' flags. TC-<n> names the GitHub Test Case each test covers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("../docs/shared.js");
const S = globalThis.AcademyShared;
const src = (f) => readFileSync(join(ROOT, "docs", f), "utf8");
const setStorage = (value) => Object.defineProperty(globalThis, "localStorage", { value, configurable: true, writable: true });

test("TC-96 TC-72 pages keep working when site storage is blocked or its saved value is damaged", () => {
  const deny = () => { throw new Error("SecurityError: access denied"); };
  setStorage({ getItem: deny, setItem: deny, removeItem: deny });
  assert.equal(S.load("academy.role", null), null);
  assert.doesNotThrow(() => S.store("academy.role", "marketers"));
  assert.doesNotThrow(() => S.store("academy.role", null));
  setStorage({ getItem: () => "{not json" });
  assert.deepEqual(S.load("academy.roadmap.done", [], true), []);
  setStorage({ getItem: () => '["marketers/beginner/0"]' });
  assert.deepEqual(S.load("academy.roadmap.done", [], true), ["marketers/beginner/0"]);
  // The pages reach storage only through these helpers.
  for (const f of ["app.js", "roadmaps.js"]) assert.doesNotMatch(src(f), /localStorage\./, `${f} must use AcademyShared.load/store`);
  assert.match(src("roadmaps.js"), /Array\.isArray\(saved\)/, "roadmaps.js ignores a saved value that is not a list");
});

test("TC-74 a pause after a space keeps the space in the search box", () => {
  assert.equal(S.syncText("prompt ", "prompt"), null); // typing: leave the box alone
  assert.equal(S.syncText("", "rag"), "rag"); // a shared address fills the box
  assert.equal(S.syncText("rag", ""), ""); // Reset empties it
  assert.match(src("app.js"), /S\.syncText\(els\.q\.value, state\.q\)/, "app.js writes the search box only through syncText");
});

test("TC-81 unknown values in the address fall back to a real choice", () => {
  assert.equal(S.pick("bogus", ["new", "az", "level"], "new"), "new");
  assert.equal(S.pick("az", ["new", "az", "level"], "new"), "az");
  assert.equal(S.pick(null, ["all", "engineers"], "all"), "all");
  assert.match(src("app.js"), /sort: S\.pick\(/, "app.js checks the address values");
  const roadmaps = src("roadmaps.js");
  assert.match(roadmaps, /S\.pick\(p\.get\("level"\)/, "roadmaps.js checks the level from the address");
  assert.match(roadmaps, /render\(\);\s+save\(\);/, "roadmaps.js writes the corrected role back to the address after drawing");
});

test("TC-103 a brief file that answers 404 is an error, not page text", async () => {
  const fake = (ok, status) => async () => ({ ok, status, text: async () => "<!doctype html><h1>404</h1>" });
  await assert.rejects(S.getText("reports/x.md", fake(false, 404)), /HTTP 404/);
  assert.equal(await S.getText("reports/x.md", fake(true, 200)), "<!doctype html><h1>404</h1>");
  assert.match(src("reports.js"), /S\.getText\(d\.dataset\.file\)/, "reports.js loads briefs through getText");
});

test("TC-114 the data check rejects tags or audience written as text", () => {
  const dir = mkdtempSync(join(tmpdir(), "academy-validate-"));
  const lib = JSON.parse(readFileSync(join(ROOT, "docs", "data", "resources.json"), "utf8"));
  lib.resources[0].tags = "agents, rag";
  lib.resources[1].audience = "engineers";
  writeFileSync(join(dir, "resources.json"), JSON.stringify(lib));
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "validate.mjs"), join(dir, "resources.json"), join(ROOT, "docs", "data", "roadmaps.json")], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tags must be a list/);
  assert.match(r.stderr, /audience must be a list/);
  assert.doesNotMatch(r.stderr, /bad audience "e"/);
});

test("TC-118 the preview answers like GitHub Pages: 404 page, /solarity-ai-academy/ paths, nothing outside docs", async (t) => {
  const port = 18000 + Math.floor(Math.random() * 1000);
  const server = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => server.kill());
  await new Promise((ok, fail) => { server.stdout.on("data", (d) => String(d).includes("Serving") && ok()); server.on("exit", fail); });
  const get = (p) => fetch(`http://localhost:${port}${p}`);
  const missing = await get("/nope");
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /text\/html/);
  assert.match(await missing.text(), /404/);
  assert.equal((await get("/solarity-ai-academy/assets/brand/solarity-sun-mark-64.png")).status, 200);
  assert.equal((await get("/solarity-ai-academy/")).status, 200);
  assert.equal((await get("/..%2f..%2fpackage.json")).status, 404);
});

test("TC-108 a mistyped flag stops the research scripts before they spend or write", () => {
  // No API key reachable (empty key, empty profile folder), so even a regression can't spend credit.
  const home = mkdtempSync(join(tmpdir(), "academy-nokey-"));
  const env = { ...process.env, OPENAI_API_KEY: "", USERPROFILE: home, HOME: home };
  for (const [script, flags] of [["run.mjs", ["--dryrun", "--no-ai"]], ["backfill.mjs", ["--budjet", "1"]]]) {
    const r = spawnSync(process.execPath, [join(ROOT, "research", script), ...flags], { encoding: "utf8", env, timeout: 30000 });
    assert.equal(r.status, 1, `${script} ${flags.join(" ")} must exit 1`);
    assert.match(r.stderr, new RegExp(`unknown flag ${flags[0]}`));
  }
});

test("TC-93 the whole 44 px tick target ticks the step (the browser check is the QA case's steps)", () => {
  assert.match(src("roadmaps.js"), /target\.querySelector\("input"\)\.click\(\)/, "a tap on the target, outside the box, clicks the box");
  assert.match(src("styles.css"), /\.done-box input \{ width: 24px; height: 24px;/, "the box itself is at least 24 px (WCAG 2.5.8)");
});
