// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Test helper: replaces globalThis.fetch with canned answers, so research tests never reach the network or a paid API.
// Any address no route matches throws, so a test that forgets a route fails instead of calling the real service.
//   const net = stubFetch([[/api\.openai\.com/, (url, init) => json({...})]]); ... net.calls; net.restore();
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
export const text = (s, status = 200) => new Response(s, { status });
export const netDrop = () => Object.assign(new TypeError("fetch failed"), { name: "TypeError" });

/** routes: [match, answer][] where match is a RegExp or (url) => boolean and answer is (url, init, n) => Response. */
export function stubFetch(routes) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    const route = routes.find(([m]) => (typeof m === "function" ? m(url) : m.test(url)));
    if (!route) throw new Error(`fetch-stub: no route for ${url}`);
    const n = calls.filter((c) => c.route === route).length;
    calls.push({ url, init, route, body: init.body ? JSON.parse(init.body) : undefined });
    return route[1](url, init, n);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
