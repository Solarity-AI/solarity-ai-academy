# Plan: Solarity AI Academy research engine

Status: **built 2026-12-09, as built through 2026-12-22.** This file first held the pre-build plan (#2); it now describes what runs, with the plan's choices that were changed or not built marked. Owner changes at build time: X is off for now; OpenAI (`gpt-6.2-astra`) does both the deep-research brief and the scoring, with a hard budget of $5 per run. Added: 9 roadmaps (3 roles × 3 levels), a briefs page and a briefs RSS feed. Since 2026-12-22 the run is weekly, on Monday, and covers software, marketing and security engineers (before that it ran every morning for the first 2).

---

## 1. One-minute summary

```mermaid
flowchart LR
  A[Mondays 01:17/02:17 Dallas<br/>GitHub Actions, free on public repos] --> B[OpenAI deep-research brief<br/>+ collectors: Hacker News · Reddit · GitHub<br/>Hugging Face papers · YouTube · RSS]
  B --> C[Dedupe vs library]
  C --> D[OpenAI scores each item<br/>keeps 8+/10, max 30]
  D --> E[Link check]
  E --> F[Bot PR: npm run check<br/>then merged]
  F --> G[Live site + weekly brief<br/>+ 2 RSS feeds + README]
```

| What | At launch (2026-12-09) | Now |
| --- | --- | --- |
| Library | 36 hand-picked resources | Up to 30 new resources per week, each scored 8+/10 and link-checked |
| Audiences | Software engineers, marketing engineers | Same, plus security engineers (2026-12-22) and a "New this week" filter (last 7 days) |
| Sources | Manual | Deep-research brief + 6 collectors (X not built) |
| Outputs | Library page | Library, 9 roadmaps, weekly briefs, 2 RSS feeds, README list |

---

## 2. Five-minute summary: how it works

### Architecture

| Part | File(s) | Job |
| --- | --- | --- |
| Website | `docs/` | Static pages (library, roadmaps, briefs), no build step |
| Library data | `docs/data/resources.json` | Single source of truth |
| Validator | `scripts/validate.mjs` | Schema, allowed values, duplicates, roadmap links, briefs index |
| Collectors | `research/collectors.mjs` | 1 function per source (`ALL`), each returns candidates |
| Scorer | `research/score.mjs` | OpenAI rates usefulness 1–10, writes summary + why; also the link check (`alive`) |
| Runner | `research/run.mjs` | Deep brief → collect → dedupe → score → link check → append → write brief → publish |
| Publisher | `research/publish.mjs` | `docs/feed.xml`, `docs/briefs.xml` and the README library block |
| Weekly workflow | `.github/workflows/daily-research.yml` | 2 jobs: `research` (read-only token, API keys) uploads a patch; `publish` (write token, no API keys) applies it, runs `npm run check`, opens and merges the PR |
| Check workflow | `.github/workflows/check.yml` | `npm run check` on PRs touching `docs/`, `research/`, `scripts/`, `package.json`, `.nvmrc` or a workflow |

### Sources (as built)

| Source | How | Cost |
| --- | --- | --- |
| Deep-research brief | OpenAI deep research writes the week's brief; its links become candidates | Inside the $5 run budget |
| Hacker News | Algolia HN Search API, 9 queries, posts with 60+ points in the last 8 days | Free |
| Reddit | Public JSON of 9 subreddits (`top.json?t=week`) | Free |
| GitHub | Search API: repos created in the last 90 days with 1,000+ stars, 5 topics | Free |
| Papers | Hugging Face daily papers | Free |
| YouTube | Data API search, 4 queries; skipped without `YOUTUBE_API_KEY` | Free quota |
| RSS | Feeds in `research/feeds.json` | Free |
| X (Twitter) | Not built (owner: off for now) | n/a |

### Quality rules (as built)

- Keep only items scoring **8+/10** (`MIN_SCORE`, `research/run.mjs`).
- Hard cap **30 new per run** (`MAX_NEW`); per-source shortlist caps in `SOURCE_CAPS` (`research/score.mjs`).
- Every new entry passes a link check in the run and `npm run check` (validator, syntax, feeds, tests) before the bot merges.
- Dead library links: `npm run links` checks them on demand. The weekly automatic re-check in the original plan was not built.

### Options weighed for the research run (best 3 of 12 explored, at plan time)

| Option | Gains | Costs / risks |
| --- | --- | --- |
| ⭐ GitHub Actions cron + Node collectors + AI scoring (chosen; built with OpenAI, not Claude) | Free compute on public repos, deterministic, auditable PRs | ~30 min build; needs API keys as repo secrets |
| Scheduled Claude Code routine doing open web research | Least code, finds non-obvious items | ~10 min build; less repeatable, uses Claude seat quota |
| Own machine worker from the compute pool | No API cost, reuses seats | ~20 min build; depends on a home PC being on; self-hosted runners on public repos are a security risk |

---

## 3. Agent spec: the engine as built (for a fresh agent, no other context)

### Context

- Repo: `Solarity-AI/solarity-ai-academy` (public, default branch `main`, Pages from `main` `/docs`).
- Runtime: Node 22+ (`.nvmrc`, `engines`), ES modules, **no npm dependencies** (built-in `fetch`).
- Data schema: `scripts/validate.mjs` (`REQUIRED`); allowed values live in `ALLOWED` in `research/score.mjs`. Do not change field names.
- Repo secrets: `OPENAI_API_KEY` (required for AI steps), `YOUTUBE_API_KEY` (optional). Repo variable: `DAILY_BUDGET_USD` (default 5). Every environment variable: [README Configuration](README.md#configuration).
- Commands and their cost: [AGENTS.md](AGENTS.md#commands). Never run `node research/run.mjs` without `--no-ai --dry`, or `research/backfill.mjs`, unless the owner asks: both spend OpenAI credit.

### Collectors (`research/collectors.mjs`)

Each collector is `async ({ since, warn }) => Candidate[]`; `ALL = { hn, reddit, github, papers, youtube, rss }`. A failed query or feed calls `warn` and is skipped, so the run's counts show a partly broken source.

```js
// Candidate
{ url, title, source: "hn"|"reddit/<sub>"|"github"|"papers"|"youtube"|"rss/<feed>"|"deep", signal: number, text: string, published: "YYYY-MM-DD" }
```

### Run (`research/run.mjs`)

1. Deep-research brief (skipped with `--skip-deep`, `--no-ai` or no key): priced at its worst case first, skipped if that would pass the budget.
2. Collect from every source in parallel (last 8 days, so a late start leaves no gap), dedupe against the library by normalized URL (`normUrl`, `research/lib.mjs`), shortlist per source (`SOURCE_CAPS`).
3. Score in batches of 40 (`scoreWithinBudget`); keep `score >= 8` stored under the candidate's own URL (`accepted`).
4. Link-check each kept item (`alive`), stop at 30 new entries.
5. Unless `--dry`: append to `docs/data/resources.json`, write `docs/reports/<date>.md` and `docs/data/reports.json`, append the cost to `research/ledger.csv`, then `publish()`.

Flags: `node research/run.mjs --help`.

### Workflows

- `daily-research.yml` (named when the run was daily): cron `17 7 * * 1` (Mondays, 01:17 Dallas in winter, 02:17 in summer) + `workflow_dispatch`. Job `research` runs `node research/run.mjs` and uploads `git diff --binary` as an artifact. Job `publish` applies it, runs `npm run check`, commits `content: weekly research <date> (+N resources, $cost)` on `bot/daily-<date>-<run id>`, `gh pr create`, `gh pr merge --squash --delete-branch`, and requests a Pages build.
- `check.yml`: `npm run check` on pull requests (paths above).

### Verify

1. `npm run check` → ends with `ℹ fail 0`.
2. `npm run research:dry` → prints collector counts; `git status` shows no changes.
3. After a weekly run: a merged `content:` PR, a new `docs/reports/<date>.md`, and https://academy.solarityai.com/reports.html shows it.

### Out of scope for v1

Accounts, comments, ratings, newsletter emails, a custom domain, translations.
