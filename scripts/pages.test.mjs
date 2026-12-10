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

test("the 3 pages draw the library, an empty search, a filtered role, a roadmap and the briefs", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
  const { resources } = data("resources.json");
  const [search, nothing, filtered, roadmap, briefs] = await Promise.all([
    "/?q=agent", "/?q=zzqx-no-such-thing", "/?aud=marketers&level=beginner", "/roadmaps.html?role=video&level=advanced", "/reports.html",
  ].map((p) => dumpDom(`${base}${p}`)));

  // Library search: every word must appear in the resource's text, 24 cards a page.
  const words = (r) => [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
  const agentHits = resources.filter((r) => words(r).includes("agent")).length;
  assert.ok(agentHits > 0);
  assert.match(search, new RegExp(`id="count"[^>]*>${Math.min(24, agentHits)} of ${agentHits} shown · ${resources.length} in the library<`));
  assert.equal(cards(search), Math.min(24, agentHits));
  assert.ok(hidden(search, "load-error") && hidden(search, "empty"), "no error and no empty state");
  assert.doesNotMatch(search, /class="quick-open" href="(?!https:\/\/)/, "every card links to its https address");

  // A search with no match says so, keeps the words, and offers a way on.
  assert.equal(cards(nothing), 0);
  assert.ok(!hidden(nothing, "empty"), "the empty state shows");
  assert.match(nothing, /Nothing in the library matches “zzqx-no-such-thing”/);
  assert.match(nothing, /data-empty="clear-q"/);

  // A role tab and a level from the address filter the cards (an Everyone resource counts for every role).
  const marketers = resources.filter((r) => (r.audience.includes("marketers") || r.audience.includes("everyone")) && r.level === "beginner").length;
  assert.match(filtered, new RegExp(`${Math.min(24, marketers)} of ${marketers} shown`));
  assert.match(filtered, /<button[^>]*data-aud="marketers"[^>]*aria-pressed="true"|<button[^>]*aria-pressed="true"[^>]*data-aud="marketers"/);

  // Roadmap: the role's 3 levels, the asked level open.
  const video = data("roadmaps.json").roles.find((r) => r.id === "video");
  const levels = [...roadmap.matchAll(/<details class="card level" data-level="(\w+)"( open="")?/g)].map((m) => [m[1], !!m[2]]);
  assert.deepEqual(levels, video.levels.map((l) => [l.level, l.level === "advanced"]));
  assert.equal((roadmap.match(/<ol class="steps">/g) || []).length, video.levels.length);

  // Briefs: 1 card per brief in reports.json, newest first, and the page did not fall back to its error line.
  const { reports } = data("reports.json");
  assert.match(briefs, new RegExp(`${reports.length} brief${reports.length > 1 ? "s" : ""} · newest first`));
  assert.ok(briefs.indexOf(reports[0].date) > 0, "the newest brief is listed");
  assert.doesNotMatch(briefs, /The briefs didn't load/);
});
