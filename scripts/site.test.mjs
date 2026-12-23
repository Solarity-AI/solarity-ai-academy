// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regression tests from the QA pass of 2026-12-09: the pages' shared helpers, the data check, the preview server
// and the research scripts' flags. TC-<n> names the GitHub Test Case each test covers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { spawnPreview, startPreview } from "./preview-server.mjs";
import { validateFiles } from "./validate.mjs";
import { createPreviewServer, parseServeArgs } from "./serve.mjs";
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("../docs/shared.js");
const S = globalThis.AcademyShared;
const src = (f) => readFileSync(join(ROOT, "docs", f), "utf8");
// The roles the Academy serves, in tab order: id and label.
const ROLES = [["engineers", "Software engineers"], ["marketers", "Marketing engineers"], ["security", "Security engineers"]];
const setStorage = (value) => Object.defineProperty(globalThis, "localStorage", { value, configurable: true, writable: true });
const runNode = (args, env, timeoutMs = 30000) => new Promise((ok, fail) => {
  const p = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  const timer = setTimeout(() => { p.kill(); fail(new Error(`timed out: ${args.join(" ")}`)); }, timeoutMs);
  p.stdout.on("data", (d) => { stdout += d; });
  p.stderr.on("data", (d) => { stderr += d; });
  p.on("error", (e) => { clearTimeout(timer); fail(e); });
  p.on("close", (status) => { clearTimeout(timer); ok({ status, stdout, stderr }); });
});

let sharedServer;
let sharedBase;
before(async () => {
  sharedServer = createPreviewServer();
  await new Promise((ok) => sharedServer.listen(0, "127.0.0.1", ok));
  sharedBase = `http://127.0.0.1:${sharedServer.address().port}`;
});
after(() => {
  sharedServer?.closeAllConnections?.();
  sharedServer?.close();
});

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

test("TC-114 the data check rejects tags or audience written as text", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "academy-validate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lib = JSON.parse(readFileSync(join(ROOT, "docs", "data", "resources.json"), "utf8"));
  lib.resources[0].tags = "agents, rag";
  lib.resources[1].audience = "engineers";
  writeFileSync(join(dir, "resources.json"), JSON.stringify(lib));
  const r = validateFiles(join(dir, "resources.json"), join(ROOT, "docs", "data", "roadmaps.json"));
  const out = r.errors.join("\n");
  assert.equal(r.ok, false);
  assert.match(out, /tags must be a list/);
  assert.match(out, /audience must be a list/);
  assert.doesNotMatch(out, /bad audience "e"/);
});

test("TC-118 the preview answers like GitHub Pages: 404 page, /solarity-ai-academy/ paths, nothing outside docs", async () => {
  const base = sharedBase;
  const get = (p) => fetch(`${base}${p}`);
  const missing = await get("/nope");
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /text\/html/);
  assert.match(await missing.text(), /404/);
  assert.equal((await get("/solarity-ai-academy/assets/brand/solarity-sun-mark-64.png")).status, 200);
  assert.equal((await get("/solarity-ai-academy/")).status, 200);
  assert.equal((await get("/..%2f..%2fpackage.json")).status, 404);
});

test("the preview takes any free port with --port 0, and a busy port stops it with a clear line", async (t) => {
  const base = await startPreview(t);
  const port = Number(new URL(base).port);
  assert.ok(port > 0, base);
  const second = spawnSync(process.execPath, [join(ROOT, "scripts", "serve.mjs"), "--port", String(port)], { encoding: "utf8", timeout: 30000 });
  assert.equal(second.status, 1);
  assert.match(second.stderr, new RegExp(`port ${port} is busy: stop what is using it, or use another port: npm run serve -- --port ${port + 1}`));
});

test("TC-306 preview server serves woff2/jpeg MIME types, rejects unknown flags and bad ports, and spawnPreview surfaces stderr", async () => {
  const base = sharedBase;
  const font = await fetch(`${base}/assets/fonts/manrope-latin-variable.woff2`);
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/woff2");
  const og = await fetch(`${base}/assets/brand/solarity-ai-og-default.jpg`);
  assert.equal(og.status, 200);
  assert.equal(og.headers.get("content-type"), "image/jpeg");

  const badCases = [
    [["--prot", "8771"], {}, /unknown flag --prot/i],
    [["--port"], {}, /missing value for --port/i],
    [["--port", "abc"], {}, /invalid port/i],
    [["--port", "-1"], {}, /invalid port/i],
    [["--port", "70000"], {}, /invalid port/i],
    [[], { PORT: "abc" }, /invalid port/i],
  ];
  for (const [args, envOver, pattern] of badCases) {
    const r = parseServeArgs(args, envOver);
    assert.ok(r.error, `parseServeArgs(${args.join(" ")}) must return an error`);
    assert.match(r.error, pattern, `parseServeArgs(${args.join(" ")}) error: ${r.error}`);
  }

  await assert.rejects(spawnPreview(-1), /invalid port/i, "spawnPreview surfaces serve.mjs stderr on startup failure");
  assert.match(readFileSync(join(ROOT, "scripts", "shots.mjs"), "utf8"), /AbortSignal\.timeout\(/, "shots.mjs bounds its preview reachability probe");
});

test("TC-108 a mistyped flag stops the research scripts before they spend or write", async (t) => {
  // No API key reachable (empty key, empty profile folder), so even a regression can't spend credit.
  const home = mkdtempSync(join(tmpdir(), "academy-nokey-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, OPENAI_API_KEY: "", USERPROFILE: home, HOME: home };
  await Promise.all([["run.mjs", ["--dryrun", "--no-ai"]], ["backfill.mjs", ["--budjet", "1"]]].map(async ([script, flags]) => {
    const r = await runNode([join(ROOT, "research", script), ...flags], env);
    assert.equal(r.status, 1, `${script} ${flags.join(" ")} must exit 1`);
    assert.match(r.stderr, new RegExp(`unknown flag ${flags[0]}`));
  }));
});

test("TC-301 research scripts reject invalid budgets, missing flag values and unknown roles before doing work", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "academy-nokey-budget-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const baseEnv = { ...process.env, OPENAI_API_KEY: "", USERPROFILE: home, HOME: home };
  const checks = [
    ...["five", "Infinity", "-1"].map((badBudget) => ({
      label: `run.mjs with DAILY_BUDGET_USD=${badBudget}`,
      args: [join(ROOT, "research", "run.mjs"), "--no-ai", "--dry"],
      env: { ...baseEnv, DAILY_BUDGET_USD: badBudget },
      pattern: /invalid budget|DAILY_BUDGET_USD/i,
    })),
    ...[
      [["--budget", "abc"], /invalid budget/i],
      [["--budget", "-1"], /invalid budget/i],
      [["--budget", "Infinity"], /invalid budget/i],
      [["--budget"], /missing value for --budget/i],
      [["--apply"], /missing value for --apply/i],
      [["--roles", "video"], /unknown role video/i],
    ].map(([flags, pattern]) => ({
      label: `backfill.mjs ${flags.join(" ")}`,
      args: [join(ROOT, "research", "backfill.mjs"), ...flags],
      env: baseEnv,
      pattern,
    })),
  ];
  await Promise.all(checks.map(async ({ label, args, env, pattern }) => {
    const r = await runNode(args, env);
    assert.equal(r.status, 1, `${label} must exit 1`);
    assert.match(r.stderr, pattern, `${label} stderr: ${r.stderr}`);
  }));
});

test("TC-321 backfill --apply fails cleanly on missing or malformed shortlist files", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "academy-apply-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, OPENAI_API_KEY: "", USERPROFILE: home, HOME: home };
  const badFile = join(home, "bad.json");
  writeFileSync(badFile, JSON.stringify({ stage: "incomplete" }));
  const [missing, bad] = await Promise.all([
    runNode([join(ROOT, "research", "backfill.mjs"), "--apply", join(home, "missing.json")], env),
    runNode([join(ROOT, "research", "backfill.mjs"), "--apply", badFile], env),
  ]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read shortlist/i);
  assert.doesNotMatch(missing.stderr, /at readFileSync/);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /kept list/i);
  assert.doesNotMatch(bad.stderr, /TypeError/);
});

test("TC-93 the whole 44 px tick target ticks the step (the browser check is the QA case's steps)", () => {
  assert.match(src("roadmaps.js"), /target\.querySelector\("input"\)\.click\(\)/, "a tap on the target, outside the box, clicks the box");
  assert.match(src("styles.css"), /\.done-box input \{ width: 24px; height: 24px;/, "the box itself is at least 24 px (WCAG 2.5.8)");
});

// Blue palette (owner, 2026-12-09): navy leads, Cerulean is a fill, 1 warm gold, never pink or magenta
const css = () => src("styles.css");
const token = (name) => {
  const m = css().match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`));
  assert.ok(m, `--${name} is a 6-digit hex color`);
  return m[1].slice(1);
};
const lum = (h) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("blue palette: text, buttons and focus ring keep their contrast on the navy page", () => {
  for (const fg of ["text", "muted", "faint", "label", "link", "sunlight", "eng", "mkt", "sec", "all"])
    for (const bg of ["bg", "surface", "surface-2"])
      assert.ok(ratio(token(fg), token(bg)) >= 4.5, `--${fg} on --${bg}: ${ratio(token(fg), token(bg)).toFixed(2)}:1`);
  for (const bg of ["accent", "accent-hover"]) assert.ok(ratio(token("accent-ink"), token(bg)) >= 4.5, `--accent-ink on --${bg}`);
  assert.ok(ratio(token("focus"), token("bg")) >= 3, "focus ring on the page");
  assert.ok(ratio(token("accent"), token("bg")) >= 3, "a Cerulean button stands out from the page");
  assert.equal(token("bg").toUpperCase(), "0D1120", "the page is the logo glow's Deep navy");
});

test("blue palette: Cerulean is never a text color, and every page's theme-color is the page color", () => {
  assert.doesNotMatch(css(), /(?<![-\w])color:\s*var\(--accent\)/, "use --link for text; Cerulean as text is only 3.86:1");
  assert.doesNotMatch(css(), /:hover\s*\{\s*background:\s*var\(--link\)/, "a button hover must not go lighter under white text");
  for (const page of ["index.html", "roadmaps.html", "reports.html", "404.html"])
    assert.match(src(page), new RegExp(`<meta name="theme-color" content="#${token("bg")}">`, "i"), page);
});

test("blue palette: no warm website colors left, and no pink or magenta anywhere", () => {
  const hue = (h) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    if (!d) return { h: 0, s: 0 };
    const s = d / (1 - Math.abs(2 * l - 1));
    const hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (hh * 60 + 360) % 360, s };
  };
  for (const page of ["styles.css", "404.html"]) {
    const text = src(page);
    assert.doesNotMatch(text, /#0F0D0B|#FFCF7A|#E9B56A|rgba\(217, 120, 47|rgba\(156, 116, 70/i, `${page} still has a warm website color`);
    for (const [, h] of text.matchAll(/#([0-9A-Fa-f]{6})\b/g)) {
      const { h: deg, s } = hue(h);
      assert.ok(!(deg >= 290 && deg <= 345 && s > 0.3), `${page}: #${h} is pink or magenta`);
    }
  }
});

test("mix pass: HTML escaping lives once, in shared.js", () => {
  assert.equal(S.esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  for (const f of ["app.js", "roadmaps.js", "reports.js"]) assert.doesNotMatch(src(f), /\.replace\(\/\[&<>"'\]\/g/, `${f} must use AcademyShared.esc`);
});

test("mix pass: every page is in the sitemap with a canonical address, and the 404 page is never indexed", () => {
  const base = "https://academy.solarityai.com/";
  const map = src("sitemap.xml");
  for (const [page, path] of [["index.html", ""], ["roadmaps.html", "roadmaps.html"], ["reports.html", "reports.html"]]) {
    assert.match(map, new RegExp(`<loc>${(base + path).replace(/[.]/g, "\.")}</loc>`), `${page} missing from sitemap.xml`);
    assert.ok(src(page).includes(`<link rel="canonical" href="${base}${path}">`), `${page} needs its canonical link`);
  }
  assert.match(src("robots.txt"), /Sitemap: https:\/\/academy\.solarityai\.com\/sitemap\.xml/);
  assert.match(src("404.html"), /<meta name="robots" content="noindex">/);
});

test("quick wins: the brief renderer escapes HTML, links https only, and builds lists", () => {
  const html = S.md(`## Top <script>\n- [ok](https://example.com/a) and [bad](javascript:alert(1))\n- **two**\n\n1. one`);
  assert.match(html, /<h3>Top &lt;script&gt;<\/h3>/);
  assert.match(html, /<a href="https:\/\/example\.com\/a" target="_blank" rel="noopener">ok<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.match(html, /<ul>\n<li>.*<\/li>\n<li><strong>two<\/strong><\/li>\n<\/ul>\n<ol>\n<li>one<\/li>\n<\/ol>/s);
});

test("quick wins: data fetches give up after a timeout, scrolls respect reduced motion, pages say when JavaScript is off", () => {
  assert.equal(S.fetchOpts().cache, "no-cache");
  for (const f of ["app.js", "roadmaps.js", "reports.js"]) {
    assert.doesNotMatch(src(f), /fetch\([^)]*\{ cache: "no-cache" \}\)/, `${f} must fetch with AcademyShared.fetchOpts()`);
    assert.doesNotMatch(src(f), /behavior: "smooth"/, `${f} must use AcademyShared.scrollBehavior()`);
  }
  for (const page of ["index.html", "roadmaps.html", "reports.html"]) assert.match(src(page), /<noscript>/, `${page} needs a noscript line`);
  assert.equal((src("404.html").match(/name="robots"/g) || []).length, 1);
});

test("follow-up #189: a brief link to a library resource gets an In the library link to its card", () => {
  assert.equal(S.sameUrl("https://www.Example.com/a/?x=1#top"), "example.com/a?x=1");
  assert.equal(S.sameUrl("https://example.com/a"), S.sameUrl("https://www.example.com/a/"));
  const made = [];
  const link = (href) => ({ getAttribute: () => href, after: (...n) => made.push(...n.filter((x) => typeof x !== "string")) });
  const root = {
    querySelectorAll: () => [link("https://www.example.com/a/"), link("https://elsewhere.org/")],
    ownerDocument: { createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
  };
  const n = S.linkLibrary(root, [{ id: "ex-a", title: "Example A", url: "https://example.com/a" }]);
  assert.equal(n, 1);
  assert.equal(made[0].href, "./?q=Example%20A&open=ex-a");
  assert.equal(made[0].textContent, "In the library");
});

test("TC-296 sameUrl strips tracking params, linkLibrary links multiple resources per bullet, and md handles code/italics/paren URLs", () => {
  // 1. Tracking parameters stripped while meaningful query params stay.
  assert.equal(S.sameUrl("https://fal.ai/changelog?utm_source=openai&utm_medium=referral"), "fal.ai/changelog");
  assert.equal(S.sameUrl("https://example.com/p?ref=hn&fbclid=1&gclid=2&id=7"), "example.com/p?id=7");
  assert.equal(S.sameUrl("https://fal.ai/changelog?utm_source=openai"), S.sameUrl("https://fal.ai/changelog"));

  // 2. Two distinct library resources in 1 <li> both get "In the library", while duplicate links to the same resource get 1.
  const appended = [];
  const li = {
    querySelector: () => (appended.length ? appended[0] : null),
    querySelectorAll: () => appended,
    append: (...nodes) => appended.push(...nodes.filter((x) => typeof x !== "string")),
  };
  const makeLink = (href) => ({ getAttribute: () => href, closest: (sel) => (sel === "li" ? li : null) });
  const root = {
    querySelectorAll: () => [
      makeLink("https://example.com/a?utm_source=openai"),
      makeLink("https://www.example.com/a/"),
      makeLink("https://example.com/b"),
    ],
    ownerDocument: {
      createElement: () => {
        const attrs = {};
        return { setAttribute(k, v) { attrs[k] = v; this[k] = v; }, getAttribute(k) { return attrs[k] ?? null; } };
      },
    },
  };
  const added = S.linkLibrary(root, [
    { id: "res-a", title: "Res A", url: "https://example.com/a" },
    { id: "res-b", title: "Res B", url: "https://example.com/b" },
  ]);
  assert.equal(added, 2, "both distinct library resources in 1 bullet get an In the library link");
  assert.deepEqual(appended.map((x) => x.href), ["./?q=Res%20A&open=res-a", "./?q=Res%20B&open=res-b"]);

  // 3. Markdown protects inline code spans, supports balanced parens in URLs, and renders *italic* without corrupting bold links or math.
  const html = S.md([
    "- Keep `[raw](https://a.com) **raw** *raw*` literal in code.",
    "- Read ([Wiki](https://en.wikipedia.org/wiki/Prompt_(AI))) and **[BoldLink](https://example.com/x)**.",
    "- Watch the product *in use*, not 2 * 3 * 4.",
  ].join("\n"));
  assert.match(html, /<code>\[raw\]\(https:\/\/a\.com\) \*\*raw\*\* \*raw\*<\/code>/, "inline code is not parsed as links or emphasis");
  assert.match(html, /\(<a href="https:\/\/en\.wikipedia\.org\/wiki\/Prompt_\(AI\)" target="_blank" rel="noopener">Wiki<\/a>\)/, "balanced parens in URL stay intact inside outer parens");
  assert.match(html, /<strong><a href="https:\/\/example\.com\/x" target="_blank" rel="noopener">BoldLink<\/a><\/strong>/, "bold link still renders cleanly");
  assert.match(html, /Watch the product <em>in use<\/em>, not 2 \* 3 \* 4\./, "single *italic* renders as <em> while spaced math stays literal");
});

test("follow-up #189: same-day resources sort by score, a brief link opens its card, the 404 page can search", () => {
  assert.match(src("app.js"), /b\.added\.localeCompare\(a\.added\) \|\| \(b\.score \?\? 0\) - \(a\.score \?\? 0\)/);
  assert.match(src("app.js"), /const OPEN_ID = new URLSearchParams\(location\.search\)\.get\("open"\)/);
  assert.match(src("404.html"), /<form class="find" action="\/" method="get" role="search">[\s\S]*name="q"/);
});

// Reliability pass (top10-reliability, 2026-12-10): saved roadmap ticks and a brief that fails to load.
test("reliability: store says whether the value was saved, so a tick is never shown as saved when it wasn't", () => {
  const box = new Map();
  setStorage({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) });
  assert.equal(S.store("academy.role", "video"), true);
  assert.equal(S.store("academy.role", null), true);
  const full = () => { throw Object.assign(new Error("quota"), { name: "QuotaExceededError" }); };
  setStorage({ getItem: () => null, setItem: full, removeItem: full });
  assert.equal(S.store("academy.role", "video"), false);
  assert.match(src("roadmaps.js"), /const msg = !saved \? `Not saved on this browser · /, "roadmaps.js says Saved only after the save worked");
});

test("reliability: a tick merges with ticks another tab saved, and blocked storage keeps this tab's ticks", () => {
  const box = new Map([["academy.roadmap.done", JSON.stringify(["video/beginner/0"])]]); // saved by another tab
  setStorage({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) });
  // This tab loaded before the other tab ticked, so its own list is still empty.
  let r = S.toggleSaved("academy.roadmap.done", "video/beginner/1", true, []);
  assert.deepEqual(r, { items: ["video/beginner/0", "video/beginner/1"], saved: true }, "the other tab's tick survives");
  r = S.toggleSaved("academy.roadmap.done", "video/beginner/0", false, r.items);
  assert.deepEqual(JSON.parse(box.get("academy.roadmap.done")), ["video/beginner/1"]);
  const deny = () => { throw new Error("SecurityError"); };
  setStorage({ getItem: deny, setItem: deny, removeItem: deny });
  // A key of its own: a tick that was not saved is made again by the next call with the same key.
  r = S.toggleSaved("academy.blocked", "video/advanced/3", true, ["video/beginner/1"]);
  assert.deepEqual(r, { items: ["video/beginner/1", "video/advanced/3"], saved: false }, "this tab keeps its ticks for the visit");
  assert.match(src("roadmaps.js"), /S\.toggleSaved\(DONE_KEY, box\.dataset\.key, box\.checked, \[\.\.\.done\], S\.mergedSteps\)/, "roadmaps.js saves ticks only through toggleSaved with mergedSteps normalization");
});

test("reliability: with a full storage each new tick keeps the ones that were not saved, and all are saved once there is room", () => {
  const key = "academy.full";
  const box = new Map([[key, JSON.stringify(["old", "older"])]]); // saved before the storage was full
  let full = true;
  setStorage({
    getItem: (k) => box.get(k) ?? null,
    setItem: (k, v) => { if (full) throw Object.assign(new Error("quota"), { name: "QuotaExceededError" }); box.set(k, v); },
    removeItem: (k) => box.delete(k),
  });
  let r = S.toggleSaved(key, "1st", true, ["old", "older"]);
  r = S.toggleSaved(key, "2nd", true, r.items);
  assert.deepEqual(r, { items: ["old", "older", "1st", "2nd"], saved: false }, "the 2nd tick keeps the 1st");
  r = S.toggleSaved(key, "old", false, r.items);
  r = S.toggleSaved(key, "2nd", false, r.items);
  assert.deepEqual(r, { items: ["older", "1st"], saved: false }, "an untick stays too");
  full = false;
  box.set(key, JSON.stringify(["old", "older", "other tab"]));
  r = S.toggleSaved(key, "3rd", true, r.items);
  assert.deepEqual(r, { items: ["older", "other tab", "1st", "3rd"], saved: true }, "saved with the other tab's tick");
  assert.deepEqual(JSON.parse(box.get(key)), r.items);
  box.set(key, JSON.stringify([]));
  assert.deepEqual(S.toggleSaved(key, "4th", true, r.items).items, ["4th"], "after a save nothing is made again");
});

test("TC-291 toggleSaved accepts a normalizer so legacy video/* roadmap ticks can be unticked and stay counted", () => {
  const box = new Map([["academy.roadmap.done", JSON.stringify(["video/beginner/0", "video/beginner/1"])]]);
  setStorage({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) });
  const unticked = S.toggleSaved("academy.roadmap.done", "marketers/beginner/4", false, [], S.mergedSteps);
  assert.deepEqual(unticked, { items: ["marketers/beginner/5"], saved: true }, "unticking a migrated video step removes its legacy key");
  assert.deepEqual(JSON.parse(box.get("academy.roadmap.done")), ["marketers/beginner/5"]);
});

test("reliability: a brief that fails to load offers Try again, and opening it again tries again", () => {
  let html = "";
  let click;
  const el = { set innerHTML(v) { html = v; }, get innerHTML() { return html; }, querySelector: (s) => (s === ".state-btn" ? { addEventListener: (ev, fn) => { if (ev === "click") click = fn; } } : null) };
  let tries = 0;
  S.failPanel(el, "This brief didn't load.", () => tries++);
  assert.match(html, /^<div class="state-panel" role="alert"><p><strong>This brief didn&#39;t load\.<\/strong> Check your connection, then try again\.<\/p><button type="button" class="state-btn">Try again<\/button><\/div>$/);
  click();
  assert.equal(tries, 1);
  const rep = src("reports.js");
  // A failed brief goes to S.BRIEF's error state, which opening it again (or Try again) leaves for loading, so it can load
  // later; scripts/load-states.test.mjs drives this in the browser.
  assert.match(rep, /S\.move\(d, "brief", S\.BRIEF, "fail"\)/, "a failed brief moves to the error state");
  assert.equal(S.step(S.BRIEF, "error", "open"), "loading", "a failed brief loads again when opened");
  assert.match(rep, /if \(S\.move\(d, "brief", S\.BRIEF, "open"\) === was\) return;[\s\S]*?prose\.textContent = "Loading…";/, "reopening a failed brief clears the old error text while it loads");
  assert.match(rep, /S\.failPanel\(/, "a failed brief shows the Try again panel");
  assert.match(rep, /libraryLoad = null/, "a failed library load is not remembered for the rest of the visit");
});

test("code-quality pass: data files load through 1 shared getJson, and shared helpers replace page copies", async () => {
  const calls = [];
  const fake = (ok, status) => async (url, opts) => { calls.push([url, opts.cache]); return { ok, status, json: async () => ({ resources: [1] }) }; };
  await assert.rejects(S.getJson("data/resources.json", fake(false, 503)), /HTTP 503/);
  assert.deepEqual(await S.getJson("data/resources.json", fake(true, 200)), { resources: [1] });
  assert.deepEqual(calls, [["data/resources.json", "no-cache"], ["data/resources.json", "no-cache"]], "never a stale cached data file");
  assert.equal(S.cap("beginner"), "Beginner");
  assert.equal(S.skeletonCard, '<div class="card"><span></span><span></span><span></span><span></span></div>');
  for (const f of ["app.js", "roadmaps.js", "reports.js"]) {
    assert.doesNotMatch(src(f), /\(r\) => \{ if \(!r\.ok\) throw/, `${f} loads its data through AcademyShared.getJson`);
    assert.doesNotMatch(src(f), /charAt\(0\)\.toUpperCase/, `${f} uses AcademyShared.cap`);
    assert.doesNotMatch(src(f), /<span><\/span><span><\/span>/, `${f} draws its loading cards from AcademyShared.skeletonCard`);
  }
  for (const f of ["roadmaps.js", "reports.js"]) assert.match(src(f), /S\.failPanel\(\$\("(levels|list)"\), "The (roadmaps|briefs) didn't load\.", load\)/, `${f} shows the shared Try again panel`);
});

test("code-quality pass: styles.css states each rule once per screen size, so a change edits its rule instead of appending an override", () => {
  const body = css().replace(/\/\*[\s\S]*?\*\//g, "");
  const seen = new Map();
  const stack = [];
  let where = "all sizes";
  for (const m of body.matchAll(/([^{}]+)\{|\}/g)) {
    if (m[0] === "}") { if (stack.pop() === "media") where = "all sizes"; continue; }
    const head = m[1].trim().replace(/\s+/g, " ");
    if (head.startsWith("@media")) { stack.push("media"); where = head; continue; }
    stack.push(head.startsWith("@") ? "at" : "rule");
    if (head.startsWith("@") || stack.includes("at")) continue;
    const key = `${where} → ${head}`;
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  const twice = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  assert.deepEqual(twice, [], "merge these into their first rule (DESIGN.md changes go into the section that owns the part of the page)");
});

// UX pass (top10-ux, 2026-12-10): search that answers to what a card shows, typo recovery, opened marks, step
// resources that say what they are, and a briefs list that pages as it grows.
const res = (o) => ({ title: "", publisher: "", summary: "", why: "", tags: [], audience: ["engineers"], type: "guide", level: "beginner", pricing: "free", ...o });
test("ux pass: a search word that names a card's type, level, price or role finds it, as a whole word", () => {
  const course = res({ id: "a", title: "Intro", type: "course", pricing: "free", audience: ["marketers"] });
  const freemium = res({ id: "b", title: "Tool", type: "tool", pricing: "freemium", level: "advanced" });
  const everyone = res({ id: "c", title: "Basics", audience: ["everyone"] });
  assert.ok(S.searchHit(course, "free beginner course"));
  assert.ok(S.searchHit(course, "marketers"), "a role word finds the role's resources");
  assert.ok(S.searchHit(everyone, "video"), "a role word finds Everyone resources too, as the role tabs do");
  assert.ok(!S.searchHit(freemium, "free"), "free is not freemium");
  assert.ok(S.searchHit(freemium, "freemium tools advanced"));
  assert.ok(!S.searchHit(course, "intro paid"), "every word must hit");
  assert.ok(S.searchHit(course, "INTRO"), "text still matches, any case");
  assert.ok(S.searchHit(course, "  "), "an empty search matches everything");
  assert.match(src("app.js"), /S\.searchHit\(r, state\.q\)/, "the library searches through the shared helper");
  assert.equal(S.textHits(course, "intro free"), 1, "only words in a resource's text count toward the search order");
  assert.match(src("app.js"), /S\.textHits\(r, state\.q\)/, "in a search, text matches list before facet-only matches");
});

test("ux pass: a search that finds nothing offers the closest library words, never a made-up one", () => {
  const lib = [res({ id: "p", title: "Prompt engineering guide", tags: ["prompting"] }), res({ id: "g", title: "Agent loops", tags: ["agents"] })];
  assert.equal(S.closestWord("promt", new Set(["prompt", "print"])), "prompt");
  assert.equal(S.closestWord("agnet", new Map([["agent", 3], ["anent", 1]])), "agent", "a swap is 1 edit; a tie goes to the more common word");
  assert.equal(S.closestWord("ai", new Set(["at"])), null, "words under 4 letters are never corrected");
  assert.equal(S.closestWord("zzqx", new Set(["prompt"])), null);
  assert.equal(S.closestWord("java", new Set(["javbc"])), null, "never a word past the edit limit (4 letters: 1 edit)");
  assert.equal(S.closestWord("javascrpt", new Set(["javascript"])), "javascript", "longer words allow 2 edits");
  assert.deepEqual(S.didYouMean("promt", lib), { q: "prompt", hits: 1 });
  assert.deepEqual(S.didYouMean("agnet loops", lib), { q: "agent loops", hits: 1 }, "only the word that finds nothing changes");
  assert.equal(S.didYouMean("zzqx-no-such-thing", lib), null);
  assert.match(src("app.js"), /data-empty="fix-q"/, "the empty state shows the corrected search as a button");
});

test("TC-286 didYouMean strips surrounding punctuation from search words and ignores pure punctuation", () => {
  const lib = [res({ id: "p", title: "Prompt engineering guide", tags: ["prompting"] }), res({ id: "g", title: "Agent loops", tags: ["agents"] })];
  assert.deepEqual(S.didYouMean("promt,", lib), { q: "prompt", hits: 1 });
  assert.deepEqual(S.didYouMean('"promt"', lib), { q: "prompt", hits: 1 });
  assert.deepEqual(S.didYouMean("prompt?", lib), { q: "prompt", hits: 1 });
  assert.deepEqual(S.didYouMean("agent ???", lib), { q: "agent", hits: 1 });
  assert.equal(S.didYouMean("???", lib), null);
});

test("ux pass: opened resources are remembered through the safe storage helpers and shown on cards and steps", () => {
  for (const f of ["app.js", "roadmaps.js"]) assert.match(src(f), /"academy\.opened"/, `${f} shares the opened list`);
  assert.match(src("app.js"), /chip seen">Opened</);
  assert.match(src("roadmaps.js"), /use-seen">✓ Opened</);
  assert.match(src("app.js"), /enterkeyhint|els\.q\.blur\(\)/, "Enter closes the phone keyboard");
  assert.match(src("index.html"), /id="q"[^>]*enterkeyhint="search"/);
});

test("ux pass: each roadmap step resource shows publisher, type and price and links to its library card", () => {
  const js = src("roadmaps.js");
  assert.match(js, /\[x\.publisher, cap\(x\.type\), cap\(x\.pricing\)\]/);
  assert.match(js, /class="in-lib" href="\.\/\?q=\$\{esc\(encodeURIComponent\(x\.title\)\)\}&amp;open=/);
});

test("ux pass: the briefs list shows the newest 10, then 10 older per tap, with a count", () => {
  const js = src("reports.js");
  assert.match(js, /const PAGE = 10;/);
  assert.match(js, / · \$\{shown\} shown/);
  assert.match(src("reports.html"), /<button type="button" id="more" hidden>/);
});

// Design pass (top10-visual-design, 2026-12-10, #227): steps in 1 ordered column, a centred short last row of cards,
// the typo fix as its own line, and the phone's card order kept to library cards.
test("design pass: roadmap steps stay 1 ordered column, and an open step's rows run under its title to the row's edge", () => {
  const s = css();
  assert.doesNotMatch(s, /\.steps \{[^}]*grid-template-columns/, "no multi-column step grid (it staggered around an open step)");
  assert.doesNotMatch(s, /\.steps table \{ max-width/, "an open step's rows are not capped short of the card's edge");
  assert.match(s, /\.steps > li > details > table \{ width: calc\(100% - var\(--step-indent\) - var\(--step-end\)\); margin: [^;]+ var\(--step-indent\); \}/);
});

test("design pass: a short last row of library cards stays left-aligned on the column lines, and an open card spans 2 on monitors", () => {
  const s = css();
  assert.doesNotMatch(s, /:last-child \{ grid-column: \d+ \/ span/, "no card is moved off the column lines to centre a short last row");
  assert.match(s, /\.cards \{ grid-template-columns: repeat\(auto-fill, minmax\(390px, 1fr\)\); \}/, "monitor cards use a 4-column grid that stretches closed rows evenly");
  assert.match(s, /\.cards:has\(> li > \.card\[open\]\) \{ align-items: start; \}/, "when a card opens on a monitor, cards switch to natural heights for packing");
  assert.match(s, /\.cards > li:has\(> \.card\[open\]\) \{ grid-column: span 2; \}/, "an open card spans 2 cards on monitors, never the full row");
});

test("design pass: the typo fix is its own line, the footer drops its Suggest it while the empty state offers one", () => {
  assert.match(src("app.js"), /<p class="empty-fix">Did you mean “\$\{esc\(fix\.q\)\}”\?<\/p>/);
  assert.match(css(), /body:has\(#empty:not\(\[hidden\]\) \.empty-more\) \.foot-note \{ display: none; \}/);
});

test("design pass: the phone's Open-first card order applies to library cards only, so briefs and levels keep reading order", () => {
  const phone = css().match(/Phone: Open and Details sit right under the title[\s\S]*?\n\}/)[0];
  const orders = [...phone.matchAll(/^\s*([^@{}\n][^{}\n]*)\{[^}]*order:/gm)].map((m) => m[1].trim());
  assert.ok(orders.length >= 5 && orders.every((sel) => sel.startsWith(".cards .card")), orders.join(" | "));
});

test("perf pass: the sun marks are lossless WebP, and the hero mark a phone hides is never downloaded there", async () => {
  for (const page of ["index.html", "roadmaps.html", "reports.html"]) {
    const html = src(page);
    const imgs = html.match(/<img [^>]*>/g);
    for (const img of imgs) {
      const files = [...img.matchAll(/assets\/brand\/([\w-]+\.\w+)/g)].map((m) => m[1]);
      assert.ok(files.length && files.every((f) => f.endsWith(".webp")), `${page}: ${img}`);
      for (const f of files) assert.ok(readFileSync(join(ROOT, "docs", "assets", "brand", f)).subarray(8, 12).toString() === "WEBP", f);
    }
    // .hero-mark is display: none under 1100 px; a lazy image with no box is never fetched (33 KB saved on phones).
    assert.match(html, /<img class="hero-mark" loading="lazy" /, page);
  }
  assert.match(css(), /\.hero-mark \{ display: none; \}/, "the hero mark is still hidden on small screens");
  const base = sharedBase;
  const r = await fetch(`${base}/solarity-ai-academy/assets/brand/solarity-sun-mark-192.webp`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/webp", "the preview names WebP as GitHub Pages does");
});

// Growth pass (top10-growth, 2026-12-10): shareable addresses, the link preview's title, structured data and feed links.
test("growth: a resource's and a brief's own address, built the 1 way the pages and the feed use", () => {
  assert.equal(S.cardLink("veo-prompt-guide"), "./?open=veo-prompt-guide");
  assert.equal(S.cardLink('a&b"c'), "./?open=a%26b%22c", "an id can never add a parameter or end the attribute");
  assert.equal(S.briefLink("2026-12-09"), "reports.html?date=2026-12-09");
  for (const bad of ["2026-12-9", "x", "", null, '2026-12-09"><script>']) assert.equal(S.briefLink(bad), "reports.html", String(bad));
  assert.match(src("app.js"), /class="permalink" href="\$\{esc\(S\.cardLink\(r\.id\)\)\}"/, "each card's own link comes from cardLink");
  assert.match(src("reports.js"), /class="permalink" href="\$\{esc\(S\.briefLink\(d\.dataset\.date\)\)\}"/, "each brief's own link comes from briefLink");
  assert.match(readFileSync(join(ROOT, "research", "publish.mjs"), "utf8"), /reports\.html\?date=\$\{r\.date\}/, "the briefs feed links the same address");
  // A brief's address opens that brief, drawing enough pages of 10 to include it; an unknown date opens the newest.
  const briefs = Array.from({ length: 12 }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 12 - i)).toISOString().slice(0, 10) }));
  assert.deepEqual(S.briefPage(briefs, null, 10), { at: 0, shown: 10 });
  assert.deepEqual(S.briefPage(briefs, "2026-12-11", 10), { at: 1, shown: 10 }, "the 2nd brief");
  assert.deepEqual(S.briefPage(briefs, "2026-12-02", 10), { at: 10, shown: 12 }, "the 11th brief is on the 2nd page");
  assert.deepEqual(S.briefPage(briefs, "1999-01-01", 10), { at: 0, shown: 10 }, "a date with no brief");
  assert.deepEqual(S.briefPage([], "2026-12-11", 10), { at: 0, shown: 0 }, "no briefs yet");
  assert.match(src("reports.js"), /S\.briefPage\(reports, WANTED, PAGE\)/, "the briefs page opens the address's brief through briefPage");
});

test("growth: link previews carry the headline, every indexed page has valid structured data, and every feed link exists", () => {
  // The library's preview title is its page title (the approved headline), not the bare product name.
  assert.match(src("index.html"), /<meta property="og:title" content="Solarity AI Academy · Practical AI resources, curated">/);
  const base = "https://academy.solarityai.com/";
  for (const [page, path] of [["index.html", ""], ["roadmaps.html", "roadmaps.html"], ["reports.html", "reports.html"]]) {
    const blocks = [...src(page).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.ok(blocks.length, `${page} has structured data`);
    const urls = JSON.stringify(blocks);
    assert.ok(urls.includes(`"${base}${path}"`), `${page}: its structured data names its own canonical address`);
    for (const b of blocks) assert.equal(b["@context"], "https://schema.org", page);
    // Every RSS link on the page (autodiscovery and visible) points at a feed file that exists.
    for (const m of src(page).matchAll(/href="([a-z]+\.xml)"/g)) assert.ok(existsSync(join(ROOT, "docs", m[1])), `${page}: ${m[1]} exists`);
    assert.match(src(page), /<link rel="alternate" type="application\/rss\+xml"/, `${page} lets a feed reader find the feed`);
  }
});

test("3 roles: an old AI video creators link or saved tick lands in Marketing engineers, and the data names no other role", () => {
  assert.equal(S.role("video"), "marketers");
  assert.equal(S.role("engineers"), "engineers");
  assert.deepEqual(S.mergedSteps(["video/beginner/0", "video/advanced/3", "marketers/beginner/1", "engineers/intermediate/2", "marketers/beginner/4"]),
    ["marketers/beginner/4", "marketers/advanced/7", "marketers/beginner/1", "engineers/intermediate/2"], "video step i is Marketing engineers step i + 4, with no duplicate");
  const rm = JSON.parse(readFileSync(join(ROOT, "docs/data/roadmaps.json"), "utf8"));
  assert.deepEqual(rm.roles.map((r) => [r.id, r.label]), ROLES);
  const { resources } = JSON.parse(readFileSync(join(ROOT, "docs/data/resources.json"), "utf8"));
  const known = [...ROLES.map(([id]) => id), "everyone"];
  assert.ok(resources.every((r) => r.audience.every((a) => known.includes(a))), "no resource names a role outside the list");
});

test("3 roles: both pages have a tab for each role, and each role has a card label, a name in a sentence and its own chip color", async () => {
  const { ALLOWED } = await import("../research/score.mjs");
  assert.deepEqual(ALLOWED.audience, [...ROLES.map(([id]) => id), "everyone"], "the values the library accepts");
  const tabs = (page, key) => [...src(page).matchAll(new RegExp(`<button type="button" data-${key}="(\\w+)"[^>]*>([^<]+)</button>`, "g"))].map((m) => [m[1], m[2]]);
  assert.deepEqual(tabs("index.html", "aud").filter(([id]) => id !== "all"), ROLES);
  assert.deepEqual(tabs("roadmaps.html", "role"), ROLES);
  const app = src("app.js");
  for (const [id, label] of ROLES) {
    assert.match(app, new RegExp(`const AUD = \\{[^}]*\\b${id}: "${label}"`), `${id}: the label on its cards`);
    assert.match(app, new RegExp(`const ROLES = \\{[^}]*\\b${id}: "${label.toLowerCase().replace(/s$/, "")}"`), `${id}: "New to AI as a ..."`);
  }
  assert.deepEqual([...src("index.html").matchAll(/roadmaps\.html\?role=(\w+)">([^<]+)</g)].map((m) => [m[1], m[2]]), ROLES, "a roadmap link per role before the script runs");
  const chips = ROLES.map(([id]) => src("styles.css").match(new RegExp(`\\.chip\\.${id} \\{ color: var\\(--(\\w+)\\)`))?.[1]);
  assert.equal(new Set(chips.map((c) => token(c))).size, ROLES.length, "3 different chip colors");
});

test("9 roadmaps: each role has 3 levels, and Security engineers has 6 steps per level with 2 or more resources, each step's list naming a security resource", () => {
  const { roles } = JSON.parse(readFileSync(join(ROOT, "docs/data/roadmaps.json"), "utf8"));
  for (const r of roles) assert.deepEqual(r.levels.map((l) => l.level), ["beginner", "intermediate", "advanced"], r.id);
  const audience = new Map(JSON.parse(readFileSync(join(ROOT, "docs/data/resources.json"), "utf8")).resources.map((r) => [r.id, r.audience]));
  const steps = roles.find((r) => r.id === "security").levels.flatMap((l) => l.steps.map((s, i) => [`${l.level} step ${i + 1}`, s.resources]));
  assert.equal(steps.length, 18);
  for (const [at, ids] of steps) {
    assert.ok(ids.length >= 2, `${at}: 2 or more resources`);
    assert.ok(ids.some((id) => audience.get(id).includes("security")), `${at}: a resource on the Security engineers tab`);
  }
});

// The site lives at academy.solarityai.com: the Pages custom domain file and every public link name it,
// so no page, feed or sitemap sends people back to the old github.io address.
test("custom domain: docs/CNAME is academy.solarityai.com and nothing in docs/ links to the github.io address", () => {
  assert.equal(readFileSync(join(ROOT, "docs/CNAME"), "utf8").trim(), "academy.solarityai.com");
  const tracked = spawnSync("git", ["ls-files", "docs", "research/publish.mjs"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n")
    .filter((f) => f && !f.startsWith("docs/reports/") && !/\.(png|jpe?g|webp|woff2|ico)$/.test(f));
  const old = tracked.filter((f) => /solarity-ai\.github\.io|["(]\/solarity-ai-academy\//.test(readFileSync(join(ROOT, f), "utf8")));
  assert.deepEqual(old, [], "these files still point at the old address");
  for (const page of ["index.html", "roadmaps.html", "reports.html"])
    assert.match(readFileSync(join(ROOT, "docs", page), "utf8"), /<link rel="canonical" href="https:\/\/academy\.solarityai\.com\//, `${page} canonical`);
});

/** A stand-in for the browser's DevTools address: `onCall(socket)` runs at the client's 1st call; without it no connection opens. */
async function fakeDevTools(t, onCall) {
  const { createServer } = await import("node:http");
  const { createHash } = await import("node:crypto");
  const server = createServer();
  const sockets = new Set();
  t.after(() => { for (const s of sockets) s.destroy(); server.close(); });
  server.on("upgrade", (req, sock) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    if (!onCall) { sock.end("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n"); return; }
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.once("data", () => onCall(sock));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return `ws://127.0.0.1:${server.address().port}/devtools/browser/test`;
}

test("DevTools connect: a call the browser refuses fails with the browser's reason, and an address without a browser fails at once", async (t) => {
  const { connect } = await import("./shots.mjs");
  const cdp = await connect(await fakeDevTools(t, (sock) => {
    const answer = Buffer.from(JSON.stringify({ id: 1, error: { code: -32000, message: "no such page" } }));
    sock.write(Buffer.concat([Buffer.from([0x81, answer.length]), answer])); // 1 unmasked WebSocket text frame
  }));
  await assert.rejects(cdp.send("Page.enable"), /^Error: Page\.enable: no such page$/);
  cdp.close();
  await assert.rejects(fakeDevTools(t).then(connect), /could not connect to the browser's DevTools/);
});

test("TC-326 DevTools connect rejects pending calls immediately when the socket closes, layout-shift disables cache once without clearBrowserCache, and pages test bounds Chrome concurrency", async (t) => {
  const { connect } = await import("./shots.mjs");
  {
    // The socket drops only after the client's Page.enable frame reaches the server, so the call is guaranteed in-flight.
    const cdp = await connect(await fakeDevTools(t, (sock) => sock.destroy()));
    const call = cdp.send("Page.enable");
    let raceTimer;
    const raced = await Promise.race([
      call.then(() => "resolved", (e) => `rejected:${e.message}`),
      new Promise((ok) => { raceTimer = setTimeout(() => ok("hung"), 20000); }),
    ]).finally(() => clearTimeout(raceTimer));
    cdp.close();
    assert.match(raced, /^rejected:Page\.enable:.*(closed|errored)/i, `pending CDP call must reject immediately on socket drop, got: ${raced}`);
    // Calling send after close also rejects immediately rather than hanging until timeout.
    await assert.rejects(cdp.send("Page.enable"), /not open|closed/i);
  }

  const layout = readFileSync(join(ROOT, "scripts", "layout-shift.test.mjs"), "utf8");
  assert.match(layout, /Network\.setCacheDisabled/, "layout-shift test must disable cache once via Network.setCacheDisabled");
  assert.doesNotMatch(layout, /Network\.clearBrowserCache/, "layout-shift test must not stall on per-load Network.clearBrowserCache");

  const pages = readFileSync(join(ROOT, "scripts", "pages.test.mjs"), "utf8");
  const shots = readFileSync(join(ROOT, "scripts", "shots.mjs"), "utf8");
  assert.match(shots, /proc\.on\("error"/, "launch() must handle browser spawn errors instead of hanging");
  assert.doesNotMatch(pages, /--dump-dom/, "pages.test.mjs must reuse its shared CDP browser instead of spawning --dump-dom subprocesses");
  assert.match(pages, /mapLimit/, "pages.test.mjs must bound simultaneous dumpDom tabs");
  // #568: a fixed pause after each step cost 0.3 s 96 times a run, and on a busy machine it was no promise that the page was drawn.
  for (const [name, body] of [["layout-shift", layout], ["pages", pages]]) assert.doesNotMatch(body, /setTimeout\(ok, 300\)/, `the ${name} test waits for the drawn page (DRAWN in shots.mjs), never a fixed 300 ms`);
});

test("TC-356 styles.css defines every CSS custom property it references", () => {
  const sheet = src("styles.css");
  const defined = new Set([...sheet.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const used = [...sheet.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]);
  const undef = [...new Set(used.filter((v) => !defined.has(v)))];
  assert.deepEqual(undef, [], "every var(--...) in styles.css must reference a defined token");
});

test("TC-362 S.md renders fenced code blocks as escaped pre/code without running Markdown rules inside and renders underscore italics while preserving snake_case", () => {
  const fenced = S.md("Intro.\n\n```json\n# not heading\n- **not bold**\n<script>x</script>\n```\n\nUse _focused_ prompts with creative_id and [_linked_](https://example.com/foo_bar).");
  assert.match(fenced, /<pre><code># not heading\n- \*\*not bold\*\*\n&lt;script&gt;x&lt;\/script&gt;<\/code><\/pre>/, "fenced block renders escaped inside <pre><code>");
  assert.doesNotMatch(fenced, /```|<h2>|<li>|<strong>|<script>/, "code fence lines are never parsed as Markdown or raw HTML");
  assert.match(fenced, /Use <em>focused<\/em> prompts with creative_id/, "underscore italics render while snake_case stays literal");
  assert.match(fenced, /<a href="https:\/\/example\.com\/foo_bar"[^>]*><em>linked<\/em><\/a>/, "underscore italic inside link label renders while URL underscore stays intact");
});

test("TC-387 linkLibrary deduplicates repeated URLs inside paragraphs and roadmaps progressOf guards 0 steps", () => {
  const inserted = [];
  const p = {
    querySelectorAll: () => inserted,
  };
  const makeLink = (href) => ({
    getAttribute: () => href,
    closest: (sel) => (sel === "p" ? p : null),
    after: (...nodes) => inserted.push(...nodes.filter((x) => typeof x !== "string")),
  });
  const root = {
    querySelectorAll: () => [
      makeLink("https://example.com/a"),
      makeLink("https://www.example.com/a/?utm_source=brief"),
      makeLink("https://example.com/b"),
    ],
    ownerDocument: {
      createElement: () => {
        const attrs = {};
        return { setAttribute(k, v) { attrs[k] = v; this[k] = v; }, getAttribute(k) { return attrs[k] ?? null; } };
      },
    },
  };
  const n = S.linkLibrary(root, [
    { id: "res-a", title: "Res A", url: "https://example.com/a" },
    { id: "res-b", title: "Res B", url: "https://example.com/b" },
  ]);
  assert.equal(n, 2, "duplicate library links in 1 paragraph get only 1 In the library badge");
  assert.deepEqual(inserted.map((x) => x.href), ["./?q=Res%20A&open=res-a", "./?q=Res%20B&open=res-b"]);
  assert.match(src("roadmaps.js"), /l\.steps\.length\s*\?/, "progressOf guards empty steps to avoid NaN%");
});

test("TC-389 preview server answers HEAD with content-length and empty body, rejects non-GET/HEAD with 405, and shots normalizes subpath BASE and rejects missing --view value", async () => {
  const base = sharedBase;
  // 1. HEAD on existing file and 404 returns content-length and empty body.
  const headOk = await fetch(`${base}/`, { method: "HEAD" });
  assert.equal(headOk.status, 200);
  assert.ok(Number(headOk.headers.get("content-length")) > 0, "HEAD 200 must send content-length");
  assert.equal(await headOk.text(), "");
  const head404 = await fetch(`${base}/nope-missing`, { method: "HEAD" });
  assert.equal(head404.status, 404);
  assert.ok(Number(head404.headers.get("content-length")) > 0, "HEAD 404 must send content-length");
  assert.equal(await head404.text(), "");

  // 2. Unsupported HTTP methods return 405 with Allow: GET, HEAD.
  for (const method of ["POST", "PUT", "DELETE"]) {
    const res = await fetch(`${base}/`, { method });
    assert.equal(res.status, 405, `${method} must return 405 Method Not Allowed`);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
  }

  // 3. shots.mjs rejects missing --view value cleanly and normalizes subpath BASE without trailing slash.
  const missingView = spawnSync(process.execPath, [join(ROOT, "scripts", "shots.mjs"), "--view"], { encoding: "utf8" });
  assert.equal(missingView.status, 1);
  assert.match(missingView.stderr, /missing value for --view/i);
  const { normalizeBase } = await import("./shots.mjs");
  assert.equal(typeof normalizeBase, "function", "shots.mjs exports normalizeBase");
  assert.equal(new URL("roadmaps.html", normalizeBase("http://localhost:8770/solarity-ai-academy")).href, "http://localhost:8770/solarity-ai-academy/roadmaps.html");
  assert.equal(new URL("roadmaps.html", normalizeBase("http://localhost:8770/solarity-ai-academy/")).href, "http://localhost:8770/solarity-ai-academy/roadmaps.html");
});

test("TC-403 S.md renders nested bold/italic spans cleanly and renders h5-h6 headings as h4", () => {
  const html = S.md("##### Deep heading\n###### Deeper\n\nUse **bold with *italic* inside**, *italic with **bold** inside*, and ***both***, not 2 * 3 * 4.");
  assert.match(html, /<h4>Deep heading<\/h4>/, "h5 renders as h4 instead of literal hashes");
  assert.match(html, /<h4>Deeper<\/h4>/, "h6 renders as h4 instead of literal hashes");
  assert.match(html, /<strong>bold with <em>italic<\/em> inside<\/strong>/, "italic inside bold renders cleanly without leaking asterisks");
  assert.match(html, /<em>italic with <strong>bold<\/strong> inside<\/em>/, "bold inside italic renders cleanly");
  assert.match(html, /<strong><em>both<\/em><\/strong>/, "triple-asterisk bold+italic nests tags properly");
  assert.match(html, /not 2 \* 3 \* 4\./, "spaced multiplication stays literal");
});

test("TC-413 S.step ignores Object.prototype keys instead of returning inherited functions", () => {
  assert.equal(S.step(S.LOAD, "toString", "call"), "toString");
  assert.equal(S.step(S.LOAD, "idle", "toString"), "idle");
  assert.equal(S.step(S.BRIEF, "constructor", "toString"), "constructor");
});

test("TC-428 didYouMean deduplicates repeated corrected words, S.md renders quoted underscore italics, and roadmaps byId avoids Object.prototype", () => {
  const { resources } = JSON.parse(readFileSync(join(ROOT, "docs/data/resources.json"), "utf8"));
  const fix = S.didYouMean("prompt promt", resources);
  assert.ok(fix, "expected a suggestion for 'prompt promt'");
  assert.equal(fix.q, "prompt", "corrected query deduplicates repeated words instead of suggesting 'prompt prompt'");

  const html = S.md(`Try "_fast_", '_smart_', “_clean_” and ‘_sharp_’ with snake_case.`);
  assert.match(html, /&quot;<em>fast<\/em>&quot;/, "ASCII double-quoted underscore italics render");
  assert.match(html, /&#39;<em>smart<\/em>&#39;/, "ASCII single-quoted underscore italics render");
  assert.match(html, /“<em>clean<\/em>”/, "curly double-quoted underscore italics render");
  assert.match(html, /‘<em>sharp<\/em>’/, "curly single-quoted underscore italics render");
  assert.match(html, /snake_case/, "snake_case stays literal");

  assert.match(src("roadmaps.js"), /byId\s*=\s*new Map\(/, "roadmaps byId uses a Map so Object.prototype keys cannot match");
  assert.match(src("reports.js"), /\(\{\s*reports\s*=\s*\[\]\s*\}\)/, "reports.js defaults missing reports array");
});

test("TC-433 preview redirects bare /solarity-ai-academy to trailing slash, shots normalizes blank BASE and leading-slash filenames, and spawnPreview handles spawn errors", async () => {
  const base = sharedBase;
  const bare = await fetch(`${base}/solarity-ai-academy`, { redirect: "manual" });
  assert.equal(bare.status, 301, "bare subpath BASE redirects like GitHub Pages");
  assert.equal(bare.headers.get("location"), "/solarity-ai-academy/");

  const { normalizeBase, shotName } = await import("./shots.mjs");
  assert.equal(normalizeBase("   "), "http://localhost:8770/", "whitespace-only BASE falls back to default preview URL");
  assert.equal(normalizeBase("http://localhost:8770///"), "http://localhost:8770/", "collapses multiple trailing slashes");
  assert.equal(typeof shotName, "function", "shots.mjs exports shotName");
  assert.equal(shotName("/roadmaps.html", "phone"), "roadmaps-phone.png", "leading slash never produces dash-prefixed filename");
  assert.equal(shotName("index.html?q=agent&", "laptop"), "index-html-q-agent-laptop.png", "trailing query separator never produces double hyphen");

  const previewSrc = readFileSync(join(ROOT, "scripts", "preview-server.mjs"), "utf8");
  assert.match(previewSrc, /server\.on\("error"/, "spawnPreview rejects cleanly on child spawn error");
  const shotsSrc = readFileSync(join(ROOT, "scripts", "shots.mjs"), "utf8");
  assert.match(shotsSrc, /res\.body\?\.cancel\?\.\(\)/, "shots reachability probe cancels response body");
});

test("TC-443 S.md renders run.mjs escaped titles and nested-bracket links cleanly without leaking backslashes or raw HTML", async () => {
  const { formatRunStats } = await import("../research/run.mjs");
  const stats = formatRunStats({
    allCount: 10,
    sourceCount: 3,
    shortCount: 2,
    added: [
      { title: "Guide [v2] | A * B", url: "https://example.com/a_(b)", audience: ["engineers"], why: "Practical." },
      { title: "Tool_v2 <fast>", url: "https://example.com/tool", audience: ["everyone"], why: "Quick." },
    ],
    model: "test-model",
    spentUsd: 0.1,
    budgetUsd: 5,
  });
  const html = S.md(`${stats}\n- [[2612.00001] Paper Title](https://huggingface.co/papers/2612.00001) and \`C:\\dir\\_x\` and \\<script\\>x\\</script\\>`);
  assert.match(html, /<a href="https:\/\/example\.com\/a_%28b%29"[^>]*>Guide \[v2\] \| A \* B<\/a>/, "escaped title brackets/pipes/asterisks render as a clean link");
  assert.match(html, /<a href="https:\/\/example\.com\/tool"[^>]*>Tool_v2 &lt;fast&gt;<\/a>/, "escaped underscores and angle brackets unescape safely");
  assert.match(html, /<a href="https:\/\/huggingface\.co\/papers\/2612\.00001"[^>]*>\[2612\.00001\] Paper Title<\/a>/, "nested paper-ID brackets render as a link");
  assert.match(html, /<code>C:\\dir\\_x<\/code>/, "backslashes inside inline code remain literal");
  assert.doesNotMatch(html, /<script>/, "unescaping \\<script\\> stays HTML-escaped");
});

test("TC-456 S.md enforces CommonMark fence open/close bounds and renders double-backtick inline code spans cleanly", () => {
  const inlineTriple = S.md("```inline `code` here```\n\n## Next section\n\nStill normal prose.");
  assert.match(inlineTriple, /<h3>Next section<\/h3>/, "single-line triple-backtick span must not open a fence that swallows later headings");
  assert.match(inlineTriple, /<p>Still normal prose\.<\/p>/);

  const nestedFence = S.md("```markdown\nExample:\n```json\n{\"a\": 1}\n```\nDone.");
  assert.match(nestedFence, /<pre><code>Example:\n```json\n\{&quot;a&quot;: 1\}<\/code><\/pre>/, "fence with language tag inside a code block does not close the outer fence early");
  assert.match(nestedFence, /<p>Done\.<\/p>/);

  const doubleTicks = S.md("Run ``echo `date` now`` and `single` cleanly.");
  assert.match(doubleTicks, /<code>echo `date` now<\/code>/, "double-backtick inline code keeps literal backticks inside");
  assert.match(doubleTicks, /<code>single<\/code>/, "single-backtick inline code still renders");
});

test("TC-468 S.briefPage guards page <= 0 and S.cap, S.syncText, S.closestWord tolerate null/undefined cleanly", () => {
  assert.deepEqual(S.briefPage([], "2026-12-16", 0), { at: 0, shown: 0 });
  assert.deepEqual(S.briefPage([{ date: "2026-12-16" }], "2026-12-16", 0), { at: 0, shown: 1 });
  assert.equal(S.cap(null), "");
  assert.equal(S.cap(undefined), "");
  assert.equal(S.syncText(null, "agent"), "agent");
  assert.equal(S.closestWord(null, new Set(["prompt"])), null);
});

test("TC-482 connect().listen() returns an unsubscribe cleanup and browser test/shot runners isolate DevTools contexts and share 1 browser per suite", async () => {
  const { createServer } = await import("node:http");
  const { createHash } = await import("node:crypto");
  const { connect } = await import("./shots.mjs");
  const server = createServer();
  const sockets = new Set();
  const sendFrame = (sock, payload) => {
    const data = Buffer.from(payload);
    assert.ok(data.length < 126);
    sock.write(Buffer.concat([Buffer.from([0x81, data.length]), data]));
  };
  let serverSock = null;
  let onUpgrade;
  const upgraded = new Promise((ok) => { onUpgrade = ok; });
  server.on("upgrade", (req, sock) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    const key = req.headers["sec-websocket-key"];
    const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    serverSock = sock;
    onUpgrade();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const cdp = await connect(`ws://127.0.0.1:${server.address().port}/devtools/browser/test`);
    await upgraded;
    try {
      const seen = [];
      const activeSeen = [];
      let onFirst, onSecond;
      const gotFirst = new Promise((ok) => { onFirst = ok; });
      const gotSecond = new Promise((ok) => { onSecond = ok; });
      const unsub = cdp.listen((m) => {
        seen.push(m.method);
        if (m.method === "Test.first") onFirst();
      });
      const unsubActive = cdp.listen((m) => {
        activeSeen.push(m.method);
        if (m.method === "Test.second") onSecond();
      });
      assert.equal(typeof unsub, "function", "cdp.listen() must return an unsubscribe function");
      sendFrame(serverSock, JSON.stringify({ method: "Test.first" }));
      await gotFirst;
      unsub();
      sendFrame(serverSock, JSON.stringify({ method: "Test.second" }));
      await gotSecond;
      unsubActive();
      assert.deepEqual(seen, ["Test.first"], "unsubscribed listener must stop receiving later CDP events");
      assert.deepEqual(activeSeen, ["Test.first", "Test.second"], "active listener still receives subsequent CDP events");
    } finally {
      cdp.close();
    }
  } finally {
    for (const s of sockets) s.destroy();
    server.close();
  }

  for (const file of ["shots.mjs", "layout-shift.test.mjs", "load-states.test.mjs", "pages.test.mjs"]) {
    const body = readFileSync(join(ROOT, "scripts", file), "utf8");
    assert.match(body, /Target\.createBrowserContext/, `${file} must isolate pages with Target.createBrowserContext`);
    assert.match(body, /Target\.disposeBrowserContext/, `${file} must dispose created browser contexts`);
  }
  for (const file of ["load-states.test.mjs", "pages.test.mjs"]) {
    const body = readFileSync(join(ROOT, "scripts", file), "utf8");
    assert.match(body, /\bbefore\(/, `${file} must launch 1 shared DevTools browser in before()`);
    assert.match(body, /\bafter\(/, `${file} must shut down its shared DevTools browser in after()`);
  }
});

test("TC-546 mock WebSocket tests synchronize frame delivery and drops without blind setTimeout races", () => {
  const body = readFileSync(join(ROOT, "scripts", "site.test.mjs"), "utf8");
  assert.doesNotMatch(body, /setTimeout\(\s*\(\)\s*=>\s*sendFrame\(/, "TC-482 must send WebSocket frames synchronously after unsub(), not on blind timers");
  assert.doesNotMatch(body, /setTimeout\(\s*\(\)\s*=>\s*sock\.destroy\(\)/, "TC-326 must drop the socket after receiving the client request, not on a blind timer");
});

test("TC-528 shared.js covers href/sameUrl catch fallbacks, move transitions, scrollBehavior motion preference, and fetchOpts fallback", () => {
  // 1. href catch branch on malformed https URLs that pass the regex pre-check, and sameUrl fallback on non-URLs.
  assert.equal(S.href("https://[bad"), "#");
  assert.equal(S.href("https://example.com:999999/path"), "#");
  assert.equal(S.sameUrl("not-a-url"), "not-a-url");
  assert.equal(S.sameUrl(42), "42");

  // 2. move() transitions data-<name> from unset idle through LOAD/BRIEF states and ignores unlisted events.
  const listEl = { dataset: {} };
  assert.equal(S.move(listEl, "load", S.LOAD, "load"), "loading");
  assert.equal(listEl.dataset.load, "loading");
  assert.equal(S.move(listEl, "load", S.LOAD, "fail"), "error");
  assert.equal(S.move(listEl, "load", S.LOAD, "load"), "loading");
  assert.equal(S.move(listEl, "load", S.LOAD, "ok"), "ready");
  assert.equal(S.move(listEl, "load", S.LOAD, "fail"), "ready", "unlisted event leaves ready state unchanged");

  const briefEl = { dataset: {} };
  assert.equal(S.move(briefEl, "brief", S.BRIEF, "open"), "loading");
  assert.equal(S.move(briefEl, "brief", S.BRIEF, "ok"), "ready");

  // 3. scrollBehavior() respects prefers-reduced-motion: reduce and defaults to smooth without matchMedia.
  const prevMatchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  try {
    Object.defineProperty(globalThis, "matchMedia", { value: undefined, configurable: true, writable: true });
    assert.equal(S.scrollBehavior(), "smooth");
    Object.defineProperty(globalThis, "matchMedia", { value: () => ({ matches: false }), configurable: true, writable: true });
    assert.equal(S.scrollBehavior(), "smooth");
    const queries = [];
    Object.defineProperty(globalThis, "matchMedia", {
      value: (q) => { queries.push(q); return { matches: true }; },
      configurable: true,
      writable: true,
    });
    assert.equal(S.scrollBehavior(), "auto");
    assert.deepEqual(queries, ["(prefers-reduced-motion: reduce)"]);
  } finally {
    if (prevMatchMedia) Object.defineProperty(globalThis, "matchMedia", prevMatchMedia);
    else delete globalThis.matchMedia;
  }

  // 4. fetchOpts() falls back to signal: undefined when AbortSignal.timeout is unavailable, and md(null) returns "".
  const prevTimeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
  try {
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true, writable: true });
    assert.deepEqual(S.fetchOpts(), { cache: "no-cache", signal: undefined });
  } finally {
    if (prevTimeout) Object.defineProperty(AbortSignal, "timeout", prevTimeout);
  }
  assert.equal(S.md(null), "");
  assert.equal(S.md(undefined), "");

  // 5. toggleSaved falls back to current when stored JSON is not an array.
  setStorage({ getItem: () => '"not-an-array"', setItem: () => {}, removeItem: () => {} });
  assert.deepEqual(S.toggleSaved("academy.opened", "res-2", true, ["res-1"]), { items: ["res-1", "res-2"], saved: true });
});

test("TC-586 site and security suites reuse in-process helpers and 1 shared preview server instead of redundant subprocess spawns", () => {
  const siteSrc = readFileSync(join(ROOT, "scripts", "site.test.mjs"), "utf8");
  const secSrc = readFileSync(join(ROOT, "scripts", "security.test.mjs"), "utf8");
  assert.match(siteSrc, /import \{ validateFiles \} from "\.\/validate\.mjs"/, "site.test.mjs validates temp fixtures in-process");
  assert.match(siteSrc, /import \{ createPreviewServer, parseServeArgs \} from "\.\/serve\.mjs"/, "site.test.mjs checks serve flags and shared preview in-process");
  assert.match(siteSrc, /\bbefore\([\s\S]*createPreviewServer\(\)/, "site.test.mjs shares 1 in-process preview server across preview tests");
  assert.match(secSrc, /import \{ validateFiles \} from "\.\/validate\.mjs"/, "security.test.mjs validates temp fixtures in-process");
  assert.match(secSrc, /import \{ createPreviewServer \} from "\.\/serve\.mjs"/, "security.test.mjs tests preview redirects in-process");
  assert.doesNotMatch(secSrc, /spawnSync\(/, "security.test.mjs spawns no redundant child processes");
});

test("TC-608 createPreviewServer sets keepAliveTimeout above fetch idle pool timeout and teardown closes connections", () => {
  const srv = createPreviewServer();
  try {
    assert.ok(srv.keepAliveTimeout >= 60000, `expected keepAliveTimeout >= 60000 ms to avoid undici 4 s ECONNRESET race, got ${srv.keepAliveTimeout}`);
    assert.ok(srv.headersTimeout > srv.keepAliveTimeout, `headersTimeout (${srv.headersTimeout}) must exceed keepAliveTimeout (${srv.keepAliveTimeout})`);
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }
  for (const file of ["site.test.mjs", "security.test.mjs", "cli.test.mjs"]) {
    assert.match(readFileSync(join(ROOT, "scripts", file), "utf8"), /closeAllConnections/, `${file} must close keep-alive sockets on teardown`);
  }
});
