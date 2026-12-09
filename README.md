# Solarity AI Academy

**The most practical AI resources, curated for people who ship.**

A free, open library of guides, courses, tools and benchmarks for using AI well — focused on **software engineers**, **marketers** and **AI video creators**. Every entry is checked, summarized and tagged with why it matters.

🌐 **Browse the library:** https://solarity-ai.github.io/solarity-ai-academy/

## What's inside

| Audience | Examples |
| --- | --- |
| Software engineers | Agent design, coding agents, MCP, prompting, benchmarks |
| Marketers | AI search and SEO, content tools, strategy newsletters |
| AI video creators | Text-to-video models, prompt guides, voice and music |

Each resource has: title, link, publisher, audience, type, level, price, a 1-line summary, why it matters, tags and the date added. The full data lives in [`docs/data/resources.json`](docs/data/resources.json).

## Suggest a resource

Open a [resource suggestion](https://github.com/Solarity-AI/solarity-ai-academy/issues/new?template=suggest-resource.yml) or send a pull request that adds 1 entry to `docs/data/resources.json`, then run:

```bash
node scripts/validate.mjs
```

## How it works

- `docs/` is the website, served by GitHub Pages (plain HTML, CSS and JavaScript, no build step).
- `docs/data/resources.json` is the single source of truth.
- `scripts/validate.mjs` checks every entry (fields, allowed values, no duplicates).
- Coming next: a daily research run that finds new resources, scores them and proposes them as a pull request. See [PLAN.md](PLAN.md).

## Run locally

```bash
npx serve docs
```

## License

Code: [MIT](LICENSE). Summaries and curation: © Solarity AI. Linked resources belong to their owners.
