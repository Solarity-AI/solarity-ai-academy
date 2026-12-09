// Roadmaps page: role tabs, 1 collapsible card per level, steps with resource links. State in the URL (?role=&level=).
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const p = new URLSearchParams(location.search);
  let role = p.get("role") || "engineers";
  let open = p.get("level") || "beginner";
  let data, byId;

  function save() {
    const q = new URLSearchParams({ role, ...(open ? { level: open } : {}) });
    history.replaceState(null, "", `?${q}`);
  }

  function render() {
    const r = data.roles.find((x) => x.id === role) || data.roles[0];
    for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-pressed", String(b.dataset.role === r.id));
    $("levels").innerHTML = r.levels.map((l) => `
      <details class="card level" data-level="${l.level}" ${l.level === open ? "open" : ""}>
        <summary>
          <p class="pub">${esc(cap(l.level))} · ${esc(l.time)} · ${l.steps.length} steps</p>
          <h2>${esc(l.goal)}</h2>
          <p class="one"><strong>You'll have:</strong> ${esc(l.outcome)}</p>
          <p class="toggle"><span class="closed">Show steps ▾</span><span class="opened">Hide steps ▴</span></p>
        </summary>
        <div class="detail">
          <ol class="steps">${l.steps.map((s) => `
            <li>
              <h3>${esc(s.title)}</h3>
              <table>
                <tr><th scope="row">Do</th><td>${esc(s.do)}</td></tr>
                <tr><th scope="row">Done when</th><td>${esc(s.check)}</td></tr>
                <tr><th scope="row">Use</th><td>${s.resources.map((id) => byId[id] ? `<a href="${esc(byId[id].url)}" target="_blank" rel="noopener">${esc(byId[id].title)} ↗</a>` : "").filter(Boolean).join("<br>")}</td></tr>
              </table>
            </li>`).join("")}
          </ol>
        </div>
      </details>`).join("");
  }

  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-role]");
    if (!b) return;
    role = b.dataset.role;
    open = "beginner";
    save();
    render();
  });
  $("levels").addEventListener("toggle", (e) => {
    const d = e.target;
    if (d.open) open = d.dataset.level;
    else if (open === d.dataset.level) open = "";
    save();
  }, true);

  Promise.all([fetch("data/roadmaps.json").then((r) => r.json()), fetch("data/resources.json").then((r) => r.json())])
    .then(([rm, lib]) => {
      data = rm;
      byId = Object.fromEntries(lib.resources.map((x) => [x.id, x]));
      render();
    })
    .catch((e) => { $("levels").textContent = `Could not load the roadmaps (${e.message}). Reload to try again.`; });
})();
