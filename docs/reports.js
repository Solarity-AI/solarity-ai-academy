// Daily briefs page: list from data/reports.json, each brief a collapsible card rendered from Markdown on open.
(() => {
  const $ = (id) => document.getElementById(id);
  const S = globalThis.AcademyShared;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Minimal, safe Markdown: escape first, then headings, lists, bold, code, links (https only), rules, paragraphs.
  function md(src) {
    const inline = (s) => esc(s)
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
  }

  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  function load() {
  $("count").textContent = "Loading briefs…";
  $("list").innerHTML = '<div class="skel" aria-hidden="true"><div class="card"><span></span><span></span><span></span><span></span></div></div>';
  fetch("data/reports.json", { cache: "no-cache" })
    .then((r) => { if (r.status === 404) return { reports: [] }; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then(({ reports }) => {
      $("count").textContent = reports.length ? `${reports.length} brief${reports.length > 1 ? "s" : ""} · newest first` : "The first brief arrives after the next daily run (06:00 Dallas time).";
      $("list").innerHTML = reports.map((r, i) => `
        <details class="card level" data-file="${esc(r.file)}" ${i === 0 ? "open" : ""}>
          <summary>
            <h2>${esc(fmt(r.date))}</h2>
            <div class="chips"><span class="chip">${r.added} added to the library</span>${r.deep ? '<span class="chip free">Deep research</span>' : ""}</div>
            <p class="toggle"><span class="closed">Read brief ▾</span><span class="opened">Hide brief ▴</span></p>
          </summary>
          <div class="detail prose">Loading…</div>
        </details>`).join("");
      const load = (d) => {
        if (!d.open || d.dataset.loaded) return;
        d.dataset.loaded = "1";
        S.getText(d.dataset.file).then((t) => { const prose = d.querySelector(".prose");
          prose.innerHTML = md(t.replace(/^\uFEFF?# .*\r?\n/, ""));
          const heads = [...prose.querySelectorAll("h2, h3")];
          if (heads.length > 2) {
            heads.forEach((h, k) => { h.id = `${d.dataset.file.replace(/\W+/g, "-")}-${k}`; });
            const nav = document.createElement("nav");
            nav.className = "toc";
            nav.setAttribute("aria-label", "In this brief");
            nav.innerHTML = `<p>In this brief</p><ol>${heads.map((h) => `<li class="${h.tagName.toLowerCase()}"><a href="#${h.id}">${esc(h.textContent)}</a></li>`).join("")}</ol>`;
            const body = document.createElement("div");
            body.className = "brief-body";
            prose.before(body);
            body.append(nav, prose);
          } })
          .catch(() => { d.querySelector(".prose").textContent = "Could not load this brief."; });
      };
      document.querySelectorAll("#list details").forEach(load);
      $("list").addEventListener("toggle", (e) => load(e.target), true);
    })
    .catch(() => {
      $("count").textContent = "";
      $("list").innerHTML = '<div class="state-panel" role="alert"><p><strong>The briefs didn\'t load.</strong> Check your connection, then try again.</p><button type="button" class="state-btn" id="retry">Try again</button></div>';
      $("retry").addEventListener("click", load);
    });
  }
  load();
})();
