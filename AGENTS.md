# Solarity AI Academy: guide for AI coding agents

A free library of practical AI resources for software engineers, marketers and AI video creators.
2 parts: a static site in `docs/` (GitHub Pages from `main` `/docs`, no build step) and a daily research engine in `research/` (Node 22+, no dependencies) that adds resources, writes the daily brief, the 2 RSS feeds (new resources, daily briefs) and the README library list.

## Commands

Run from the repo root. Every command here was run as written.

| Command | What it does | Cost |
| --- | --- | --- |
| `npm run check` | Validates the data, syntax-checks every script, checks `feed.xml`, `briefs.xml` and the README library block are current, runs the tests (the page, shots and layout-shift tests open the installed Edge or Chrome, skipped when there is none). Run it before every PR. | Free, ~18 s |
| `node --test research/lib.test.mjs` | 1 test file (`npm test` runs them all) | Free |
| `npm run validate` | Checks `docs/data/resources.json`, the roadmaps' resource links and the briefs index (`docs/data/reports.json`) | Free |
| `npm run serve` | Preview `docs/` at http://localhost:8770/ (another port: `PORT=8771 npm run serve`). Keeps running. | Free |
| `npm run shots` | Screenshots at exactly 360, 1536 and 2560 px into `.shots/` (gitignored), with the installed Edge or Chrome. Uses the preview at 8770, or starts its own on a free port. Fails, saving no shot, when a page lays out at another width. `npm run shots -- roadmaps.html` for 1 page, `-- --view phone` for 1 width. | Free, ~11 s for the 4 pages, ~2 s for 1 shot |
| `npm run links` | Checks every library link answers (exit 1 lists dead ones) | Free, ~10 s, calls each resource's site |
| `npm run research:dry` | Collectors only, writes nothing (calls public APIs) | Free |
| `node research/run.mjs --help` | All flags of the daily run (also `backfill.mjs --help`) | Free |
| `node research/run.mjs` | The full daily run | Spends OpenAI credit, up to `DAILY_BUDGET_USD` ($5). Only when asked. |
| `node research/backfill.mjs` | One-time deep-research backfill | Spends up to `--budget` ($30). Only when asked. |

Every script takes `--help`. Environment variables (API keys, budget, model, preview port, browser path): [README Configuration](README.md#configuration).

## Where things live

| Path | What |
| --- | --- |
| `docs/index.html`, `docs/app.js` | Library page: role tabs, search, filters, cards; `?open=<id>` opens 1 card (its "Link to this resource") |
| `docs/roadmaps.html`, `docs/roadmaps.js` | 9 roadmaps (3 roles × 3 levels), progress saved in localStorage |
| `docs/reports.html`, `docs/reports.js` | Daily briefs, rendered from Markdown; `?date=YYYY-MM-DD` opens 1 brief (its "Link to this brief", the briefs feed) |
| `docs/shared.js` | Helpers the 3 pages share: safe storage, address checks, data and text fetch (`getJson`, `getText`), the library search (`searchHit`, `didYouMean`), the Try again panel, the loading card, and the data-load state machines (`LOAD` for a page's data, `BRIEF` for 1 brief's text: each page keeps its state in `data-load` / `data-brief`, moved only through `S.move`). Loaded before each page's script. |
| `docs/styles.css` | The only stylesheet; tokens at the top, then 1 section per part of the page (header, library, cards, roadmaps, briefs, footer, focus rings). Change a rule in its section; never append an override pass at the end (a test fails on a rule stated twice for the same screen size). Follow `DESIGN.md`. |
| `docs/data/resources.json` | The library. Hand edits are fine; the schema is in `scripts/validate.mjs`, its allowed values in `ALLOWED` (`research/score.mjs`). |
| `docs/data/roadmaps.json` | Roadmap steps; each step's `resources` must be library ids |
| `research/run.mjs` | Daily pipeline: collectors → dedupe → scoring → link check → publish |
| `research/lib.mjs` | OpenAI calls, the hard budget, URL dedupe (`normUrl`) |
| `research/score.mjs`, `research/collectors.mjs`, `research/publish.mjs` | Scoring and entry building, sources, feeds (`feed.xml`, `briefs.xml`) and README writer |
| `research/*.test.mjs`, `scripts/*.test.mjs` | Tests (`node:test`, no dependencies); `TC-<n>` names the GitHub Test Case a test covers. `scripts/pages.test.mjs` runs the pages in a headless browser; `scripts/load-states.test.mjs` drives every load transition (loading, failed, Try again) by holding or failing data requests. |
| `research/fetch-stub.mjs`, `scripts/preview-server.mjs`, `scripts/browser.mjs` | Test helpers: canned `fetch` answers (an unmatched address throws, so no test reaches OpenAI or the web), the preview on a free port, the installed browser |
| `.github/workflows/check.yml` | CI: `npm run check` on PRs that touch `docs/`, `research/`, `scripts/`, `package.json`, `.nvmrc` or a workflow |
| `.github/workflows/daily-research.yml` | Daily run (cron `0 10 * * *`): a read-only job researches and uploads a patch; a 2nd job with the write token applies it, runs `npm run check`, then opens and merges a `content:` PR |

`docs/data/resources.json` is about 3,000 lines. Don't read it whole: find an entry with `grep -n '"id": "<id>"' docs/data/resources.json` and read only that range.

## Don't edit by hand

These are written by scripts; a hand edit is overwritten or corrupts the record.

- `docs/feed.xml`, `docs/briefs.xml` and the README block between `<!-- LIBRARY:START -->` and `<!-- LIBRARY:END -->`: run `node research/publish.mjs` after changing the library or the briefs (`npm run check` fails until you do; `--check` alone writes nothing).
- `research/ledger.csv`: the append-only OpenAI cost ledger.
- `docs/reports/*.md` and `docs/data/reports.json`: the daily briefs.
- `research/backfill-*.json`: backfill output; apply it with `node research/backfill.mjs --apply <file>`.

## Rules

- Tests never call OpenAI or the web: stub `fetch` with `research/fetch-stub.mjs`, set `OPENAI_API_KEY` to a fake value, and spawn `run.mjs` only with `--no-ai --dry` and `backfill.mjs` only with a flag it rejects before doing anything (as TC-108 does). Pass temp files to `publish()` and `writeLedgerCsv()` in tests: their defaults are the real feed, README and ledger.

- Library entries need: `id`, `title`, `url`, `publisher`, `audience`, `type`, `level`, `pricing`, `summary`, `why`, `tags`, `added`. Ids and URLs are unique.
- Copy says "curated", never "verified" or "checked", and makes no claim the data can't back.
- The OpenAI key comes from `OPENAI_API_KEY` or a key file outside the repo. Never read, print or commit it.
- Brand: write the name as **Solarity AI**; follow `DESIGN.md` for colors, type and the sun mark.
- Every page has a Content-Security-Policy meta tag (scripts, styles, fonts and data from the site only; the 1 exception is the Cloudflare Web Analytics visit count, whose beacon the test browsers never reach). Don't add inline scripts, `style="..."` or `on...=` attributes (set styles through `element.style`); after editing the `<style>` block in `404.html`, put its new hash in that page's `style-src` (`scripts/security.test.mjs` prints it).
- Page templates pass every data value through `esc()`, and library links through `S.href()` (https only). The research scripts store a scored item only under the collected candidate's own https URL (`accepted()` in `research/score.mjs`).

## Ship

- Branch `<type>/<issue>-<slug>` (`feat`, `fix`, `docs`, `content`); commit `<type>: <subject> (#<issue>)`; 1 PR per change with `Fixes #<issue>`.
- `npm run check` passes locally; CI `check.yml` runs the same `npm run check` and must pass before merge. For page, script or style changes also run `npm run shots` and look at all 3 widths.
