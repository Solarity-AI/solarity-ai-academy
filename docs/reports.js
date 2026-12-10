// Daily briefs page: list from data/reports.json, each brief a collapsible card rendered from Markdown on open.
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
    const heads = [...prose.querySelectorAll("h2, h3")];
    if (heads.length <= 2) return;
    heads.forEach((h, k) => { h.id = `${d.dataset.file.replace(/\W+/g, "-")}-${k}`; });
    const nav = document.createElement("nav");
    nav.className = "toc";
    nav.setAttribute("aria-label", "In this brief");
    nav.innerHTML = `<p>In this brief</p><ol>${heads.map((h) => `<li class="${esc(h.tagName.toLowerCase())}"><a href="#${esc(h.id)}">${esc(h.textContent)}</a></li>`).join("")}</ol>`;
    const body = document.createElement("div");
    body.className = "brief-body";
    prose.before(body);
    body.append(nav, prose);
  }

  // The list grows by 1 brief a day: show the newest 10, then 10 older ones per tap, with a count.
  const PAGE = 10;
  const briefCard = (r, open) => `
          <details class="card level" data-file="${esc(r.file)}" ${open ? "open" : ""}>
            <summary>
              <h2>${esc(fmt(r.date))}</h2>
              <div class="chips"><span class="chip">${esc(r.added)} added to the library</span>${r.deep ? '<span class="chip free">Deep research</span>' : ""}</div>
              <p class="toggle"><span class="closed">Read brief ▾</span><span class="opened">Hide brief ▴</span></p>
            </summary>
            <div class="detail prose">Loading…</div>
          </details>`;
  const countText = (n, shown) => n
    ? `${n} brief${n > 1 ? "s" : ""} · newest first${shown < n ? ` · ${shown} shown` : ""}`
    : "The first brief arrives after the next daily run (06:00 Dallas time).";

  function load() {
    $("count").textContent = "Loading briefs…";
    $("list").innerHTML = `<div class="skel" aria-hidden="true">${S.skeletonCard}</div>`;
    $("list").setAttribute("aria-busy", "true"); // busy from the page's own markup until the list shows (styles.css keeps the footer still)
    fetch("data/reports.json", S.fetchOpts())
      .then((r) => { if (r.status === 404) return { reports: [] }; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(({ reports }) => {
        let shown = Math.min(PAGE, reports.length);
        $("count").textContent = countText(reports.length, shown);
        $("list").innerHTML = reports.slice(0, shown).map((r, i) => briefCard(r, i === 0)).join("");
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
          if (!d.open || d.dataset.loaded) return;
          d.dataset.loaded = "1";
          // Busy while it loads: also keeps the footer below the fold until the text arrives (styles.css, no layout shift).
          d.querySelector(".prose").setAttribute("aria-busy", "true");
          // The library loads beside the brief, not after it, so the "In the library" links show with the text.
          const lib = library();
          lib.catch(() => { /* the brief still reads fine without library links */ });
          S.getText(d.dataset.file).finally(() => d.querySelector(".prose").removeAttribute("aria-busy")).then((t) => {
            const prose = d.querySelector(".prose");
            prose.innerHTML = S.md(t.replace(/^\uFEFF?# .*\r?\n/, ""));
            prose.insertAdjacentHTML("beforeend", '<p class="to-top"><a href="#">\u2191 Back to top</a></p>');
            lib.then((res) => S.linkLibrary(prose, res)).catch(() => {});
            addContents(d, prose);
          })
            .catch(() => {
              // Not marked loaded, so Try again (or closing and opening the brief) fetches it again.
              delete d.dataset.loaded;
              const prose = d.querySelector(".prose");
              S.failPanel(prose, "This brief didn't load.", () => { prose.textContent = "Loading…"; openBrief(d); });
            });
        };
        document.querySelectorAll("#list details").forEach(openBrief);
        if (!$("list").dataset.listening) { $("list").dataset.listening = "1"; $("list").addEventListener("toggle", (e) => openBrief(e.target), true); }
      })
      .catch(() => {
        $("count").textContent = "";
        $("more").hidden = true;
        S.failPanel($("list"), "The briefs didn't load.", load);
      })
      .finally(() => $("list").removeAttribute("aria-busy"));
  }
  load();
})();
