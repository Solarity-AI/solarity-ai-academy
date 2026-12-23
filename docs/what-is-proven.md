# What is proven

Each claim of this project, with its proof. The tests run with `npm run check`. [GitHub Actions](https://github.com/Solarity-AI/solarity-ai-academy/actions/workflows/check.yml) runs them on every pull request that changes the site, the research engine or the scripts.

| Claim | Proof | State |
| --- | --- | --- |
| Each resource has a title, link, publisher, audience, type, level, price, summary, reason, tags and date | `scripts/validate.mjs`, and `validate.test.mjs`: "resources: duplicates, bad links, missing fields, bad values and over-long text each fail by name" | proven |
| The resource count, the README list and the 2 RSS feeds match the library | `research/publish.mjs --check` and the test "feed.xml, briefs.xml and the README library block are up to date with resources.json and reports.json" | proven |
| 6 roadmaps, 2 roles with 3 levels each, link only to resources in the library | `validate.test.mjs`: "roadmaps: a step that links a resource the library lacks, or misses its check, fails" | proven |
| Each resource and each brief has its own link | The browser tests in `scripts/pages.test.mjs`, and "the briefs feed has 1 item per brief, newest first, each linking to that brief's own address" | proven |
| A paid research call is priced at its worst case first, and a run stops before it passes its budget | The tests "a call never costs more than its worst-case reservation (the daily cap's invariant)" and "run cap: scoring stops before a batch whose worst case would pass the budget, and a failed batch is skipped" | proven |
| A dead link is not added | The tests "alive tries a dropped link again before calling it dead" and "TC-504 runDaily orchestrates deep report, scoring, link checks, MAX_NEW cap, ..." | proven |
| Nothing needs to be installed | `npm run check` on a fresh clone; `package.json` lists no dependency | proven |

## Not proven yet

| Claim | What is missing | State |
| --- | --- | --- |
| "The most practical AI resources" | It was the headline, an opinion. No comparison with other libraries exists, so the README and the site now say "Practical AI resources" | not proven |
| Each summary and each "why it matters" is right | An AI model writes and scores new entries; no person has checked them all | not proven |
| Every link of the library works today | A link is checked when it is added; `npm run links` checks them all again and can be run at any time | not proven |
| The research runs every Monday | The schedule is tested (`17 7 * * 1`, once a week), but a run also depends on GitHub starting it and on paid AI credit; the [brief archive](https://academy.solarityai.com/reports.html) shows the weeks that ran | not proven |
