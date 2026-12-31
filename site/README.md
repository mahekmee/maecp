# MAECP Static Site Preview

Premium, product-shaped landing/self-host site direction for MAECP, inspired by the clarity and structure of Outrunner's site (numbered sections, product surface preview, safety proof, install/quickstart, FAQ) — but written strictly for MAECP and its real evidence state.

**This is a static UI/UX artifact, not a running MAECP product or dashboard.** No backend, no auth, no live Postgres/GitHub/Docker integration.

## View

Open `site/index.html` in a browser, or serve the folder with any static file server. No build step or external assets required.

## Honesty rules used here

- Deterministic kernels/specs are labeled **verified** (local typecheck + 246 tests / 12 files).
- Mounted API, applied migrations, live PostgreSQL/GitHub/Docker, Compose install, dashboard, and CLI are labeled **unverified / blocked** or **not built**.
- The control-room console is explicitly labeled as a **UI concept** with illustrative data; its approve button is disabled.

## Files

- `index.html` — landing page (hero, control-room concept, how it works, safety, install, status, FAQ, footer).
- `styles.css` — standalone styling.
- `app.js` — tab switching, copy-command buttons, FAQ accordion.
