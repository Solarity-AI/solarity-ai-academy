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

198 resources in the library · updated 2026-12-16 · [browse all](https://academy.solarityai.com/) · [RSS](https://academy.solarityai.com/feed.xml)

### Software engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [Google Antigravity Changelog](https://antigravity.google/docs/changelog/) | Check your installed version against disk-write fixes before spending time debugging local storage activity. | 2026-12-16 |
| [PixVerse Text-to-Video API Reference](https://docs.platform.pixverse.ai/text-to-video-generation-13016634e0) | Validate video settings before submitting a generation request or exposing those options in your app. | 2026-12-16 |
| [Run Datasette Agent Code in a Sprites Sandbox](https://simonwillison.net/2026/Dec/15/datasette-agent-sandbox-sprites/) | Try a separate execution environment for agent-written code before letting an agent run code on the Datasette host. | 2026-12-16 |
| [Call Center Metrics for Human and AI Agents](https://elevenlabs.io/blog/call-center-metrics) | Pair automated resolution with satisfaction and escalation metrics so fewer handoffs are not mistaken for better service. | 2026-12-15 |
| [ChatGPT Release Notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) | Check dated entries before planning a team workflow around a feature or assuming two tools have separate allowances. | 2026-12-15 |
| [Connect an n8n Agent to WhatsApp](https://docs.n8n.io/build/build-and-manage-agents/whatsapp/set-up-the-whatsapp-channel) | Follow the connection steps to make an existing agent reachable through your business number. | 2026-12-15 |
| [Connect Google BigQuery to AI Studio](https://docs.treasure.ai/products/ai-studio/connections/google-bigquery) | Give AI Studio access to analyze campaign data without granting it write access. | 2026-12-15 |
| [DeepSeek V4.1 Flash 1214 Model Weights](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214) | Evaluate this specific checkpoint on your own workload rather than relying on release-day comparisons. | 2026-12-15 |
| [DeepSeek V4.1 Flash API Changes](https://api-docs.deepseek.com/news/news261214/) | Check which changes apply to your integration before testing the new release. | 2026-12-15 |
| [Dragstrip: Measuring GPU Optimization by Coding Agents](https://huggingface.co/papers/2612.21036) | Compare agents whose ports both pass: the grader shows whether either produces faster GPU code. | 2026-12-15 |

### Marketing engineers

| Resource | Why it matters | Added |
| --- | --- | --- |
| [How to Create Effective Prompts with Lyria](https://deepmind.google/models/lyria/prompt-guide/) | Translate a vague soundtrack brief into directions about mood, instrumentation and tempo for a campaign video. | 2026-12-16 |
| [How to Use AI for SEO Without Hallucinations](https://searchengineland.com/guide/how-to-use-ai-for-seo) | Give the model actual customer language and search evidence rather than asking it to invent audience needs. | 2026-12-16 |
| [PixVerse V7 Creative Guide](https://app.pixverse.ai/guide/pixverse-v7) | Turn a product image and a shot list into a first video draft with explicit visual direction. | 2026-12-16 |
| [Brand-Agent Prelaunch Checklist](https://pickedbyrobots.com/blog/chatgpt-ask-brand-ad-business-agent-checklist-playbook-cpg/) | Turn feed checks into a repeatable approval step before spending money on ads. | 2026-12-15 |
| [Call Center Metrics for Human and AI Agents](https://elevenlabs.io/blog/call-center-metrics) | Pair automated resolution with satisfaction and escalation metrics so fewer handoffs are not mistaken for better service. | 2026-12-15 |
| [ChatGPT Release Notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) | Check dated entries before planning a team workflow around a feature or assuming two tools have separate allowances. | 2026-12-15 |
| [Connect an n8n Agent to WhatsApp](https://docs.n8n.io/build/build-and-manage-agents/whatsapp/set-up-the-whatsapp-channel) | Follow the connection steps to make an existing agent reachable through your business number. | 2026-12-15 |
| [Connect Google BigQuery to AI Studio](https://docs.treasure.ai/products/ai-studio/connections/google-bigquery) | Give AI Studio access to analyze campaign data without granting it write access. | 2026-12-15 |
| [Eleven Dubbing v2.5 for Songs and Video](https://elevenlabs.io/blog/eleven-dubbing-v2-5) | Test a localized clip against the original for vocal likeness, timing and musical phrasing before dubbing a campaign. | 2026-12-15 |
| [Get Started with Generate Content in Adobe Campaign](https://experienceleague.adobe.com/en/docs/campaign-web/v8/content/ai-assistant/generative-gs) | Check that your account has access, then generate a first draft inside Adobe Campaign. | 2026-12-15 |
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
