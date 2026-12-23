<p align="center"><a href="https://solarityai.com"><img src="docs/assets/solarity-ai-logo.png" alt="Solarity AI" height="44"></a></p>

# Solarity AI Academy

**Live demo:** https://academy.solarityai.com/

<!-- solarity-loc:start -->
![~4,800 lines of code](.github/badges/lines-of-code.svg)
<!-- solarity-loc:end -->

**Practical AI resources, curated for people who ship.** A free resource by [Solarity AI](https://solarityai.com/).

A library of guides, courses, tools and benchmarks for using AI well, focused on **software engineers** and **marketing engineers**. Every entry is curated, summarized and tagged with why it matters.

🧭 **Roadmaps** for each role and level: https://academy.solarityai.com/roadmaps.html

📰 **AI Weekly Brief:** https://academy.solarityai.com/reports.html (RSS: https://academy.solarityai.com/briefs.xml)

## Start with 1 command

```bash
npm run check
```

On a fresh clone it checks the library, the feeds and the pages in a browser, and ends with 0 failures. It needs Node 22 or later and Chrome or Edge, and installs nothing. `npm run serve` shows the site at http://localhost:8770/.

[What is proven](docs/what-is-proven.md) lists each claim with its test, and what has no proof yet.

## What's inside

| Audience | Examples |
| --- | --- |
| Software engineers | Agent design, coding agents, MCP, prompting, benchmarks |
| Marketing engineers | AI search and SEO, content tools, text-to-video models, voice and music |

Each resource has: title, link, publisher, audience, type, level, price, a 1-line summary, why it matters, tags and the date added. The full data lives in [`docs/data/resources.json`](docs/data/resources.json).

<!-- LIBRARY:START -->
## Newest resources

247 resources in the library · updated 2026-12-22 · [browse all](https://academy.solarityai.com/) · [RSS](https://academy.solarityai.com/feed.xml)

### Software engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [70 AI Tips and Prompts for Gemini, Search and Google Photos](https://blog.google/innovation-and-ai/technology/ai/google-ai-tips-2026/) | Pick a prompt for a tool you already use and test it on a current research or content task. | 2026-12-22 |
| [Connect Lovable to Twenty CRM](https://docs.lovable.dev/integrations/twenty_crm) | Update the existing CRM contact when a lead submits the form again instead of creating a duplicate. | 2026-12-22 |
| [Self-Hosting Junie Lite](https://blog.jetbrains.com/ai/2026/12/bridging-the-frontier-with-efficiency-self-hosting-junie-lite/) | Use the benchmark with your expected concurrency to see whether a self-hosted agent meets your latency target. | 2026-12-22 |
| [3FS: High-Performance Distributed File System](https://github.com/deepseek-ai/3fs) | Evaluate whether its storage architecture fits a training cluster bottlenecked on dataset reads or checkpoint writes. | 2026-12-21 |
| [Build a Copilot Skill From an Everyday Workflow](https://blog.github.com/ai-and-ml/github-copilot/these-are-the-copilot-skills-github-employees-use-every-day/) | Use the examples to identify a repeated engineering task and turn its instructions into a reusable skill. | 2026-12-21 |
| [Connect Lovable to Holded](https://docs.lovable.dev/integrations/holded) | Choose the permissions your integration needs and plan refreshes around the connector's quota. | 2026-12-21 |
| [ElevenLabs Academy: Build Conversational Agents](https://elevenlabs.io/blog/elevenlabs-academy) | Start with the introductory course to learn the steps from conversation design to a deployed voice agent. | 2026-12-21 |
| [Local Video Models in ComfyUI](https://www.youtube.com/watch?v=ZbUltqw81Qk) | Compare the visible results of frame and acceleration settings before choosing them for your next shot. | 2026-12-21 |
| [MiniMax H3 Model Files for ComfyUI](https://huggingface.co/Comfy-Org/MiniMax-H3) | Use the lesson's base model to generate a reference shot before trying the accelerated adapter. | 2026-12-21 |
| [MiniMax H3 Turbo Adapter](https://huggingface.co/lightx2v/Minimax-h3-Turbo) | Try the eight-step setup on your own shot and compare its render time and visual quality with the base model. | 2026-12-21 |

### Marketing engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [70 AI Tips and Prompts for Gemini, Search and Google Photos](https://blog.google/innovation-and-ai/technology/ai/google-ai-tips-2026/) | Pick a prompt for a tool you already use and test it on a current research or content task. | 2026-12-22 |
| [Connect Lovable to Twenty CRM](https://docs.lovable.dev/integrations/twenty_crm) | Update the existing CRM contact when a lead submits the form again instead of creating a duplicate. | 2026-12-22 |
| [PopNow AI Video Editor](https://popnow.ai/ai-video-editor) | Review a short preview to see whether a product edit matches the brief before rendering the whole clip. | 2026-12-22 |
| [Connect Lovable to Holded](https://docs.lovable.dev/integrations/holded) | Choose the permissions your integration needs and plan refreshes around the connector's quota. | 2026-12-21 |
| [Content Chunking: Writing for AI and Search](https://blog.hubspot.com/marketing/chunking-in-ai) | Audit a landing page section by section: can each passage answer its target question without the preceding paragraph? | 2026-12-21 |
| [ElevenLabs Academy: Build Conversational Agents](https://elevenlabs.io/blog/elevenlabs-academy) | Start with the introductory course to learn the steps from conversation design to a deployed voice agent. | 2026-12-21 |
| [Generate a Lettered Poster in ComfyUI with FLUX 3 Klein](https://www.reddit.com/r/SECourses/comments/1ypapdg/start_comfyui_open_one_preset_generate_your_first/) | Follow one preset from launch to poster output, then revisit the lettering chapter when refining the text. | 2026-12-21 |
| [Local Video Models in ComfyUI](https://www.youtube.com/watch?v=ZbUltqw81Qk) | Compare the visible results of frame and acceleration settings before choosing them for your next shot. | 2026-12-21 |
| [MiniMax H3 Model Files for ComfyUI](https://huggingface.co/Comfy-Org/MiniMax-H3) | Use the lesson's base model to generate a reference shot before trying the accelerated adapter. | 2026-12-21 |
| [MiniMax H3 Turbo Adapter](https://huggingface.co/lightx2v/Minimax-h3-Turbo) | Try the eight-step setup on your own shot and compare its render time and visual quality with the base model. | 2026-12-21 |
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
  A[Mondays 01:17/02:17 Dallas<br/>GitHub Actions] --> B[OpenAI deep-research brief<br/>+ Hacker News · Reddit · GitHub · papers · YouTube · RSS]
  B --> C[Dedupe vs library]
  C --> D[OpenAI scores each item<br/>keeps 8+/10, max 30]
  D --> E[Link check]
  E --> F[Bot PR: npm run check,<br/>then merged]
  F --> G[Site · Weekly brief · 2 RSS feeds · README]
```

| Part | Where |
| --- | --- |
| Website (library, roadmaps, weekly briefs) | `docs/` (GitHub Pages, no build step) |
| Library data | `docs/data/resources.json` |
| 6 roadmaps (2 roles × 3 levels) | `docs/data/roadmaps.json` |
| Weekly briefs (daily until December 22, 2026) | `docs/reports/` + `docs/data/reports.json` |
| RSS feeds (new resources, weekly briefs) | `docs/feed.xml`, `docs/briefs.xml` (written by `research/publish.mjs`) |
| Research engine | `research/run.mjs` (collectors, scoring, publish) |
| Weekly run (Monday) | `.github/workflows/daily-research.yml`: a read-only research job, then a publish job that runs `npm run check` before it merges |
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
| `DAILY_BUDGET_USD` | research run | `5` | Hard cap on 1 run's OpenAI spend (the name is from the time the run was daily). In CI, the `DAILY_BUDGET_USD` repo variable. |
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
