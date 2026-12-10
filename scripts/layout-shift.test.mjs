// Regression test for the loading layout shift: on a real network the footer showed under the empty page, then jumped
// down when the library, roadmaps or brief arrived, and the library's guide line pushed the search down
// (layout shift 0.11–0.52 here, up to 0.78 on the live site). Each page loads in the installed Edge or Chrome over a
// laptop-like network (40 ms a request, 10 Mbit/s) at the 3 widths and must stay under 0.1, the "good" limit.
// Skipped, with the reason, when no browser is installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findBrowser } from "./browser.mjs";
import { startPreview } from "./preview-server.mjs";
import { launch, connect } from "./shots.mjs";

const browser = findBrowser();
const VIEWS = [["phone", 360, 780, true], ["laptop", 1536, 960, false], ["monitor", 2560, 1440, false]];
// Each page and what shows once its data is in: library cards, roadmap steps, the newest brief's text.
const PAGES = [
  ["/", '!!document.querySelector("#list details.card")'],
  ["/roadmaps.html", '!!document.querySelector("#levels details.level")'],
  ["/reports.html", '!!document.querySelector("#list .prose h2, #list .prose p")'],
];
const SHIFTS = `window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
  .observe({ type: "layout-shift", buffered: true });`;

test("the pages load without moving: layout shift under 0.1 at 360, 1536 and 2560 px, and nothing stays busy", { skip: browser ? false : "no Edge or Chrome installed (set BROWSER=<path>)" }, async (t) => {
  const base = await startPreview(t);
  const { ws, end } = await launch(browser);
  t.after(end);
  const cdp = await connect(ws);
  t.after(() => cdp.close());
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const on = (method, params) => cdp.send(method, params, sessionId);
  await on("Page.enable");
  await on("Network.enable");
  await on("Page.bringToFront"); // a background tab draws no frames, so it would record no shifts
  await on("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: 10e6 / 8, uploadThroughput: 10e6 / 8 });
  await on("Page.addScriptToEvaluateOnNewDocument", { source: SHIFTS });
  const value = async (expression) => (await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  const bad = [];
  for (const [view, width, height, mobile] of VIEWS) {
    await on("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    for (const [path, ready] of PAGES) {
      await on("Network.clearBrowserCache");
      await on("Page.navigate", { url: `${base}/solarity-ai-academy${path}` });
      const t0 = Date.now();
      while (!(await value(ready).catch(() => false))) {
        assert.ok(Date.now() - t0 < 20000, `${path} at ${width} px: its content never showed`);
        await new Promise((ok) => setTimeout(ok, 50));
      }
      await new Promise((ok) => setTimeout(ok, 800)); // the library links and late font swaps land
      const cls = await value("window.__cls");
      if (cls >= 0.1) bad.push(`${path} at ${width} px: ${cls.toFixed(3)}`);
      // The reserved space is for loading only: once drawn, no part of the page is still marked busy.
      assert.equal(await value('document.querySelectorAll("[aria-busy=\\"true\\"]").length'), 0, `${path} at ${width} px still has a busy part`);
    }
  }
  assert.deepEqual(bad, [], "pages that moved while loading (keep the footer below the fold until the content is in: styles.css, main:has(...))");
});
