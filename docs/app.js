// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Solarity AI Academy — client-side library: search, filters, sort, paging, state in the URL.
(() => {
  const PAGE = 24;
  const ROLE_KEY = "academy.role";
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  // "New" means added in the last 7 days and after launch day, so the launch batch isn't all marked New.
  let launchDay = "";
  const isNew = (r) => r.added >= weekAgo && r.added > launchDay;
  const AUD = { engineers: "Software engineers", marketers: "Marketing engineers", security: "Security engineers", everyone: "Everyone" };
  const LEVEL_ORDER = { beginner: 0, intermediate: 1, advanced: 2 };
  const $ = (id) => document.getElementById(id);
  const S = globalThis.AcademyShared;
  // Resources this browser opened before, so a returning visitor sees at a glance what they have already read.
  const OPENED_KEY = "academy.opened";
  const savedOpened = S.load(OPENED_KEY, [], true);
  let opened = new Set(Array.isArray(savedOpened) ? savedOpened : []);
  const els = { q: $("q"), type: $("type"), level: $("level"), pricing: $("pricing"), sort: $("sort") };
  const choices = (el) => [...el.options].map((o) => o.value);
  let all = [];
  let lastHits = [];
  let state = readState();
  let shown = PAGE;

  function readState() {
    const p = new URLSearchParams(location.search);
    // A returning visitor with no filters in the address lands on the role they picked last time.
    const remembered = location.search ? null : S.load(ROLE_KEY, null);
    // Unknown values (an old or mistyped link) fall back to the defaults, so every control shows a real choice.
    const roles = [...document.querySelectorAll("#tabs button[data-aud]")].map((b) => b.dataset.aud);
    return {
      fresh: p.get("new") === "1",
      aud: S.pick(S.role(p.get("aud") || remembered), roles, "all"),
      q: (p.get("q") || "").trim(),
      type: S.pick(p.get("type") || "", choices(els.type), ""),
      level: S.pick(p.get("level") || "", choices(els.level), ""),
      pricing: S.pick(p.get("pricing") || "", choices(els.pricing), ""),
      sort: S.pick(p.get("sort") || "new", choices(els.sort), "new"),
    };
  }

  function writeState() {
    const p = new URLSearchParams();
    if (state.aud !== "all") p.set("aud", state.aud);
    if (state.fresh) p.set("new", "1");
    for (const k of ["q", "type", "level", "pricing"]) if (state[k]) p.set(k, state[k]);
    if (state.sort !== "new") p.set("sort", state.sort);
    const qs = p.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }

  const esc = (s) => S.esc(s);
  const cap = (s) => S.cap(s);

  // Each word of the search box appears in a resource's text or names its type, level, price or role ("free beginner course").
  const hitsQuery = (r) => S.searchHit(r, state.q);
  function matchesFilters(r) {
    if (state.fresh && !isNew(r)) return false;
    if (state.aud !== "all" && !r.audience.includes(state.aud) && !r.audience.includes("everyone")) return false;
    if (state.type && r.type !== state.type) return false;
    if (state.level && r.level !== state.level) return false;
    if (state.pricing && r.pricing !== state.pricing) return false;
    return true;
  }
  // queryOnly: test the search words alone, ignoring every filter (for the empty state's "show all" offer).
  function matches(r, queryOnly) {
    if (queryOnly) return !state.q || hitsQuery(r);
    return matchesFilters(r) && (!state.q || hitsQuery(r));
  }

  function sorted(list) {
    const out = [...list];
    if (state.sort === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    else if (state.sort === "level") out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.title.localeCompare(b.title));
    // Newest first; resources added the same day show the highest-scored first, so the order means something.
    else out.sort((a, b) => b.added.localeCompare(a.added) || (b.score ?? 0) - (a.score ?? 0) || a.title.localeCompare(b.title));
    // In a search, resources whose own text has the words come before those found only by type, level, price or role
    // ("marketing" lists the 7 that mention it before the other marketer resources). An explicit sort keeps its order.
    if (state.q && state.sort === "new") {
      const rank = new Map(out.map((r) => [r, S.textHits(r, state.q)]));
      out.sort((a, b) => rank.get(b) - rank.get(a));
    }
    return out;
  }

  function card(r) {
    const aud = r.audience.map((a) => `<span class="chip ${esc(a)}">${esc(AUD[a] || a)}</span>`).join("");
    return `<li><details class="card" data-id="${esc(r.id)}">
      <summary>
        <h2>${esc(r.title)}</h2>
        <p class="pub"><strong>${esc(r.publisher)}</strong><span>${esc(cap(r.type))}</span><span>${esc(cap(r.level))}</span><span class="${r.pricing === "free" ? "free" : ""}">${esc(cap(r.pricing))}</span></p>
        <p class="one">${esc(r.why)}</p>
        <div class="chips">${isNew(r) ? '<span class="chip new">New</span>' : ""}${aud}${opened.has(r.id) ? '<span class="chip seen">Opened</span>' : ""}</div>
        <p class="toggle"><a class="quick-open" href="${esc(S.href(r.url))}" target="_blank" rel="noopener" aria-label="Open ${esc(r.title)} in a new tab">Open<span class="ext" aria-hidden="true"></span></a><span class="closed">Details ▾</span><span class="opened">Hide details ▴</span></p>
      </summary>
      <div class="detail">
        <table>
          <tr><th scope="row">What it is</th><td>${esc(r.summary)}</td></tr>
          <tr><th scope="row">For</th><td>${r.audience.map((a) => esc(AUD[a] || a)).join(", ")}</td></tr>
          <tr><th scope="row">Level · price</th><td>${esc(cap(r.level))} · ${esc(cap(r.pricing))}</td></tr>
          <tr><th scope="row">Tags</th><td>${r.tags.map(esc).join(", ")}</td></tr>
          <tr><th scope="row">Added</th><td>${esc(r.added)}</td></tr>
        </table>
        <p class="detail-actions"><a class="open-btn" href="${esc(S.href(r.url))}" target="_blank" rel="noopener">Open resource<span class="ext" aria-hidden="true"></span></a><a class="permalink" href="${esc(S.cardLink(r.id))}">Link to this resource</a></p>
      </div>
    </details></li>`;
  }

  // Any filter narrowing the list (the search box and the sort aside), and the patch that clears them all.
  const filtered = () => state.aud !== "all" || state.fresh || state.type || state.level || state.pricing;
  const NO_FILTERS = { aud: "all", fresh: false, type: "", level: "", pricing: "" };

  // "24 of 60 shown" while paging, "12 shown" when all fit, "No matches" for none; the library total only when it differs.
  function updateCount(total) {
    const showing = !total ? "No matches" : total > shown ? `${shown} of ${total} shown` : `${total} shown`;
    $("count").textContent = total === all.length ? showing : `${showing} · ${all.length} in the library`;
    $("more").hidden = total <= shown;
  }

  function render() {
    const hits = sorted(all.filter((r) => matches(r)));
    lastHits = hits;
    $("list").innerHTML = hits.slice(0, shown).map(card).join("");
    pack();
    resized?.disconnect();
    for (const li of $("list").children) resized?.observe(li);
    updateCount(hits.length);
    $("empty").hidden = hits.length > 0;
    if (!hits.length) renderEmpty();
    const active = filtered() || state.q || state.sort !== "new";
    // The number on the button is what its click shows: new resources that also fit the role, the other filters and the search.
    const fresh = all.filter((r) => isNew(r) && matches(r)).length;
    $("fresh").hidden = !fresh && !state.fresh;
    $("fresh").textContent = `New this week (${fresh})`;
    $("fresh").setAttribute("aria-pressed", String(state.fresh));
    // While the empty state shows, its own buttons clear the search and filters, so the bar link would repeat them.
    $("reset").hidden = !active || !hits.length;
    // Named by what it clears (it clears the search, filters and sort), never "filters" when only a search is set.
    const narrowed = filtered() || state.sort !== "new";
    $("reset").textContent = state.q && narrowed ? "Clear search and filters" : state.q ? "Clear the search" : "Clear filters";
    renderControls();
  }

  // The tabs, the filter controls and the guide line show `state` and need no data, so they follow every pick, also
  // while the library loads or after it failed (when render() has no library to draw).
  function renderControls() {
    renderGuide();
    const n = ["type", "level", "pricing"].filter((k) => state[k]).length + (state.sort !== "new" ? 1 : 0);
    $("filters-toggle").textContent = n ? `Filters (${n})` : "Filters";
    for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-pressed", String(b.dataset.aud === state.aud));
    for (const k of Object.keys(els)) {
      // The search box keeps what the person is typing (a pause after a space must not eat the space).
      const v = k === "q" ? S.syncText(els.q.value, state.q) : els[k].value !== state[k] ? state[k] : null;
      if (v !== null) els[k].value = v;
    }
  }

  // A smart empty state: say what matched nothing, and offer the next best way on.
  const SUGGEST = "https://github.com/Solarity-AI/solarity-ai-academy/issues/new?template=suggest-resource.yml";
  function renderEmpty() {
    if (!all.length) {
      $("empty").innerHTML = `<p class="empty-what"><strong>No resources in the library yet.</strong></p><p class="empty-more">Know one that belongs here? <a href="${SUGGEST}">Suggest it</a>.</p>`;
      return;
    }
    const isFiltered = filtered();
    const qHits = state.q ? all.filter((r) => matches(r, true)).length : 0;
    const parts = [];
    if (state.q && !isFiltered) parts.push(`<p class="empty-what"><strong>Nothing in the library matches “${esc(state.q)}”.</strong></p>`);
    else if (state.q) parts.push(`<p class="empty-what"><strong>No resources match “${esc(state.q)}” with these filters.</strong></p>`);
    else parts.push(`<p class="empty-what"><strong>No resources match these filters.</strong></p>`);
    const acts = [];
    // A likely typo ("promt") gets a 1-tap corrected search when the corrected words find something.
    const fix = state.q && !qHits ? S.didYouMean(state.q, all) : null;
    // The suggestion gets its own large line: it is the way on, so it reads before the buttons, not as a footnote.
    if (fix) {
      const fixInFilter = isFiltered ? all.filter((r) => matchesFilters(r) && S.searchHit(r, fix.q)).length : fix.hits;
      parts.push(`<p class="empty-fix">Did you mean “${esc(fix.q)}”?</p>`);
      if (fixInFilter) acts.push(`<button type="button" class="state-btn" data-empty="fix-q" data-q="${esc(fix.q)}">Search “${esc(fix.q)}” (${fixInFilter})</button>`);
      else acts.push(`<button type="button" class="state-btn" data-empty="fix-q-all" data-q="${esc(fix.q)}">Search “${esc(fix.q)}” in all resources (${fix.hits})</button>`);
    }
    if (state.q && isFiltered && qHits) acts.push(`<button type="button" class="state-btn" data-empty="keep-q">Show all ${qHits} matching “${esc(state.q)}”</button>`);
    if (isFiltered) acts.push(`<button type="button" class="state-btn ghost" data-empty="reset">Clear all filters</button>`);
    if (state.q) acts.push(`<button type="button" class="state-btn ghost" data-empty="clear-q">Clear the search</button>`);
    const tail = state.q && !qHits
      ? `<p class="empty-more">Not here yet? <a href="${SUGGEST}">Suggest it</a>, <span class="keep">or follow a roadmap:</span></p><p class="empty-roads">${roads().join("")}</p>`
      : "";
    $("empty").innerHTML = `${parts.join("")}${acts.length ? `<p class="empty-actions">${acts.join("")}</p>` : ""}${tail}`;
  }

  // The role tabs follow the data: a role with no resource in the library yet has no tab, so a new role goes live with
  // its content. A role in the address or remembered from last time that has none falls back to All.
  const roleTabs = () => [...document.querySelectorAll("#tabs button[data-aud]")].filter((b) => b.dataset.aud !== "all");
  function showRoleTabs() {
    if (!all.length) return;
    for (const b of roleTabs()) b.hidden = !all.some((r) => r.audience.includes(b.dataset.aud));
    if (roleTabs().some((b) => b.hidden && b.dataset.aud === state.aud)) state.aud = "all";
  }

  const ROLES = { engineers: "software engineer", marketers: "marketing engineer", security: "security engineer" };
  const road = (id, text) => `<a href="roadmaps.html?role=${id}">${text}</a>`;
  // 1 roadmap link per role on show, in tab order.
  const roads = () => roleTabs().filter((b) => !b.hidden).map((b) => road(esc(b.dataset.aud), esc(b.textContent)));
  function renderGuide() {
    const g = $("guide");
    g.innerHTML = state.aud in ROLES
      ? `<span class="ico-compass" aria-hidden="true"></span>New to AI as a ${ROLES[state.aud]}? ${road(state.aud, "Follow the step-by-step roadmap →")}${state.level === "beginner" && state.pricing === "free" ? "" : ' <button type="button" class="link preset" data-preset="start">Show free beginner picks</button>'}`
      : `<span class="ico-compass" aria-hidden="true"></span>Not sure where to start? <span class="extra">Pick a roadmap: ${roads().join(" · ")}</span><a class="phone-only" href="roadmaps.html">Pick a roadmap →</a>`;
    const nav = document.querySelector('.site-nav a[href^="roadmaps.html"]');
    if (nav) nav.href = state.aud in ROLES ? `roadmaps.html?role=${state.aud}` : "roadmaps.html";
  }

  // A resource's own link (?open=<id>: a card's "Link to this resource", a brief, a roadmap step) opens its card
  // and brings it into view, also when the card is past the first page of results.
  const OPEN_ID = new URLSearchParams(location.search).get("open"); // read before writeState() rewrites the address
  let landing = null; // the card a shared link opened: its own scroll, not the toggle listener's (#235)
  let touched = false; // a pick made while the library loads supersedes a shared ?open= link
  function openFromAddress() {
    const id = OPEN_ID;
    if (!id || touched || !all.some((r) => r.id === id)) return;
    let at = sorted(all.filter((r) => matches(r))).findIndex((r) => r.id === id);
    if (at < 0) {
      // The address's filters, role or search hide this resource (a mismatched role, expired New filter or edited title):
      // clear them so the shared link still opens the resource it names, while keeping any explicit sort in sync.
      state = { ...state, ...NO_FILTERS, q: "" };
      shown = PAGE;
      render();
      const kept = new URLSearchParams({ open: id });
      if (state.sort !== "new") kept.set("sort", state.sort);
      history.replaceState(null, "", `?${kept}`);
      at = sorted(all.filter((r) => matches(r))).findIndex((r) => r.id === id);
    }
    if (at >= shown) { shown = Math.ceil((at + 1) / PAGE) * PAGE; render(); }
    const d = [...document.querySelectorAll("#list details.card")].find((x) => x.dataset.id === id);
    if (!d) return;
    landing = d;
    d.open = true;
    // The whole card is ringed (summary and details), not only its focused summary, until focus moves on.
    d.classList.add("linked");
    d.addEventListener("focusout", (e) => { if (!d.contains(e.relatedTarget)) d.classList.remove("linked"); });
    // A visitor from a shared link sees what this page is and a way to the whole library, above the card (#235).
    const li = d.parentElement;
    li.classList.add("shared");
    d.insertAdjacentHTML("beforebegin", '<p class="shared-context" id="shared-context">Shared resource<a href="./" id="back-all">Back to all resources</a></p>');
    pack();
    // The line and the card's title land at the top of the screen (scroll-margin in styles.css). A "nearest" or "center"
    // scroll put a tall card's title off the top on phones and the card low on the screen on laptops (#235).
    requestAnimationFrame(() => li.scrollIntoView({ block: "start", behavior: S.scrollBehavior() }));
    d.querySelector("summary")?.focus({ preventScroll: true });
  }

  // "Back to all resources": the whole library from the top, with ?open= and every filter gone. The saved role stays
  // (update() would clear it), and focus goes to the All tab, since the link itself is redrawn away.
  function showAll() {
    clearTimeout(t);
    t = null;
    state = { ...state, ...NO_FILTERS, q: "", sort: "new" };
    shown = PAGE;
    writeState();
    render();
    scrollTo({ top: 0, behavior: S.scrollBehavior() });
    document.querySelector('#tabs button[data-aud="all"]')?.focus({ preventScroll: true });
  }

  // Monitors (4 columns): an open card spans 2 columns and is taller than its row neighbours, so equal rows left a hole
  // beside it (#235). While a card is open, the cards after it go, in list order, to the top of the shortest column,
  // on 1 px rows, so the cards under its short neighbours move up into the hole. Every card keeps its own height; with
  // no card open the grid is plain rows again.
  const MONITOR = globalThis.matchMedia?.("(min-width: 1900px)");
  const GAP = 16; // --space-2, the grid's gap
  let packedAs = "";
  function pack() {
    const list = $("list");
    const items = [...list.children];
    const open = MONITOR?.matches && items.some((li) => li.querySelector(":scope > .card[open]"));
    if (!open) {
      if (packedAs) { for (const li of items) li.style.gridArea = ""; list.classList.remove("packed"); packedAs = ""; }
      return;
    }
    const cols = getComputedStyle(list).gridTemplateColumns.split(" ").length;
    // Everything is worked out in screen px (getBoundingClientRect), then turned into 1 px rows. A 2560 px screen is
    // zoomed 1.2×, and there a 1 px row is drawn about 1.19 screen px tall, so the row size is measured, not assumed.
    const L = list.getBoundingClientRect();
    const scale = L.width / list.offsetWidth || 1;
    const sizes = items.map((li) => [Math.min(cols, li.querySelector(":scope > .card[open]") ? 2 : 1), li.getBoundingClientRect().height]);
    const key = `${cols}:${sizes.join(";")}`;
    if (key === packedAs) return;
    packedAs = key;
    list.classList.add("packed");
    items[0].style.gridArea = "1001 / 1 / span 1 / span 1";
    const unit = (items[0].getBoundingClientRect().top - list.getBoundingClientRect().top) / 1000 || scale;
    const gap = GAP * scale;
    // Up to the first open card, the cards keep the plain rows of a closed library, so opening a card never moves the
    // cards above it and the open card starts on a row line (no hole above it). It starts a new row when fewer than 2
    // columns are left in its row, as the grid does. After it, each card goes to the shortest column.
    const first = sizes.findIndex(([span]) => span > 1);
    const tops = new Array(cols).fill(0);
    // Free vertical pockets left above a 2-column open card that bridges uneven columns; a later 1-column card that fits fills them.
    const pockets = [];
    let c = 0;
    let rowTop = 0;
    const place = (li, top, col, span, h, updateTops = true) => {
      li.style.gridArea = `${Math.round(top / unit) + 1} / ${col + 1} / span ${Math.ceil(h / unit)} / span ${span}`;
      if (updateTops) for (let k = col; k < col + span; k++) tops[k] = top + h + gap;
    };
    items.forEach((li, i) => {
      const [span, h] = sizes[i];
      if (first < 0 || i < first) {
        if (c + span > cols) { rowTop = Math.max(...tops); c = 0; }
        place(li, rowTop, c, span, h);
        c += span;
      } else if (i === first) {
        // Columns still free in this row stay open at its row line, for the next cards to fill.
        for (let k = c; k < cols; k++) tops[k] = Math.max(tops[k], rowTop);
        const wrap = c + span > cols;
        const line = wrap ? Math.max(...tops.slice(0, c)) : rowTop;
        const col = wrap ? 0 : c;
        // The open card's row line: the other columns of its row start no higher than it.
        for (let k = 0; k < cols; k++) if (!wrap || k < c) tops[k] = Math.max(tops[k], line);
        place(li, line, col, span, h);
      } else {
        let col = 0;
        let top = Infinity;
        for (let k = 0; k + span <= cols; k++) {
          const t = Math.max(...tops.slice(k, k + span));
          if (t < top) { top = t; col = k; }
        }
        if (span === 1) {
          let best = null;
          for (const p of pockets) {
            if (p.bottom - p.top >= h - 1 && p.top < top && (!best || p.top < best.top)) best = p;
          }
          if (best) {
            place(li, best.top, best.col, 1, h, false);
            best.top += h + gap;
            return;
          }
        } else {
          for (let k = col; k < col + span; k++) {
            if (top - tops[k] > gap) pockets.push({ col: k, top: tops[k], bottom: top - gap });
          }
        }
        place(li, top, col, span, h);
      }
    });
  }
  // A card's height changes after it is placed (a late font, its Opened chip): place the cards again.
  const resized = globalThis.ResizeObserver && new ResizeObserver(() => requestAnimationFrame(pack));
  MONITOR?.addEventListener?.("change", pack);

  let t = null;
  function update(patch) {
    touched = true;
    if (t) {
      clearTimeout(t);
      t = null;
      // Flush pending search input before another control redraws, so typing then clicking a tab never erases the query.
      if (!("q" in patch)) patch = { ...patch, q: els.q.value.trim() };
    }
    if (patch.aud) S.store(ROLE_KEY, patch.aud === "all" ? null : patch.aud);
    state = { ...state, ...patch };
    shown = PAGE;
    writeState();
    // The list is drawn only from a loaded library (S.LOAD's ready state): a pick made while it loads, or after it failed,
    // is kept in the address and the controls, and shows when the library arrives, never as a "No matches" empty state.
    if (ready()) render();
    else renderControls();
  }

  function reset() { update({ ...NO_FILTERS, q: "", sort: "new" }); }

  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-aud]");
    if (b) update({ aud: b.dataset.aud });
  });
  els.q.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => { t = null; update({ q: els.q.value.trim() }); }, 150);
  });
  // Enter searches at once; on a touch screen it also closes the keyboard, so the results it covered come into view.
  els.q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    clearTimeout(t);
    t = null;
    update({ q: els.q.value.trim() });
    if (globalThis.matchMedia?.("(pointer: coarse)").matches) els.q.blur();
  });
  for (const k of ["type", "level", "pricing", "sort"]) els[k].addEventListener("change", () => update({ [k]: els[k].value }));
  const focusFirstResult = () => ($("list").querySelector("details.card > summary") || els.q).focus({ preventScroll: true });
  $("reset").addEventListener("click", () => { reset(); els.q.focus({ preventScroll: true }); });
  $("guide").addEventListener("click", (e) => {
    if (!e.target.closest("button[data-preset]")) return;
    update({ level: "beginner", pricing: "free" });
    focusFirstResult();
  });
  $("empty").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-empty]");
    if (!b) return;
    const a = b.dataset.empty;
    // "Show all matching" keeps the search and drops the filters, the same as Clear all filters.
    if (a === "reset" || a === "keep-q") update(NO_FILTERS);
    else if (a === "clear-q") update({ q: "" });
    else if (a === "fix-q") update({ q: b.dataset.q });
    else if (a === "fix-q-all") update({ ...NO_FILTERS, q: b.dataset.q });
    focusFirstResult();
  });
  // Append the next page without replacing existing cards, so open cards, Shared resource banner and monitor packing survive.
  $("more").addEventListener("click", () => {
    const prev = shown;
    shown += PAGE;
    const next = lastHits.slice(prev, shown);
    if (!next.length) { updateCount(lastHits.length); return; }
    const list = $("list");
    const first = list.children.length;
    list.insertAdjacentHTML("beforeend", next.map(card).join(""));
    for (let i = first; i < list.children.length; i++) resized?.observe(list.children[i]);
    pack();
    updateCount(lastHits.length);
    list.children[first]?.querySelector("summary")?.focus({ preventScroll: true });
  });
  // Opening a resource (Open or Open resource) marks its card Opened, here and on the next visit.
  $("list").addEventListener("click", (e) => {
    if (e.target.closest("#back-all") && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); showAll(); return; }
    const a = e.target.closest("a.quick-open, a.open-btn");
    const id = a?.closest("details.card")?.dataset.id;
    if (!id || opened.has(id)) return;
    opened = new Set(S.toggleSaved(OPENED_KEY, id, true, [...opened]).items);
    const chips = a.closest("details.card").querySelector(".chips");
    if (chips && !chips.querySelector(".seen")) chips.insertAdjacentHTML("beforeend", '<span class="chip seen">Opened</span>');
  });
  $("fresh").addEventListener("click", () => {
    update({ fresh: !state.fresh });
    if ($("fresh").hidden) els.q.focus({ preventScroll: true });
  });
  // An open card takes a full row (2 columns on monitors); keep it in view after the grid reflows. The card a shared link
  // opened is already scrolled to the top by openFromAddress(); a "nearest" scroll here would pull it back down (#235).
  $("list").addEventListener("toggle", (e) => {
    if (!e.target.matches?.(".card")) return;
    pack();
    if (e.target === landing) { landing = null; return; }
    if (e.target.open) requestAnimationFrame(() => e.target.scrollIntoView({ block: "nearest", behavior: S.scrollBehavior() }));
  }, true);
  $("filters-toggle").addEventListener("click", () => {
    const open = $("filter-set").classList.toggle("open");
    $("filters-toggle").setAttribute("aria-expanded", String(open));
  });

  const skeleton = `<li class="skel" aria-hidden="true">${S.skeletonCard}</li>`.repeat(6);
  // The library's load state (S.LOAD: idle → loading → ready | error, Try again → loading) lives in #list's data-load.
  const ready = () => $("list").dataset.load === "ready";
  function load() {
    S.move($("list"), "load", S.LOAD, "load");
    $("meta").textContent = "Loading library…";
    $("count").textContent = "Loading resources…";
    $("load-error").hidden = true;
    $("list").innerHTML = skeleton;
    $("list").setAttribute("aria-busy", "true"); // busy from the page's own markup until the library shows (styles.css keeps the footer still)
    // The tabs, filter controls and guide line need no data: sync them now so URL state shows while loading or on error.
    renderControls();
    S.getJson("data/resources.json")
      .then((d) => {
        all = d.resources;
        launchDay = all.reduce((m, r) => (r.added < m ? r.added : m), "9999");
        showRoleTabs();
        $("meta").innerHTML = `${all.length} curated resources · updated ${esc(d.updated)}<span class="extra"> · new ones added weekly</span>`;
        render();
        openFromAddress();
        S.move($("list"), "load", S.LOAD, "ok"); // after drawing it: a drawing error still ends in the error state
      })
      .catch(() => {
        S.move($("list"), "load", S.LOAD, "fail");
        $("meta").textContent = "The library didn't load.";
        $("count").textContent = "";
        $("list").innerHTML = "";
        $("load-error").hidden = false;
      })
      .finally(() => $("list").removeAttribute("aria-busy"));
  }
  $("retry").addEventListener("click", load);
  load();
})();
