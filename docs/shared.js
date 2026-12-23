// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Helpers shared by the 3 pages, loaded before app.js, roadmaps.js and reports.js. Unit tests: scripts/site.test.mjs.
(() => {
  /** Changes of this visit that could not be saved yet: storage key → (item → ticked). Used by toggleSaved. */
  const unsaved = new Map();
  globalThis.AcademyShared = {
    /** Escapes text for HTML, so data never becomes markup. */
    esc(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    },
    /** A link target for library data: the address when it is a clean https URL (no triple-slash, credentials or bad dot host), else "#". Escape it for HTML too. */
    href(u) {
      if (typeof u !== "string" || !/^https:\/\/[^/\s]\S*$/.test(u)) return "#";
      try {
        const x = new URL(u);
        return x.protocol === "https:" && !x.username && !x.password && Boolean(x.hostname) && !x.hostname.startsWith(".") && !x.hostname.endsWith(".") && !x.hostname.includes("..") ? u : "#";
      } catch {
        return "#";
      }
    },
    /** The same address however it is written: no www., no tracking params, no trailing slash, no #part, lower-case host. */
    sameUrl(u) {
      try {
        const x = new URL(u);
        for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|ref_src$|source$|fbclid$|gclid$)/i.test(k)) x.searchParams.delete(k);
        x.searchParams.sort();
        return `${x.hostname.replace(/^www\./, "").toLowerCase()}${x.pathname.replace(/\/+$/, "")}${x.search}`;
      } catch {
        return String(u);
      }
    },
    /** A resource card's own address in the library (relative to the site): opening it opens that card. Escape it for HTML too. */
    cardLink(id) {
      return `./?open=${encodeURIComponent(id)}`;
    },
    /** A brief's own address (relative to the site): opening it opens that brief. Only a YYYY-MM-DD date makes one. */
    briefLink(date) {
      return /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? `reports.html?date=${date}` : "reports.html";
    },
    /**
     * Which brief a briefs-page address opens and how many briefs to draw: the brief dated `date` (its index `at`, the
     * newest when no brief has that date) and enough pages of `page` briefs to include it.
     */
    briefPage(reports, date, page) {
      const size = Math.max(1, Math.floor(Number(page) || 1));
      const at = Math.max(0, reports.findIndex((r) => r.date === date));
      return { at, shown: Math.min(Math.ceil((at + 1) / size) * size, reports.length) };
    },
    /** Adds an "In the library" link after every brief link whose address is a library resource (once per resource per bullet or paragraph). */
    linkLibrary(root, resources) {
      const byUrl = new Map(resources.map((r) => [globalThis.AcademyShared.sameUrl(r.url), r]));
      const seenInBox = new WeakMap();
      let n = 0;
      for (const a of root.querySelectorAll('a[href^="https://"]')) {
        const r = byUrl.get(globalThis.AcademyShared.sameUrl(a.getAttribute("href")));
        if (!r) continue;
        const li = a.closest?.("li");
        const box = li || a.closest?.("p");
        if (box) {
          let ids = seenInBox.get(box);
          if (!ids) {
            ids = new Set([...(box.querySelectorAll?.(".in-lib[data-id]") || [])].map((el) => el.getAttribute("data-id")));
            seenInBox.set(box, ids);
          }
          if (ids.has(r.id)) continue;
          ids.add(r.id);
        }
        const lib = root.ownerDocument.createElement("a");
        lib.className = "in-lib";
        lib.setAttribute("data-id", r.id);
        lib.href = `./?q=${encodeURIComponent(r.title)}&open=${encodeURIComponent(r.id)}`;
        lib.textContent = "In the library";
        lib.setAttribute("aria-label", `${r.title} in the library`);
        if (li) li.append(" ", lib);
        else a.after(" ", lib);
        n++;
      }
      return n;
    },
    /**
     * The words a resource answers to besides its text: its type, level, price and roles, as shown on its card
     * ("free", "course", "courses", "beginner", "marketers"…). A role word also finds Everyone resources, as the role tabs do.
     */
    facets(r) {
      const ROLE_WORDS = {
        engineers: ["engineer", "engineers", "software", "developer", "developers", "dev", "devs"],
        marketers: ["marketer", "marketers", "marketing", "video", "videos", "creator", "creators"],
        security: ["security", "secure", "threat", "threats", "attack", "attacks", "red-team", "vulnerability", "vulnerabilities", "injection"],
      };
      const out = new Set([r.type, `${r.type}s`, r.level, r.pricing]);
      for (const [role, words] of Object.entries(ROLE_WORDS)) {
        if (r.audience.includes(role) || r.audience.includes("everyone")) for (const w of words) out.add(w);
      }
      return out;
    },
    /** True when every search word is in the resource's text or is one of its facets (a whole word: "free" is not "freemium"). */
    searchHit(r, q) {
      const S = globalThis.AcademyShared;
      const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      const hay = [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
      const facets = S.facets(r);
      return words.every((w) => hay.includes(w) || facets.has(w));
    },
    /** How many of the search words a resource's own text contains: text matches rank above facet-only matches. */
    textHits(r, q) {
      const hay = [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
      return String(q).toLowerCase().split(/\s+/).filter((w) => w && hay.includes(w)).length;
    },
    /**
     * The library word closest to a mistyped one (1 edit for words of 4–6 letters, 2 for longer), or null.
     * `vocab` is a Set of words or a Map of word → how often it appears; a tie goes to the more common word.
     */
    closestWord(word, vocab) {
      const w = String(word ?? "").toLowerCase();
      if (w.length < 4) return null;
      const max = w.length <= 6 ? 1 : 2;
      let best = null;
      let bestD = max + 1;
      let bestN = 0;
      for (const [v, n] of vocab instanceof Map ? vocab : [...vocab].map((x) => [x, 1])) {
        if (v === w || Math.abs(v.length - w.length) > max) continue;
        // Edit distance with swaps (Damerau), cut off once a row is past the limit.
        const d = [];
        for (let i = 0; i <= w.length; i++) d.push([i, ...Array(v.length).fill(0)]);
        for (let j = 1; j <= v.length; j++) d[0][j] = j;
        let rowMin = 0;
        for (let i = 1; i <= w.length; i++) {
          rowMin = Infinity;
          for (let j = 1; j <= v.length; j++) {
            const c = w[i - 1] === v[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
            if (i > 1 && j > 1 && w[i - 1] === v[j - 2] && w[i - 2] === v[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            rowMin = Math.min(rowMin, d[i][j]);
          }
          if (rowMin > max) break;
        }
        const dist = rowMin > max ? Infinity : d[w.length][v.length];
        if (dist > max) continue; // never a word past the limit, even on a tie
        if (dist < bestD || (dist === bestD && n > bestN)) { best = v; bestD = dist; bestN = n; }
      }
      return best;
    },
    /**
     * A corrected search for one that finds nothing: each word no resource answers to becomes the closest library word.
     * Returns { q, hits } when the corrected search finds something, else null.
     */
    didYouMean(q, resources) {
      const S = globalThis.AcademyShared;
      const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
      const vocab = new Map();
      const add = (t) => vocab.set(t, (vocab.get(t) || 0) + 1);
      for (const r of resources) {
        for (const w of [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase().split(/[^a-z0-9+#.-]+/)) {
          const t = w.replace(/^[.-]+|[.-]+$/g, "");
          if (t.length >= 3) add(t);
        }
        for (const f of S.facets(r)) add(f);
      }
      let changed = false;
      const fixed = [];
      for (const w of words) {
        if (resources.some((r) => S.searchHit(r, w))) { fixed.push(w); continue; }
        const clean = w.replace(/^[^a-z0-9+#]+|[^a-z0-9+#]+$/g, "");
        if (!clean) { changed = true; continue; }
        if (clean !== w && resources.some((r) => S.searchHit(r, clean))) { changed = true; fixed.push(clean); continue; }
        const c = S.closestWord(clean, vocab);
        if (c) { changed = true; fixed.push(c); }
        else fixed.push(clean !== w ? clean : w);
      }
      if (!changed || !fixed.length) return null;
      const nq = [...new Set(fixed)].join(" ");
      if (nq === words.join(" ")) return null;
      const hits = resources.filter((r) => S.searchHit(r, nq)).length;
      return hits ? { q: nq, hits } : null;
    },
    /** Minimal, safe Markdown for the briefs: escape first, protect code and links (https only, balanced parens), then bold, italic, headings, lists, rules, paragraphs. */
    md(src) {
      const inline = (s) => {
        const codes = [];
        const escapes = [];
        const links = [];
        const emph = (t) => t
          .replace(/\*\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*\*/g, "<strong><em>$1</em></strong>")
          .replace(/\*\*((?:[^*]|\*(?!\*))+)\*\*/g, "<strong>$1</strong>")
          .replace(/(^|[^*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?!\*)/g, "$1<em>$2</em>")
          .replace(/(^|[\s(>]|&quot;|&#39;|[“‘])_([^\s_](?:[^_\n]*[^\s_])?)_(?=$|[\s.,;:!?)<”’]|&quot;|&#39;)/g, "$1<em>$2</em>");
        const safe = globalThis.AcademyShared.esc(s).replace(/\x00/g, "")
          .replace(/```([^`\n]+(?:`{1,2}[^`\n]+)*)```|``([^`\n]+(?:`[^`\n]+)*)``|`([^`]+)`/g, (_, t, d, c) => `\x00C${codes.push(`<code>${t ?? d ?? c}</code>`) - 1}\x00`)
          .replace(/\\(&lt;|&gt;|[\\`*_[\]|])/g, (_, ch) => `\x00E${escapes.push(ch) - 1}\x00`)
          .replace(/\[((?:[^\[\]]|\[[^\[\]]*\])+)\]\((https:\/\/(?:[^\s()]+|\([^\s()]*\))+)\)/g, (m, label, url) => {
            if (globalThis.AcademyShared.href(url.replace(/&amp;/g, "&")) === "#") return m;
            return `\x00L${links.push(`<a href="${url}" target="_blank" rel="noopener">${emph(label)}</a>`) - 1}\x00`;
          });
        return emph(safe)
          .replace(/\x00L(\d+)\x00/g, (_, i) => links[Number(i)])
          .replace(/\x00E(\d+)\x00/g, (_, i) => escapes[Number(i)])
          .replace(/\x00C(\d+)\x00/g, (_, i) => codes[Number(i)]);
      };
      const out = [];
      let list = null;
      let fence = null;
      const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
      const flushFence = () => { if (!fence) return; out.push(`<pre><code>${globalThis.AcademyShared.esc(fence.join("\n"))}</code></pre>`); fence = null; };
      for (const line of String(src ?? "").split(/\r?\n/)) {
        if (!fence && /^\s*```[^`]*$/.test(line)) { close(); fence = []; continue; }
        if (fence) {
          if (/^\s*```\s*$/.test(line)) flushFence();
          else fence.push(line);
          continue;
        }
        let m;
        if (!line.trim()) { close(); continue; }
        if ((m = line.match(/^(#{1,6})\s+(.*)/))) { close(); const n = Math.min(m[1].length + 1, 4); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
        if (/^---+$/.test(line.trim())) { close(); out.push("<hr>"); continue; }
        if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
        if ((m = line.match(/^\s*\d+\.\s+(.*)/))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
        close();
        out.push(`<p>${inline(line)}</p>`);
      }
      flushFence();
      close();
      return out.join("\n");
    },
    /** A saved value that never throws: blocked site storage or a damaged value gives the fallback. */
    load(key, fallback, parse = false) {
      try {
        const v = globalThis.localStorage.getItem(key);
        if (v == null) return fallback;
        return parse ? JSON.parse(v) : v;
      } catch {
        return fallback;
      }
    },
    /** Saves a value (null removes it) and says whether it worked; blocked or full site storage just means nothing is remembered. */
    store(key, value) {
      try {
        if (value == null) globalThis.localStorage.removeItem(key);
        else globalThis.localStorage.setItem(key, value);
        return true;
      } catch {
        return false; /* storage blocked or full: keep working without it */
      }
    },
    /**
     * Ticks or unticks 1 item in a saved list, starting from the list as saved now (another tab may have changed it),
     * so 2 open tabs never overwrite each other's ticks. `current` is this page's list, used when storage can't be read.
     * Changes that could not be saved (storage is full) are made again each time, until a save works: the saved list lacks them.
     * Returns the new list and whether it was saved.
     */
    toggleSaved(key, item, on, current, normalize = (xs) => xs) {
      const S = globalThis.AcademyShared;
      const stored = S.load(key, null, true);
      const list = new Set(normalize(Array.isArray(stored) ? stored : current));
      const changes = (unsaved.get(key) ?? new Map()).set(item, on);
      for (const [x, ticked] of changes) {
        if (ticked) list.add(x);
        else list.delete(x);
      }
      const items = [...list];
      const saved = S.store(key, JSON.stringify(items));
      if (saved) unsaved.delete(key);
      else unsaved.set(key, changes);
      return { items, saved };
    },
    /**
     * The pages' data loads as state machines: each table lists every allowed move, state → { event: next state }.
     * LOAD is a page's data (the library, the roadmaps, the briefs list); BRIEF is 1 brief's text. Tests:
     * scripts/load-states.test.mjs drives every transition in the browser.
     *
     *   stateDiagram-v2                        stateDiagram-v2
     *     [*] --> idle                           [*] --> idle
     *     idle --> loading: load                 idle --> loading: open
     *     loading --> ready: ok                  loading --> ready: ok
     *     loading --> error: fail                loading --> error: fail
     *     error --> loading: load (Try again)    error --> loading: open (reopen or Try again)
     */
    LOAD: Object.freeze({ idle: { load: "loading" }, loading: { ok: "ready", fail: "error" }, error: { load: "loading" }, ready: {} }),
    BRIEF: Object.freeze({ idle: { open: "loading" }, loading: { ok: "ready", fail: "error" }, error: { open: "loading" }, ready: {} }),
    /** The next state of `machine` (LOAD or BRIEF) after `event`; an event the state doesn't list leaves it as it is. */
    step(machine, state, event) {
      return Object.hasOwn(machine, state) && Object.hasOwn(machine[state], event) ? machine[state][event] : state;
    },
    /**
     * Moves the machine whose state `el` keeps in its `data-<name>` attribute (idle when unset) and returns the new state,
     * so a page, its tests and an agent read 1 value instead of guessing from aria-busy, hidden panels and text.
     */
    move(el, name, machine, event) {
      const next = globalThis.AcademyShared.step(machine, el.dataset[name] || "idle", event);
      el.dataset[name] = next;
      return next;
    },
    /** An error panel with a Try again button in `el`, the same panel the pages show when their data doesn't load. */
    failPanel(el, what, retry) {
      el.innerHTML = `<div class="state-panel" role="alert"><p><strong>${globalThis.AcademyShared.esc(what)}</strong> Check your connection, then try again.</p><button type="button" class="state-btn">Try again</button></div>`;
      el.querySelector(".state-btn").addEventListener("click", retry);
    },
    /** A value from the address, kept only when it is one of the allowed choices. */
    pick(value, allowed, fallback) {
      return allowed.includes(value) ? value : fallback;
    },
    /** The AI video creators role is part of Marketing engineers now: an old "video" link or saved choice opens it. */
    role(value) {
      return value === "video" ? "marketers" : value;
    },
    /**
     * Saved roadmap ticks with the old AI video creators steps moved to their place in Marketing engineers,
     * where each level's video steps follow its 4 marketing steps ("video/beginner/0" → "marketers/beginner/4").
     */
    mergedSteps(keys) {
      return [...new Set(keys.map((k) => {
        const m = /^video\/([a-z]+)\/(\d+)$/.exec(String(k));
        return m ? `marketers/${m[1]}/${Number(m[2]) + 4}` : k;
      }))];
    },
    /** What to write back into a search box, or null to leave the person's typing (and its trailing space) alone. */
    syncText(current, wanted) {
      return String(current ?? "").trim() === wanted ? null : wanted;
    },
    /** Fetch options for data files: never cached stale, and given up after 15 s so a hung request reaches the "Try again" state. */
    fetchOpts() {
      return { cache: "no-cache", signal: globalThis.AbortSignal?.timeout ? AbortSignal.timeout(15000) : undefined };
    },
    /** "smooth", or "auto" for people who asked their system for reduced motion. */
    scrollBehavior() {
      return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    },
    /** The text with its first letter in capitals ("beginner" → "Beginner"). */
    cap(s) {
      const t = String(s ?? "");
      return t.charAt(0).toUpperCase() + t.slice(1);
    },
    /** A grey placeholder card shown where results will appear while the data loads. */
    skeletonCard: '<div class="card"><span></span><span></span><span></span><span></span></div>',
    /** Fetches a JSON data file and fails on an HTTP error, so the page shows its Try again state. */
    async getJson(url, fetcher = globalThis.fetch) {
      const r = await fetcher(url, globalThis.AcademyShared.fetchOpts());
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    /** Fetches a text file and fails on an HTTP error, so a missing file shows the error line, not the error page. */
    async getText(url, fetcher = globalThis.fetch) {
      const r = await fetcher(url, globalThis.AcademyShared.fetchOpts());
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    },
  };
})();
