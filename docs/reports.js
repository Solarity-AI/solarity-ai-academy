// Daily briefs page: list from data/reports.json, each brief a collapsible card rendered from Markdown on open.
(() => {
  const $ = (id) => document.getElementById(id);
  const S = globalThis.AcademyShared;
  const esc = (s) => S.esc(s);

  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  // The library, loaded once and only when a brief opens, to link the brief's picks to their library cards.
  let libraryLoad;
  const library = () => (libraryLoad ??= fetch("data/resources.json", S.fetchOpts())
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => d.resources)
    .catch((e) => { libraryLoad = null; throw e; })); // a failed load is tried again when the next brief opens

  function load() {
    $("count").textContent = "Loading briefs…";
    $("list").innerHTML = '<div class="skel" aria-hidden="true"><div class="card"><span></span><span></span><span></span><span></span></div></div>';
    fetch("data/reports.json", S.fetchOpts())
      .then((r) => { if (r.status === 404) return { reports: [] }; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(({ reports }) => {
        $("count").textContent = reports.length ? `${reports.length} brief${reports.length > 1 ? "s" : ""} · newest first` : "The first brief arrives after the next daily run (06:00 Dallas time).";
        $("list").innerHTML = reports.map((r, i) => `
          <details class="card level" data-file="${esc(r.file)}" ${i === 0 ? "open" : ""}>
            <summary>
              <h2>${esc(fmt(r.date))}</h2>
              <div class="chips"><span class="chip">${esc(r.added)} added to the library</span>${r.deep ? '<span class="chip free">Deep research</span>' : ""}</div>
              <p class="toggle"><span class="closed">Read brief ▾</span><span class="opened">Hide brief ▴</span></p>
            </summary>
            <div class="detail prose">Loading…</div>
          </details>`).join("");
        const openBrief = (d) => {
          if (!d.open || d.dataset.loaded) return;
          d.dataset.loaded = "1";
          S.getText(d.dataset.file).then((t) => { const prose = d.querySelector(".prose");
            prose.innerHTML = S.md(t.replace(/^\uFEFF?# .*\r?\n/, ""));
            prose.insertAdjacentHTML("beforeend", '<p class="to-top"><a href="#">\u2191 Back to top</a></p>');
            library().then((res) => S.linkLibrary(prose, res)).catch(() => { /* the brief still reads fine without library links */ });
            const heads = [...prose.querySelectorAll("h2, h3")];
            if (heads.length > 2) {
              heads.forEach((h, k) => { h.id = `${d.dataset.file.replace(/\W+/g, "-")}-${k}`; });
              const nav = document.createElement("nav");
              nav.className = "toc";
              nav.setAttribute("aria-label", "In this brief");
              nav.innerHTML = `<p>In this brief</p><ol>${heads.map((h) => `<li class="${esc(h.tagName.toLowerCase())}"><a href="#${esc(h.id)}">${esc(h.textContent)}</a></li>`).join("")}</ol>`;
              const body = document.createElement("div");
              body.className = "brief-body";
              prose.before(body);
              body.append(nav, prose);
            } })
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
        $("list").innerHTML = '<div class="state-panel" role="alert"><p><strong>The briefs didn\'t load.</strong> Check your connection, then try again.</p><button type="button" class="state-btn" id="retry">Try again</button></div>';
        $("retry").addEventListener("click", load);
      });
  }
  load();
})();
