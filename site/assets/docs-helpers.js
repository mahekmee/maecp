// Lightweight documentation authoring helpers. No dependencies.
(function () {
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  const KEYWORDS = new Set([
    "const", "let", "export", "function", "import", "from", "return", "async", "await",
    "type", "interface", "if", "else", "throw", "new", "true", "false", "null", "void",
    "CREATE", "TABLE", "UNIQUE", "INDEX", "IF", "NOT", "EXISTS", "SELECT", "WHERE",
    "ON", "AND", "OR", "PRIMARY", "KEY", "REFERENCES", "DEFAULT", "DO", "BEGIN", "END",
    "pnpm", "node", "git", "cd", "cp"
  ]);

  function highlight(src) {
    const re = /(\/\/[^\n]*|#[^\n]*|--[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b([A-Za-z_][A-Za-z0-9_]*)\b|\b(\d+)\b/g;
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      out += esc(src.slice(last, m.index));
      if (m[1]) out += `<span class="tok-c">${esc(m[1])}</span>`;
      else if (m[2]) out += `<span class="tok-s">${esc(m[2])}</span>`;
      else if (m[3]) out += KEYWORDS.has(m[3]) ? `<span class="tok-k">${esc(m[3])}</span>` : esc(m[3]);
      else if (m[4]) out += `<span class="tok-n">${esc(m[4])}</span>`;
      last = m.index + m[0].length;
    }
    out += esc(src.slice(last));
    return out;
  }

  function code(lang, src, label) {
    const id = "snip-" + Math.random().toString(36).slice(2, 9);
    return `<div class="code-block" data-code-id="${id}"><div class="code-head"><span>${esc(label || lang)}</span><button class="copy-btn" type="button" data-copy-target="${id}">Copy</button></div><pre><code>${highlight(src.trim())}</code></pre></div>`;
  }

  function callout(type, label, html) {
    return `<div class="callout ${type}"><span class="callout-label">${esc(label)}</span>${html}</div>`;
  }

  function sec(id, title, ...parts) {
    return `<section id="${id}"><h2>${esc(title)}<a class="anchor-link" href="#${id}" aria-label="Link to ${esc(title)}">#</a></h2>${parts.join("")}</section>`;
  }

  function table(headers, rows) {
    return `<div class="table-scroll"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  // Render lightweight inline markup: `code` and [[article-id|label]] doc links.
  function inline(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g, '<a href="#/$1">$2</a>');
  }

  window.MAECP_HELPERS = { esc, code, callout, sec, table, inline };
})();
