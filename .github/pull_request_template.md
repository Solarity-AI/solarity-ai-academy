## What and why

<!-- 1–3 lines. Link the issue: "Fixes #123". -->

Fixes #

## Checks

- [ ] `npm run check` passes locally (data, syntax, feed and tests; CI runs only the data and syntax parts)
- [ ] Page, script or style change: `npm run shots`, and I looked at all 3 widths (360, 1536, 2560 px)
- [ ] New library entry: `node research/publish.mjs` run, so `docs/feed.xml`, `docs/briefs.xml` and the README list are current
- [ ] No hand edits to generated files (`docs/feed.xml`, `docs/briefs.xml`, `docs/reports/`, `docs/data/reports.json`, `research/ledger.csv`)
