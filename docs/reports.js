// Daily briefs page: list from data/reports.json, each brief a collapsible card rendered from Markdown on open.
(() => {
  const $ = (id) => document.getElementById(id);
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

  fetch("data/reports.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : { reports: [] }))
    .then(({ reports }) => {
      $("count").textContent = reports.length ? `${reports.length} brief${reports.length > 1 ? "s" : ""} · newest first` : "The first brief arrives after the next daily run (06:00 Dallas time).";
      $("list").innerHTML = reports.map((r, i) => `
        <details class="card level" data-file="${esc(r.file)}" ${i === 0 ? "open" : ""}>
          <summary>
            <p class="pub">${esc(fmt(r.date))}</p>
            <h2>AI Daily Brief · ${esc(r.date)}</h2>
            <div class="chips"><span class="chip">${r.added} added to the library</span>${r.deep ? '<span class="chip free">Deep research</span>' : ""}</div>
            <p class="toggle"><span class="closed">Read brief ▾</span><span class="opened">Hide brief ▴</span></p>
          </summary>
          <div class="detail prose">Loading…</div>
        </details>`).join("");
      const load = (d) => {
        if (!d.open || d.dataset.loaded) return;
        d.dataset.loaded = "1";
        fetch(d.dataset.file).then((r) => r.text()).then((t) => { d.querySelector(".prose").innerHTML = md(t.replace(/^# .*\n/, "")); })
          .catch(() => { d.querySelector(".prose").textContent = "Could not load this brief."; });
      };
      document.querySelectorAll("#list details").forEach(load);
      $("list").addEventListener("toggle", (e) => load(e.target), true);
    })
    .catch(() => { $("count").textContent = "Could not load the briefs. Reload to try again."; });
})();
