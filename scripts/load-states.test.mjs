// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// The pages' data loads as state machines (docs/shared.js LOAD and BRIEF): every transition of the library, the roadmaps,
// the briefs list and a brief's text, driven in the installed Edge or Chrome over DevTools. A data request is held (the
// loading state) or failed (the error state) with the DevTools Fetch domain, so no test waits on a slow network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { spawnPreview } from "./preview-server.mjs";
import { launch, connect, TIMEOUT } from "./shots.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f) => JSON.parse(readFileSync(join(ROOT, "docs", "data", f), "utf8"));
const browser = findBrowser();
const skip = browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)";

let sharedPreview, sharedBrowser, sharedCdp;
before(async () => {
  if (skip) return;
  sharedPreview = await spawnPreview(0);
  sharedBrowser = await launch(browser);
  sharedCdp = await connect(sharedBrowser.ws);
});
after(async () => {
  sharedCdp?.close();
  await sharedBrowser?.end();
  sharedPreview?.stop();
});

/** A page in an isolated browser context whose data requests (`/data/*.json`, a brief's `.md`) follow `rules`: "hold" or "fail" by URL. */
async function openPage(t) {
  const base = sharedPreview.base;
  const cdp = sharedCdp;
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const on = (method, params) => cdp.send(method, params, sessionId);
  let rules = [];
  const held = [];
  const requests = [];
  const errors = [];
  const unlisten = cdp.listen((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method !== "Fetch.requestPaused") return;
    const { requestId, request } = m.params;
    requests.push(request.url);
    const rule = rules.find(([re]) => re.test(request.url));
    if (rule?.[1] === "hold") held.push(requestId);
    else if (rule?.[1] === "fail") on("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
    else if (rule?.[1] === 404) {
      on("Fetch.fulfillRequest", {
        requestId,
        responseCode: 404,
        responseHeaders: [{ name: "content-type", value: "text/plain; charset=utf-8" }],
        body: Buffer.from("Not found").toString("base64"),
      }).catch(() => {});
    } else if (typeof rule?.[1] === "string" && rule[1].startsWith("{")) {
      on("Fetch.fulfillRequest", {
        requestId,
        responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/json; charset=utf-8" }],
        body: Buffer.from(rule[1]).toString("base64"),
      }).catch(() => {});
    } else if (rule?.[1] && typeof rule[1] === "object") {
      on("Fetch.fulfillRequest", {
        requestId,
        responseCode: rule[1].status ?? 200,
        responseHeaders: [{ name: "content-type", value: rule[1].type ?? "text/plain; charset=utf-8" }],
        body: Buffer.from(rule[1].body ?? "").toString("base64"),
      }).catch(() => {});
    } else on("Fetch.continueRequest", { requestId }).catch(() => {});
  });
  t.after(async () => {
    unlisten();
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  });
  await on("Page.enable");
  await on("Runtime.enable");
  await on("Fetch.enable", { patterns: [{ urlPattern: "*/data/*" }, { urlPattern: "*.md*" }] });
  await on("Emulation.setDeviceMetricsOverride", { width: 1536, height: 960, deviceScaleFactor: 1, mobile: false });
  await on("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const value = async (expression) => (await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    const t0 = Date.now();
    while (!(await value(expression).catch(() => false))) {
      assert.ok(Date.now() - t0 < TIMEOUT, `${what}: never happened`);
      await new Promise((ok) => setTimeout(ok, 50));
    }
  };
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** Waits on this side (not in the page) until `check()` is true. */
  const waitFor = async (check, what) => {
    const t0 = Date.now();
    while (!check()) { assert.ok(Date.now() - t0 < TIMEOUT, `${what}: never happened`); await wait(50); }
  };
  const go = async (path, newRules, ready) => {
    rules = newRules;
    held.length = 0;
    requests.length = 0;
    errors.length = 0;
    await on("Page.navigate", { url: `${base}${path}` });
    await until(ready, path);
  };
  const setRules = (r) => { rules = r; };
  const view = async (width, height) => {
    await on("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await on("Emulation.setTouchEmulationEnabled", { enabled: width < 500 }); // a phone's pointer is a finger
  };
  const release = async () => { for (const requestId of held.splice(0)) await on("Fetch.continueRequest", { requestId }); };
  const failHeld = async () => { for (const requestId of held.splice(0)) await on("Fetch.failRequest", { requestId, errorReason: "Failed" }); };
  return { value, until, wait, waitFor, go, setRules, view, release, failHeld, held, requests, errors };
}

const LIB = /\/data\/resources\.json/;
const ROADMAPS = /\/data\/roadmaps\.json/;
const BRIEFS = /\/data\/reports\.json/;
const BRIEF_TEXT = /\/reports\/[^/]+\.md/;
const LIB_STATE = `({ meta: document.getElementById("meta").textContent, count: document.getElementById("count").textContent,
  busy: document.getElementById("list").getAttribute("aria-busy"), skel: document.querySelectorAll("#list .skel").length,
  cards: document.querySelectorAll("#list details.card").length, empty: document.getElementById("empty").hidden,
  error: document.getElementById("load-error").hidden })`;
const countLine = (n, total) => `${!n ? "No matches" : n > 24 ? `24 of ${n} shown` : `${n} shown`}${n === total ? "" : ` · ${total} in the library`}`;

test("library: loading shows the skeleton and Loading lines, then the library arrives (loading → ready)", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [[LIB, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "library request held");
  assert.deepEqual(await p.value(LIB_STATE), { meta: "Loading library…", count: "Loading resources…", busy: "true", skel: 6, cards: 0, empty: true, error: true });
  await p.release();
  await p.until('document.querySelectorAll("#list details.card").length > 0', "library shown");
  const { resources } = data("resources.json");
  const s = await p.value(LIB_STATE);
  assert.equal(s.count, countLine(resources.length, resources.length));
  assert.deepEqual({ busy: s.busy, skel: s.skel, empty: s.empty, error: s.error }, { busy: null, skel: 0, empty: true, error: true });
});

test("library: a search typed while it loads waits for the library, then shows its results (no empty state while loading)", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [[LIB, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "library request held");
  await p.value('(() => { const q = document.getElementById("q"); q.value = "agent"; q.dispatchEvent(new Event("input")); })()');
  await p.wait(400); // past the 150 ms search pause
  const during = await p.value(LIB_STATE);
  assert.deepEqual(during, { meta: "Loading library…", count: "Loading resources…", busy: "true", skel: 6, cards: 0, empty: true, error: true }, "still loading, not 'No matches'");
  assert.equal(await p.value("location.search"), "?q=agent", "the search is kept in the address");
  await p.release();
  await p.until('document.querySelectorAll("#list details.card").length > 0', "results shown");
  const { resources } = data("resources.json");
  const words = (r) => [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
  const hits = resources.filter((r) => words(r).includes("agent")).length;
  assert.equal((await p.value(LIB_STATE)).count, countLine(hits, resources.length));
  assert.deepEqual(p.errors, []);
});

test("library: a failed load shows the error panel, and Try again loads it (loading → error → loading → ready)", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [[LIB, "fail"]], '!document.getElementById("load-error").hidden');
  assert.deepEqual(await p.value(LIB_STATE), { meta: "The library didn't load.", count: "", busy: null, skel: 0, cards: 0, empty: true, error: false });
  p.setRules([]);
  await p.value('document.getElementById("retry").click()');
  await p.until('document.querySelectorAll("#list details.card").length > 0', "library shown after Try again");
  const s = await p.value(LIB_STATE);
  assert.deepEqual({ empty: s.empty, error: s.error, busy: s.busy }, { empty: true, error: true, busy: null });
});

test("library: a filter changed after a failed load keeps the error panel, never a 'No resources match' empty state", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [[LIB, "fail"]], '!document.getElementById("load-error").hidden');
  await p.value('(() => { const s = document.getElementById("type"); s.value = "course"; s.dispatchEvent(new Event("change")); })()');
  await p.wait(100);
  const s = await p.value(LIB_STATE);
  assert.deepEqual({ count: s.count, empty: s.empty, error: s.error }, { count: "", empty: true, error: false });
  assert.equal(await p.value("location.search"), "?type=course", "the filter is kept in the address");
  p.setRules([]);
  await p.value('document.getElementById("retry").click()');
  await p.until('document.querySelectorAll("#list details.card").length > 0', "library shown after Try again");
  const { resources } = data("resources.json");
  assert.equal((await p.value(LIB_STATE)).count, countLine(resources.filter((r) => r.type === "course").length, resources.length), "Try again shows the filter picked meanwhile");
});

test("TC-286 library syncs URL tabs, search box, filters and filter count while loading and after a failed load", { skip }, async (t) => {
  const p = await openPage(t);
  const CONTROLS = `({ tab: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud ?? null,
    q: document.getElementById("q").value, type: document.getElementById("type").value,
    filterBtn: document.getElementById("filters-toggle").textContent })`;
  await p.go("/?aud=marketers&type=course&q=agent", [[LIB, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "library request held");
  assert.deepEqual(await p.value(CONTROLS), { tab: "marketers", q: "agent", type: "course", filterBtn: "Filters (1)" }, "controls reflect URL state while loading");
  await p.failHeld();
  await p.until('!document.getElementById("load-error").hidden', "library error shown");
  assert.deepEqual(await p.value(CONTROLS), { tab: "marketers", q: "agent", type: "course", filterBtn: "Filters (1)" }, "controls still reflect URL state after a failed load");
});

test("roadmaps: a role picked while they load shows once they arrive", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=engineers", [[ROADMAPS, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "roadmaps request held");
  await p.value('document.querySelector("#tabs button[data-role=marketers]").click()');
  await p.release();
  await p.until('document.querySelectorAll("details.level").length === 3', "roadmaps shown");
  assert.equal(await p.value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role'), "marketers");
  assert.match(await p.value("location.search"), /role=marketers/);
});

test("roadmaps: picking a role while they load or after they failed throws no error", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html", [[ROADMAPS, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "roadmaps request held");
  await p.value('document.querySelector("#tabs button[data-role=engineers]").click()');
  await p.wait(100);
  assert.deepEqual(p.errors, [], "a tab click while loading");
  await p.release();
  await p.go("/roadmaps.html", [[ROADMAPS, "fail"]], '/The roadmaps didn/.test(document.getElementById("levels").textContent)');
  await p.value('document.querySelector("#tabs button[data-role=marketers]").click()');
  await p.wait(100);
  assert.deepEqual(p.errors, [], "a tab click after a failed load");
  assert.match(await p.value('document.getElementById("levels").textContent'), /The roadmaps didn't load\./, "the error panel stays");
});

test("roadmaps: a failed load shows the error panel, and Try again loads them (loading → error → loading → ready); an old AI video creators link opens Marketing engineers", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=video", [[ROADMAPS, "fail"]], '/The roadmaps didn/.test(document.getElementById("levels").textContent)');
  assert.equal(await p.value('document.getElementById("levels").getAttribute("aria-busy")'), null);
  p.setRules([]);
  await p.value('document.querySelector("#levels .state-btn").click()');
  await p.until('document.querySelectorAll("details.level").length === 3', "roadmaps shown after Try again");
  assert.equal(await p.value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role'), "marketers");
});

test("TC-291 roadmaps sync active role tab aria-pressed and URL immediately while loading and on error", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=marketers", [[ROADMAPS, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "roadmaps request held");
  assert.equal(await p.value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role'), "marketers", "initial tab pressed while loading");
  await p.value('document.querySelector("#tabs button[data-role=engineers]").click()');
  assert.equal(await p.value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role'), "engineers", "clicked tab updates aria-pressed while loading");
  assert.match(await p.value("location.search"), /role=engineers/, "URL updates when role tab clicked while loading");
  await p.failHeld();
  await p.until('/The roadmaps didn/.test(document.getElementById("levels").textContent)', "error shown");
  await p.value('document.querySelector("#tabs button[data-role=marketers]").click()');
  assert.equal(await p.value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role'), "marketers", "clicked tab updates aria-pressed after failed load");
  assert.match(await p.value("location.search"), /role=marketers/, "URL updates when role tab clicked after failed load");
});

test("briefs: a failed list shows the error panel, and Try again loads it (loading → error → loading → ready)", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/reports.html", [[BRIEFS, "fail"]], '/The briefs didn/.test(document.getElementById("list").textContent)');
  assert.deepEqual(await p.value('({ count: document.getElementById("count").textContent, more: document.getElementById("more").hidden, busy: document.getElementById("list").getAttribute("aria-busy") })'), { count: "", more: true, busy: null });
  p.setRules([]);
  await p.value('document.querySelector("#list .state-btn").click()');
  await p.until('document.querySelectorAll("#list details").length > 0', "briefs shown after Try again");
  const n = data("reports.json").reports.length;
  assert.match(await p.value('document.getElementById("count").textContent'), new RegExp(`^${n} brief`));
});

test("a brief's text: a failed load shows Try again in the brief, reopening tries again, and a loaded brief is fetched once", { skip }, async (t) => {
  const p = await openPage(t);
  const prose = 'document.querySelector("#list details[open] .prose")';
  await p.go("/reports.html", [[BRIEF_TEXT, "fail"]], `/This brief didn't load/.test(${prose}?.textContent ?? "")`);
  const tries = () => p.requests.filter((u) => BRIEF_TEXT.test(u)).length;
  assert.equal(tries(), 1);
  // Closing and opening the brief tries again (error → loading → error) and clears the old error while it loads.
  await p.value('new Promise((ok) => { const d = document.querySelector("#list details[open]"); d.dataset.mark = "1"; d.addEventListener("toggle", () => ok(), { once: true }); d.open = false; })');
  p.setRules([[BRIEF_TEXT, "hold"]]);
  await p.value('document.querySelector("#list details[data-mark]").open = true');
  await p.waitFor(() => tries() === 2 && p.held.length > 0, "2nd brief request held");
  assert.equal(await p.value('document.querySelector("#list details[data-mark]").dataset.brief'), "loading");
  assert.equal(await p.value('document.querySelector("#list details[data-mark] .prose").textContent'), "Loading…");
  assert.equal(await p.value('document.querySelector("#list details[data-mark] .prose").getAttribute("aria-busy")'), "true");
  await p.failHeld();
  await p.until('document.querySelector("#list details[data-mark]").dataset.brief === "error" && /This brief didn\'t load/.test(document.querySelector("#list details[data-mark] .prose").textContent)', "2nd failure shown");
  assert.equal(tries(), 2);
  // Try again in the brief loads it (error → loading → ready).
  p.setRules([]);
  await p.value('document.querySelector("#list details[data-mark] .prose .state-btn").click()');
  await p.until('!!document.querySelector("#list details[data-mark] .prose .permalink")', "brief text shown");
  assert.equal(await p.value('document.querySelector("#list details[data-mark]").dataset.brief'), "ready");
  assert.equal(tries(), 3);
  // A loaded brief closed and opened again is not fetched again.
  await p.value('new Promise((ok) => { const d = document.querySelector("#list details[data-mark]"); d.addEventListener("toggle", () => ok(), { once: true }); d.open = false; })');
  await p.value('new Promise((ok) => { const d = document.querySelector("#list details[data-mark]"); d.addEventListener("toggle", () => ok(), { once: true }); d.open = true; })');
  await p.wait(200);
  assert.equal(tries(), 3);
  assert.deepEqual(p.errors, []);
});

test("the LOAD and BRIEF tables list every move, and an event a state doesn't list leaves it as it is", async () => {
  await import("../docs/shared.js");
  const S = globalThis.AcademyShared;
  const moves = (m) => Object.entries(m).flatMap(([from, evs]) => Object.entries(evs).map(([ev, to]) => `${from} -${ev}-> ${to}`));
  assert.deepEqual(moves(S.LOAD), ["idle -load-> loading", "loading -ok-> ready", "loading -fail-> error", "error -load-> loading"]);
  assert.deepEqual(moves(S.BRIEF), ["idle -open-> loading", "loading -ok-> ready", "loading -fail-> error", "error -open-> loading"]);
  for (const m of [S.LOAD, S.BRIEF]) {
    for (const state of Object.keys(m)) for (const ev of ["load", "open", "ok", "fail", "nonsense"]) {
      const to = S.step(m, state, ev);
      assert.equal(to, m[state][ev] ?? state, `${state} + ${ev}`);
    }
    assert.ok(Object.isFrozen(m));
  }
  const el = { dataset: {} };
  assert.equal(S.move(el, "load", S.LOAD, "ok"), "idle", "ok before load is ignored");
  assert.equal(S.move(el, "load", S.LOAD, "load"), "loading");
  assert.equal(S.move(el, "load", S.LOAD, "fail"), "error");
  assert.equal(el.dataset.load, "error");
});

test("each page keeps its load state in 1 attribute: data-load on the list, data-brief on a brief", { skip }, async (t) => {
  const p = await openPage(t);
  const attr = (sel, name) => p.value(`document.querySelector(${JSON.stringify(sel)})?.dataset.${name} ?? null`);
  await p.go("/", [[LIB, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "library request held");
  assert.equal(await attr("#list", "load"), "loading");
  await p.release();
  await p.until('document.getElementById("list").dataset.load === "ready"', "library ready");
  await p.go("/", [[LIB, "fail"]], 'document.getElementById("list").dataset.load === "error"');
  await p.go("/roadmaps.html", [[ROADMAPS, "fail"]], 'document.getElementById("levels").dataset.load === "error"');
  await p.go("/roadmaps.html", [], 'document.getElementById("levels").dataset.load === "ready"');
  await p.go("/reports.html", [[BRIEF_TEXT, "fail"]], 'document.querySelector("#list details[open]")?.dataset.brief === "error"');
  assert.equal(await attr("#list", "load"), "ready");
  await p.go("/reports.html", [], 'document.querySelector("#list details[open]")?.dataset.brief === "ready"');
  assert.equal(await attr("#list details:not([open])", "brief"), null, "a closed brief never loaded stays idle");
});

test("TC-331 an empty library shows empty-catalog copy without blaming filters or rendering an empty actions row", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [[LIB, JSON.stringify({ updated: "2026-12-16", resources: [] })]], 'document.getElementById("list").dataset.load === "ready"');
  const empty = await p.value(`({
    hidden: document.getElementById("empty").hidden,
    text: document.getElementById("empty").textContent,
    hasActions: !!document.querySelector("#empty .empty-actions"),
    hasSuggest: !!document.querySelector("#empty .empty-more a"),
  })`);
  assert.equal(empty.hidden, false);
  assert.match(empty.text, /No resources in the library yet\./);
  assert.doesNotMatch(empty.text, /match these filters/i);
  assert.equal(empty.hasActions, false, "no empty actions container rendered");
  assert.equal(empty.hasSuggest, true, "Suggest it link offered for empty library");
  assert.deepEqual(p.errors, []);
});

const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const mk = (id, added, more = {}) => ({
  id,
  title: `Resource ${id}`,
  url: `https://example.com/${id}`,
  publisher: "Example",
  audience: ["engineers"],
  type: "guide",
  level: "beginner",
  pricing: "free",
  summary: "Summary.",
  why: "Why.",
  tags: ["ai"],
  added,
  score: 9,
  ...more,
});

test("TC-493 New this week counts and filters items added within the last 7 days after launch day and hides when none qualify", { skip }, async (t) => {
  const p = await openPage(t);
  const withNew = JSON.stringify({
    updated: day(0),
    resources: [mk("launch-a", day(-14)), mk("older-b", day(-10)), mk("recent-c", day(-2)), mk("recent-d", day(-1))],
  });
  await p.go("/", [[LIB, withNew]], 'document.getElementById("list").dataset.load === "ready"');
  const beforeClick = await p.value(`({
    hidden: document.getElementById("fresh").hidden,
    text: document.getElementById("fresh").textContent,
    pressed: document.getElementById("fresh").getAttribute("aria-pressed"),
    cards: document.querySelectorAll("#list details.card").length,
  })`);
  assert.deepEqual(beforeClick, { hidden: false, text: "New this week (2)", pressed: "false", cards: 4 });

  await p.value('document.getElementById("fresh").click()');
  const active = await p.value(`({
    pressed: document.getElementById("fresh").getAttribute("aria-pressed"),
    search: location.search,
    ids: [...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id),
    resetHidden: document.getElementById("reset").hidden,
  })`);
  assert.deepEqual(active, { pressed: "true", search: "?new=1", ids: ["recent-d", "recent-c"], resetHidden: false });

  await p.value('document.getElementById("fresh").click()');
  const off = await p.value(`({
    pressed: document.getElementById("fresh").getAttribute("aria-pressed"),
    search: location.search,
    cards: document.querySelectorAll("#list details.card").length,
  })`);
  assert.deepEqual(off, { pressed: "false", search: "", cards: 4 });

  const launchOnly = JSON.stringify({ updated: day(-14), resources: [mk("launch-a", day(-14)), mk("launch-b", day(-14))] });
  await p.go("/", [[LIB, launchOnly]], 'document.getElementById("list").dataset.load === "ready"');
  assert.equal(await p.value('document.getElementById("fresh").hidden'), true, "New this week hides when 0 items qualify after launch day");
  assert.deepEqual(p.errors, []);
});

test("New this week counts what its click shows: only new resources that fit the role, the filters and the search", { skip }, async (t) => {
  const p = await openPage(t);
  const lib = JSON.stringify({
    updated: day(0),
    resources: [
      mk("launch", day(-14), { audience: ["marketers", "security"] }), mk("dev-guide", day(-1)), mk("dev-course", day(-1), { type: "course" }),
      mk("sec-guide", day(-2), { audience: ["security"] }), mk("all-guide", day(-2), { audience: ["everyone"] }),
    ],
  });
  const seen = {};
  for (const query of ["", "?aud=security", "?aud=engineers&type=course", "?q=sec-guide", "?aud=marketers&type=course"]) {
    await p.go(`/${query}`, [[LIB, lib]], 'document.getElementById("list").dataset.load === "ready"');
    seen[query] = await p.value(`(() => {
      const button = document.getElementById("fresh");
      const said = button.hidden ? "hidden" : button.textContent;
      if (!button.hidden) button.click();
      return said + " → " + document.querySelectorAll("#list details.card").length + " shown";
    })()`);
    await p.value("localStorage.clear()");
  }
  assert.deepEqual(seen, {
    "": "New this week (4) → 4 shown",
    "?aud=security": "New this week (2) → 2 shown",
    "?aud=engineers&type=course": "New this week (1) → 1 shown",
    "?q=sec-guide": "New this week (1) → 1 shown",
    "?aud=marketers&type=course": "hidden → 0 shown",
  });
  assert.deepEqual(p.errors, []);
});

const LIBRARY_READY = 'document.getElementById("list").dataset.load === "ready"';

test("TC-74 library: a pause after a space keeps the space in the search box", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/", [], LIBRARY_READY);
  await p.value('(() => { const q = document.getElementById("q"); q.value = "prompt "; q.dispatchEvent(new Event("input")); })()');
  await p.until('location.search === "?q=prompt"', "the search runs after the pause");
  assert.equal(await p.value('document.getElementById("q").value'), "prompt ");
});

test("TC-81 library: unknown choices in the address show the whole library with real choices, and the next pick drops them", { skip }, async (t) => {
  const p = await openPage(t);
  const { length } = data("resources.json").resources;
  await p.go("/?aud=nobody&type=nothing&level=nowhere&pricing=never&sort=odd", [], LIBRARY_READY);
  assert.deepEqual(await p.value(`({ tab: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud, sort: document.getElementById("sort").value,
    filters: ["type", "level", "pricing"].map((id) => document.getElementById(id).value), count: document.getElementById("count").textContent })`),
  { tab: "all", sort: "new", filters: ["", "", ""], count: countLine(length, length) });
  await p.value('(() => { const s = document.getElementById("level"); s.value = "beginner"; s.dispatchEvent(new Event("change")); })()');
  assert.equal(await p.value("location.search"), "?level=beginner");
});

test("library: the newest resources come first, and of 1 day the best first", { skip }, async (t) => {
  const p = await openPage(t);
  const resources = [mk("a-older", day(-9), { score: 10 }), mk("b-no-score", day(-8), { score: undefined }), mk("c-good", day(-8), { score: 7 }), mk("d-best", day(-8), { score: 9 })];
  await p.go("/", [[LIB, JSON.stringify({ updated: day(-8), resources })]], LIBRARY_READY);
  assert.deepEqual(await p.value('[...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id)'), ["d-best", "c-good", "b-no-score", "a-older"]);
});

test("library: a shared card, Back to all resources and an opened card jump without a moving scroll for people who asked for less motion", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go(`/?open=${data("resources.json").resources[0].id}`, [[LIB, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "library request held");
  await p.value(`globalThis.scrolls = [];
    Element.prototype.scrollIntoView = function (how) { globalThis.scrolls.push(["card", how?.behavior]); };
    globalThis.scrollTo = (how) => { globalThis.scrolls.push(["top", how?.behavior]); }; 0`);
  await p.release();
  await p.until("globalThis.scrolls.length >= 1", "the shared card comes into view");
  await p.value('document.getElementById("back-all").click()');
  await p.until("globalThis.scrolls.length >= 2", "the whole library shows from the top");
  await p.value('document.querySelector("#list details.card").open = true; 0');
  await p.until("globalThis.scrolls.length >= 3", "the opened card comes into view");
  assert.deepEqual(await p.value("globalThis.scrolls"), [["card", "auto"], ["top", "auto"], ["card", "auto"]]);
});

test("library: Enter closes a phone's keyboard, and leaves the cursor in the search box on a computer", { skip }, async (t) => {
  const p = await openPage(t);
  const enter = `(() => {
    const q = document.getElementById("q");
    const typing = () => document.activeElement === q;
    q.focus();
    q.value = "agent";
    const before = typing();
    q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    return { touch: matchMedia("(pointer: coarse)").matches, before, after: typing(), address: location.search };
  })()`;
  await p.view(390, 844);
  await p.go("/", [], LIBRARY_READY);
  assert.deepEqual(await p.value(enter), { touch: true, before: true, after: false, address: "?q=agent" });
  await p.view(1536, 960);
  await p.go("/", [], LIBRARY_READY);
  assert.deepEqual(await p.value(enter), { touch: false, before: true, after: true, address: "?q=agent" });
});

test("library: each role has its name on its cards and in the guide line, and a card for all of them says Everyone", { skip }, async (t) => {
  const p = await openPage(t);
  const roles = data("roadmaps.json").roles.map((r) => [r.id, r.label]);
  const resources = [mk("all", day(-9), { audience: ["everyone"] }), ...roles.map(([id]) => mk(id, day(-9), { audience: [id] }))];
  await p.go("/", [[LIB, JSON.stringify({ updated: day(-9), resources })]], LIBRARY_READY);
  for (const [id, label] of roles) {
    assert.deepEqual(await p.value(`(() => {
      document.querySelector("#tabs button[data-aud=${id}]").click();
      return { cards: [...document.querySelectorAll("#list .card .chips")].map((c) => c.textContent), guide: document.getElementById("guide").textContent.split("?")[0] };
    })()`), { cards: ["Everyone", label], guide: `New to AI as a ${label.toLowerCase().replace(/s$/, "")}` });
  }
});

test("TC-494 roadmaps show Try again and recover cleanly when resources.json fails during initial load", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=engineers", [[LIB, "fail"]], 'document.getElementById("levels").dataset.load === "error"');
  const failed = await p.value(`({
    busy: document.getElementById("levels").getAttribute("aria-busy"),
    text: document.getElementById("levels").textContent,
    hasRetry: !!document.querySelector("#levels .state-btn"),
  })`);
  assert.equal(failed.busy, null);
  assert.match(failed.text, /The roadmaps didn't load\./);
  assert.equal(failed.hasRetry, true);

  p.setRules([]);
  await p.value('document.querySelector("#levels .state-btn").click()');
  await p.until('document.getElementById("levels").dataset.load === "ready"', "roadmaps recovered after Try again");
  assert.equal(await p.value('document.querySelectorAll("details.level").length'), 3);
  assert.ok((await p.value('document.querySelectorAll("a.use-link").length')) > 0, "step resource links populated after recovery");
  assert.deepEqual(p.errors, []);
});

const ROADMAPS_READY = 'document.getElementById("levels").dataset.load === "ready"';

test("roadmaps: an unknown role or level in the address opens Beginner of the first role, and the address says so", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=nobody&level=nowhere", [], ROADMAPS_READY);
  const { roles } = data("roadmaps.json");
  assert.deepEqual(await p.value(`({ role: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.role,
    open: [...document.querySelectorAll("details.level[open]")].map((d) => d.dataset.level), address: location.search })`),
  { role: roles[0].id, open: ["beginner"], address: `?role=${roles[0].id}&level=beginner` });
});

test("roadmaps: a damaged list of saved ticks starts with none instead of an empty page", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=engineers&level=beginner", [], ROADMAPS_READY);
  for (const damaged of ['{"engineers/beginner/0":true}', "5", '"engineers/beginner/0"']) {
    await p.value(`localStorage.setItem("academy.roadmap.done", ${JSON.stringify(damaged)})`);
    await p.go("/roadmaps.html?role=engineers&level=beginner", [], ROADMAPS_READY);
    assert.deepEqual(await p.value('({ levels: document.querySelectorAll("details.level").length, ticked: document.querySelectorAll("#levels input:checked").length })'), { levels: 3, ticked: 0 }, damaged);
    assert.deepEqual(p.errors, [], damaged);
  }
});

test("roadmaps: a step's resource says who made it, what it is and what it costs, and In the library opens its card", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=engineers&level=beginner", [], ROADMAPS_READY);
  const byId = new Map(data("resources.json").resources.map((r) => [r.id, r]));
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const shown = await p.value(`[...document.querySelectorAll("details.level[data-level=beginner] .use-list li")].map((li) => ({
    id: li.querySelector("a.use-link").dataset.id, facts: li.querySelector(".use-facts").firstChild.textContent, card: li.querySelector(".in-lib").getAttribute("href") }))`);
  const wanted = data("roadmaps.json").roles[0].levels[0].steps.flatMap((s) => s.resources);
  assert.deepEqual(shown.map((x) => x.id), wanted);
  for (const x of shown) {
    const r = byId.get(x.id);
    assert.equal(x.facts, `${r.publisher} · ${cap(r.type)} · ${cap(r.pricing)}`, x.id);
  }
  const last = shown.at(-1);
  await p.go(last.card.replace(/^\./, ""), [], 'document.getElementById("list").dataset.load === "ready"');
  assert.deepEqual(await p.value('[...document.querySelectorAll("#list details.card[open]")].map((d) => d.dataset.id)'), [last.id]);
});

test("TC-387 TC-428 roadmaps: a level without steps shows an empty bar, and a step leaves out an id that the library doesn't have", { skip }, async (t) => {
  const p = await openPage(t);
  const roadmaps = data("roadmaps.json");
  const [beginner, intermediate] = roadmaps.roles[0].levels;
  const known = intermediate.steps[0].resources[0];
  beginner.steps = [];
  intermediate.steps[0].resources = ["constructor", "gone-from-the-library", known];
  await p.go(`/roadmaps.html?role=${roadmaps.roles[0].id}&level=intermediate`, [[ROADMAPS, JSON.stringify(roadmaps)]], ROADMAPS_READY);
  assert.deepEqual(await p.value(`({ count: document.querySelector("details.level[data-level=beginner] .count").textContent,
    bar: document.querySelector("details.level[data-level=beginner] .progress span").getBoundingClientRect().width,
    uses: [...document.querySelector("details.level[data-level=intermediate] .use-list").querySelectorAll("a.use-link")].map((a) => a.dataset.id),
    lines: document.querySelector("details.level[data-level=intermediate] .use-list").children.length })`),
  { count: "0 of 0 steps done", bar: 0, uses: [known], lines: 1 });
  assert.deepEqual(p.errors, []);
});

test("roadmaps: Next level and Continue jump without a moving scroll for people who asked for less motion", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/roadmaps.html?role=engineers&level=beginner", [], ROADMAPS_READY);
  await p.value(`(() => {
    globalThis.scrolls = [];
    Element.prototype.scrollIntoView = function (how) { globalThis.scrolls.push(how?.behavior); };
    document.querySelector("details.level[data-level=beginner] input[data-key]").click();
    document.querySelector("details.level[data-level=beginner] .next-level").click();
    document.querySelector(".resume-btn").click();
  })()`);
  assert.deepEqual(await p.value("globalThis.scrolls"), ["auto", "auto"]);
});

test("TC-495 briefs handle 404 reports.json cleanly and retry failed resources.json on the next brief open", { skip }, async (t) => {
  const p = await openPage(t);
  // 1. Missing reports.json (404) renders the empty-briefs message in ready state instead of an error panel.
  await p.go("/reports.html", [[BRIEFS, 404]], 'document.getElementById("list").dataset.load === "ready"');
  const empty = await p.value(`({
    count: document.getElementById("count").textContent,
    moreHidden: document.getElementById("more").hidden,
    cards: document.querySelectorAll("#list details").length,
  })`);
  assert.match(empty.count, /first brief arrives after the next weekly run/i);
  assert.equal(empty.moreHidden, true);
  assert.equal(empty.cards, 0);
  assert.deepEqual(p.errors, []);

  // 2. A failed resources.json never blocks brief 1 from rendering, and resets libraryLoad so brief 2 links to the library.
  await p.go("/reports.html", [[LIB, "fail"]], 'document.querySelector("#list details[open]")?.dataset.brief === "ready"');
  assert.equal(await p.value('!!document.querySelector("#list details[open] .prose .permalink")'), true, "brief text renders even when library fetch fails");
  assert.equal(await p.value('document.querySelectorAll("#list details[open] .in-lib").length'), 0, "no library links when library fetch failed");

  p.setRules([]);
  await p.value('document.querySelectorAll("#list details")[1].open = true');
  await p.until('document.querySelectorAll("#list details")[1]?.dataset.brief === "ready" && document.querySelectorAll("#list details")[1].querySelectorAll(".in-lib").length > 0', "2nd brief retries library load and adds In the library links");
  assert.deepEqual(p.errors, []);
});

test("TC-103 a brief whose file is missing (404) offers Try again instead of showing the page-not-found text", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/reports.html", [[BRIEF_TEXT, 404]], 'document.querySelector("#list details[open]")?.dataset.brief === "error"');
  const shown = await p.value('({ text: document.querySelector("#list details[open] .prose").textContent, retry: !!document.querySelector("#list details[open] .state-btn") })');
  assert.match(shown.text, /This brief didn't load\./);
  assert.doesNotMatch(shown.text, /Not found/);
  assert.equal(shown.retry, true);
});

test("briefs: a list file without a list says when the first brief arrives, not that it failed", { skip }, async (t) => {
  const p = await openPage(t);
  await p.go("/reports.html", [[BRIEFS, "{}"]], '["ready", "error"].includes(document.getElementById("list").dataset.load)');
  assert.equal(await p.value('document.getElementById("list").dataset.load'), "ready");
  assert.match(await p.value('document.getElementById("count").textContent'), /^The first brief arrives after the next weekly run/);
  assert.deepEqual(p.errors, []);
});

test("briefs: the older briefs button waits for the list, and a shared older brief lands without a moving scroll for people who asked for less motion", { skip }, async (t) => {
  const p = await openPage(t);
  const older = [...data("reports.json").reports].sort((a, b) => b.date.localeCompare(a.date))[2].date;
  await p.go(`/reports.html?date=${older}`, [[BRIEFS, "hold"]], "document.readyState === 'complete'");
  await p.waitFor(() => p.held.length > 0, "list request held");
  assert.equal(await p.value('document.getElementById("more").getBoundingClientRect().height'), 0, "no older briefs button while the list loads");
  await p.value("globalThis.scrolls = []; Element.prototype.scrollIntoView = function (how) { globalThis.scrolls.push(how?.behavior); }; 0");
  await p.release();
  await p.until("globalThis.scrolls.length > 0", "the page scrolls to the asked brief");
  assert.deepEqual(await p.value("globalThis.scrolls"), ["auto"]);
});

test("TC-524 briefs pagination shows 10 newest first and Show N older briefs appends remaining briefs without reloading open brief", { skip }, async (t) => {
  const p = await openPage(t);
  const reports = Array.from({ length: 13 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 11, 16 - i)).toISOString().slice(0, 10);
    return { date, file: `reports/${date}.md`, added: 2, costUsd: 0.5, deep: true };
  });
  const fakeMd = "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Pick.** Details.\n";
  await p.go(
    "/reports.html",
    [
      [BRIEFS, JSON.stringify({ reports })],
      [BRIEF_TEXT, { status: 200, type: "text/markdown; charset=utf-8", body: fakeMd }],
    ],
    'document.querySelector("#list details[open]")?.dataset.brief === "ready"',
  );
  const beforeMore = await p.value(`({
    cards: document.querySelectorAll("#list details").length,
    count: document.getElementById("count").textContent,
    moreHidden: document.getElementById("more").hidden,
    moreText: document.getElementById("more").textContent,
    firstOpen: document.querySelector("#list details")?.open ?? false,
  })`);
  assert.deepEqual(beforeMore, {
    cards: 10,
    count: "13 briefs · newest first · 10 shown",
    moreHidden: false,
    moreText: "Show 3 older briefs",
    firstOpen: true,
  });
  const mdFetchesBefore = p.requests.filter((u) => BRIEF_TEXT.test(u)).length;
  assert.equal(mdFetchesBefore, 1);

  await p.value('document.getElementById("more").click()');
  const afterMore = await p.value(`(() => {
    const ds = [...document.querySelectorAll("#list details")];
    return {
      cards: ds.length,
      count: document.getElementById("count").textContent,
      moreHidden: document.getElementById("more").hidden,
      firstOpen: ds[0]?.open ?? false,
      firstBriefState: ds[0]?.dataset.brief ?? null,
      focusedIs11th: document.activeElement === ds[10]?.querySelector("summary"),
    };
  })()`);
  assert.deepEqual(afterMore, {
    cards: 13,
    count: "13 briefs · newest first",
    moreHidden: true,
    firstOpen: true,
    firstBriefState: "ready",
    focusedIs11th: true,
  });
  assert.equal(p.requests.filter((u) => BRIEF_TEXT.test(u)).length, 1, "appending older briefs does not re-fetch the already open brief");
  assert.deepEqual(p.errors, []);
});

test("TC-579 briefs TOC omits <=2 headings, nests h3 under .sub, and empty #fresh toggle hides pill and focuses #q", { skip }, async (t) => {
  const p = await openPage(t);
  const reports = [
    { date: "2026-12-16", file: "reports/2026-12-16.md", added: 1, costUsd: 0.2, deep: true },
    { date: "2026-12-15", file: "reports/2026-12-15.md", added: 2, costUsd: 0.3, deep: true },
  ];
  const shortMd = "# AI Daily Brief: 2026-12-16\n\n## Top 3 today\n\n- **Pick.** One.\n\n## Try this today\n\n- Try it.\n";
  const nestedMd = "# AI Daily Brief: 2026-12-15\n\n## Top 3 today\n\n- **Pick.** One.\n\n### Highlight\n\nDetails.\n\n## Try this today\n\n- Try it.\n";

  // 1. Brief with 2 headings omits .toc; brief with 3 headings (##, ###, ##) builds .toc with .top/.sub classes and valid targets.
  await p.go(
    "/reports.html",
    [
      [BRIEFS, JSON.stringify({ reports })],
      [/2026-12-16\.md/, { status: 200, type: "text/markdown; charset=utf-8", body: shortMd }],
      [/2026-12-15\.md/, { status: 200, type: "text/markdown; charset=utf-8", body: nestedMd }],
    ],
    'document.querySelector("#brief-2026-12-16")?.dataset.brief === "ready"',
  );
  assert.equal(await p.value('!!document.querySelector("#brief-2026-12-16 .toc")'), false, "brief with <= 2 headings renders no TOC");

  await p.value('document.querySelector("#brief-2026-12-15").open = true');
  await p.until('document.querySelector("#brief-2026-12-15")?.dataset.brief === "ready"', "nested brief loads");
  const toc = await p.value(`(() => {
    const items = [...document.querySelectorAll("#brief-2026-12-15 .toc ol > li")];
    return items.map((li) => {
      const a = li.querySelector("a");
      const target = a ? document.getElementById(a.getAttribute("href").slice(1)) : null;
      return { cls: li.className, text: a?.textContent ?? null, hasTarget: !!target };
    });
  })()`);
  assert.deepEqual(toc, [
    { cls: "top", text: "Top 3 today", hasTarget: true },
    { cls: "sub", text: "Highlight", hasTarget: true },
    { cls: "top", text: "Try this today", hasTarget: true },
  ]);
  assert.deepEqual(p.errors, []);

  // 2. Library opened with ?new=1 when 0 resources qualify hides #fresh on toggle-off and moves focus to #q.
  const launchOnly = {
    updated: "2026-12-09",
    resources: [{
      id: "launch-item",
      title: "Launch Guide",
      url: "https://example.com/launch",
      publisher: "Example",
      audience: ["everyone"],
      type: "guide",
      level: "beginner",
      pricing: "free",
      summary: "Summary.",
      why: "Why.",
      tags: ["ai"],
      added: "2026-12-09",
    }],
  };
  await p.go("/?new=1", [[LIB, JSON.stringify(launchOnly)]], 'document.getElementById("list").dataset.load === "ready"');
  assert.equal(await p.value('document.getElementById("fresh").hidden'), false, "#fresh stays visible while ?new=1 is active");
  await p.value('const f = document.getElementById("fresh"); f.focus(); f.click();');
  const afterFresh = await p.value(`({
    freshHidden: document.getElementById("fresh").hidden,
    search: location.search,
    focusedQ: document.activeElement === document.getElementById("q"),
    cards: document.querySelectorAll("#list details.card").length,
  })`);
  assert.deepEqual(afterFresh, { freshHidden: true, search: "", focusedQ: true, cards: 1 });
  assert.deepEqual(p.errors, []);
});

// The role tabs follow the data, so a new role goes live with its content. These 2 tests serve the library and the roadmaps
// with and without the role Security engineers, whatever docs/data holds on the day they run.
const ROLE = "security";
const libWithout = () => { const d = data("resources.json"); return { ...d, resources: d.resources.map((r) => ({ ...r, audience: r.audience.filter((a) => a !== ROLE) })).filter((r) => r.audience.length) }; };
const libWith = () => { const d = libWithout(); return { ...d, resources: d.resources.map((r, i) => (i < 5 ? { ...r, audience: [ROLE] } : r)) }; };
const mapsWithout = () => { const d = data("roadmaps.json"); return { ...d, roles: d.roles.filter((r) => r.id !== ROLE) }; };
const mapsWith = () => { const d = mapsWithout(); return { ...d, roles: [...d.roles, { ...d.roles[0], id: ROLE, label: "Security engineers" }] }; };
const TABS = `[...document.querySelectorAll("#tabs button")].filter((b) => b.getClientRects().length).map((b) => b.textContent)`;
const PRESSED = `document.querySelector("#tabs button[aria-pressed=true]").textContent`;
const READY = '["list", "levels"].some((id) => document.getElementById(id)?.dataset.load === "ready")';

test("roles: a role with no content yet has no tab and no roadmap link, and an address that names it falls back", { skip }, async (t) => {
  const p = await openPage(t);
  const lib = libWithout();
  await p.go(`/?aud=${ROLE}`, [[LIB, JSON.stringify(lib)]], READY);
  assert.deepEqual(await p.value(TABS), ["Software engineers", "Marketing engineers", "All"]);
  assert.equal(await p.value(PRESSED), "All");
  assert.equal(await p.value('document.getElementById("count").textContent'), countLine(lib.resources.length, lib.resources.length), "the whole library, not an empty role");
  assert.deepEqual(await p.value('[...document.querySelectorAll("#guide .extra a")].map((a) => a.textContent)'), ["Software engineers", "Marketing engineers"]);
  await p.go(`/roadmaps.html?role=${ROLE}`, [[ROADMAPS, JSON.stringify(mapsWithout())]], READY);
  assert.deepEqual(await p.value(TABS), ["Software engineers", "Marketing engineers"]);
  assert.equal(await p.value(PRESSED), "Software engineers");
  assert.match(await p.value("location.search"), /role=engineers/);
  assert.deepEqual(p.errors, []);
});

test("roles: Security engineers has a tab, a filtered library, a roadmap with 3 levels and a roadmap link, with no sideways scroll at 360 px", { skip }, async (t) => {
  const p = await openPage(t);
  const lib = libWith();
  const rules = [[LIB, JSON.stringify(lib)], [ROADMAPS, JSON.stringify(mapsWith())]];
  const roads = (sel) => p.value(`[...document.querySelectorAll("${sel}")].map((a) => [a.textContent, a.getAttribute("href")])`);
  const links = [["Software engineers", "roadmaps.html?role=engineers"], ["Marketing engineers", "roadmaps.html?role=marketers"], ["Security engineers", `roadmaps.html?role=${ROLE}`]];

  // Library: 3 roadmap links to pick from, then the tab filters to the role's own resources and the ones for everyone.
  await p.go("/", rules, READY);
  assert.deepEqual(await p.value(TABS), ["Software engineers", "Marketing engineers", "Security engineers", "All"]);
  assert.deepEqual(await roads("#guide .extra a"), links);
  await p.value(`document.querySelector("#tabs button[data-aud=${ROLE}]").click()`);
  const mine = lib.resources.filter((r) => r.audience.includes(ROLE) || r.audience.includes("everyone")).length;
  assert.ok(mine >= 5 && mine < lib.resources.length);
  assert.equal(await p.value('document.getElementById("count").textContent'), countLine(mine, lib.resources.length));
  assert.equal(await p.value(PRESSED), "Security engineers");
  assert.match(await p.value("location.search"), new RegExp(`aud=${ROLE}`));
  assert.match(await p.value('document.getElementById("guide").textContent'), /New to AI as a security engineer\?/);
  assert.equal(await p.value(`document.querySelector("#guide a").getAttribute("href")`), `roadmaps.html?role=${ROLE}`);
  assert.equal(await p.value(`document.querySelector("#list .chip.${ROLE}").textContent`), "Security engineers");
  // A search that finds nothing offers the same 3 roadmaps.
  await p.go("/?q=zzqx-no-such-thing", rules, READY);
  assert.deepEqual(await roads("#empty .empty-roads a"), links);

  // Roadmap: 3 levels with steps, and the role in the address.
  await p.go(`/roadmaps.html?role=${ROLE}`, rules, READY);
  assert.deepEqual(await p.value(TABS), ["Software engineers", "Marketing engineers", "Security engineers"]);
  assert.equal(await p.value(PRESSED), "Security engineers");
  assert.deepEqual(await p.value('[...document.querySelectorAll("details.level")].map((d) => d.dataset.level)'), ["beginner", "intermediate", "advanced"]);
  assert.equal(await p.value(`document.querySelectorAll('input[data-key^="${ROLE}/"]').length > 0`), true, "its ticks are saved under its own role");

  // Phone: every tab is on the screen in full, in 2 rows.
  await p.view(360, 780);
  for (const path of ["/", `/roadmaps.html?role=${ROLE}`]) {
    await p.go(path, rules, READY);
    const box = await p.value(`({ page: document.documentElement.scrollWidth, screen: innerWidth, right: Math.max(...[...document.querySelectorAll("#tabs button")].map((b) => b.getBoundingClientRect().right)), rows: new Set([...document.querySelectorAll("#tabs button")].map((b) => b.getBoundingClientRect().top)).size, tabs: ${TABS}.length })`);
    assert.equal(box.screen, 360, path);
    assert.ok(box.page <= 360, `${path} scrolls sideways: ${box.page} px`);
    assert.ok(box.right <= 360, `${path}: a tab ends at ${box.right} px`);
    assert.equal(box.tabs, path === "/" ? 4 : 3, path);
    assert.equal(box.rows, 2, `${path}: the tabs take ${box.rows} rows`);
  }
  assert.deepEqual(p.errors, []);
});
