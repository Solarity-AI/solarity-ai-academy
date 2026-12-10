// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Finds the installed Edge or Chrome for headless page checks (npm run shots, scripts/pages.test.mjs): no dependencies.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

/** The browser's path: BROWSER env first, then the usual Windows and macOS installs, then Linux names on PATH; null if none. */
export function findBrowser() {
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
