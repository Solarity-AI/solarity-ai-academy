// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Regression test for the loading layout shift: on a real network the footer showed under the empty page, then jumped
// down when the library, roadmaps or brief arrived, and the library's guide line pushed the search down
// (layout shift 0.11–0.52 here, up to 0.78 on the live site). Each page loads in the installed Edge or Chrome over a
// laptop-like network (40 ms a request, 10 Mbit/s) at laptop and monitor widths and must stay under 0.1, the "good" limit.
// Skipped, with the reason, when no browser is installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findBrowser } from "./browser.mjs";
import { startPreview } from "./preview-server.mjs";
import { launch, connect, DRAWN, TIMEOUT } from "./shots.mjs";

const browser = findBrowser();
// Phones are left out: their footer starts below the fold, so they never showed this shift (0–0.025), and each load costs time.
const VIEWS = [["laptop", 1536, 960], ["monitor", 2560, 1440]];
// Each page and what shows once its data is in: library cards, roadmap steps, the newest brief's text. Also a role's
// library (its guide line differs from the one in the markup) and a roadmap with a ticked step (its "Continue" line).
const CARDS = '!!document.querySelector("#list details.card")';
const PAGES = [
  ["/", CARDS],
  ["/?aud=marketers", CARDS],
  ["/roadmaps.html", '!!document.querySelector("#levels details.level")'],
  ["/roadmaps.html?role=engineers", '!!document.querySelector("#levels details.level") && !document.querySelector("#resume").hidden', '["engineers/beginner/0"]'],
  // The library comes beside the brief and adds its "In the library" links to the text.
  ["/reports.html", '!!document.querySelector("#list .prose h2, #list .prose p") && performance.getEntriesByType("resource").some((e) => e.name.endsWith("/data/resources.json"))'],
];
// The sum so far, with the shifts the browser saw and did not hand over yet (takeRecords).
const SHIFTS = `{
  let sum = 0;
  const add = (entries) => { for (const e of entries) if (!e.hadRecentInput) sum += e.value; };
  const seen = new PerformanceObserver((l) => add(l.getEntries()));
  seen.observe({ type: "layout-shift", buffered: true });
  window.__cls = () => { add(seen.takeRecords()); return sum; };
}`;

test("the pages load without moving: layout shift under 0.1 at 1536 and 2560 px, and nothing stays busy", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
  const { ws, end } = await launch(browser);
  t.after(end);
  const cdp = await connect(ws);
  t.after(() => cdp.close());
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  t.after(async () => {
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const on = (method, params) => cdp.send(method, params, sessionId);
  await on("Page.enable");
  await on("Network.enable");
  // Disable cache once in-memory so every load fetches fresh over the throttled link without 10 disk-cache flushes.
  await on("Network.setCacheDisabled", { cacheDisabled: true });
  await on("Page.bringToFront"); // a background tab draws no frames, so it would record no shifts
  await on("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: 10e6 / 8, uploadThroughput: 10e6 / 8 });
  await on("Page.addScriptToEvaluateOnNewDocument", { source: SHIFTS });
  const value = async (expression) => (await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  const bad = [];
  for (const [, width, height] of VIEWS) {
    await on("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    for (const [path, ready, ticks] of PAGES) {
      const seed = ticks && await on("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("academy.roadmap.done", ${JSON.stringify(ticks)})` });
      await on("Page.navigate", { url: `${base}/solarity-ai-academy${path}` });
      if (seed) await on("Page.removeScriptToEvaluateOnNewDocument", { identifier: seed.identifier });
      const t0 = Date.now();
      while (!(await value(ready).catch(() => false))) {
        assert.ok(Date.now() - t0 < TIMEOUT, `${path} at ${width} px: its content never showed`);
        await new Promise((ok) => setTimeout(ok, 20));
      }
      await value(DRAWN); // late font swaps land
      const cls = await value("window.__cls()");
      if (cls >= 0.1) bad.push(`${path} at ${width} px: ${cls.toFixed(3)}`);
      if (ticks) await value("localStorage.clear()");
      // The reserved space is for loading only: once drawn, no part of the page is still marked busy.
      assert.equal(await value('document.querySelectorAll("[aria-busy=\\"true\\"]").length'), 0, `${path} at ${width} px still has a busy part`);
    }
  }
  assert.deepEqual(bad, [], "pages that moved while loading (keep the footer below the fold until the content is in: styles.css, main:has(...))");
});
