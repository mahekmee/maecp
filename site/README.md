# MAECP Static Site & Docs

Static, dependency-free product site for MAECP: an editorial homepage plus a hash-routed documentation knowledge base.

**This is a static UI/docs artifact, not a running MAECP product or dashboard.** No backend, no auth, no live PostgreSQL/GitHub/Docker integration, and no telemetry.

## View

Open `site/index.html` in a browser, or serve `site/` with any static file server. No build step or external assets beyond Google Fonts (optional; the layout falls back to system fonts).

- Homepage: `site/index.html`
- Docs: `site/docs.html` (hash-routed, e.g. `site/docs.html#/quickstart`)

## What it includes

- **Homepage** - product-led hero, labeled control-room UI concept (no live backend), how-it-works flow, architecture diagram, safety model, install/quickstart, evidence-based status table, FAQ.
- **Docs product** - 24 articles across 12 groups; hierarchical sidebar, instant search (`Ctrl/Cmd+K`), on-page TOC, code blocks with copy, callouts, breadcrumbs, deep-link headings, prev/next navigation, feedback control, mobile drawer.
- **Honesty labels** - every claim is marked `Verified`, `Partial`, `Blocked`, or `Reference`; the site does not claim live integrations.

## Files

- `index.html` - homepage.
- `docs.html` - docs shell.
- `assets/tokens.css` - design tokens.
- `assets/components.css` - shared components.
- `assets/site.css` / `assets/site.js` - homepage styling and interactions.
- `assets/docs.css` / `assets/docs.js` - docs styling and hash router.
- `assets/docs-helpers.js` - small render helpers (`sec`, `code`, `callout`, `table`, `inline`).
- `assets/docs-content-*.js` - docs content (foundations, concepts, reference).

## Verification (static)

```powershell
node --check site/assets/*.js
# plus the repo's static link/render/CDP smoke scripts when available
```

The site contains no secrets and makes no live infrastructure claims.
