// Helpers shared by the 3 pages, loaded before app.js, roadmaps.js and reports.js. Unit tests: scripts/site.test.mjs.
(() => {
  globalThis.AcademyShared = {
    /** Escapes text for HTML, so data never becomes markup. */
    esc(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    },
    /** A link target for library data: the address when it is https, else "#", so a bad entry can never run script. Escape it for HTML too. */
    href(u) {
      try {
        return typeof u === "string" && /^https:\/\/\S+$/.test(u) && new URL(u).protocol === "https:" ? u : "#";
      } catch {
        return "#";
      }
    },
    /** The same address however it is written: no www., no trailing slash, no #part, lower-case host. */
    sameUrl(u) {
      try {
        const x = new URL(u);
        return `${x.hostname.replace(/^www\./, "").toLowerCase()}${x.pathname.replace(/\/+$/, "")}${x.search}`;
      } catch {
        return String(u);
      }
    },
    /** Adds an "In the library" link after every brief link whose address is a library resource. */
    linkLibrary(root, resources) {
      const byUrl = new Map(resources.map((r) => [globalThis.AcademyShared.sameUrl(r.url), r]));
      let n = 0;
      for (const a of root.querySelectorAll('a[href^="https://"]')) {
        const r = byUrl.get(globalThis.AcademyShared.sameUrl(a.getAttribute("href")));
        if (!r) continue;
        const li = a.closest?.("li");
        if (li?.querySelector(".in-lib")) continue;
        const lib = root.ownerDocument.createElement("a");
        lib.className = "in-lib";
        lib.href = `./?q=${encodeURIComponent(r.title)}&open=${encodeURIComponent(r.id)}`;
        lib.textContent = "In the library";
        lib.setAttribute("aria-label", `${r.title} in the library`);
        if (li) li.append(" ", lib);
        else a.after(" ", lib);
        n++;
      }
      return n;
    },
    /** Minimal, safe Markdown for the briefs: escape first, then headings, lists, bold, code, links (https only), rules, paragraphs. */
    md(src) {
      const inline = (s) => globalThis.AcademyShared.esc(s)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      const out = [];
      let list = null;
      const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
      for (const line of src.split(/\r?\n/)) {
        let m;
        if (!line.trim()) { close(); continue; }
        if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const n = Math.min(m[1].length + 1, 4); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
        if (/^---+$/.test(line.trim())) { close(); out.push("<hr>"); continue; }
        if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
        if ((m = line.match(/^\s*\d+\.\s+(.*)/))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
        close();
        out.push(`<p>${inline(line)}</p>`);
      }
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
     * Returns the new list and whether it was saved.
     */
    toggleSaved(key, item, on, current) {
      const S = globalThis.AcademyShared;
      const stored = S.load(key, null, true);
      const list = new Set(Array.isArray(stored) ? stored : current);
      if (on) list.add(item);
      else list.delete(item);
      const items = [...list];
      return { items, saved: S.store(key, JSON.stringify(items)) };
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
    /** What to write back into a search box, or null to leave the person's typing (and its trailing space) alone. */
    syncText(current, wanted) {
      return current.trim() === wanted ? null : wanted;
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
      return s.charAt(0).toUpperCase() + s.slice(1);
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
