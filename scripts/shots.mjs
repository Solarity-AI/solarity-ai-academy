#!/usr/bin/env node
// Screenshots of the running preview at the 3 widths DESIGN.md checks (phone 360, laptop 1536, monitor 2560),
// with the Edge or Chrome already installed: no dependencies. Start `npm run serve` first.
//   npm run shots                       → the 4 pages into .shots/
//   npm run shots -- roadmaps.html      → 1 page
//   BASE=http://localhost:8771/ npm run shots   → another preview port
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const VIEWS = [["phone", 360, 780], ["laptop", 1536, 960], ["monitor", 2560, 1440]];
const BASE = process.env.BASE || "http://localhost:8770/";
const OUT = resolve(process.env.OUT || ".shots");
const pages = process.argv.slice(2).filter((a) => !a.startsWith("-"));
if (process.argv.includes("--help")) {
  console.log("Usage: npm run shots [-- <page> ...]   (default: index.html roadmaps.html reports.html 404.html; env BASE, OUT, BROWSER)");
  process.exit(0);
}

function findBrowser() {
  const candidates = [
    process.env.BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  for (const name of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]) {
    const hit = spawnSync("which", [name], { encoding: "utf8" });
    if (hit.status === 0 && hit.stdout.trim()) return hit.stdout.trim();
  }
  return null;
}

const browser = findBrowser();
if (!browser) {
  console.error("❌ No Edge or Chrome found. Set BROWSER=<path to the browser>.");
  process.exit(1);
}
try {
  const res = await fetch(BASE);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
} catch (err) {
  console.error(`❌ ${BASE} does not answer (${err.message}). Start the preview first: npm run serve`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
let failed = 0;
for (const page of pages.length ? pages : ["index.html", "roadmaps.html", "reports.html", "404.html"]) {
  for (const [view, w, h] of VIEWS) {
    const file = join(OUT, `${page.replace(/[^a-z0-9]+/gi, "-").replace(/-html$/, "")}-${view}.png`);
    const run = spawnSync(browser, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
      `--window-size=${w},${h}`, "--virtual-time-budget=4000", `--screenshot=${file}`, new URL(page, BASE).href], { encoding: "utf8", timeout: 60000 });
    const ok = run.status === 0 && existsSync(file);
    if (!ok) failed++;
    console.log(`${ok ? "✅" : "❌"} ${view.padEnd(7)} ${w}×${h}  ${file}`);
  }
}
process.exit(failed ? 1 : 0);
