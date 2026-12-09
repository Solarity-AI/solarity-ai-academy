// Solarity AI Academy — client-side library: search, filters, sort, paging, state in the URL.
(() => {
  const PAGE = 24;
  const AUD = { engineers: "Software engineers", marketers: "Marketers", video: "AI video creators", everyone: "Everyone" };
  const LEVEL_ORDER = { beginner: 0, intermediate: 1, advanced: 2 };
  const $ = (id) => document.getElementById(id);
  const els = { q: $("q"), type: $("type"), level: $("level"), pricing: $("pricing"), sort: $("sort") };
  let all = [];
  let state = readState();
  let shown = PAGE;

  function readState() {
    const p = new URLSearchParams(location.search);
    return {
      aud: p.get("aud") || "all",
      q: p.get("q") || "",
      type: p.get("type") || "",
      level: p.get("level") || "",
      pricing: p.get("pricing") || "",
      sort: p.get("sort") || "new",
    };
  }

  function writeState() {
    const p = new URLSearchParams();
    if (state.aud !== "all") p.set("aud", state.aud);
    for (const k of ["q", "type", "level", "pricing"]) if (state[k]) p.set(k, state[k]);
    if (state.sort !== "new") p.set("sort", state.sort);
    const qs = p.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function matches(r) {
    if (state.aud !== "all" && !r.audience.includes(state.aud) && !r.audience.includes("everyone")) return false;
    if (state.type && r.type !== state.type) return false;
    if (state.level && r.level !== state.level) return false;
    if (state.pricing && r.pricing !== state.pricing) return false;
    if (state.q) {
      const hay = [r.title, r.publisher, r.summary, r.why, r.tags.join(" ")].join(" ").toLowerCase();
      return state.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
    }
    return true;
  }

  function sorted(list) {
    const out = [...list];
    if (state.sort === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    else if (state.sort === "level") out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.title.localeCompare(b.title));
    else out.sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title));
    return out;
  }

  function card(r) {
    const aud = r.audience.map((a) => `<span class="chip ${a}">${esc(AUD[a] || a)}</span>`).join("");
    return `<li><details class="card">
      <summary>
        <h2>${esc(r.title)}</h2>
        <p class="pub">${esc(r.publisher)} · ${esc(cap(r.type))}</p>
        <p class="one">${esc(r.why)}</p>
        <div class="chips">${aud}<span class="chip">${esc(cap(r.level))}</span><span class="chip ${r.pricing === "free" ? "free" : ""}">${esc(cap(r.pricing))}</span></div>
        <p class="toggle"><span class="closed">Show details ▾</span><span class="opened">Hide details ▴</span></p>
      </summary>
      <div class="detail">
        <table>
          <tr><th scope="row">What it is</th><td>${esc(r.summary)}</td></tr>
          <tr><th scope="row">For</th><td>${r.audience.map((a) => esc(AUD[a] || a)).join(", ")}</td></tr>
          <tr><th scope="row">Level · price</th><td>${esc(cap(r.level))} · ${esc(cap(r.pricing))}</td></tr>
          <tr><th scope="row">Tags</th><td>${r.tags.map(esc).join(", ")}</td></tr>
          <tr><th scope="row">Added</th><td>${esc(r.added)}</td></tr>
        </table>
        <a class="open-btn" href="${esc(r.url)}" target="_blank" rel="noopener">Open resource ↗</a>
      </div>
    </details></li>`;
  }

  function render() {
    const hits = sorted(all.filter(matches));
    $("list").innerHTML = hits.slice(0, shown).map(card).join("");
    $("count").textContent = `${Math.min(shown, hits.length)} of ${hits.length} shown · ${all.length} in the library`;
    $("empty").hidden = hits.length > 0;
    $("more").hidden = hits.length <= shown;
    const active = state.aud !== "all" || state.q || state.type || state.level || state.pricing || state.sort !== "new";
    $("reset").hidden = !active;
    for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-pressed", String(b.dataset.aud === state.aud));
    for (const k of Object.keys(els)) if (els[k].value !== state[k]) els[k].value = state[k];
  }

  function update(patch) {
    state = { ...state, ...patch };
    shown = PAGE;
    writeState();
    render();
  }

  function reset() { update({ aud: "all", q: "", type: "", level: "", pricing: "", sort: "new" }); }

  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-aud]");
    if (b) update({ aud: b.dataset.aud });
  });
  let t;
  els.q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => update({ q: els.q.value.trim() }), 150); });
  for (const k of ["type", "level", "pricing", "sort"]) els[k].addEventListener("change", () => update({ [k]: els[k].value }));
  $("reset").addEventListener("click", reset);
  $("reset2").addEventListener("click", reset);
  $("more").addEventListener("click", () => { shown += PAGE; render(); });

  fetch("data/resources.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => {
      all = d.resources;
      $("meta").textContent = `${all.length} curated resources · updated ${d.updated} · new ones added daily`;
      render();
    })
    .catch((e) => {
      $("meta").textContent = `Could not load the library (${e.message}). Reload the page to try again.`;
    });
})();
