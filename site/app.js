// Minimal interactions for the static MAECP site preview (no backend, no telemetry).

(function () {
  // Control-room concept tabs
  const consoleTabs = document.querySelectorAll("#console-tabs .side-item");
  const views = document.querySelectorAll(".console-main .view");
  consoleTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-view");
      consoleTabs.forEach((t) => t.classList.toggle("active", t === tab));
      views.forEach((v) => v.classList.toggle("active", v.id === `view-${target}`));
    });
  });

  // Install command tabs
  const installTabs = document.querySelectorAll("#install-tabs .tab");
  const codePanels = document.querySelectorAll(".code-panel");
  const codeLabel = document.getElementById("code-label");
  const labels = { local: "local-dev.ps1", selfhost: "self-host.ps1 (guidance)", verify: "verify.ps1" };
  installTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-tab");
      installTabs.forEach((t) => t.classList.toggle("active", t === tab));
      codePanels.forEach((p) => p.classList.toggle("active", p.id === `code-${target}`));
      if (codeLabel) codeLabel.textContent = labels[target] || "shell";
    });
  });

  // Copy snippet buttons
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const panel = document.getElementById(`code-${btn.getAttribute("data-copy")}`);
      if (!panel) return;
      const text = panel.textContent || "";
      try {
        await navigator.clipboard.writeText(text);
        const old = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = old; }, 1400);
      } catch {
        btn.textContent = "Copy failed";
        setTimeout(() => { btn.textContent = "Copy"; }, 1400);
      }
    });
  });

  // FAQ accordion
  document.querySelectorAll(".faq-q").forEach((q) => {
    q.addEventListener("click", () => {
      q.parentElement.classList.toggle("open");
    });
  });
})();
