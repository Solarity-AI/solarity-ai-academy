// End-to-end smoke test of the 3 pages in the installed Edge or Chrome (headless, no dependencies): each address is
// loaded from the local preview, its scripts run, and the drawn page is checked against docs/data. The other site
// tests read the page scripts as text; this one runs them. Skipped, with the reason, when no browser is installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";
import { startPreview } from "./preview-server.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f) => JSON.parse(readFileSync(join(ROOT, "docs", "data", f), "utf8"));
const browser = findBrowser();

/** The page's DOM after its scripts ran, in a laptop-size window. Headless browsers lay a --window-size=1536 page out
 *  at about 1512 px (#220); nothing here depends on the exact width. Exact-width checks: npm run shots. */
function dumpDom(url) {
  const profile = mkdtempSync(join(tmpdir(), "academy-browser-"));
  return new Promise((ok, fail) => {
    const p = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--window-size=1536,960", "--virtual-time-budget=4000", `--user-data-dir=${profile}`, "--dump-dom", url]);
    let out = "";
    p.stdout.on("data", (d) => { out += d; });
    const timer = setTimeout(() => { p.kill(); fail(new Error(`${url}: no page after 60 s`)); }, 60000);
    p.on("close", () => {
      clearTimeout(timer);
      // Each browser profile is about 7 MB: remove this run's own temp profile (a locked file just leaves it to the OS).
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
      out.includes("</html>") ? ok(out) : fail(new Error(`${url}: the browser printed no page`));
    });
  });
}
const hidden = (dom, id) => new RegExp(`id="${id}"[^>]*\\shidden[\\s>=]`).test(dom) || new RegExp(`\\shidden[^>]*id="${id}"`).test(dom);
const cards = (dom) => (dom.match(/<details class="card" data-id="/g) || []).length;
// The library's count line: "24 of 60 shown" while paging, "12 shown" when all fit, "No matches"; the total only when it differs.
const countLine = (n, total) => `${!n ? "No matches" : n > 24 ? `24 of ${n} shown` : `${n} shown`}${n === total ? "" : ` · ${total} in the library`}`;

test("the 3 pages draw the library, an empty search, a filtered role, a roadmap and the briefs", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
  const { resources } = data("resources.json");
  const [search, nothing, filtered, roadmap, briefs, both] = await Promise.all([
    "/?q=agent", "/?q=zzqx-no-such-thing", "/?aud=marketers&level=beginner", "/roadmaps.html?role=video&level=advanced", "/reports.html", "/?q=prompt&type=guide",
  ].map((p) => dumpDom(`${base}${p}`)));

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
  const video = data("roadmaps.json").roles.find((r) => r.id === "video");
  const levels = [...roadmap.matchAll(/<details class="card level" data-level="(\w+)"( open="")?/g)].map((m) => [m[1], !!m[2]]);
  assert.deepEqual(levels, video.levels.map((l) => [l.level, l.level === "advanced"]));
  assert.equal((roadmap.match(/<ol class="steps">/g) || []).length, video.levels.length);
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
test("the library finds free beginner courses by those words, and a typo offers the corrected search", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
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
test("a resource's link opens its card past the first page, and a brief's link opens that brief", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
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
