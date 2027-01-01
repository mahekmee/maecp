// MAECP docs renderer — static, hash-routed, dependency-free.
(function () {
  const H = window.MAECP_HELPERS;
  const GROUPS = window.MAECP_GROUPS || [];
  const DOCS = window.MAECP_DOCS || {};
  const ORDER = [];
  GROUPS.forEach((g) => (g.articles || []).forEach((id) => { if (DOCS[id]) ORDER.push(id); }));

  function $(id) { return document.getElementById(id); }
  function esc(s) { return H.esc(s); }
  function groupFor(id) { return GROUPS.find((g) => (g.articles || []).indexOf(id) > -1); }

  function statusPill(status) {
    const map = {
      verified: ["verified", "Verified"],
      partial: ["partial", "Partial"],
      blocked: ["blocked", "Blocked"],
      neutral: ["neutral", "Reference"]
    };
    const m = map[status] || ["neutral", "Reference"];
    return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
  }

  function readCollapsed() {
    try { return JSON.parse(sessionStorage.getItem("maecp-docs-collapsed") || "[]"); }
    catch { return []; }
  }
  function writeCollapsed(list) {
    try { sessionStorage.setItem("maecp-docs-collapsed", JSON.stringify(list)); }
    catch { /* storage unavailable (e.g. strict file:// policy) */ }
  }

  function buildSidebar(activeId) {
    const nav = $("docs-nav");
    if (!nav) return;
    const collapsed = readCollapsed();
    nav.innerHTML = GROUPS.map((g) => {
      const hasActive = g.articles.indexOf(activeId) > -1;
      const expanded = hasActive || g.id === "introduction" || g.id === "getting-started" || collapsed.indexOf(g.id) === -1;
      const items = g.articles.map((id) => {
        const d = DOCS[id]; if (!d) return "";
        return '<li class="nav-item"><a href="#/' + id + '" class="' + (id === activeId ? "active" : "") + '" data-doc="' + id + '">' + esc(d.title) + '</a></li>';
      }).join("");
      return '<div class="nav-group ' + (expanded ? "expanded" : "") + '" data-group="' + g.id + '">' +
        '<button class="nav-group-btn" type="button" data-toggle-group="' + g.id + '" aria-expanded="' + String(expanded) + '">' +
          esc(g.label) + '<span class="chevron">▾</span></button>' +
        '<ul class="nav-items">' + items + '</ul></div>';
    }).join("");
    nav.querySelectorAll("[data-toggle-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const group = btn.closest(".nav-group");
        const open = group.classList.toggle("expanded");
        btn.setAttribute("aria-expanded", String(open));
        const id = btn.getAttribute("data-toggle-group");
        const list = readCollapsed().filter((x) => x !== id);
        if (!open) list.push(id);
        writeCollapsed(list);
      });
    });
  }

  function buildLanding() {
    $("breadcrumbs").innerHTML = '<a href="./index.html">MAECP</a><span class="sep">/</span><span>Docs</span><span class="sep">/</span><span>Overview</span>';
    document.title = "Documentation — MAECP";
    const paths = [
      { eyebrow: "Start", title: "Quickstart", desc: "Verify the deterministic kernels locally. No credentials required.", to: "quickstart", tag: "verified" },
      { eyebrow: "Understand", title: "How it works", desc: "The control-plane model, trust boundaries, and approval gate.", to: "how-it-works", tag: "partial" },
      { eyebrow: "Operate", title: "Self-hosting", desc: "What exists today, and what must be fixed before a real deployment.", to: "self-hosting", tag: "blocked" }
    ];
    const popular = ["quickstart", "policy", "approvals", "webhooks", "governance-api", "self-hosting", "blockers", "verification"];
    $("doc-content").innerHTML =
      '<div class="docs-landing">' +
        '<p class="eyebrow" style="margin-bottom:16px;color:var(--accent)">Documentation · Phase 0</p>' +
        '<h1>Build with a control plane you can trust.</h1>' +
        '<p class="intro">Guides, concepts, API boundaries, and verification evidence for MAECP — the self-hosted governance layer for AI coding agents.</p>' +
        '<button class="landing-search" type="button" id="landing-search-btn"><span>Search documentation…</span><span style="display:flex;gap:6px"><kbd>Ctrl</kbd><kbd>K</kbd></span></button>' +
        '<div class="pathways">' + paths.map((x) =>
          '<a class="pathway" href="#/' + x.to + '"><span class="eyebrow">' + esc(x.eyebrow) + '</span><h3>' + esc(x.title) + '</h3><p>' + esc(x.desc) + '</p><span class="pill ' + x.tag + '">' +
          (x.tag === "verified" ? "Verified" : x.tag === "partial" ? "Partial" : "Blocked") + '</span></a>').join('') + '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:end;gap:16px;margin-bottom:20px;flex-wrap:wrap">' +
          '<div><p class="eyebrow" style="margin-bottom:8px">Browse by category</p><h2 style="margin:0;font-size:28px">All documentation</h2></div>' +
          '<p class="muted" style="margin:0;font-size:13px">Popular: ' + popular.map((id) => DOCS[id] ? '<a href="#/' + id + '" style="color:var(--accent)">' + esc(DOCS[id].title) + '</a>' : '').filter(Boolean).join(' · ') + '</p>' +
        '</div>' +
        '<div class="category-grid">' + GROUPS.map((g) => '<div class="category-block"><h3>' + esc(g.label) + '</h3><ul>' +
          g.articles.map((id) => { const d = DOCS[id]; return d ? '<li><a href="#/' + id + '">' + esc(d.title) + '</a> ' + statusPill(d.status) + '</li>' : ""; }).join('') +
          '</ul></div>').join('') + '</div>' +
      '</div>';
    $("toc").innerHTML = "";
    const btn = $("landing-search-btn");
    if (btn) btn.addEventListener("click", openSearch);
    bindCopyButtons();
  }

  function renderArticle(id, anchor) {
    const d = DOCS[id];
    if (!d) { buildLanding(); return; }
    const g = groupFor(id);
    $("breadcrumbs").innerHTML = '<a href="./index.html">MAECP</a><span class="sep">/</span><a href="#/">Docs</a>' +
      (g ? '<span class="sep">/</span><span>' + esc(g.label) + '</span>' : '') +
      '<span class="sep">/</span><span>' + esc(d.title) + '</span>';
    document.title = d.title + " — MAECP Docs";

    const idx = ORDER.indexOf(id);
    const prev = idx > 0 ? DOCS[ORDER[idx - 1]] : null;
    const next = idx >= 0 && idx < ORDER.length - 1 ? DOCS[ORDER[idx + 1]] : null;

    let bodyHtml = (d.body || []).join("");
    // Rewrite section anchor links to deep-link hashes within the docs router.
    bodyHtml = bodyHtml.replace(/<a class="anchor-link" href="#([^"]+)"/g, '<a class="anchor-link" href="#/' + id + '#$1"');

    const headings = [];
    const re = /<section id="([^"]+)"><h2>(.*?)<a class="anchor-link"/g;
    let m;
    while ((m = re.exec(bodyHtml)) !== null) {
      headings.push({ id: m[1], text: m[2].replace(/<[^>]+>/g, "") });
    }

    $("doc-content").innerHTML =
      '<article class="doc-article">' +
        '<div class="article-head">' +
          '<p class="eyebrow" style="margin-bottom:12px;color:var(--accent)">' + esc((g && g.label) || "Documentation") + '</p>' +
          '<h1>' + esc(d.title) + '</h1>' +
          '<p class="article-summary">' + esc(d.summary) + '</p>' +
          '<div class="article-meta">' + statusPill(d.status) + '<span>' + esc(d.read || "") + ' read</span><span>Evidence snapshot: 2026-12-31</span></div>' +
        '</div>' +
        '<div class="article-layout">' +
          '<div class="prose">' + bodyHtml +
            '<div class="article-feedback"><span>Was this page useful?</span><div class="buttons">' +
              '<button class="btn sm" type="button" data-feedback="yes">Yes</button>' +
              '<button class="btn sm" type="button" data-feedback="no">No</button>' +
            '</div><span id="feedback-msg" class="dim" style="font-size:12px"></span></div>' +
            '<div class="article-nav">' +
              (prev ? '<a href="#/' + prev.id + '"><span class="eyebrow">Previous</span><span class="nav-title">' + esc(prev.title) + '</span></a>' : '<span></span>') +
              (next ? '<a class="next" href="#/' + next.id + '"><span class="eyebrow">Next</span><span class="nav-title">' + esc(next.title) + '</span></a>' : '') +
            '</div>' +
          '</div>' +
          '<aside class="toc" id="toc-inner"><div class="toc-title">On this page</div><ul>' +
            headings.map((h) => '<li><a href="#/' + id + '#' + h.id + '">' + esc(h.text) + '</a></li>').join('') +
          '</ul></aside>' +
        '</div>' +
      '</article>';
    $("toc").innerHTML = "";

    document.querySelectorAll("[data-feedback]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msg = $("feedback-msg");
        if (msg) msg.textContent = "Thanks — recorded for this session.";
        document.querySelectorAll("[data-feedback]").forEach((b) => { b.disabled = true; });
      });
    });
    bindCopyButtons();
    if (anchor) {
      const el = document.getElementById(anchor);
      if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
    }
  }

  function bindCopyButtons() {
    document.querySelectorAll(".copy-btn[data-copy-target]").forEach((btn) => {
      if (btn.__bound) return; btn.__bound = true;
      btn.addEventListener("click", async () => {
        const block = btn.closest(".code-block");
        const code = block ? block.querySelector("pre") : null;
        if (!code) return;
        try { await navigator.clipboard.writeText(code.innerText); btn.textContent = "Copied"; }
        catch { btn.textContent = "Copy failed"; }
        setTimeout(() => { btn.textContent = "Copy"; }, 1300);
      });
    });
  }

  function parseHash() {
    const raw = (location.hash || "#/").replace(/^#\/?/, "");
    const parts = raw.split("#");
    return { id: (parts[0] || "").split("?")[0], anchor: parts[1] || "" };
  }

  function route() {
    const { id, anchor } = parseHash();
    buildSidebar(id);
    if (!id) buildLanding();
    else renderArticle(id, anchor);
    if (!anchor) window.scrollTo({ top: 0, behavior: "auto" });
    closeMobileSidebar();
  }

  // Search dialog
  let searchOpen = false;
  let selectedIndex = 0;
  let currentHits = [];

  function haystack(d) {
    return (d.title + " " + d.summary + " " + (d.group || "") + " " + (d.body || []).join(" ").replace(/<[^>]+>/g, " ")).toLowerCase();
  }
  function openSearch() {
    const bd = $("search-backdrop"); if (!bd) return;
    bd.classList.add("open"); searchOpen = true;
    const inp = $("search-input");
    if (inp) { inp.value = ""; renderSearchResults(""); inp.focus(); }
  }
  function closeSearch() {
    const bd = $("search-backdrop"); if (bd) bd.classList.remove("open"); searchOpen = false;
  }
  function renderSearchResults(q) {
    const box = $("search-results"); if (!box) return;
    const qq = (q || "").toLowerCase().trim();
    currentHits = ORDER.map((id) => DOCS[id]).filter((d) => !qq || haystack(d).indexOf(qq) > -1).slice(0, 12);
    selectedIndex = 0;
    if (!currentHits.length) { box.innerHTML = '<div class="search-empty">No results for "' + esc(q) + '"</div>'; return; }
    box.innerHTML = currentHits.map((d, i) =>
      '<a class="search-result ' + (i === 0 ? "selected" : "") + '" href="#/' + d.id + '" data-search-result="' + d.id + '">' +
        '<span><div class="sr-title">' + esc(d.title) + '</div><div class="sr-meta" style="margin-top:2px">' + esc(d.summary).slice(0, 90) + '</div></span>' +
        '<span class="sr-meta">' + esc((groupFor(d.id) || {}).label || "") + '</span></a>').join("");
    box.querySelectorAll("[data-search-result]").forEach((a) => a.addEventListener("click", closeSearch));
  }
  function moveSelection(delta) {
    const links = document.querySelectorAll("#search-results .search-result");
    if (!links.length) return;
    selectedIndex = (selectedIndex + delta + links.length) % links.length;
    links.forEach((a, i) => {
      a.classList.toggle("selected", i === selectedIndex);
      if (i === selectedIndex) a.scrollIntoView({ block: "nearest" });
    });
  }

  function bindGlobal() {
    window.addEventListener("hashchange", route);
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); searchOpen ? closeSearch() : openSearch(); return;
      }
      if (!searchOpen) return;
      if (e.key === "Escape") closeSearch();
      else if (e.key === "ArrowDown") { e.preventDefault(); moveSelection(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); moveSelection(-1); }
      else if (e.key === "Enter" && currentHits[selectedIndex]) {
        e.preventDefault();
        location.hash = "#/" + currentHits[selectedIndex].id;
        closeSearch();
      }
    });
    const backdrop = $("search-backdrop");
    if (backdrop) backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeSearch(); });
    const inp = $("search-input");
    if (inp) inp.addEventListener("input", () => renderSearchResults(inp.value));
    ["open-search", "sidebar-search"].forEach((id) => {
      const b = $(id); if (b) b.addEventListener("click", openSearch);
    });
    const mt = $("mobile-docs-toggle");
    if (mt) mt.addEventListener("click", () => {
      $("docs-sidebar").classList.toggle("open");
      $("docs-sidebar-backdrop").classList.toggle("open");
    });
    const bd = $("docs-sidebar-backdrop");
    if (bd) bd.addEventListener("click", closeMobileSidebar);
  }
  function closeMobileSidebar() {
    const s = $("docs-sidebar"), b = $("docs-sidebar-backdrop");
    if (s) s.classList.remove("open");
    if (b) b.classList.remove("open");
  }

  document.addEventListener("DOMContentLoaded", () => { bindGlobal(); route(); });
})();
