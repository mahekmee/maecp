// Homepage interactions — restrained, accessible, dependency-free.
(function () {
  function $(id) { return document.getElementById(id); }

  // Mobile navigation
  const header = $("site-header");
  const menuBtn = $("menu-toggle");
  if (menuBtn && header) {
    menuBtn.addEventListener("click", () => {
      const open = header.classList.toggle("mobile-open");
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.textContent = open ? "Close" : "Menu";
    });
    header.querySelectorAll(".nav-links a").forEach((a) => {
      a.addEventListener("click", () => {
        header.classList.remove("mobile-open");
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.textContent = "Menu";
      });
    });
  }

  // Control-room preview navigation
  const previewSide = $("preview-side");
  if (previewSide) {
    const labels = { runs: "Runs", approval: "Approval gate", audit: "Audit trail", policy: "Active policy" };
    previewSide.querySelectorAll("[data-preview]").forEach((btn) => {
      const activate = () => {
        const target = btn.getAttribute("data-preview");
        previewSide.querySelectorAll("[data-preview]").forEach((n) => {
          const active = n === btn;
          n.classList.toggle("active", active);
          n.setAttribute("aria-pressed", String(active));
        });
        document.querySelectorAll("[id^='pv-']").forEach((panel) => {
          panel.classList.toggle("active", panel.id === "pv-" + target);
        });
        const crumb = document.querySelector(".preview-top .crumb");
        if (crumb && parentOfCrumb(crumb)) parentOfCrumb(crumb).textContent = "maecp / control-room · " + (labels[target] || target).toLowerCase();
      };
      btn.addEventListener("click", activate);
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); }
      });
    });
  }
  function parentOfCrumb(crumb) { return crumb.parentElement; }

  // Tabs (install section)
  document.querySelectorAll(".tabs").forEach((group) => {
    const tabs = Array.from(group.querySelectorAll(".tab"));
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.getAttribute("data-tab");
        tabs.forEach((t) => t.classList.toggle("active", t === tab));
        const section = group.closest("section") || document;
        section.querySelectorAll(".tab-panel").forEach((panel) => {
          panel.classList.toggle("active", panel.id === "tab-" + target);
        });
      });
    });
  });

  // Copy buttons
  document.querySelectorAll(".copy-btn[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const el = $(btn.getAttribute("data-copy"));
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.innerText);
        btn.textContent = "Copied";
      } catch {
        btn.textContent = "Copy failed";
      }
      setTimeout(() => { btn.textContent = "Copy"; }, 1300);
    });
  });

  // FAQ accordion
  document.querySelectorAll(".accordion-trigger").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const item = trigger.closest(".accordion-item");
      if (!item) return;
      const open = item.classList.toggle("open");
      trigger.setAttribute("aria-expanded", String(open));
    });
  });
})();
