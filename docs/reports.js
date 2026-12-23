// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Weekly briefs page: list from data/reports.json, each brief a collapsible card rendered from Markdown on open.
(() => {
  const $ = (id) => document.getElementById(id);
  const S = globalThis.AcademyShared;
  const esc = (s) => S.esc(s);

  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  // The library, loaded once and only when a brief opens, to link the brief's picks to their library cards.
  let libraryLoad;
  const library = () => (libraryLoad ??= S.getJson("data/resources.json")
    .then((d) => d.resources)
    .catch((e) => { libraryLoad = null; throw e; })); // a failed load is tried again when the next brief opens

  // "In this brief": a brief with 3 or more headings gets a contents list, each heading an id to jump to.
  function addContents(d, prose) {
    const heads = [...prose.querySelectorAll("h2, h3, h4")];
    if (heads.length <= 2) return;
    // Indent only headings nested deeper than the brief's top section level (Markdown ## renders as h3).
    const top = Math.min(...heads.map((h) => Number(h.tagName[1])));
    heads.forEach((h, k) => { h.id = `${d.dataset.file.replace(/\W+/g, "-")}-${k}`; });
    const nav = document.createElement("nav");
    nav.className = "toc";
    nav.setAttribute("aria-label", "In this brief");
    nav.innerHTML = `<p>In this brief</p><ol>${heads.map((h) => `<li class="${Number(h.tagName[1]) > top ? "sub" : "top"}"><a href="#${esc(h.id)}">${esc(h.textContent)}</a></li>`).join("")}</ol>`;
    const body = document.createElement("div");
    body.className = "brief-body";
    prose.before(body);
    body.append(nav, prose);
  }

  // The list grows by 1 brief a week: show the newest 10, then 10 older ones per tap, with a count.
  const PAGE = 10;
  const WANTED = new URLSearchParams(location.search).get("date");
  const briefCard = (r, open) => `
          <details class="card level" id="brief-${esc(r.date)}" data-file="${esc(r.file)}" data-date="${esc(r.date)}" ${open ? "open" : ""}>
            <summary>
              <h2>${esc(fmt(r.date))}</h2>
              <div class="chips"><span class="chip">${esc(r.added)} added to the library</span>${r.deep ? '<span class="chip free">Deep research</span>' : ""}</div>
              <p class="toggle"><span class="closed">Read brief ▾</span><span class="opened">Hide brief ▴</span></p>
            </summary>
            <div class="detail prose">Loading…</div>
          </details>`;
  const countText = (n, shown) => n
    ? `${n} brief${n > 1 ? "s" : ""} · newest first${shown < n ? ` · ${shown} shown` : ""}`
    : "The first brief arrives after the next weekly run, early on Monday morning Dallas time.";

  // The list's load state (S.LOAD: idle → loading → ready | error, Try again → loading) lives in #list's data-load, and
  // each brief's text load (S.BRIEF: idle → loading → ready | error, reopen or Try again → loading) in its data-brief.
  function load() {
    S.move($("list"), "load", S.LOAD, "load");
    $("count").textContent = "Loading briefs…";
    $("list").innerHTML = `<div class="skel" aria-hidden="true">${S.skeletonCard}</div>`;
    $("list").setAttribute("aria-busy", "true"); // busy from the page's own markup until the list shows (styles.css keeps the footer still)
    fetch("data/reports.json", S.fetchOpts())
      .then((r) => { if (r.status === 404) return { reports: [] }; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(({ reports = [] }) => {
        reports = [...reports].sort((a, b) => String(b.date).localeCompare(String(a.date)));
        // A brief's own link (?date=YYYY-MM-DD, from "Link to this brief" or the briefs feed) opens that brief, older ones
        // too; with no date, or a date with no brief, the newest opens.
        const page = S.briefPage(reports, WANTED, PAGE);
        const at = page.at;
        let shown = page.shown;
        $("count").textContent = countText(reports.length, shown);
        $("list").innerHTML = reports.slice(0, shown).map((r, i) => briefCard(r, i === at)).join("");
        if (at > 0) {
          const d = $("list").querySelectorAll("details")[at];
          requestAnimationFrame(() => d.scrollIntoView({ block: "start", behavior: S.scrollBehavior() }));
          d.querySelector("summary")?.focus({ preventScroll: true });
        }
        const more = $("more");
        const showMore = () => {
          const left = reports.length - shown;
          more.hidden = left <= 0;
          more.textContent = `Show ${Math.min(PAGE, left)} older brief${Math.min(PAGE, left) > 1 ? "s" : ""}`;
        };
        showMore();
        more.onclick = () => {
          // Added below the briefs already open, so a brief being read never reloads or jumps.
          const first = shown;
          $("list").insertAdjacentHTML("beforeend", reports.slice(shown, shown + PAGE).map((r) => briefCard(r, false)).join(""));
          shown = Math.min(shown + PAGE, reports.length);
          $("count").textContent = countText(reports.length, shown);
          showMore();
          $("list").querySelectorAll("details")[first]?.querySelector("summary")?.focus({ preventScroll: true });
        };
        const openBrief = (d) => {
          // Only an idle brief, or one whose text failed, starts loading; a loading or loaded brief stays as it is.
          if (!d?.matches?.("details.level") || !d.open) return;
          const was = d.dataset.brief || "idle";
          if (S.move(d, "brief", S.BRIEF, "open") === was) return;
          // Clear any old error panel and mark busy while it loads (styles.css keeps the footer below the fold, no layout shift).
          const prose = d.querySelector(".prose");
          prose.textContent = "Loading…";
          prose.setAttribute("aria-busy", "true");
          // The library loads beside the brief, not after it, so the "In the library" links show with the text.
          const lib = library();
          lib.catch(() => { /* the brief still reads fine without library links */ });
          S.getText(d.dataset.file).finally(() => prose.removeAttribute("aria-busy")).then((t) => {
            prose.innerHTML = S.md(t.replace(/^\uFEFF?# .*(?:\r?\n|$)/, ""));
            // The brief's end: sharing first, as a button that copies the address; "Back to top" a quiet link after it (#235).
            prose.insertAdjacentHTML("beforeend", `<p class="to-top" aria-live="polite"><a class="permalink" href="${esc(S.briefLink(d.dataset.date))}">Link to this brief</a><a class="top-link" href="#">\u2191 Back to top</a></p>`);
            lib.then((res) => S.linkLibrary(prose, res)).catch(() => {});
            addContents(d, prose);
            S.move(d, "brief", S.BRIEF, "ok");
          })
            .catch(() => {
              // In the error state, Try again (or closing and opening the brief) fetches it again.
              S.move(d, "brief", S.BRIEF, "fail");
              S.failPanel(prose, "This brief didn't load.", () => openBrief(d));
            });
        };
        document.querySelectorAll("#list details").forEach(openBrief);
        if (!$("list").dataset.listening) { $("list").dataset.listening = "1"; $("list").addEventListener("toggle", (e) => openBrief(e.target), true); }
        S.move($("list"), "load", S.LOAD, "ok");
      })
      .catch(() => {
        S.move($("list"), "load", S.LOAD, "fail");
        $("count").textContent = "";
        $("more").hidden = true;
        S.failPanel($("list"), "The briefs didn't load.", load);
      })
      .finally(() => $("list").removeAttribute("aria-busy"));
  }
  // "Link to this brief" copies the brief's full address and says "Link copied" for 2 s. Without clipboard access (an
  // old browser, a page not served over https) it stays the plain link, so it still opens the brief's own address.
  $("list").addEventListener("click", (e) => {
    const a = e.target.closest(".to-top .permalink");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !navigator.clipboard?.writeText) return;
    e.preventDefault();
    navigator.clipboard.writeText(a.href).then(() => {
      a.style.minWidth = `${a.offsetWidth}px`; // the shorter "Link copied" never moves "Back to top"
      a.textContent = "Link copied";
      a.classList.add("copied");
      clearTimeout(Number(a.dataset.timer));
      a.dataset.timer = String(setTimeout(() => { a.textContent = "Link to this brief"; a.classList.remove("copied"); a.style.minWidth = ""; }, 2000));
    }, () => { location.href = a.href; });
  });
  load();
})();
