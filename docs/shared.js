// Helpers shared by the 3 pages, loaded before app.js, roadmaps.js and reports.js. Unit tests: scripts/site.test.mjs.
(() => {
  globalThis.AcademyShared = {
    /** Escapes text for HTML, so data never becomes markup. */
    esc(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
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
    /** Saves a value (null removes it); blocked site storage just means nothing is remembered. */
    store(key, value) {
      try {
        if (value == null) globalThis.localStorage.removeItem(key);
        else globalThis.localStorage.setItem(key, value);
      } catch {
        /* storage blocked: keep working without it */
      }
    },
    /** A value from the address, kept only when it is one of the allowed choices. */
    pick(value, allowed, fallback) {
      return allowed.includes(value) ? value : fallback;
    },
    /** What to write back into a search box, or null to leave the person's typing (and its trailing space) alone. */
    syncText(current, wanted) {
      return current.trim() === wanted ? null : wanted;
    },
    /** Fetches a text file and fails on an HTTP error, so a missing file shows the error line, not the error page. */
    async getText(url, fetcher = globalThis.fetch) {
      const r = await fetcher(url, { cache: "no-cache" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    },
  };
})();
