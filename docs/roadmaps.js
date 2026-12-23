// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Roadmaps page: role tabs, 1 collapsible card per level, steps you can tick off (saved in this browser),
// a "who it's for" line per level and a next-level button. State in the URL (?role=&level=).
(() => {
  const $ = (id) => document.getElementById(id);
  const S = globalThis.AcademyShared;
  const esc = (s) => S.esc(s);
  const cap = (s) => S.cap(s);
  const ROLE_KEY = "academy.role";
  const DONE_KEY = "academy.roadmap.done";
  const FOR_WHO = {
    beginner: "Start here if you've used ChatGPT or Claude only a few times.",
    intermediate: "Start here if you use AI every week and want repeatable workflows.",
    advanced: "Start here if you already build or automate things with AI.",
  };
  const p = new URLSearchParams(location.search);
  const remembered = S.load(ROLE_KEY, null);
  const roles = [...document.querySelectorAll("#tabs button[data-role]")].map((b) => b.dataset.role);
  // An unknown role falls back to the first tab; an unknown level opens Beginner.
  let role = S.pick(S.role(p.get("role") || (remembered && remembered !== "all" ? remembered : "engineers")), roles, roles[0] || "engineers");
  let open = S.pick(p.get("level") || "beginner", Object.keys(FOR_WHO), "beginner");
  const askedLevel = p.has("level");
  let data, byId;
  // Saved ticks; blocked storage or a damaged value starts with none instead of breaking the page.
  const saved = S.load(DONE_KEY, [], true);
  let done = new Set(S.mergedSteps(Array.isArray(saved) ? saved : []));

  const stepKey = (lvl, i) => `${role}/${lvl}/${i}`;
  // A level's card by its level name, found without building a CSS selector from page data.
  const levelCard = (lvl) => [...document.querySelectorAll("details.level")].find((d) => d.dataset.level === lvl);
  function save() {
    const q = new URLSearchParams({ role, ...(open ? { level: open } : {}) });
    history.replaceState(null, "", `?${q}`);
  }

  function progressOf(l) {
    const n = l.steps.filter((_, i) => done.has(stepKey(l.level, i))).length;
    return { n, total: l.steps.length, pct: l.steps.length ? Math.round((n / l.steps.length) * 100) : 0 };
  }

  // The first level with an unticked step (Advanced when all are done): where a returning learner resumes.
  function resumeLevel(r) {
    const l = r.levels.find((x) => progressOf(x).n < x.steps.length);
    return (l || r.levels[r.levels.length - 1]).level;
  }
  // The step to do next in a level: its first unticked step, or -1 when the level is done.
  const nextStep = (l) => l.steps.findIndex((_, i) => !done.has(stepKey(l.level, i)));

  function renderResume(r) {
    const started = r.levels.some((l) => progressOf(l).n > 0);
    const l = r.levels.find((x) => nextStep(x) >= 0);
    const el = $("resume");
    if (!el) return;
    if (!started || !l) { el.hidden = true; el.innerHTML = ""; return; }
    const i = nextStep(l);
    el.hidden = false;
    el.innerHTML = `<span class="resume-label">Continue where you left off</span><button type="button" class="resume-btn" data-level="${esc(l.level)}" data-step="${i}">${esc(cap(l.level))} · step ${i + 1}: ${esc(l.steps[i].title)} →</button>`;
  }

  // A step's resource: its link, then what it is and what it costs, so the learner knows before leaving the page,
  // and a link to its library card (summary, why it matters). "Opened" once this browser opened it.
  const OPENED_KEY = "academy.opened";
  const savedOpened = S.load(OPENED_KEY, [], true);
  let opened = new Set(Array.isArray(savedOpened) ? savedOpened : []);
  function useItem(id) {
    const x = byId.get(id);
    if (!x) return "";
    const facts = [x.publisher, cap(x.type), cap(x.pricing)].map(esc).join(" · ");
    const seen = opened.has(id) ? '<span class="use-seen">✓ Opened</span>' : "";
    return `<li><a class="use-link" data-id="${esc(id)}" href="${esc(S.href(x.url))}" target="_blank" rel="noopener">${esc(x.title)} ↗</a>
      <span class="use-facts">${facts}${seen}<a class="in-lib" href="./?q=${esc(encodeURIComponent(x.title))}&amp;open=${esc(encodeURIComponent(id))}" aria-label="${esc(x.title)} in the library">In the library</a></span></li>`;
  }

  function renderTabs() {
    for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-pressed", String(b.dataset.role === role));
    const lib = document.querySelector('.site-nav a[href^="./"]');
    if (lib) lib.href = `./?aud=${encodeURIComponent(role)}`;
  }

  // The role tabs follow the data: a role with no roadmap yet has no tab, so a new role goes live with its content.
  function showRoleTabs() {
    for (const b of document.querySelectorAll("#tabs button[data-role]")) b.hidden = !data.roles.some((x) => x.id === b.dataset.role);
  }

  function render() {
    const r = data.roles.find((x) => x.id === role) || data.roles[0];
    role = r.id;
    renderResume(r);
    renderTabs();
    $("levels").innerHTML = r.levels.map((l, li) => {
      const pr = progressOf(l);
      const next = r.levels[li + 1];
      return `
      <details class="card level" data-level="${esc(l.level)}" ${l.level === open ? "open" : ""}>
        <summary>
          <p class="pub"><span>${esc(cap(l.level))} · ${esc(l.time)}</span><span class="count">${pr.n} of ${pr.total} steps done</span></p>
          <h2>${esc(l.goal)}</h2>
          <p class="for-who">${esc(FOR_WHO[l.level] || "")}</p>
          <p class="one"><strong>You'll have:</strong> ${esc(l.outcome)}</p>
          <div class="progress" aria-hidden="true"><span></span></div>
          <p class="toggle"><span class="closed">Show steps ▾</span><span class="opened">Hide steps ▴</span></p>
        </summary>
        <div class="detail">
          <ol class="steps">${l.steps.map((s, i) => {
            const key = stepKey(l.level, i);
            const isDone = done.has(key);
            const isNext = i === nextStep(l);
            return `
            <li class="step ${isDone ? "is-done" : ""} ${isNext ? "is-next" : ""}">
              <details ${isNext && l.level === open ? "open" : ""}>
                <summary class="step-head">
                  <label class="done-box" title="Mark this step done"><input type="checkbox" data-key="${esc(key)}" ${isDone ? "checked" : ""}><span class="sr">Step ${i + 1} done</span></label>
                  <h3>${isNext ? '<span class="next-tag">Next</span>' : ""}${esc(s.title)}</h3>
                  <span class="caret"><span class="closed">How ▾</span><span class="opened">Hide ▴</span></span>
                </summary>
                <table>
                  <tr><th scope="row">Do</th><td>${esc(s.do)}</td></tr>
                  <tr><th scope="row">Done when</th><td>${esc(s.check)}</td></tr>
                  <tr><th scope="row">Use</th><td><ul class="use-list">${s.resources.map(useItem).join("")}</ul></td></tr>
                </table>
              </details>
            </li>`;
          }).join("")}
          </ol>
          ${next
            ? `<button type="button" class="next-level ${pr.n === pr.total ? "ready" : ""}" data-next="${esc(next.level)}">Next level: ${esc(cap(next.level))} →</button>`
            : `<a class="next-level" href="./?aud=${esc(encodeURIComponent(r.id))}&amp;level=advanced">Explore advanced resources in the library →</a>`}
        </div>
      </details>`;
    }).join("");
    // Bar widths set here, not in a style attribute, so the page's Content Security Policy needs no inline styles.
    $("levels").querySelectorAll("details.level").forEach((card, li) => { card.querySelector(".progress span").style.width = `${progressOf(r.levels[li]).pct}%`; });
  }

  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-role]");
    if (!b) return;
    role = b.dataset.role;
    S.store(ROLE_KEY, role);
    renderTabs();
    // Before the roadmaps are ready (S.LOAD: loading, or error until Try again) the pick is kept and shows when they arrive.
    if ($("levels").dataset.load !== "ready") { save(); return; }
    open = resumeLevel(data.roles.find((x) => x.id === role) || data.roles[0]);
    save();
    render();
  });
  $("levels").addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.classList.contains("level")) return;
    if (d.open) {
      open = d.dataset.level;
      // One level open at a time, so the current level is always clear.
      for (const o of document.querySelectorAll("details.level[open]")) if (o !== d) o.open = false;
      // Keep the Next step open when expanding a level directly, matching initial load and Next level.
      if (!d.querySelector(".step > details[open]")) {
        const nextDetails = d.querySelector(".step.is-next > details");
        if (nextDetails) nextDetails.open = true;
      }
    } else if (open === d.dataset.level) open = "";
    save();
  }, true);
  $("levels").addEventListener("click", (e) => {
    // A tap anywhere on the 44 px tick target ticks the step without opening its details.
    const target = e.target.closest(".done-box");
    if (target && e.target.tagName !== "INPUT") {
      e.preventDefault();
      target.querySelector("input").click();
    }
    const nx = e.target.closest("button[data-next]");
    if (!nx) return;
    open = nx.dataset.next;
    save();
    render();
    const nextCard = levelCard(open);
    nextCard?.scrollIntoView({ behavior: S.scrollBehavior(), block: "start" });
    nextCard?.querySelector("summary")?.focus({ preventScroll: true });
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".resume-btn");
    if (!b) return;
    open = b.dataset.level;
    save();
    render();
    const step = levelCard(open)?.querySelectorAll(".step")[Number(b.dataset.step)];
    if (step) { step.querySelector("details").open = true; step.scrollIntoView({ behavior: S.scrollBehavior(), block: "center" }); step.querySelector("input")?.focus({ preventScroll: true }); }
  });
  // Opening a step's resource marks it Opened (the library's cards show the same mark).
  $("levels").addEventListener("click", (e) => {
    const a = e.target.closest("a.use-link");
    const id = a?.dataset.id;
    if (!id || opened.has(id)) return;
    opened = new Set(S.toggleSaved(OPENED_KEY, id, true, [...opened]).items);
    for (const link of $("levels").querySelectorAll("a.use-link")) {
      if (link.dataset.id === id && !link.parentElement.querySelector(".use-seen")) {
        link.parentElement.querySelector(".use-facts .in-lib")?.insertAdjacentHTML("beforebegin", '<span class="use-seen">✓ Opened</span>');
      }
    }
  });
  $("levels").addEventListener("change", (e) => {
    const box = e.target.closest("input[data-key]");
    if (!box) return;
    // Saved from the latest saved list (with legacy video/* keys normalized), so another tab's ticks survive and migrated steps can be unticked.
    const { items, saved } = S.toggleSaved(DONE_KEY, box.dataset.key, box.checked, [...done], S.mergedSteps);
    done = new Set(items);
    const currentRole = data.roles.find((x) => x.id === role) || data.roles[0];
    const card = box.closest("details.level");
    for (const lvCard of $("levels").querySelectorAll("details.level")) {
      const lv = currentRole.levels.find((x) => x.level === lvCard.dataset.level);
      if (!lv) continue;
      const pLv = progressOf(lv);
      lvCard.querySelector(".count").textContent = `${pLv.n} of ${pLv.total} steps done`;
      lvCard.querySelector(".progress span").style.width = `${pLv.pct}%`;
      lvCard.querySelector(".next-level")?.classList.toggle("ready", pLv.n === pLv.total);
      const ni = nextStep(lv);
      lvCard.querySelectorAll(".step").forEach((li, i) => {
        const input = li.querySelector("input[data-key]");
        const ticked = done.has(stepKey(lv.level, i));
        if (input) input.checked = ticked;
        li.classList.toggle("is-done", ticked);
        li.classList.toggle("is-next", i === ni);
        const h = li.querySelector("h3");
        h.querySelector(".next-tag")?.remove();
        if (i === ni) {
          h.insertAdjacentHTML("afterbegin", '<span class="next-tag">Next</span>');
          if (lvCard === card && box.checked) li.querySelector("details").open = true;
        }
      });
    }
    const l = currentRole.levels.find((x) => x.level === card.dataset.level);
    const pr = progressOf(l);
    renderResume(currentRole);
    const msg = !saved ? `Not saved on this browser · ${pr.n} of ${pr.total} done` : box.checked ? `✓ Saved · ${pr.n} of ${pr.total} done` : `Unticked · ${pr.n} of ${pr.total} done`;
    $("toast").textContent = msg;
    const row = box.closest(".step");
    row.querySelector(".saved")?.remove();
    const note = document.createElement("span");
    note.className = "saved";
    note.setAttribute("aria-hidden", "true");
    note.textContent = msg;
    row.append(note);
    setTimeout(() => note.remove(), 2400);
  });

  // The roadmaps' load state (S.LOAD: idle → loading → ready | error, Try again → loading) lives in #levels' data-load.
  function load() {
    S.move($("levels"), "load", S.LOAD, "load");
    renderTabs();
    $("levels").innerHTML = '<p class="bar">Loading roadmaps…</p>' + `<div class="skel" aria-hidden="true">${S.skeletonCard}</div>`.repeat(3);
    $("levels").setAttribute("aria-busy", "true");
    Promise.all([S.getJson("data/roadmaps.json"), S.getJson("data/resources.json")])
      .then(([rm, lib]) => {
        data = rm;
        byId = new Map(lib.resources.map((x) => [x.id, x]));
        showRoleTabs();
        if (!askedLevel) open = resumeLevel(data.roles.find((x) => x.id === role) || data.roles[0]);
        render();
        save();
        S.move($("levels"), "load", S.LOAD, "ok");
      })
      .catch(() => {
        S.move($("levels"), "load", S.LOAD, "fail");
        S.failPanel($("levels"), "The roadmaps didn't load.", load);
      })
      .finally(() => $("levels").removeAttribute("aria-busy"));
  }
  load();
})();
