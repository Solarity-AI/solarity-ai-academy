<p align="center"><a href="https://solarityai.com"><img src="docs/assets/solarity-ai-logo.png" alt="Solarity AI" height="44"></a></p>

# Solarity AI Academy

<!-- solarity-loc:start -->
![~4,800 lines of code](.github/badges/lines-of-code.svg)
<!-- solarity-loc:end -->

**The most practical AI resources, curated for people who ship.** A free resource by [Solarity AI](https://solarityai.com/).

A library of guides, courses, tools and benchmarks for using AI well, focused on **software engineers** and **marketing engineers**. Every entry is curated, summarized and tagged with why it matters.

🌐 **Browse the library:** https://academy.solarityai.com/

🧭 **Roadmaps** for each role and level: https://academy.solarityai.com/roadmaps.html

📰 **AI Daily Brief:** https://academy.solarityai.com/reports.html (RSS: https://academy.solarityai.com/briefs.xml)

## What's inside

| Audience | Examples |
| --- | --- |
| Software engineers | Agent design, coding agents, MCP, prompting, benchmarks |
| Marketing engineers | AI search and SEO, content tools, text-to-video models, voice and music |

Each resource has: title, link, publisher, audience, type, level, price, a 1-line summary, why it matters, tags and the date added. The full data lives in [`docs/data/resources.json`](docs/data/resources.json).

<!-- LIBRARY:START -->
## Newest resources

234 resources in the library · updated 2026-12-20 · [browse all](https://academy.solarityai.com/) · [RSS](https://academy.solarityai.com/feed.xml)

### Software engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [Claude Code 2.1.353: Server-Provided Skills and Answer Recovery](https://github.com/anthropics/claude-code/releases/tag/v2.1.353) | Use the documented JSON field to retrieve an earlier answer rather than guessing how to parse the output. | 2026-12-20 |
| [GitHub Copilot CLI 1.0.129: Repository Configuration](https://github.com/github/copilot-cli/releases/tag/v1.0.129) | Put team skills and MCP settings in locations the CLI recognizes instead of guessing at repository paths. | 2026-12-20 |
| [How datasette.io Builds Its Advent Calendar and Video Transcript Pages](https://simonwillison.net/2026/Dec/19/datasette-io/) | Use a working site's example to turn recorded video into transcript pages instead of leaving useful content locked in the recording. | 2026-12-20 |
| [MCP Python SDK 2.4.0: Serving Reusable Skills](https://github.com/modelcontextprotocol/python-sdk/releases/tag/v2.4.0) | Expose a reusable skill from a Python MCP server and check which interfaces may change before depending on them. | 2026-12-20 |
| [Add Custom CodeQL Queries to GitHub Code Scanning](https://blog.github.com/security/adding-custom-codeql-queries-to-code-scanning/) | Add a project-specific check to code scanning so AI-generated changes face the same automated review as human-written code. | 2026-12-19 |
| [How OpenAI Built Intelligent UI in ChatGPT](https://openai.com/index/how-we-built-intelligent-ui) | Use the compiler/runtime split to decide which UI logic belongs on the server and which belongs in each client. | 2026-12-19 |
| [Integrate Seedance 2.6 with AI Gateway](https://vercel.com/changelog/seedance-2-6-now-available-on-ai-gateway) | Check format compatibility and adapt an example request before wiring video generation into a content workflow. | 2026-12-19 |
| [Raven-1 Evaluation Playground](https://vercel.com/ai-gateway/models/langchain/raven-1) | Try a question on a run whose outcome you know before adding it to an automated evaluation. | 2026-12-19 |
| [Score Agent Runs with Raven-1](https://vercel.com/changelog/raven-1-now-available-on-ai-gateway-for-free) | Check the evidence behind a score before treating it as a regression in agent behavior. | 2026-12-19 |
| [Search Open Data Portals and Import Data into Datasette](https://simonwillison.net/2026/Dec/18/search-open-data-portals/) | Turn a public dataset into a queryable table for a prototype or a data-backed story without writing an importer. | 2026-12-19 |

### Marketing engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [ChatGPT for Marketing: From Audience Research to Campaign Production](https://openai.com/index/market-beyond-your-means/) | Use the same approved references for research and drafting so campaign copy stays grounded in the brief. | 2026-12-20 |
| [How datasette.io Builds Its Advent Calendar and Video Transcript Pages](https://simonwillison.net/2026/Dec/19/datasette-io/) | Use a working site's example to turn recorded video into transcript pages instead of leaving useful content locked in the recording. | 2026-12-20 |
| [Localizing Video Ads Without Changing the Offer](https://higgsfield.ai/blog/higgsfield-chatgpt-for-marketing) | Adapt an existing ad for another market while keeping the timing and offer consistent across versions. | 2026-12-20 |
| [Integrate Seedance 2.6 with AI Gateway](https://vercel.com/changelog/seedance-2-6-now-available-on-ai-gateway) | Check format compatibility and adapt an example request before wiring video generation into a content workflow. | 2026-12-19 |
| [Pixelcut Expand](https://fal.ai/models/pixelcut/expand) | Make room for a headline or adapt a tight crop to a wider ad placement without reshooting the product. | 2026-12-19 |
| [Search Open Data Portals and Import Data into Datasette](https://simonwillison.net/2026/Dec/18/search-open-data-portals/) | Turn a public dataset into a queryable table for a prototype or a data-backed story without writing an importer. | 2026-12-19 |
| [Seedance 2.6 Image-to-Video Playground](https://fal.ai/models/bytedance/seedance-2.6/image-to-video) | Test a transition between two approved campaign stills before committing to a full edit. | 2026-12-19 |
| [AI Agent Use Cases in Banking: What to Automate and How](https://elevenlabs.io/blog/ai-agent-use-cases-banking) | Compare candidate customer journeys before committing engineering time to an automation pilot. | 2026-12-18 |
| [AI Dubbing for Uploaded Videos](https://product.vyond.com/ai-dubbing-on-uploaded-videos/) | Review translated wording before rendering each language version to avoid unnecessary rework. | 2026-12-18 |
| [Kling 4.5 Preview Model Guide](https://wizzx.ai/model/kling-v4.5-preview) | Choose compatible frames and estimate the cost of a draft before committing to a higher-resolution render. | 2026-12-18 |
<!-- LIBRARY:END -->

## Suggest a resource

Open a [resource suggestion](https://github.com/Solarity-AI/solarity-ai-academy/issues/new?template=suggest-resource.yml) or send a pull request that adds 1 entry to `docs/data/resources.json`, then run:

```bash
node research/publish.mjs   # updates docs/feed.xml and the README list for the new entry
npm run check               # fails until the line above has run
```

## How it works

```mermaid
flowchart LR
  A[Daily 01:17/02:17 Dallas<br/>GitHub Actions] --> B[OpenAI deep-research brief<br/>+ Hacker News · Reddit · GitHub · papers · YouTube · RSS]
  B --> C[Dedupe vs library]
  C --> D[OpenAI scores each item<br/>keeps 8+/10, max 15]
  D --> E[Link check]
  E --> F[Bot PR: npm run check,<br/>then merged]
  F --> G[Site · Daily brief · 2 RSS feeds · README]
```

| Part | Where |
| --- | --- |
| Website (library, roadmaps, daily briefs) | `docs/` (GitHub Pages, no build step) |
| Library data | `docs/data/resources.json` |
| 6 roadmaps (2 roles × 3 levels) | `docs/data/roadmaps.json` |
| Daily briefs | `docs/reports/` + `docs/data/reports.json` |
| RSS feeds (new resources, daily briefs) | `docs/feed.xml`, `docs/briefs.xml` (written by `research/publish.mjs`) |
| Research engine | `research/run.mjs` (collectors, scoring, publish) |
| Daily run | `.github/workflows/daily-research.yml`: a read-only research job, then a publish job that runs `npm run check` before it merges |
| Cost log | `research/ledger.csv` |

Every resource and brief has its own link: the library page with `?open=<id>` opens 1 resource card, `reports.html?date=YYYY-MM-DD` opens 1 brief (the briefs feed links there).

**Budget:** every OpenAI call is priced at its worst case before it is sent, and a run stops before it can pass `DAILY_BUDGET_USD` (default $5).

Run it yourself. The first 2 commands spend OpenAI credit and need `OPENAI_API_KEY`; the 3rd is free:

```bash
node research/run.mjs              # full run
node research/run.mjs --skip-deep  # no deep-research brief; still spends credit on scoring
npm run research:dry               # collectors only, no OpenAI calls, writes nothing
```

## Configuration

Nothing is needed to preview the site or run `npm run check`. These environment variables are read by the code:

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | `research/run.mjs`, `research/backfill.mjs` | none: the run works without AI (`--no-ai`) | OpenAI key. Locally it can instead sit in `~/.config/deep-research/openai.key` (Windows: `%USERPROFILE%\.config\deep-research\openai.key`). In CI it is the `OPENAI_API_KEY` repo secret. |
| `DAILY_BUDGET_USD` | research run | `5` | Hard cap on 1 run's OpenAI spend. In CI, the `DAILY_BUDGET_USD` repo variable. |
| `OPENAI_MODEL` | research run | `gpt-6.2-astra` | Model for the brief and the scoring |
| `DEEP_WINDOW` | research run | `2h` | Deep-research price window (`soonest`, `2h` or `8h`) |
| `GITHUB_TOKEN` | GitHub collector | none | Higher GitHub search rate limit (CI passes its own token) |
| `YOUTUBE_API_KEY` | YouTube collector | none: YouTube is skipped | YouTube Data API key; the `YOUTUBE_API_KEY` repo secret in CI |
| `PORT` | `npm run serve` | `8770` | Preview port (`--port <n>` does the same) |
| `BASE`, `OUT` | `npm run shots` | the preview at 8770, `.shots/` | Another preview address, another output folder |
| `BROWSER` | `npm run shots`, browser tests | the installed Edge or Chrome | Path to the browser |

## Run locally

No install needed (Node 22+).

```bash
npm run serve    # preview at http://localhost:8770/
npm run check    # data, syntax, feeds and every test; run it before every PR
npm run shots    # screenshots at 360, 1536 and 2560 px into .shots/ (starts a preview if none runs; `-- --view phone` for 1 width)
```

Every script prints its flags with `--help`, for example `node scripts/serve.mjs --help`.

CI runs the same `npm run check` on every pull request that touches the site, the research engine, the scripts, `package.json`, `.nvmrc` or a workflow.

Every command, with its cost: [AGENTS.md](AGENTS.md#commands). AI coding agents: start with [AGENTS.md](AGENTS.md).

## About Solarity AI

<img src="docs/assets/brand/solarity-sun-mark-on-navy-192.png" alt="Solarity AI sun mark" width="64" align="left">

[Solarity AI](https://solarityai.com/) builds AI self-improvement apps and the tools that let its small team ship them fast. Solarity AI Academy is its free library for the people who build with AI.

## License

Free to download and use, personally or inside your organization, under the [Solarity AI Use License](LICENSE). Selling, redistributing or publishing modified versions needs written permission from Solarity AI LLC.

The linked resources, and the sources their summaries describe, belong to their owners.

---
Made by [Solarity AI](https://solarityai.com) · Always Better.
© 2026 Solarity AI LLC. Solarity AI™ and the Solarity AI logo are trademarks of Solarity AI LLC. Free to use under the [Solarity AI Use License](LICENSE); see [TRADEMARKS.md](TRADEMARKS.md).
