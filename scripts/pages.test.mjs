// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// End-to-end smoke test of the 3 pages in the installed Edge or Chrome (headless, no dependencies): each address is
// loaded from the local preview, its scripts run, and the drawn page is checked against docs/data. The other site
// tests read the page scripts as text; this one runs them. Skipped, with the reason, when no browser is installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { spawnPreview } from "./preview-server.mjs";
import { launch, connect, DRAWN, TIMEOUT } from "./shots.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f) => JSON.parse(readFileSync(join(ROOT, "docs", "data", f), "utf8"));
const browser = findBrowser();

let sharedPreview, sharedBrowser, sharedCdp;
before(async () => {
  if (!browser) return;
  sharedPreview = await spawnPreview(0);
  sharedBrowser = await launch(browser);
  sharedCdp = await connect(sharedBrowser.ws);
});
after(async () => {
  sharedCdp?.close();
  await sharedBrowser?.end();
  sharedPreview?.stop();
});

/** The page's rendered DOM after its scripts finish loading, inside an isolated context of the shared browser. */
async function dumpDom(url) {
  const cdp = sharedCdp;
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  let targetId;
  try {
    ({ targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId }));
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const on = (method, params) => cdp.send(method, params, sessionId);
    await on("Page.enable");
    await on("Emulation.setDeviceMetricsOverride", { width: 1536, height: 960, deviceScaleFactor: 1, mobile: false });
    await on("Page.navigate", { url });
    const value = async (expression) => (await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
    const ready = `(() => {
      const root = document.querySelector("[data-load]");
      if (!root || root.dataset.load !== "ready") return false;
      const openBrief = document.querySelector("#list details.level[open]");
      return !openBrief || openBrief.dataset.brief === "ready";
    })()`;
    const t0 = Date.now();
    while (!(await value(ready).catch(() => false))) {
      assert.ok(Date.now() - t0 < TIMEOUT, `${url}: page never reached ready state`);
      await new Promise((ok) => setTimeout(ok, 50));
    }
    const html = await value("document.documentElement.outerHTML");
    assert.ok(typeof html === "string" && html.includes("</html>"), `${url}: browser returned no page`);
    return html;
  } finally {
    if (targetId) await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  }
}
/** Bounds parallel headless Chrome launches so sibling test files don't starve DevTools I/O. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}
const hidden = (dom, id) => new RegExp(`id="${id}"[^>]*\\shidden[\\s>=]`).test(dom) || new RegExp(`\\shidden[^>]*id="${id}"`).test(dom);
const cards = (dom) => (dom.match(/<details class="card" data-id="/g) || []).length;
// The library's count line: "24 of 60 shown" while paging, "12 shown" when all fit, "No matches"; the total only when it differs.
const countLine = (n, total) => `${!n ? "No matches" : n > 24 ? `24 of ${n} shown` : `${n} shown`}${n === total ? "" : ` · ${total} in the library`}`;

test("the 3 pages draw the library, an empty search, a filtered role, a roadmap and the briefs", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async () => {
  const base = sharedPreview.base;
  const { resources } = data("resources.json");
  const [search, nothing, filtered, roadmap, briefs, both] = await mapLimit([
    "/?q=agent", "/?q=zzqx-no-such-thing", "/?aud=marketers&level=beginner", "/roadmaps.html?role=marketers&level=advanced", "/reports.html", "/?q=prompt&type=guide",
  ], 3, (p) => dumpDom(`${base}${p}`));

  // Library search: every word must appear in the resource's text, 24 cards a page.
  const words = (r) => [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
  const agentHits = resources.filter((r) => words(r).includes("agent")).length;
  assert.ok(agentHits > 0);
  assert.match(search, new RegExp(`id="count"[^>]*>${countLine(agentHits, resources.length)}<`));
  assert.match(search, /id="reset"[^>]*>Clear the search</, "with only a search set, the reset link names the search, not filters");
  assert.equal(cards(search), Math.min(24, agentHits));
  assert.ok(hidden(search, "load-error") && hidden(search, "empty"), "no error and no empty state");
  assert.doesNotMatch(search, /class="quick-open" href="(?!https:\/\/)/, "every card links to its https address");

  // A search with no match says so, keeps the words, and offers a way on.
  assert.equal(cards(nothing), 0);
  assert.ok(!hidden(nothing, "empty"), "the empty state shows");
  assert.match(nothing, /Nothing in the library matches “zzqx-no-such-thing”/);
  assert.match(nothing, /data-empty="clear-q"/);
  assert.match(nothing, new RegExp(`id="count"[^>]*>No matches · ${resources.length} in the library<`));

  // A role tab and a level from the address filter the cards (an Everyone resource counts for every role).
  const marketers = resources.filter((r) => (r.audience.includes("marketers") || r.audience.includes("everyone")) && r.level === "beginner").length;
  assert.match(filtered, new RegExp(`id="count"[^>]*>${countLine(marketers, resources.length)}<`));
  assert.match(filtered, /id="reset"[^>]*>Clear filters</);
  // A search and a filter: the bar link names both. With no matches the empty state's buttons are the only clear actions.
  assert.match(both, /id="reset"[^>]*>Clear search and filters</);
  assert.ok(!hidden(both, "reset") && hidden(nothing, "reset"));
  assert.match(filtered, /<button[^>]*data-aud="marketers"[^>]*aria-pressed="true"|<button[^>]*aria-pressed="true"[^>]*data-aud="marketers"/);

  // Roadmap: the role's 3 levels, the asked level open.
  const mkt = data("roadmaps.json").roles.find((r) => r.id === "marketers");
  const levels = [...roadmap.matchAll(/<details class="card level" data-level="(\w+)"( open="")?/g)].map((m) => [m[1], !!m[2]]);
  assert.deepEqual(levels, mkt.levels.map((l) => [l.level, l.level === "advanced"]));
  assert.equal((roadmap.match(/<ol class="steps">/g) || []).length, mkt.levels.length);
  // Each tick box is named by its step number, and each step's toggle has a closed and an open label.
  assert.match(roadmap, /class="sr">Step 1 done</);
  assert.match(roadmap, /class="caret"><span class="closed">How ▾<\/span><span class="opened">Hide ▴<\/span>/);

  // Briefs: 1 card per brief in reports.json, newest first, and the page did not fall back to its error line.
  const { reports } = data("reports.json");
  assert.match(briefs, new RegExp(`${reports.length} brief${reports.length > 1 ? "s" : ""} · newest first`));
  assert.ok(briefs.indexOf(reports[0].date) > 0, "the newest brief is listed");
  assert.doesNotMatch(briefs, /The briefs didn't load/);
});

// UX pass (top10-ux, 2026-12-10): the drawn library answers facet words and offers a typo fix; steps link to cards.
test("the library finds free beginner courses by those words, and a typo offers the corrected search", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async () => {
  const base = sharedPreview.base;
  const { resources } = data("resources.json");
  const [facets, typo, roadmap] = await Promise.all(["/?q=free%20beginner%20course", "/?q=promt", "/roadmaps.html?role=engineers&level=beginner"].map((p) => dumpDom(`${base}${p}`)));
  // The drawn count is the shared rule's count (unit-tested in site.test.mjs), and includes the free beginner courses.
  await import("../docs/shared.js");
  const want = resources.filter((r) => globalThis.AcademyShared.searchHit(r, "free beginner course")).length;
  assert.ok(want >= resources.filter((r) => r.pricing === "free" && r.level === "beginner" && r.type === "course").length && want > 0);
  assert.match(facets, new RegExp(`id="count"[^>]*>${countLine(want, resources.length)}<`));
  assert.match(typo, /Did you mean “prompt”\?/);
  assert.match(typo, /data-empty="fix-q" data-q="prompt"/);
  assert.match(roadmap, /class="use-facts">[^<]+ · [A-Z][a-z]+ · (Free|Freemium|Paid)/);
  assert.match(roadmap, /class="in-lib" href="\.\/\?q=[^"]+&amp;open=/);
});

// Growth pass (top10-growth, 2026-12-10): a shared resource or brief link opens what it names. ?open=<id> found only the
// cards on the first page, so a link to any resource past the newest 24 opened nothing; briefs had no address at all.
test("a resource's link opens its card past the first page, and a brief's link opens that brief", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async () => {
  const base = sharedPreview.base;
  const { resources } = data("resources.json");
  await import("../docs/shared.js");
  const S = globalThis.AcademyShared;
  // The last card in the library's default order (newest first, then highest score), so it is never on the first page.
  const last = [...resources].sort((a, b) => b.added.localeCompare(a.added) || (b.score ?? 0) - (a.score ?? 0) || a.title.localeCompare(b.title)).at(-1);
  const { reports } = data("reports.json");
  const [card, brief] = await Promise.all([`/${S.cardLink(last.id).slice(2)}`, `/${S.briefLink(reports.at(-1).date)}`].map((p) => dumpDom(`${base}${p}`)));
  assert.ok(resources.length > 24, "the library has more than 1 page");
  assert.match(card, new RegExp(`<details class="card linked" data-id="${last.id}" open=""`), `${last.id} opens from its link, ringed whole as the linked card`);
  assert.ok(card.includes(`<a class="permalink" href="./?open=${last.id}">Link to this resource</a>`), "an open card offers its own link");
  const opened = [...brief.matchAll(/<details class="card level" id="brief-([\d-]+)"([^>]*)>/g)].filter((m) => / open=""/.test(m[2])).map((m) => m[1]);
  assert.deepEqual(opened, [reports.at(-1).date], "only the linked brief is open");
  assert.ok(brief.includes(`<a class="permalink" href="reports.html?date=${reports.at(-1).date}">Link to this brief</a>`), "an open brief offers its own link");
});

// #235 (blind UI gate after #234): a shared link's landing, the opened card on monitors, and a brief's share action.
// These need a real viewport (scroll and layout), so they drive 1 shared browser over DevTools in isolated contexts.
async function openPage(t) {
  const base = sharedPreview.base;
  const cdp = sharedCdp;
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  t.after(async () => {
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const on = (method, params) => cdp.send(method, params, sessionId);
  await on("Page.enable");
  await on("Page.bringToFront");
  // Reduced motion: every scroll lands at once, so a measurement never catches a smooth scroll half way.
  await on("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const value = async (expression) => (await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    const t0 = Date.now();
    while (!(await value(expression).catch(() => false))) {
      assert.ok(Date.now() - t0 < TIMEOUT, `${what}: never happened`);
      await new Promise((ok) => setTimeout(ok, 50));
    }
  };
  const settle = () => value(DRAWN);
  const go = async (path, width, height, ready) => {
    await on("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await on("Page.navigate", { url: `${base}${path}` });
    await until(ready, `${path} at ${width} px`);
    // The library comes beside a brief and adds its "In the library" links to the text, which moves what is under them.
    if (path.startsWith("/reports.html")) await until('performance.getEntriesByType("resource").some((e) => e.name.endsWith("/data/resources.json"))', `the library at ${path}`);
    await settle();
  };
  return { base, browserContextId, on, value, until, settle, go };
}
const byDefaultOrder = (resources) => [...resources].sort((a, b) => b.added.localeCompare(a.added) || (b.score ?? 0) - (a.score ?? 0) || a.title.localeCompare(b.title));
const skip = browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)";

test("a shared resource link lands with the card's title near the top, under a Shared resource line whose back link shows the whole library", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");
  const order = byDefaultOrder(resources);
  // 1 card on the first page and the last card (past the first page), by position, so the weekly library run never breaks it.
  for (const r of [order[6], order.at(-1)]) {
    for (const [width, height] of [[1536, 960], [360, 780]]) {
      await go(`/?open=${encodeURIComponent(r.id)}`, width, height, `!!document.querySelector('#list details.card[open][data-id="${r.id}"]')`);
      const m = await value(`(() => {
        const title = document.querySelector('#list details.card[open] h2').getBoundingClientRect();
        const line = document.getElementById("shared-context");
        const back = document.getElementById("back-all");
        return { title: title.top, line: line?.getBoundingClientRect().top, lineHeight: line?.getBoundingClientRect().height, lineText: line?.textContent, nextToCard: line?.nextElementSibling === document.querySelector('#list details.card[open]'),
          backHeight: back?.getBoundingClientRect().height, backBorder: back && getComputedStyle(back).borderTopStyle };
      })()`);
      // Before #235 a "nearest" scroll pulled the card back down: its title sat 646 px down a 960 px laptop screen.
      assert.ok(m.title >= 0 && m.title <= height * 0.25, `${r.id} at ${width}×${height}: the title is ${Math.round(m.title)} px from the top, not within the top 25%`);
      assert.ok(m.line >= 8 && m.line < m.title, `${r.id} at ${width} px: the Shared resource line shows above the title (line at ${Math.round(m.line)} px)`);
      assert.equal(m.lineText, "Shared resourceBack to all resources");
      assert.ok(m.nextToCard, "the line sits right above the opened card");
      // The only way out is a real button: 44 px tall and outlined like "Link to this brief", on 1 line with its label.
      assert.ok(m.backHeight >= 44 && m.backBorder === "solid", `Back to all resources at ${width} px: ${m.backHeight} px tall, border ${m.backBorder}`);
      assert.ok(m.lineHeight < 50, `the Shared resource line stays on 1 line at ${width} px (${m.lineHeight} px tall)`);
    }
  }
  // "Back to all resources" drops ?open= and every filter, and shows the whole library from the top.
  // The search and filters come from the card itself, so they always match it: a fixed "q=agent" matched card 7 only by
  // chance, and the next research run that put a new resource first would have failed this test and blocked its own merge.
  const shared = order[6];
  const word = shared.title.toLowerCase().match(/[a-z]{4,}/)?.[0] ?? "";
  await go(`/?q=${encodeURIComponent(word)}&type=${shared.type}&level=${shared.level}&open=${encodeURIComponent(shared.id)}`, 360, 780, '!!document.getElementById("back-all")');
  await value('document.getElementById("back-all").click()');
  await settle();
  const after = await value(`({ search: location.search, y: scrollY, line: !!document.getElementById("shared-context"), open: document.querySelectorAll("#list details.card[open]").length, count: document.getElementById("count").textContent, q: document.getElementById("q").value })`);
  assert.deepEqual(after, { search: "", y: 0, line: false, open: 0, count: countLine(resources.length, resources.length), q: "" });
  // A card a visitor opens by hand gets no Shared resource line.
  await go("/", 360, 780, '!!document.querySelector("#list details.card")');
  await value('document.querySelector("#list details.card summary").click()');
  await settle();
  assert.equal(await value('document.querySelectorAll("#list details.card[open]").length'), 1);
  assert.equal(await value('!!document.getElementById("shared-context")'), false, "only a shared link's landing shows the line");
});

// Guard for the fix above: whichever resource a research run moves to 7th place, the search built from its own title finds it.
test("the shared landing's search, built from a card's own title, finds that card for every resource", async () => {
  await import("../docs/shared.js");
  const S = globalThis.AcademyShared;
  for (const r of data("resources.json").resources) {
    const word = r.title.toLowerCase().match(/[a-z]{4,}/)?.[0] ?? "";
    assert.ok(S.searchHit(r, word), `${r.id}: "${word}" from its title does not find it`);
  }
});

test("on a 2560 px monitor an open card spans exactly 2 columns and the cards beside it fill its height, each at its own size", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  const order = byDefaultOrder(data("resources.json").resources);
  const MEASURE = `(() => {
    const L = document.getElementById("list").getBoundingClientRect();
    const boxes = [...document.querySelectorAll("#list > li")].map((li) => { const r = li.getBoundingClientRect(); return { open: !!li.querySelector(":scope > .card[open]"), left: r.left, right: r.right, top: r.top - L.top, bottom: r.bottom - L.top }; });
    const gap = parseFloat(getComputedStyle(document.getElementById("list")).columnGap) * (document.getElementById("list").getBoundingClientRect().width / document.getElementById("list").offsetWidth);
    return { boxes, gap, packed: document.getElementById("list").classList.contains("packed") };
  })()`;
  // With no card open the library is plain rows: the first 4 cards share a top.
  await go("/", 2560, 1440, '!!document.querySelector("#list details.card")');
  const plain = await value(MEASURE);
  assert.equal(plain.packed, false);
  assert.equal(new Set(plain.boxes.slice(0, 4).map((b) => Math.round(b.top))).size, 1, "closed cards stay in rows");
  // The 2nd card, the 4th (the last of the first row, so the open card starts a new row) and the 7th (in the 2nd row).
  for (const r of [order[1], order[3], order[6]]) {
    await go(`/?open=${encodeURIComponent(r.id)}`, 2560, 1440, `!!document.querySelector('#list details.card[open][data-id="${r.id}"]')`);
    const { boxes, gap } = await value(MEASURE);
    const open = boxes.find((b) => b.open);
    const closed = boxes.filter((b) => !b.open);
    const col = closed[0].right - closed[0].left;
    assert.ok(Math.abs(open.right - open.left - (2 * col + gap)) < 2, `${r.id}: the open card is exactly 2 columns wide`);
    // Opening a card never moves the cards before it: they stay where the closed library has them.
    const at = boxes.indexOf(open);
    for (const [i, b] of boxes.slice(0, at).entries()) {
      assert.ok(Math.abs(b.top - plain.boxes[i].top) < 1.5 && Math.abs(b.left - plain.boxes[i].left) < 1.5, `${r.id}: card ${i + 1}, before the open card, moved from ${JSON.stringify(plain.boxes[i])} to ${JSON.stringify(b)}`);
    }
    // The open card starts on a row line, right under the tallest card above it: no hole above it beyond a plain row's.
    const above = boxes.slice(0, at).filter((b) => b.bottom <= open.top + 1);
    if (above.length) assert.ok(open.top - Math.max(...above.map((b) => b.bottom)) <= gap + 2, `${r.id}: the open card starts ${Math.round(open.top - Math.max(...above.map((b) => b.bottom)))} px under the cards above it`);
    // No 2 cards overlap.
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1, `${r.id}: 2 cards overlap`);
    }
    // Each other column beside the open card is filled down its whole height: no empty run taller than the grid gap
    // (before #235 the row's shorter neighbours left 75–135 px holes beside it).
    const columns = [...new Set(closed.map((b) => Math.round(b.left)))].filter((x) => x + col <= open.left + 1 || x >= open.right - 1);
    for (const x of columns) {
      const inCol = closed.filter((b) => Math.round(b.left) === x && b.bottom > open.top && b.top < open.bottom).sort((a, b) => a.top - b.top);
      let reached = open.top;
      let hole = 0;
      for (const b of inCol) { hole = Math.max(hole, b.top - reached); reached = Math.max(reached, b.bottom); }
      hole = Math.max(hole, open.bottom - reached);
      assert.ok(hole <= gap + 2, `${r.id}: an empty run of ${Math.round(hole)} px beside the open card (gap ${Math.round(gap)} px)`);
    }
    // The open card's 2 halves end together: "Open resource" sits under the summary at the foot of the left half,
    // level with the end of the facts table, so neither half is left empty (blind critic, #235 round 1).
    const halves = await value(`(() => { const d = document.querySelector("#list details.card[open]"); const r = (s) => { const b = d.querySelector(s).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
      return { actions: r(".detail-actions"), table: r(".detail table"), summary: r("summary") }; })()`);
    assert.ok(halves.actions.right <= halves.table.left + 1, `${r.id}: Open resource sits in the left half`);
    assert.ok(Math.abs(halves.actions.bottom - halves.table.bottom) < 2 && halves.actions.top >= halves.summary.bottom - 1, `${r.id}: Open resource ends level with the table, under the summary`);
    // Cards keep their own height: no row stretches them to match.
    assert.ok(new Set(closed.map((b) => Math.round(b.bottom - b.top))).size > 1, "closed cards keep their own heights");
  }
});

// #253: monitor (2560 px) roadmaps alignment with header, library hero span without right void, and even closed card rows.
test("TC-281 monitor layout aligns roadmaps with its header and eliminates library hero void and uneven closed card rows", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  await go("/roadmaps.html", 2560, 1440, '!!document.querySelector("#levels details.level")');
  const rm = await value(`(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width }; };
    return { header: r(".hero > .wrap"), heroBody: r(".hero-body"), main: r("main.wrap"), foot: r(".foot > .wrap") };
  })()`);
  assert.ok(Math.abs(rm.header.left - rm.main.left) <= 2, `roadmaps header left (${Math.round(rm.header.left)}) aligns with main (${Math.round(rm.main.left)})`);
  assert.ok(Math.abs(rm.header.right - rm.main.right) <= 2, `roadmaps header right (${Math.round(rm.header.right)}) aligns with main (${Math.round(rm.main.right)})`);
  assert.ok(Math.abs(rm.heroBody.left - rm.main.left) <= 2 && Math.abs(rm.foot.left - rm.main.left) <= 2, "roadmaps hero and footer align with main");
  assert.ok(Math.abs(rm.main.left - (2560 - rm.main.right)) <= 2, "roadmaps column stays centered on 2560 px monitor");

  await go("/", 2560, 1440, '!!document.querySelector("#list details.card")');
  const lib = await value(`(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width }; };
    const cards = [...document.querySelectorAll("#list > li")].slice(0, 8).map((li) => {
      const b = li.getBoundingClientRect();
      return { top: Math.round(b.top), height: Math.round(b.height) };
    });
    return { wrap: r(".hero > .wrap"), heroBody: r(".hero-body"), mark: r(".hero-mark"), cards };
  })()`);
  assert.ok(Math.abs(lib.heroBody.right - lib.wrap.right) <= 2, `library hero spans the shell without right dead void (hero right ${Math.round(lib.heroBody.right)} vs shell ${Math.round(lib.wrap.right)})`);
  assert.ok(lib.wrap.right - lib.mark.right <= 40, `hero sun mark anchors near right rail (gap ${Math.round(lib.wrap.right - lib.mark.right)} px)`);
  for (const row of [lib.cards.slice(0, 4), lib.cards.slice(4, 8)]) {
    const hs = row.map((c) => c.height);
    assert.ok(Math.max(...hs) - Math.min(...hs) <= 2, `closed 4-column row has uniform card heights, got ${hs.join(", ")}`);
  }
});

// Layout rules of the design pass (#227), measured on the drawn page (#247): a rule may be written in any way that draws the same.
test("library: a short last row of cards stands under the first columns, and an open card takes 2 of a monitor's 4 columns", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  await go("/", 2560, 1440, '!!document.querySelector("#list details.card")');
  // 7 cards make 1 full row and 3 more, however many resources the library has.
  await value('[...document.querySelectorAll("#list > li")].slice(7).forEach((li) => li.remove())');
  const at = '[...document.querySelectorAll("#list > li")].map((li) => { const b = li.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top) }; })';
  const shut = await value(at);
  assert.equal(shut.length, 7);
  assert.equal(shut.filter((c) => c.top === shut[0].top).length, 4, "a monitor shows 4 columns");
  assert.deepEqual(shut.slice(4).map((c) => c.left), shut.slice(0, 3).map((c) => c.left), "cards 5 to 7 stand under cards 1 to 3");
  await value('document.querySelector("#list details.card > summary").click()');
  await settle();
  const [open] = await value(at);
  assert.deepEqual([open.left, open.right], [shut[0].left, shut[1].right], "the open card is as wide as cards 1 and 2 with the gap between them");
});

test("roadmap: steps stand 1 under another, and an open step's rows run from its title to the end of its How control", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  for (const width of [1536, 2560]) {
    await go("/roadmaps.html?role=engineers&level=beginner", width, 1000, '!!document.querySelector("#levels details.level[open] .steps details[open] table")');
    const m = await value(`(() => {
      const box = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
      const steps = [...document.querySelectorAll("#levels details.level[open] .steps > li")];
      const step = steps.find((li) => li.querySelector("details[open]"));
      return { steps: steps.map(box), title: box(step.querySelector("h3")), how: box(step.querySelector(".caret")), rows: box(step.querySelector("table")) };
    })()`);
    assert.ok(m.steps.length > 1 && m.steps.every((b, i) => !i || (b.left === m.steps[0].left && b.top >= m.steps[i - 1].bottom)), `at ${width} px the steps are 1 column`);
    assert.ok(Math.abs(m.rows.left - m.title.left) <= 1, `at ${width} px the rows start at ${m.rows.left} px and the title at ${m.title.left} px`);
    assert.ok(Math.abs(m.rows.right - m.how.right) <= 1, `at ${width} px the rows end at ${m.rows.right} px and the How control at ${m.how.right} px`);
  }
});

test("library: the page asks for a missing resource in 1 place, the footer, or the empty state when a search finds nothing", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  const asks = '[...document.querySelectorAll("a")].filter((a) => a.textContent === "Suggest it" && a.checkVisibility()).map((a) => (a.closest("#empty") ? "empty state" : "footer"))';
  await go("/", 1536, 960, '!!document.querySelector("#list details.card")');
  assert.deepEqual(await value(asks), ["footer"]);
  await go("/?q=zzqx-no-such-thing", 1536, 960, '!document.getElementById("empty").hidden');
  assert.deepEqual(await value(asks), ["empty state"]);
});

test("phone: cards, levels and briefs draw their parts in reading order, the big sun mark is never downloaded, and the Enter key says Search", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  for (const path of ["/reports.html", "/roadmaps.html", "/"]) {
    await go(path, 360, 780, 'document.readyState === "complete" && !!document.querySelector("main details.card")');
    // A level's Show steps button has its own place, at the top right of its card.
    const tops = await value('[...document.querySelectorAll("main details.card > summary")].map((card) => [...card.children].filter((el) => el.checkVisibility() && !el.matches("#levels .toggle")).map((el) => Math.round(el.getBoundingClientRect().top)))');
    assert.ok(tops.length && tops.every((card) => card.length > 2 && card.every((top, i) => !i || top >= card[i - 1])), `${path}: a part stands above the one before it: ${JSON.stringify(tops)}`);
    // .hero-mark has no box under 1100 px, and a lazy image with no box is never fetched (33 KB saved on a phone).
    const marks = await value('[...new Set(performance.getEntriesByType("resource").map((r) => r.name.match(/sun-mark-\\d+/)?.[0]).filter(Boolean))]');
    assert.deepEqual(marks, ["sun-mark-64"], `${path}: a phone loads only the small mark beside the name`);
    assert.equal(await value('document.querySelector(".hero-mark").checkVisibility()'), false, path);
  }
  assert.equal(await value('document.getElementById("q").enterKeyHint'), "search");
});

test("without JavaScript each page says what to turn on, and with it no page shows that line", { skip }, async (t) => {
  const { base, on, value, until, go } = await openPage(t);
  const line = '[...document.querySelectorAll("main p")].filter((p) => p.checkVisibility()).map((p) => p.innerText.match(/^Turn on JavaScript to see the (library|roadmaps|weekly briefs)/)?.[1]).filter(Boolean)';
  const pages = [["/", "library"], ["/roadmaps.html", "roadmaps"], ["/reports.html", "weekly briefs"]];
  for (const [path] of pages) {
    await go(path, 1536, 960, '!!document.querySelector("main details.card")');
    assert.deepEqual(await value(line), [], path);
  }
  await on("Emulation.setScriptExecutionDisabled", { value: true });
  for (const [path, what] of pages) {
    await on("Page.navigate", { url: `${base}${path}` });
    await until(`document.readyState === "complete" && location.pathname === "${path}"`, path);
    assert.deepEqual(await value(line), [what], path);
  }
});

test("TC-286 library trims URL search whitespace, opens filtered-out ?open links, and fills pockets when 2 cards open on monitors", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");
  // 1. Whitespace-only ?q= should not show "Clear the search" or keep spaces in the input.
  await go("/?q=%20%20%20", 1536, 960, '!!document.querySelector("#list details.card")');
  const blank = await value(`({ q: document.getElementById("q").value, resetHidden: document.getElementById("reset").hidden })`);
  assert.deepEqual(blank, { q: "", resetHidden: true }, "whitespace-only ?q= is treated as empty");

  // 2. Shared ?open=<id> opens even when URL filters or role would otherwise exclude that resource.
  const mktOnly = resources.find((r) => r.audience.includes("marketers") && !r.audience.includes("engineers") && !r.audience.includes("everyone"));
  assert.ok(mktOnly, "at least 1 marketers-only resource exists");
  await go(`/?aud=engineers&open=${encodeURIComponent(mktOnly.id)}`, 1536, 960, `!!document.querySelector('#list details.card[open][data-id="${mktOnly.id}"]')`);
  const opened = await value(`({ openId: document.querySelector("#list details.card[open]")?.dataset.id, shared: !!document.getElementById("shared-context"), search: location.search })`);
  assert.deepEqual(opened, { openId: mktOnly.id, shared: true, search: `?open=${encodeURIComponent(mktOnly.id)}` }, "incompatible filters clear so the shared resource opens");

  // 3. Opening card 0 and card 2 on a 2560 px monitor fills column 4 at top=0 instead of leaving a top-right hole.
  await go("/", 2560, 1440, '!!document.querySelector("#list details.card")');
  await value(`document.querySelectorAll("#list details.card summary")[0].click()`);
  await settle();
  await value(`document.querySelectorAll("#list details.card summary")[2].click()`);
  await settle();
  const multi = await value(`(() => {
    const L = document.getElementById("list").getBoundingClientRect();
    const boxes = [...document.querySelectorAll("#list > li")].map((li, i) => {
      const r = li.getBoundingClientRect();
      return { i, open: li.querySelector(".card").open, left: r.left - L.left, right: r.right - L.left, top: r.top - L.top, bottom: r.bottom - L.top };
    });
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([i, j]);
    }
    const col4AtTop = boxes.some((b) => b.left > L.width * 0.7 && b.top < 10);
    // The hole beside card 1 takes a later card that is no taller (4 px for rounding). A research run whose card 1 is the
    // shortest of all leaves none that fits; that must not fail here and block the run's own merge.
    const height = (b) => b.bottom - b.top;
    const fits = boxes.slice(3).some((b) => !b.open && height(b) <= height(boxes[1]) + 4);
    return { overlaps, col4AtTop, fits };
  })()`);
  assert.deepEqual(multi.overlaps, [], "no 2 cards overlap when 2 cards are open");
  assert.equal(multi.col4AtTop, multi.fits, "column 4 at the top of row 1 is filled when a later card fits there, never left empty beside one");
});

test("roadmaps: ticks read when the page opened stay when the browser blocks storage later in the visit", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  const url = "/roadmaps.html?role=engineers&level=beginner";
  const ready = 'document.getElementById("levels").dataset.load === "ready"';
  await go(url, 1536, 960, ready);
  await value(`localStorage.setItem("academy.roadmap.done", '["engineers/beginner/0"]')`);
  await go(url, 1536, 960, ready);
  assert.deepEqual(await value(`(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); };
    const level = document.querySelector('details.level[data-level="beginner"]');
    const [first, second] = level.querySelectorAll("input[data-key]");
    second.click();
    return { ticked: [first.checked, second.checked], done: level.querySelector(".count").textContent.split(" of ")[0] };
  })()`), { ticked: [true, true], done: "2" });
});

test("TC-93 a tap anywhere on a step's 44 px target ticks the step without opening it, and its box is at least 24 px", { skip }, async (t) => {
  const { on, value, go } = await openPage(t);
  for (const [width, height] of [[390, 844], [1536, 960]]) {
    await go("/roadmaps.html?role=engineers&level=beginner", width, height, '!!document.querySelector("details.level[data-level=beginner][open]")');
    const at = await value(`(() => {
      localStorage.removeItem("academy.roadmap.done");
      const target = document.querySelectorAll("details.level[open] .done-box")[1];
      target.scrollIntoView({ block: "center" });
      const [a, b] = [target, target.querySelector("input")].map((el) => el.getBoundingClientRect());
      return { target: Math.min(a.width, a.height), box: Math.min(b.width, b.height), x: a.x + 3, y: a.y + a.height / 2, boxStart: b.x };
    })()`);
    assert.ok(at.target >= 44, `${width} px: the target is ${at.target} px`);
    assert.ok(at.box >= 24, `${width} px: the box is ${at.box} px`);
    assert.ok(at.x < at.boxStart, `${width} px: the tap lands beside the box`);
    for (const type of ["mousePressed", "mouseReleased"]) await on("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    assert.deepEqual(await value(`(() => { const s = document.querySelectorAll("details.level[open] .step")[1]; return { ticked: s.querySelector("input").checked, open: s.querySelector("details").open }; })()`), { ticked: true, open: false }, `${width} px`);
    await value('document.querySelectorAll("details.level[open] .done-box input")[1].click()'); // unticked again for the next size
  }
});

test("TC-291 roadmaps untick legacy video steps, sync cross-tab ticks, and dedupe Opened marks under blocked storage", { skip }, async (t) => {
  const { on, value, go, settle } = await openPage(t);
  // 1. Legacy video/* ticks can be unticked and persist cleanly across reload.
  const seed = await on("Page.addScriptToEvaluateOnNewDocument", {
    source: 'if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("academy.roadmap.done", JSON.stringify(["video/beginner/0", "video/beginner/1"])); }',
  });
  await go("/roadmaps.html?role=marketers&level=beginner", 1536, 960, '!!document.querySelector("details.level[data-level=beginner][open]")');
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: seed.identifier });
  const beforeUntick = await value(`({ count: document.querySelector("details.level[data-level=beginner] .count").textContent, step5: document.querySelector('input[data-key="marketers/beginner/4"]').checked })`);
  assert.equal(beforeUntick.step5, true, "migrated video/beginner/0 renders as marketers/beginner/4 checked");
  await value(`document.querySelector('input[data-key="marketers/beginner/4"]').click()`);
  const afterUntick = await value(`({ count: document.querySelector("details.level[data-level=beginner] .count").textContent, stored: JSON.parse(localStorage.getItem("academy.roadmap.done")) })`);
  assert.match(afterUntick.count, /^1 of /, "unticking 1 of 2 migrated steps leaves 1 done, not 0");
  assert.deepEqual(afterUntick.stored, ["marketers/beginner/5"], "legacy key removed and remaining tick normalized");

  // 2. Cross-tab tick sync: another tab saves marketers/beginner/0; ticking marketers/beginner/1 updates both checkboxes and count.
  await value(`localStorage.setItem("academy.roadmap.done", JSON.stringify(["marketers/beginner/5", "marketers/beginner/0"]))`);
  await value(`document.querySelector('input[data-key="marketers/beginner/1"]').click()`);
  const synced = await value(`({
    count: document.querySelector("details.level[data-level=beginner] .count").textContent,
    step1Checked: document.querySelector('input[data-key="marketers/beginner/0"]').checked,
    step1Done: document.querySelector('input[data-key="marketers/beginner/0"]').closest(".step").classList.contains("is-done"),
    step2Checked: document.querySelector('input[data-key="marketers/beginner/1"]').checked,
  })`);
  assert.match(synced.count, /^3 of /, "count reflects all 3 merged ticks");
  assert.deepEqual({ s1: synced.step1Checked, s1d: synced.step1Done, s2: synced.step2Checked }, { s1: true, s1d: true, s2: true }, "cross-tab ticked checkbox syncs visually");

  // 3. Blocked storage: clicking a step resource twice never duplicates the Opened badge and survives role tab switches.
  const deny = await on("Page.addScriptToEvaluateOnNewDocument", {
    source: 'Object.defineProperty(window, "localStorage", { get() { throw new Error("SecurityError"); }, configurable: true });',
  });
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, '!!document.querySelector("a.use-link")');
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: deny.identifier });
  const badges = await value(`(() => {
    const a = document.querySelector("a.use-link");
    const id = a.dataset.id;
    const stop = (e) => e.preventDefault();
    a.addEventListener("click", stop);
    a.click();
    a.click();
    a.removeEventListener("click", stop);
    return { id, count: a.parentElement.querySelectorAll(".use-seen").length };
  })()`);
  assert.equal(badges.count, 1, "blocked storage never inserts duplicate Opened badges");
  await value(`document.querySelector('#tabs button[data-role="marketers"]').click()`);
  await settle();
  await value(`document.querySelector('#tabs button[data-role="engineers"]').click()`);
  await settle();
  const kept = await value(`!!document.querySelector('a.use-link[data-id="${badges.id}"]')?.parentElement.querySelector(".use-seen")`);
  assert.equal(kept, true, "Opened mark stays in memory across tab switches when storage is blocked");
});

test("roadmaps: with a full storage every tick and untick of this visit stays, also when older ticks were saved", { skip }, async (t) => {
  const { on, value, go } = await openPage(t);
  await on("Page.addScriptToEvaluateOnNewDocument", {
    source: `if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("academy.roadmap.done", '["engineers/beginner/0"]'); }
      Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };`,
  });
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, 'document.getElementById("levels").dataset.load === "ready"');
  const seen = await value(`(() => {
    const level = document.querySelector('details.level[data-level="beginner"]');
    const boxes = [...level.querySelectorAll("input[data-key]")].slice(0, 3);
    const ticked = () => boxes.map((b) => b.checked);
    const seen = [ticked()];
    for (const b of [boxes[1], boxes[2], boxes[0]]) { b.click(); seen.push(ticked()); }
    return { seen, count: level.querySelector(".count").textContent.split(" steps")[0] };
  })()`);
  assert.deepEqual(seen.seen, [[true, false, false], [true, true, false], [true, true, true], [false, true, true]]);
  assert.match(seen.count, /^2 of /);
});

test("a brief ends with Link to this brief as an outlined 44 px button that copies the address, and Back to top as a quiet link", { skip }, async (t) => {
  const { base, browserContextId, on, value, until, go } = await openPage(t);
  const { reports } = data("reports.json");
  await import("../docs/shared.js");
  const link = globalThis.AcademyShared.briefLink(reports[0].date);
  const READY = '!!document.querySelector(".to-top .permalink")';
  await on("Browser.grantPermissions", { origin: new URL(base).origin, browserContextId, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await go("/reports.html", 360, 780, READY);
  const look = await value(`(() => {
    const end = document.querySelector(".to-top");
    const [first, second] = end.children;
    const s = (e) => getComputedStyle(e);
    const r = first.getBoundingClientRect();
    return { first: first.className, second: second.className, href: first.getAttribute("href"), h: r.height, border: s(first).borderTopStyle, topBorder: s(second).borderTopStyle,
      topH: second.getBoundingClientRect().height, topColor: s(second).color, cardColor: s(end.closest(".card")).backgroundColor };
  })()`);
  assert.equal(look.first, "permalink", "sharing comes first");
  assert.equal(look.second, "top-link");
  assert.equal(look.href, link);
  assert.ok(look.h >= 44, `Link to this brief is ${look.h} px tall`);
  assert.equal(look.border, "solid", "Link to this brief is an outlined button");
  assert.equal(look.topBorder, "none", "Back to top stays a plain text link");
  // Quiet, yet readable and easy to tap: at least 4.5:1 on the card and 44 px tall.
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(look.topColor), lum(look.cardColor)].sort((a, b) => b - a);
  assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `Back to top contrast ${((hi + 0.05) / (lo + 0.05)).toFixed(2)}:1`);
  assert.ok(look.topH >= 44, `Back to top is ${look.topH} px tall`);
  // A real click (a user gesture) copies the brief's full address and says so, then the label comes back.
  const tap = async () => {
    const at = await value('(() => { const a = document.querySelector(".to-top .permalink"); a.scrollIntoView({ block: "center" }); const r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    for (const type of ["mousePressed", "mouseReleased"]) await on("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  };
  // The label's next change, caught in the page: it says "Link copied" for 2 s only, which a busy machine can sleep through.
  const label = value('new Promise((ok) => { const a = document.querySelector(".to-top .permalink"); new MutationObserver(() => ok(a.textContent)).observe(a, { childList: true }); })');
  await tap();
  assert.equal(await label, "Link copied");
  assert.equal(await value("navigator.clipboard.readText()"), new URL(link, `${base}/`).href, "the clipboard holds the brief's address");
  assert.equal(await value("location.search"), "", "copying stays on the page");
  await value("new Promise((ok) => setTimeout(ok, 2100))");
  assert.equal(await value('document.querySelector(".to-top .permalink").textContent'), "Link to this brief", "the label comes back after about 2 s");
  // Without clipboard access it is the plain link: it opens the brief's own address.
  const { identifier } = await on("Page.addScriptToEvaluateOnNewDocument", { source: 'Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined })' });
  await go("/reports.html", 360, 780, READY);
  await tap();
  await until(`location.search === "?date=${reports[0].date}"`, "with no clipboard the link opens the brief's address");
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier });
});

test("TC-296 a brief renders single-asterisk italics and bold links cleanly in the browser", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  await go("/reports.html?date=2026-12-11", 1536, 960, 'document.querySelector("#brief-2026-12-11")?.dataset.brief === "ready"');
  const rendered = await value(`(() => {
    const prose = document.querySelector("#brief-2026-12-11 .prose");
    return {
      ems: [...prose.querySelectorAll("em")].map((e) => e.textContent),
      rawStars: /\\*in use\\*|\\*between\\*/.test(prose.textContent),
      boldLink: prose.querySelector('strong > a[href="https://github.com/Mithoslol/Filmworkbench"]')?.textContent ?? null,
    };
  })()`);
  assert.deepEqual(rendered.ems, ["in use", "between"], "live brief renders *in use* and *between* as <em>");
  assert.equal(rendered.rawStars, false, "no literal asterisks remain around italicized words");
  assert.equal(rendered.boldLink, "Filmworkbench", "bold markdown link renders as <strong><a>");
});

test("TC-316 404 page footer stays below navigation without overlapping on short and landscape viewports", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  for (const [w, h] of [[360, 640], [780, 360], [360, 780], [1536, 960], [2560, 1440]]) {
    await go("/404.html", w, h, '!!document.querySelector("footer")');
    const m = await value(`(() => {
      const f = document.querySelector("footer").getBoundingClientRect();
      const nav = document.querySelector("nav").getBoundingClientRect();
      return { overflowX: document.documentElement.scrollWidth - innerWidth, navBottom: nav.bottom, footerTop: f.top };
    })()`);
    assert.equal(m.overflowX, 0, `404 at ${w}x${h} has horizontal overflow`);
    assert.ok(m.footerTop >= m.navBottom + 8, `404 at ${w}x${h}: footer top (${Math.round(m.footerTop)}) overlaps nav bottom (${Math.round(m.navBottom)})`);
  }
});

test("TC-331 Show more preserves open cards, shared banner and 2560 px packing, quick tab clicks keep typed search, and opening a roadmap level expands Next step", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");
  const order = byDefaultOrder(resources);

  // 1. Show more preserves an open shared card, its Shared resource banner, and moves focus to the 1st appended card.
  await go(`/?open=${encodeURIComponent(order[0].id)}`, 1536, 960, '!!document.getElementById("shared-context")');
  await value('document.getElementById("more").click()');
  await settle();
  const afterMore = await value(`(() => {
    const cards = [...document.querySelectorAll("#list details.card")];
    return {
      total: cards.length,
      firstOpen: cards[0]?.open && cards[0]?.dataset.id,
      sharedBanner: !!document.getElementById("shared-context"),
      focusedIs25th: document.activeElement === cards[24]?.querySelector("summary"),
      count: document.getElementById("count").textContent,
    };
  })()`);
  assert.equal(afterMore.total, Math.min(48, resources.length), "Show more appends 24 cards");
  assert.equal(afterMore.firstOpen, order[0].id, "Show more keeps the open card open");
  assert.equal(afterMore.sharedBanner, true, "Show more preserves the Shared resource banner");
  assert.equal(afterMore.focusedIs25th, true, "Show more focuses the first newly appended card summary");
  assert.match(afterMore.count, /^48 of /, "count updates after Show more");

  // 2. On a 2560 px monitor with an open card, Show more repacks all 48 cards with zero overlap.
  await go("/", 2560, 1440, '!!document.querySelector("#list details.card")');
  await value('document.querySelector("#list details.card summary").click()');
  await settle();
  await value('document.getElementById("more").click()');
  await settle();
  const packedMore = await value(`(() => {
    const L = document.getElementById("list").getBoundingClientRect();
    const boxes = [...document.querySelectorAll("#list > li")].map((li, i) => {
      const r = li.getBoundingClientRect();
      return { i, open: li.querySelector(".card").open, left: r.left - L.left, right: r.right - L.left, top: r.top - L.top, bottom: r.bottom - L.top, h: r.height };
    });
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([i, j]);
    }
    return { count: boxes.length, firstOpen: boxes[0]?.open, packed: document.getElementById("list").classList.contains("packed"), minH: Math.min(...boxes.map((b) => b.h)), overlaps };
  })()`);
  assert.equal(packedMore.count, Math.min(48, resources.length));
  assert.equal(packedMore.firstOpen, true, "open card stays open on 2560 px Show more");
  assert.equal(packedMore.packed, true, "2560 px grid stays packed");
  assert.ok(packedMore.minH > 40, `newly appended cards keep full height (min ${Math.round(packedMore.minH)} px)`);
  assert.deepEqual(packedMore.overlaps, [], "no cards overlap after Show more in packed 2560 px layout");

  // 3. Typing in #q and clicking a role tab within the 150 ms debounce preserves the typed search text.
  await go("/", 1536, 960, '!!document.querySelector("#list details.card")');
  await value(`(() => {
    const q = document.getElementById("q");
    q.value = "agent";
    q.dispatchEvent(new Event("input"));
    document.querySelector("#tabs button[data-aud=engineers]").click();
  })()`);
  await value("new Promise((ok) => setTimeout(ok, 250))");
  const quick = await value(`({ qVal: document.getElementById("q").value, search: location.search })`);
  assert.equal(quick.qVal, "agent", "quick tab click does not wipe typed search text");
  assert.match(quick.search, /aud=engineers/, "role filter applied");
  assert.match(quick.search, /q=agent/, "typed search flushed into URL");

  // 4. Roadmaps: clicking a collapsed level card expands its Next step automatically.
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, '!!document.querySelector("details.level[data-level=beginner][open]")');
  await value('document.querySelector("details.level[data-level=intermediate] > summary").click()');
  await settle();
  const level = await value(`({
    interOpen: document.querySelector("details.level[data-level=intermediate]").open,
    begOpen: document.querySelector("details.level[data-level=beginner]").open,
    nextStepOpen: !!document.querySelector("details.level[data-level=intermediate] .step.is-next > details[open]"),
  })`);
  assert.deepEqual(level, { interOpen: true, begOpen: false, nextStepOpen: true }, "opening a collapsed level expands its Next step");
});

test("TC-356 brief TOC aligns with brief prose across 360 and 480 px viewports and roadmap Next pill uses Manrope UI font", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  for (const [w, h] of [[360, 780], [480, 840]]) {
    await go("/reports.html", w, h, 'document.querySelector("#list details[open]")?.dataset.brief === "ready"');
    const align = await value(`(() => {
      const toc = document.querySelector(".toc p")?.getBoundingClientRect();
      const prose = document.querySelector(".detail.prose h2, .detail.prose h3")?.getBoundingClientRect();
      return { tocLeft: toc?.left ?? null, proseLeft: prose?.left ?? null };
    })()`);
    assert.ok(align.tocLeft !== null && align.proseLeft !== null, `brief TOC and prose rendered at ${w} px`);
    assert.ok(Math.abs(align.tocLeft - align.proseLeft) <= 1, `at ${w} px brief TOC left (${Math.round(align.tocLeft)}) must match prose left (${Math.round(align.proseLeft)})`);
  }
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, '!!document.querySelector(".next-tag")');
  const font = await value('getComputedStyle(document.querySelector(".next-tag")).fontFamily');
  assert.match(font, /Manrope/i, `Next pill must use UI sans-serif Manrope, got: ${font}`);
});

test("TC-362 desktop brief TOC links align flush with In this brief heading without false h3 indentation", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  for (const [w, h] of [[1536, 960], [2560, 1440]]) {
    await go("/reports.html", w, h, 'document.querySelector("#list details[open]")?.dataset.brief === "ready"');
    const m = await value(`(() => {
      const heading = document.querySelector(".toc p")?.getBoundingClientRect();
      const firstLink = document.querySelector(".toc ol > li > a")?.getBoundingClientRect();
      return { headingLeft: heading?.left ?? null, linkLeft: firstLink?.left ?? null };
    })()`);
    assert.ok(m.headingLeft !== null && m.linkLeft !== null, `desktop TOC rendered at ${w} px`);
    assert.ok(Math.abs(m.linkLeft - m.headingLeft) <= 1, `at ${w} px TOC link left (${Math.round(m.linkLeft)}) must align flush with In this brief heading (${Math.round(m.headingLeft)})`);
  }
});

test("TC-374 keyboard focus lands on a visible target after Next level, Clear filters, empty-state recovery, and guide preset clicks", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  // 1. Roadmaps: Next level focuses the newly opened level's summary.
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, '!!document.querySelector("button[data-next]")');
  await value('const b = document.querySelector("button[data-next]"); b.focus(); b.click();');
  await settle();
  assert.equal(await value('document.activeElement === document.querySelector("details.level[data-level=intermediate] > summary")'), true, "Next level moves focus to the opened level summary");

  // 2. Library: Clear filters moves focus to #q instead of dropping to body.
  await go("/?aud=engineers", 1536, 960, '!document.getElementById("reset").hidden');
  await value('const b = document.getElementById("reset"); b.focus(); b.click();');
  assert.equal(await value('document.activeElement === document.getElementById("q")'), true, "Clear filters focuses search input #q");

  // 3. Library: empty-state typo recovery moves focus off hidden #empty onto the 1st card summary.
  await go("/?q=promt", 1536, 960, '!!document.querySelector("[data-empty=fix-q]")');
  await value('const b = document.querySelector("[data-empty=fix-q]"); b.focus(); b.click();');
  assert.equal(await value('document.activeElement === document.querySelector("#list details.card > summary") && document.activeElement.offsetParent !== null'), true, "empty-state fix-q focuses the 1st matching card summary");

  // 4. Library: guide preset moves focus off removed button onto the 1st matching card summary.
  await go("/?aud=engineers", 1536, 960, '!!document.querySelector("[data-preset=start]")');
  await value('const b = document.querySelector("[data-preset=start]"); b.focus(); b.click();');
  assert.equal(await value('document.activeElement === document.querySelector("#list details.card > summary")'), true, "guide preset focuses the 1st matching card summary");
});

test("TC-387 library typo suggestion delivers the exact count it promises even with active filters", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  // 1. Filter with 0 matches for the corrected query: clicking the suggestion clears filters instead of landing on a 2nd empty state.
  await go("/?type=podcast&q=promt", 1536, 960, '!!document.querySelector("#empty button[data-empty^=fix-q]")');
  const podLabel = await value('document.querySelector("#empty button[data-empty^=fix-q]").textContent');
  const podCount = Number(podLabel.match(/\((\d+)\)/)?.[1] ?? -1);
  assert.ok(podCount > 0, `expected positive count in suggestion label, got: ${podLabel}`);
  await value('document.querySelector("#empty button[data-empty^=fix-q]").click()');
  assert.equal(await value('document.getElementById("empty").hidden'), true, "clicking typo suggestion never lands on a 2nd empty state");
  assert.equal(await value('document.querySelectorAll("#list details.card").length > 0'), true, "clicking typo suggestion renders matching cards");

  // 2. Filter with fewer matches than the whole library: button promises the filtered count and keeps the active filter on click.
  await go("/?pricing=paid&q=promt", 1536, 960, '!!document.querySelector("#empty button[data-empty^=fix-q]")');
  const paidLabel = await value('document.querySelector("#empty button[data-empty^=fix-q]").textContent');
  const paidCount = Number(paidLabel.match(/\((\d+)\)/)?.[1] ?? -1);
  await value('document.querySelector("#empty button[data-empty^=fix-q]").click()');
  const shown = await value('document.querySelectorAll("#list details.card").length');
  assert.equal(shown, paidCount, `suggestion promised (${paidCount}) but clicking rendered ${shown} cards`);
  assert.equal(await value('document.getElementById("pricing").value'), "paid", "filtered typo fix keeps the active pricing filter");
});

test("TC-408 Clear filters (#reset) and guide preset meet 44 px phone and 24 px desktop tap-target heights", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  await go("/?aud=engineers", 360, 780, '!document.getElementById("reset").hidden');
  const phoneReset = await value('document.getElementById("reset").getBoundingClientRect().height');
  assert.ok(phoneReset >= 44, `at 360 px #reset height is ${phoneReset.toFixed(1)} px, expected >= 44 px`);

  await go("/?aud=engineers", 480, 780, '!document.getElementById("reset").hidden');
  const mid = await value('({ reset: document.getElementById("reset").getBoundingClientRect().height, preset: document.querySelector(".guide .preset").getBoundingClientRect().height })');
  assert.ok(mid.reset >= 44, `at 480 px #reset height is ${mid.reset.toFixed(1)} px, expected >= 44 px`);
  assert.ok(mid.preset >= 44, `at 480 px .guide .preset height is ${mid.preset.toFixed(1)} px, expected >= 44 px`);

  await go("/?aud=engineers", 1536, 960, '!document.getElementById("reset").hidden');
  const deskReset = await value('document.getElementById("reset").getBoundingClientRect().height');
  assert.ok(deskReset >= 24, `at 1536 px #reset height is ${deskReset.toFixed(1)} px, expected >= 24 px`);
});

test("TC-428 shared link keeps non-default sort in URL when clearing filters that hide the linked card", { skip }, async (t) => {
  const { value, go } = await openPage(t);
  const engOnly = data("resources.json").resources.find((r) => r.audience.length === 1 && r.audience[0] === "engineers");
  assert.ok(engOnly, "library has at least 1 engineers-only resource");
  await go(`/?open=${encodeURIComponent(engOnly.id)}&aud=marketers&sort=az`, 1536, 960, `!!document.querySelector('#list details.card[open][data-id="${engOnly.id}"]')`);
  const state = await value(`({ sortVal: document.getElementById("sort").value, search: location.search, audPressed: document.querySelector('#tabs button[aria-pressed="true"]')?.dataset.aud })`);
  assert.equal(state.audPressed, "all", "mismatched audience filter was cleared to show the linked card");
  assert.equal(state.sortVal, "az", "sort select preserves requested A to Z order");
  assert.equal(new URLSearchParams(state.search).get("sort"), "az", `URL keeps sort=az in sync with #sort, got: ${state.search}`);
  assert.equal(new URLSearchParams(state.search).get("open"), engOnly.id, `URL keeps open=<id>, got: ${state.search}`);
});

test("TC-492 role tabs filter to that role plus Everyone, persist across bare reloads, and clear on All", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");
  const engHits = resources.filter((r) => r.audience.includes("engineers") || r.audience.includes("everyone")).length;

  await go("/", 1536, 960, 'document.getElementById("list").dataset.load === "ready"');
  assert.equal(await value('document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud'), "all");
  assert.equal(await value('localStorage.getItem("academy.role")'), null);

  await value('document.querySelector("#tabs button[data-aud=engineers]").click()');
  await settle();
  const picked = await value(`({
    tab: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud,
    search: location.search,
    stored: localStorage.getItem("academy.role"),
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(picked, {
    tab: "engineers",
    search: "?aud=engineers",
    stored: "engineers",
    count: countLine(engHits, resources.length),
  });

  // Reloading bare "/" restores the remembered role from localStorage.
  await go("/", 1536, 960, 'document.getElementById("list").dataset.load === "ready"');
  const restored = await value(`({
    tab: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud,
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(restored, { tab: "engineers", count: countLine(engHits, resources.length) });

  // Returning to All clears the remembered role and restores the full catalog.
  await value('document.querySelector("#tabs button[data-aud=all]").click()');
  await settle();
  const cleared = await value(`({
    tab: document.querySelector("#tabs button[aria-pressed=true]")?.dataset.aud,
    search: location.search,
    stored: localStorage.getItem("academy.role"),
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(cleared, {
    tab: "all",
    search: "",
    stored: null,
    count: countLine(resources.length, resources.length),
  });
});

test("TC-524 mobile filters toggle, Opened persistence, Enter instant search, and roadmaps resume button work end-to-end", { skip }, async (t) => {
  const { on, value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");

  // 1. Mobile #filters-toggle toggles aria-expanded and #filter-set.open at 360 px.
  await go("/", 360, 780, 'document.getElementById("list").dataset.load === "ready"');
  const toggleBefore = await value(`({
    expanded: document.getElementById("filters-toggle").getAttribute("aria-expanded"),
    open: document.getElementById("filter-set").classList.contains("open"),
  })`);
  assert.deepEqual(toggleBefore, { expanded: "false", open: false });
  await value('document.getElementById("filters-toggle").click()');
  const toggleOpen = await value(`({
    expanded: document.getElementById("filters-toggle").getAttribute("aria-expanded"),
    open: document.getElementById("filter-set").classList.contains("open"),
  })`);
  assert.deepEqual(toggleOpen, { expanded: "true", open: true });
  await value('document.getElementById("filters-toggle").click()');
  const toggleClosed = await value(`({
    expanded: document.getElementById("filters-toggle").getAttribute("aria-expanded"),
    open: document.getElementById("filter-set").classList.contains("open"),
  })`);
  assert.deepEqual(toggleClosed, { expanded: "false", open: false });

  // 2. Clicking quick-open and open-btn marks cards Opened without duplicates and persists academy.opened across reloads.
  const openedIds = await value(`(() => {
    const cards = [...document.querySelectorAll("#list details.card")];
    const first = cards[0];
    const second = cards[1];
    const stop = (e) => e.preventDefault();
    const qa = first.querySelector("a.quick-open");
    qa.addEventListener("click", stop);
    qa.click();
    qa.click();
    qa.removeEventListener("click", stop);
    second.open = true;
    const ob = second.querySelector("a.open-btn");
    ob.addEventListener("click", stop);
    ob.click();
    ob.removeEventListener("click", stop);
    return {
      id1: first.dataset.id,
      id2: second.dataset.id,
      seen1: first.querySelectorAll(".chip.seen").length,
      seen2: second.querySelectorAll(".chip.seen").length,
      stored: JSON.parse(localStorage.getItem("academy.opened") || "[]"),
    };
  })()`);
  assert.equal(openedIds.seen1, 1, "quick-open inserts exactly 1 Opened chip");
  assert.equal(openedIds.seen2, 1, "open-btn inserts exactly 1 Opened chip");
  assert.deepEqual(openedIds.stored, [openedIds.id1, openedIds.id2]);

  await go("/", 360, 780, 'document.getElementById("list").dataset.load === "ready"');
  const afterReload = await value(`({
    seen1: !!document.querySelector('#list details.card[data-id="${openedIds.id1}"] .chip.seen'),
    seen2: !!document.querySelector('#list details.card[data-id="${openedIds.id2}"] .chip.seen'),
  })`);
  assert.deepEqual(afterReload, { seen1: true, seen2: true }, "Opened chips survive page reload");

  // 3. Pressing Enter in #q flushes search immediately without waiting on the 150 ms debounce, while IME composition is ignored.
  await go("/", 1536, 960, 'document.getElementById("list").dataset.load === "ready"');
  const enterState = await value(`(() => {
    const q = document.getElementById("q");
    q.value = "agent";
    q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    const duringIme = location.search;
    q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: false, bubbles: true }));
    return { duringIme, afterEnter: location.search, count: document.getElementById("count").textContent };
  })()`);
  assert.equal(enterState.duringIme, "", "IME composition Enter does not prematurely flush search");
  assert.equal(enterState.afterEnter, "?q=agent", "Enter flushes search into URL synchronously");
  assert.notEqual(enterState.count, countLine(resources.length, resources.length), "Enter updates visible result count immediately");

  // 4. Roadmaps #resume button jumps from Advanced back to the next unticked Beginner step and focuses its checkbox.
  const seed = await on("Page.addScriptToEvaluateOnNewDocument", {
    source: 'localStorage.setItem("academy.roadmap.done", JSON.stringify(["engineers/beginner/0"]));',
  });
  await go("/roadmaps.html?role=engineers&level=advanced", 1536, 960, 'document.getElementById("levels").dataset.load === "ready"');
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: seed.identifier });
  const beforeResume = await value(`({
    resumeHidden: document.getElementById("resume").hidden,
    btnLevel: document.querySelector("#resume .resume-btn")?.dataset.level ?? null,
    btnStep: document.querySelector("#resume .resume-btn")?.dataset.step ?? null,
    advOpen: document.querySelector("details.level[data-level=advanced]")?.open ?? false,
    begOpen: document.querySelector("details.level[data-level=beginner]")?.open ?? false,
  })`);
  assert.deepEqual(beforeResume, { resumeHidden: false, btnLevel: "beginner", btnStep: "1", advOpen: true, begOpen: false });

  await value('document.querySelector("#resume .resume-btn").click()');
  await settle();
  const afterResume = await value(`({
    begOpen: document.querySelector("details.level[data-level=beginner]")?.open ?? false,
    advOpen: document.querySelector("details.level[data-level=advanced]")?.open ?? false,
    step2Open: !!document.querySelectorAll("details.level[data-level=beginner] .step")[1]?.querySelector("details")?.open,
    focusedKey: document.activeElement?.dataset?.key ?? null,
    search: location.search,
  })`);
  assert.deepEqual(afterResume, {
    begOpen: true,
    advOpen: false,
    step2Open: true,
    focusedKey: "engineers/beginner/1",
    search: "?role=engineers&level=beginner",
  });
});

test("TC-528 library sort=az, sort=level, and search text-hit ranking over facet-only matches work in browser", { skip }, async (t) => {
  const { value, go, settle } = await openPage(t);
  const { resources } = data("resources.json");
  await import("../docs/shared.js");
  const S = globalThis.AcademyShared;
  const LEVEL_ORDER = { beginner: 0, intermediate: 1, advanced: 2 };

  // 1. sort=az via #sort control updates URL and orders cards alphabetically by title.
  await go("/", 1536, 960, 'document.getElementById("list").dataset.load === "ready"');
  await value(`(() => { const s = document.getElementById("sort"); s.value = "az"; s.dispatchEvent(new Event("change")); })()`);
  await settle();
  const az = await value(`({
    search: location.search,
    ids: [...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id),
  })`);
  const expectedAz = [...resources].sort((a, b) => a.title.localeCompare(b.title)).slice(0, 24).map((r) => r.id);
  assert.equal(az.search, "?sort=az", "selecting A to Z syncs sort=az in URL");
  assert.deepEqual(az.ids, expectedAz, "sort=az orders cards alphabetically");

  // 2. sort=level orders beginner before intermediate before advanced, with alphabetical tie-break.
  await value(`(() => { const s = document.getElementById("sort"); s.value = "level"; s.dispatchEvent(new Event("change")); })()`);
  await settle();
  const byLevel = await value(`({
    search: location.search,
    ids: [...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id),
  })`);
  const expectedLevel = [...resources]
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.title.localeCompare(b.title))
    .slice(0, 24)
    .map((r) => r.id);
  assert.equal(byLevel.search, "?sort=level", "selecting Easiest first syncs sort=level in URL");
  assert.deepEqual(byLevel.ids, expectedLevel, "sort=level orders by difficulty then title");

  // 3. In default sort=new search, direct text hits rank before facet-only hits; explicit sort=az preserves A to Z order.
  const facetQuery = ["course", "marketing", "tool", "free"].find((q) => {
    const hits = resources.filter((r) => S.searchHit(r, q));
    return hits.some((r) => S.textHits(r, q) > 0) && hits.some((r) => S.textHits(r, q) === 0);
  });
  assert.ok(facetQuery, "catalog has a search term with both text hits and facet-only hits");
  const matching = resources.filter((r) => S.searchHit(r, facetQuery));
  const defaultOrder = byDefaultOrder(matching);
  const rank = new Map(defaultOrder.map((r) => [r, S.textHits(r, facetQuery)]));
  const expectedSearchIds = [...defaultOrder].sort((a, b) => rank.get(b) - rank.get(a)).slice(0, 24).map((r) => r.id);
  assert.ok(expectedSearchIds.some((id) => S.textHits(resources.find((r) => r.id === id), facetQuery) === 0), "first page includes both text hits and facet-only hits");

  await go(`/?q=${encodeURIComponent(facetQuery)}`, 1536, 960, 'document.getElementById("list").dataset.load === "ready"');
  const rankedIds = await value('[...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id)');
  assert.deepEqual(rankedIds, expectedSearchIds, `default search for "${facetQuery}" ranks direct text hits above facet-only matches`);

  // Switching to explicit sort=az keeps strict A to Z order without re-sorting by textHits.
  await value(`(() => { const s = document.getElementById("sort"); s.value = "az"; s.dispatchEvent(new Event("change")); })()`);
  await settle();
  const explicitSearchAz = await value(`({
    search: location.search,
    ids: [...document.querySelectorAll("#list details.card")].map((d) => d.dataset.id),
  })`);
  const expectedSearchAz = [...matching].sort((a, b) => a.title.localeCompare(b.title)).slice(0, 24).map((r) => r.id);
  assert.equal(new URLSearchParams(explicitSearchAz.search).get("sort"), "az");
  assert.deepEqual(explicitSearchAz.ids, expectedSearchAz, `explicit sort=az during "${facetQuery}" search preserves A to Z order`);
});

test("TC-534 404 search form, roadmap completion states, blocked storage toast, and library empty-state recovery work in browser", { skip }, async (t) => {
  const { on, value, go, until, settle } = await openPage(t);
  const { resources } = data("resources.json");
  const roadmaps = data("roadmaps.json");
  await import("../docs/shared.js");
  const S = globalThis.AcademyShared;

  // 1. Submitting the 404.html search form navigates to /?q=... and renders matching library cards.
  await go("/404.html", 1536, 960, '!!document.querySelector("form.find input#q")');
  await value(`(() => {
    const q = document.querySelector("form.find input#q");
    q.value = "prompt";
    document.querySelector("form.find button[type=submit]").click();
  })()`);
  await until('location.pathname === "/" && location.search === "?q=prompt" && document.getElementById("list")?.dataset.load === "ready"', "404 search navigates to library");
  await settle();
  const promptHits = resources.filter((r) => S.searchHit(r, "prompt")).length;
  assert.ok(promptHits > 0);
  const after404 = await value(`({
    qVal: document.getElementById("q").value,
    emptyHidden: document.getElementById("empty").hidden,
    cards: document.querySelectorAll("#list details.card").length,
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(after404, {
    qVal: "prompt",
    emptyHidden: true,
    cards: Math.min(24, promptHits),
    count: countLine(promptHits, resources.length),
  });

  // 2. Roadmaps: ticking every Beginner step marks 100% + .ready, updates #resume to Intermediate, and Advanced links to the filtered library.
  const engBegCount = roadmaps.roles.find((r) => r.id === "engineers").levels.find((l) => l.level === "beginner").steps.length;
  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, 'document.getElementById("levels").dataset.load === "ready"');
  const completed = await value(`(() => {
    const beg = document.querySelector('details.level[data-level="beginner"]');
    for (const box of beg.querySelectorAll('input[data-key]')) {
      if (!box.checked) box.click();
    }
    const advLink = document.querySelector('details.level[data-level="advanced"] a.next-level');
    return {
      count: beg.querySelector(".count").textContent,
      barWidth: beg.querySelector(".progress span").style.width,
      nextReady: beg.querySelector("button.next-level").classList.contains("ready"),
      toast: document.getElementById("toast").textContent,
      resumeLevel: document.querySelector("#resume .resume-btn")?.dataset.level ?? null,
      resumeStep: document.querySelector("#resume .resume-btn")?.dataset.step ?? null,
      advHref: advLink?.getAttribute("href") ?? null,
    };
  })()`);
  assert.deepEqual(completed, {
    count: `${engBegCount} of ${engBegCount} steps done`,
    barWidth: "100%",
    nextReady: true,
    toast: `✓ Saved · ${engBegCount} of ${engBegCount} done`,
    resumeLevel: "intermediate",
    resumeStep: "0",
    advHref: "./?aud=engineers&level=advanced",
  });

  // Clicking Advanced's "Explore advanced resources in the library" opens the filtered library.
  await value('document.querySelector(\'details.level[data-level="advanced"] a.next-level\').click()');
  await until('location.pathname === "/" && document.getElementById("list")?.dataset.load === "ready"', "Advanced roadmap link opens library");
  await settle();
  const advLib = await value(`({
    aud: new URLSearchParams(location.search).get("aud"),
    level: new URLSearchParams(location.search).get("level"),
    levelVal: document.getElementById("level").value,
    tab: document.querySelector('#tabs button[aria-pressed="true"]')?.dataset.aud,
  })`);
  assert.deepEqual(advLib, { aud: "engineers", level: "advanced", levelVal: "advanced", tab: "engineers" });

  // 3. Roadmaps with blocked storage shows "Not saved on this browser" toast while keeping the in-memory tick.
  const blockStore = await on("Page.addScriptToEvaluateOnNewDocument", {
    source: 'Storage.prototype.setItem = function() { throw new DOMException("Blocked", "SecurityError"); };',
  });
  await go("/roadmaps.html?role=marketers&level=beginner", 1536, 960, 'document.getElementById("levels").dataset.load === "ready"');
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: blockStore.identifier });
  const mktBegCount = roadmaps.roles.find((r) => r.id === "marketers").levels.find((l) => l.level === "beginner").steps.length;
  const blockedTick = await value(`(() => {
    const beg = document.querySelector('details.level[data-level="beginner"]');
    const first = beg.querySelector('input[data-key]');
    first.click();
    return {
      checked: first.checked,
      count: beg.querySelector(".count").textContent,
      toast: document.getElementById("toast").textContent,
      inlineNote: first.closest(".step").querySelector(".saved")?.textContent ?? null,
    };
  })()`);
  assert.deepEqual(blockedTick, {
    checked: true,
    count: `1 of ${mktBegCount} steps done`,
    toast: `Not saved on this browser · 1 of ${mktBegCount} done`,
    inlineNote: `Not saved on this browser · 1 of ${mktBegCount} done`,
  });

  // 4. Library empty-state buttons: keep-q, reset, and clear-q restore results cleanly.
  const types = ["guide", "course", "docs", "tool", "benchmark", "newsletter", "podcast"];
  const levels = ["beginner", "intermediate", "advanced"];
  const prices = ["free", "freemium", "paid"];

  // 4a. keep-q: find a query with hits overall that has 0 hits under a chosen type filter.
  const keepCase = (() => {
    for (const r of resources) {
      const altType = types.find((tp) => tp !== r.type && !resources.some((x) => x.type === tp && S.searchHit(x, r.title)));
      if (altType) {
        const qHits = resources.filter((x) => S.searchHit(x, r.title)).length;
        if (qHits > 0) return { q: r.title, type: altType, qHits };
      }
    }
    return null;
  })();
  assert.ok(keepCase, "found a query + mismatched type filter for keep-q recovery");
  await go(`/?type=${keepCase.type}&q=${encodeURIComponent(keepCase.q)}`, 1536, 960, '!!document.querySelector("#empty button[data-empty=keep-q]")');
  const keepLabel = await value('document.querySelector("#empty button[data-empty=keep-q]").textContent');
  assert.ok(keepLabel.includes(`Show all ${keepCase.qHits}`), `keep-q label names ${keepCase.qHits} hits: ${keepLabel}`);
  await value('document.querySelector("#empty button[data-empty=keep-q]").click()');
  await settle();
  const afterKeep = await value(`({
    emptyHidden: document.getElementById("empty").hidden,
    typeVal: document.getElementById("type").value,
    qVal: document.getElementById("q").value,
    cards: document.querySelectorAll("#list details.card").length,
  })`);
  assert.deepEqual(afterKeep, {
    emptyHidden: true,
    typeVal: "",
    qVal: keepCase.q,
    cards: Math.min(24, keepCase.qHits),
  });

  // 4b. reset: filter-only empty state clears all filters back to the full catalog.
  let zeroCombo = null;
  for (const tp of types) for (const lv of levels) for (const pr of prices) {
    if (!zeroCombo && !resources.some((r) => r.type === tp && r.level === lv && r.pricing === pr)) zeroCombo = { tp, lv, pr };
  }
  assert.ok(zeroCombo, "found a zero-match filter combination for empty-state reset");
  await go(`/?type=${zeroCombo.tp}&level=${zeroCombo.lv}&pricing=${zeroCombo.pr}`, 1536, 960, '!!document.querySelector("#empty button[data-empty=reset]")');
  await value('document.querySelector("#empty button[data-empty=reset]").click()');
  await settle();
  const afterReset = await value(`({
    search: location.search,
    emptyHidden: document.getElementById("empty").hidden,
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(afterReset, {
    search: "",
    emptyHidden: true,
    count: countLine(resources.length, resources.length),
  });

  // 4c. clear-q: drops the search query while preserving the active role filter.
  const engHits = resources.filter((r) => r.audience.includes("engineers") || r.audience.includes("everyone")).length;
  await go("/?aud=engineers&q=zzqx-no-such-thing", 1536, 960, '!!document.querySelector("#empty button[data-empty=clear-q]")');
  await value('document.querySelector("#empty button[data-empty=clear-q]").click()');
  await settle();
  const afterClearQ = await value(`({
    search: location.search,
    qVal: document.getElementById("q").value,
    emptyHidden: document.getElementById("empty").hidden,
    count: document.getElementById("count").textContent,
  })`);
  assert.deepEqual(afterClearQ, {
    search: "?aud=engineers",
    qVal: "",
    emptyHidden: true,
    count: countLine(engHits, resources.length),
  });
});

test("TC-579 briefs clipboard rejection fallback, roadmap done-box/Opened propagation, and shared-card focusout work in browser", { skip }, async (t) => {
  const { on, value, go, until, settle } = await openPage(t);
  const { resources } = data("resources.json");
  const { reports } = data("reports.json");
  const roadmaps = data("roadmaps.json");
  const order = byDefaultOrder(resources);

  // 1. Briefs: when navigator.clipboard.writeText rejects, clicking "Link to this brief" falls back to navigating to ?date=...
  const rejectClip = await on("Page.addScriptToEvaluateOnNewDocument", {
    source: 'Object.defineProperty(Navigator.prototype, "clipboard", { get: () => ({ writeText: () => Promise.reject(new DOMException("Denied", "NotAllowedError")) }), configurable: true });',
  });
  await go("/reports.html", 360, 780, '!!document.querySelector(".to-top .permalink")');
  await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: rejectClip.identifier });
  await value('document.querySelector(".to-top .permalink").click()');
  await until(`location.search === "?date=${reports[0].date}"`, "rejected clipboard writeText navigates to brief URL");
  assert.equal(await value("location.search"), `?date=${reports[0].date}`);

  // 2. Roadmaps: clicking .done-box wrapper ticks checkbox without opening a closed step, and use-link marks every matching step Opened.
  const engRole = roadmaps.roles.find((r) => r.id === "engineers");
  const counts = new Map();
  for (const lv of engRole.levels) for (const s of lv.steps) for (const id of s.resources) counts.set(id, (counts.get(id) || 0) + 1);
  const repeated = [...counts].find(([, n]) => n >= 2);
  assert.ok(repeated, "engineers roadmap has a resource linked in 2+ steps");
  const [dupId, dupCount] = repeated;

  await go("/roadmaps.html?role=engineers&level=beginner", 1536, 960, 'document.getElementById("levels").dataset.load === "ready"');
  const doneBox = await value(`(() => {
    const step2 = document.querySelectorAll('details.level[data-level="beginner"] .step')[1];
    const det = step2.querySelector("details");
    det.open = false;
    step2.querySelector(".done-box .sr").click();
    return { checked: step2.querySelector('input[data-key]').checked, stepOpen: det.open };
  })()`);
  assert.deepEqual(doneBox, { checked: true, stepOpen: false }, "clicking .done-box wrapper ticks step without toggling its <details>");

  const openedAll = await value(`(() => {
    const links = [...document.querySelectorAll('a.use-link[data-id="${dupId}"]')];
    const stop = (e) => e.preventDefault();
    links[0].addEventListener("click", stop);
    links[0].click();
    links[0].removeEventListener("click", stop);
    const seenCount = links.filter((a) => !!a.parentElement.querySelector(".use-seen")).length;
    return { total: links.length, seenCount, stored: JSON.parse(localStorage.getItem("academy.opened") || "[]") };
  })()`);
  assert.equal(openedAll.total, dupCount);
  assert.equal(openedAll.seenCount, dupCount, "opening a step resource marks every duplicate step link with ✓ Opened");
  assert.ok(openedAll.stored.includes(dupId), "opened step resource is persisted in academy.opened");

  // 3. Library: shared ?open= card keeps .linked while focus stays inside and removes .linked when focus moves outside.
  await go(`/?open=${encodeURIComponent(order[0].id)}`, 1536, 960, `!!document.querySelector('#list details.card.linked[data-id="${order[0].id}"]')`);
  const focusRing = await value(`(() => {
    const card = document.querySelector('#list details.card[data-id="${order[0].id}"]');
    const initial = card.classList.contains("linked");
    card.querySelector(".open-btn").focus();
    const inside = card.classList.contains("linked");
    document.getElementById("q").focus();
    const outside = card.classList.contains("linked");
    return { initial, inside, outside };
  })()`);
  assert.deepEqual(focusRing, { initial: true, inside: true, outside: false }, "shared card keeps .linked on internal focus and drops it on external focusout");
  await settle();
});
