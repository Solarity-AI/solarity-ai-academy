// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Finds the installed Edge or Chrome for headless page checks (npm run shots, scripts/pages.test.mjs): no dependencies.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

/** The browser's path: BROWSER env first (path or command on PATH), then usual Windows and macOS installs, then PATH names; null if none. */
export function findBrowser({
  env = process.env,
  platform = process.platform,
  exists = existsSync,
  lookup = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" }),
} = {}) {
  const findCmd = platform === "win32" ? "where" : "which";
  const resolveOnPath = (name) => {
    const hit = lookup(findCmd, [name]);
    if (!hit || hit.status !== 0) return null;
    const line = String(hit.stdout || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return line || null;
  };
  const requested = String(env?.BROWSER ?? "").trim();
  if (requested) {
    if (exists(requested)) return requested;
    const hit = resolveOnPath(requested);
    if (hit) return hit;
  }
  const candidates = [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ];
  for (const c of candidates) if (exists(c)) return c;
  for (const name of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]) {
    const hit = resolveOnPath(name);
    if (hit) return hit;
  }
  return null;
}
